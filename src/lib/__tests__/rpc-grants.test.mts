import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Every function the app calls with a manager's own session is one the
 * database lets that session call.
 *
 * 0078 closed every SECURITY DEFINER function to the public key and opened
 * back only the ones on private.browser_rpcs(). A route that calls something
 * off that list with serverClient() works on a laptop with the service key
 * and fails in production with "permission denied", so this check reads the
 * list out of the migration and every .rpc() call out of the app, and says
 * which call would be refused.
 *
 * Functions written SECURITY INVOKER (standings, for one) run with the
 * caller's own rights, so they need no place on the list: the row policies
 * already decide what they can see.
 */

let failed = 0;
const ok = (label: string, got: boolean, detail = "") => {
  console.log(`${got ? "PASS" : "FAIL"}  ${label}${got || !detail ? "" : ` — ${detail}`}`);
  if (!got) failed++;
};

const root = process.cwd();
const migrationsDir = join(root, "supabase/migrations");
const migrations = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(join(migrationsDir, f), "utf8"));

// --- the allowlist ---------------------------------------------------------
const lockdown = readFileSync(join(migrationsDir, "0078_the_public_key_opens_nothing.sql"), "utf8");
const arrayBody = lockdown.match(/function private\.browser_rpcs\(\)[\s\S]*?array\[([\s\S]*?)\]/i)?.[1];
ok("0078 defines private.browser_rpcs()", Boolean(arrayBody));
const allowed = new Set(
  [...(arrayBody ?? "").matchAll(/'([a-z_][a-z0-9_]*)'/g)].map((m) => m[1]),
);
ok("the allowlist is not empty", allowed.size > 20, `${allowed.size} names`);

// --- which functions run as their owner -------------------------------------
// The last definition of a function is the one that stands, so read the
// migrations in order and let later ones overwrite earlier ones.
const definer = new Map<string, boolean>();
for (const sql of migrations) {
  const re = /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z_][a-z0-9_]*)\s*\(/gi;
  for (const m of sql.matchAll(re)) {
    const start = m.index ?? 0;
    // The header runs from the name to the opening of the body.
    const rest = sql.slice(start);
    const bodyAt = rest.search(/\bas\s+\$[a-z_]*\$/i);
    const header = bodyAt === -1 ? rest.slice(0, 2000) : rest.slice(0, bodyAt);
    // Anything after the body's closing tag (`$$ language sql security
    // definer;`) is part of the definition too.
    const tag = rest.slice(bodyAt).match(/^as\s+(\$[a-z_]*\$)/i)?.[1];
    let trailer = "";
    if (tag) {
      const open = bodyAt + rest.slice(bodyAt).indexOf(tag) + tag.length;
      const close = rest.indexOf(tag, open);
      if (close !== -1) trailer = rest.slice(close + tag.length, close + tag.length + 300).split(";")[0];
    }
    const name = m[1].toLowerCase();
    if (sql.slice(Math.max(0, start - 40), start).match(/private\.\s*$/)) continue;
    definer.set(name, /security\s+definer/i.test(header + trailer));
  }
}
ok("the migrations define functions", definer.size > 50, `${definer.size} found`);

// --- the app's calls ----------------------------------------------------------
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "__tests__" ? [] : walk(p);
    return /\.(ts|tsx|mts)$/.test(f) ? [p] : [];
  });
}

// Library helpers that take whatever client they are handed, and are handed a
// manager's session by at least one route.
const SESSION_HELPERS = new Set(["src/lib/points-for.ts", "src/lib/playoff-power-order.ts"]);

type Call = { file: string; line: number; name: string };
const sessionCalls: Call[] = [];
for (const path of walk(join(root, "src"))) {
  const file = path.slice(root.length + 1);
  const text = readFileSync(path, "utf8");
  const sessionVars = new Set(
    [...text.matchAll(/(?:const|let)\s+([A-Za-z_]\w*)\s*=\s*(?:await\s+)?serverClient\(/g)].map((m) => m[1]),
  );
  for (const m of text.matchAll(/([A-Za-z_]\w*)?\s*\.rpc\(\s*"([a-z_][a-z0-9_]*)"/g)) {
    const receiver = m[1];
    const viaSession = SESSION_HELPERS.has(file) || (receiver !== undefined && sessionVars.has(receiver));
    if (!viaSession) continue;
    const line = text.slice(0, m.index).split("\n").length;
    sessionCalls.push({ file, line, name: m[2] });
  }
}
ok("found the routes that call functions with a manager's session", sessionCalls.length > 30, `${sessionCalls.length}`);

for (const call of sessionCalls) {
  const known = definer.has(call.name);
  const isDefiner = definer.get(call.name) === true;
  ok(
    `${call.file}:${call.line} ${call.name} can be called with a manager's session`,
    known && (!isDefiner || allowed.has(call.name)),
    known ? "it runs as its owner and is not on private.browser_rpcs()" : "no migration defines it",
  );
}

// Every name on the list is a real function, so a typo cannot hide a gap.
for (const name of allowed) {
  ok(`${name} on the allowlist is a function the migrations define`, definer.has(name));
}

// The ones that rewrite the whole league stay with the service key.
for (const name of ["sync_player_health", "process_waivers", "apply_trade", "execute_trade", "purge_league_season", "grade_week"]) {
  ok(`${name} is not on the allowlist`, !allowed.has(name));
}

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
