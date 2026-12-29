/**
 * The whole trip, from the database's schedule to a phone.
 *
 * Every part of this worked on its own for four months while nothing was ever
 * sent, because the parts were never joined: no signing key, and a schedule
 * the app turned away. So this runs the join. A stand-in database and a
 * stand-in push service answer over fetch, and the message is opened the way
 * a phone opens it, with the subscriber's own private key.
 */
import { createECDH, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const DB = "http://db.test";
Object.assign(process.env, {
  SUPABASE_URL: DB, SUPABASE_SERVICE_KEY: "service", NEXT_PUBLIC_SUPABASE_URL: DB, NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
  CRON_SECRET: "the-daily-one",
});
delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
delete process.env.VAPID_PRIVATE_KEY;

let failed = 0;
const eq = (label: string, got: unknown, want: unknown) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!pass) failed++;
};

const phone = () => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { ecdh, auth: randomBytes(16) };
};
type Phone = ReturnType<typeof phone>;
const row = (p: Phone, id: string, over: object = {}) => ({
  id, endpoint: `https://web.push.apple.com/${id}`, p256dh: p.ecdh.getPublicKey("base64url"), auth: p.auth.toString("base64url"),
  kind: "trades", title: "Trade", body: "Bravo has offered you a trade.", href: "/trade-builder", ...over,
});

/** RFC 8291, the subscriber's side. */
function opened(body: Uint8Array, p: Phone) {
  const b = Buffer.from(body);
  const salt = b.subarray(0, 16);
  const idlen = b[20];
  const from = b.subarray(21, 21 + idlen);
  const shared = p.ecdh.computeSecret(from);
  const ikm = Buffer.from(hkdfSync("sha256", shared, p.auth, Buffer.concat([Buffer.from("WebPush: info\0"), p.ecdh.getPublicKey(), from]), 32));
  const key = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const sealed = b.subarray(21 + idlen);
  const open = createDecipheriv("aes-128-gcm", key, nonce);
  open.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]);
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
}

const JOBS = "ab".repeat(32);
let keys: { public_key: string; private_key: string }[] = [];
let queue: ReturnType<typeof row>[] = [];
let offline = false;
const asked: { name: string; args: Record<string, unknown> }[] = [];
const posted: { url: string; headers: Headers; body: Uint8Array }[] = [];

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith(DB)) {
    posted.push({ url, headers: new Headers(init?.headers), body: new Uint8Array(init?.body as Uint8Array) });
    return new Response(null, { status: url.endsWith("/gone") ? 410 : url.endsWith("/busy") ? 503 : 201 });
  }
  const name = url.split("/rpc/")[1];
  const args = JSON.parse(String(init?.body ?? "{}"));
  asked.push({ name, args });
  if (offline) return Response.json({ message: "down" }, { status: 500 });
  if (name === "is_cron_secret") return Response.json(args.p_secret === JOBS);
  if (name === "push_keys") {
    if (args.p_public && !keys.length) keys = [{ public_key: args.p_public, private_key: args.p_private }];
    return Response.json(keys);
  }
  if (name === "claim_push") return Response.json(queue);
  return Response.json(null);
}) as typeof fetch;

const { GET } = await import("../../app/api/cron/push/route.ts");
const { isPushEndpoint, pushKeys } = await import("../push.ts");
const run = (secret?: string) => GET(new Request("https://pylonn.app/api/cron/push", { headers: secret ? { authorization: `Bearer ${secret}` } : {} }));

console.log("--- who may set it going ---");
eq("nobody without a secret", (await run()).status, 401);
eq("nor with the wrong one", (await run("cd".repeat(32))).status, 401);
asked.length = 0;
eq("nor with something that was never one of them", (await run("wrong")).status, 401);
eq("which is not worth asking the database about", asked.length, 0);

console.log("\n--- a key of its own ---");
offline = true;
const quiet = console.error;
console.error = () => {};
eq("a database that will not answer means no key, not a new one", (await run("the-daily-one")).status, 500);
eq("and nothing is taken off the queue", asked.some((a) => a.name === "claim_push"), false);
eq("the database's own schedule is turned away while it cannot be checked", (await run(JOBS)).status, 401);
console.error = quiet;
offline = false;
eq("the daily run may", (await run("the-daily-one")).status, 200);
eq("and so may the database's own schedule", (await run(JOBS)).status, 200);
eq("the first to need a key made one, and kept it", keys.length, 1);
const db = { rpc: async () => { throw new Error("should not be asked twice"); } };
eq("and everybody after uses that one", (await pushKeys(db as never))?.publicKey, keys[0].public_key);

console.log("\n--- to the phone ---");
const mine = phone();
queue = [row(mine, "one"), row(mine, "two", { body: "Alpha has offered you a trade." }), row(mine, "lead", { kind: "scores", title: "Alpha 98.2", body: "Ahead of Bravo by 4.1.", href: "/lineup" }), row(mine, "gone"), row(mine, "busy")];
asked.length = 0;
const answer = await (await run(JOBS)).json();
eq("three arrive, one phone is gone and one service is busy", answer, { ok: true, sent: 3, failed: 1, dropped: 1 });
// In the order they were queued; they go out side by side.
const got = ["one", "two", "lead"].map((id) => opened(posted.find((p) => p.url.endsWith(`/${id}`))!.body, mine));
eq("the phone can read it, and it opens the right page", got[0], { title: "Trade", body: "Bravo has offered you a trade.", href: "/trade-builder", kind: "trades", tag: "one", renotify: false });
eq("a second offer does not replace the first", got[0].tag === got[1].tag, false);
eq("a lead change replaces the last one, and buzzes again", [got[2].tag, got[2].renotify], ["scores", true]);
eq("signed with the key that was kept", posted[0].headers.get("authorization")?.endsWith(`k=${keys[0].public_key}`), true);
eq("the phone that is gone is forgotten and the busy one tried again", asked.find((a) => a.name === "push_failed")?.args,
  { p_ids: ["busy"], p_dead_endpoints: ["https://web.push.apple.com/gone"], p_sick_endpoints: ["https://web.push.apple.com/busy"] });

console.log("\n--- and nowhere else ---");
eq("the services phones really use", ["https://web.push.apple.com/a", "https://fcm.googleapis.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a", "https://wns2-by3p.notify.windows.com/w/?token=a"].every(isPushEndpoint), true);
eq("not anywhere a manager says", ["http://web.push.apple.com/a", "https://web.push.apple.com.evil.test/a", "https://169.254.169.254/latest", "https://localhost/a", "https://web.push.apple.com:8443/a", "nonsense"].some(isPushEndpoint), false);

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
