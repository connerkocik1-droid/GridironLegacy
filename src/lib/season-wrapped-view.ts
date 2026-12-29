/**
 * Season Wrapped, slide by slide: what each slide says and where its shapes go.
 *
 * season-wrapped.ts works the season out; this turns one manager's share of it
 * into the words, widths and paths the stage draws. Pure, so every slide can be
 * checked for every manager without a browser.
 */
import type { WrapManager, WrapSeason } from "./season-wrapped";

const YOURS = [
  ["Your season", ["points", "seed", "best", "away", "rivals"]],
  ["Your players", ["mvp", "games", "rooms", "club"]],
  ["Front office", ["draft", "steal", "source", "picks"]],
  ["The league", ["luck", "trades", "allteam", "records", "class"]],
  ["Goal line", ["finish", "sign", "type", "champ", "share"]],
] as const;
const LEAGUES = [
  ["The league", ["luck", "trades", "allteam", "records", "class"]],
  ["Goal line", ["champ", "share"]],
] as const;

export type Slide = "cover" | (typeof YOURS)[number][1][number];

type Chapter = readonly [string, readonly Slide[]];
export const chapters = (all: boolean): readonly Chapter[] => (all ? LEAGUES : YOURS);
export const deck = (all: boolean): Slide[] => ["cover", ...chapters(all).flatMap((c) => [...c[1]])];
export const chapterOf = (all: boolean, slide: Slide) =>
  Math.max(
    0,
    chapters(all).findIndex((c) => c[1].includes(slide)),
  );

const COLORS: Record<string, string> = {
  ARI: "#97233F",
  ATL: "#A71930",
  BAL: "#3B2A8C",
  BUF: "#1F55B5",
  CAR: "#0085CA",
  CHI: "#C83803",
  CIN: "#FB4F14",
  CLE: "#FF3C00",
  DAL: "#1D4FA8",
  DEN: "#FB4F14",
  DET: "#0076B6",
  GB: "#2E6B4F",
  HOU: "#A71930",
  IND: "#1F55A5",
  JAX: "#0B8A9C",
  KC: "#E31837",
  LAC: "#2A9BE0",
  LAR: "#1D4FA8",
  LV: "#C2C9CD",
  MIA: "#0AA5AE",
  MIN: "#6A3BB0",
  NE: "#C60C30",
  NO: "#D3BC8D",
  NYG: "#2449A8",
  NYJ: "#1F7A55",
  PHI: "#0B7A80",
  PIT: "#FFB612",
  SEA: "#69BE28",
  SF: "#C8102E",
  TB: "#D50A0A",
  TEN: "#4B92DB",
  WSH: "#8A2432",
};
const CLUBS: Record<string, string> = {
  ARI: "Cardinals",
  ATL: "Falcons",
  BAL: "Ravens",
  BUF: "Bills",
  CAR: "Panthers",
  CHI: "Bears",
  CIN: "Bengals",
  CLE: "Browns",
  DAL: "Cowboys",
  DEN: "Broncos",
  DET: "Lions",
  GB: "Packers",
  HOU: "Texans",
  IND: "Colts",
  JAX: "Jaguars",
  KC: "Chiefs",
  LAC: "Chargers",
  LAR: "Rams",
  LV: "Raiders",
  MIA: "Dolphins",
  MIN: "Vikings",
  NE: "Patriots",
  NO: "Saints",
  NYG: "Giants",
  NYJ: "Jets",
  PHI: "Eagles",
  PIT: "Steelers",
  SEA: "Seahawks",
  SF: "49ers",
  TB: "Buccaneers",
  TEN: "Titans",
  WSH: "Commanders",
};
const clubColor = (team: string | null) => COLORS[team ?? ""] ?? "#5C7F88";

function ord(n: number) {
  const t = n % 100;
  const u = n % 10;
  return n + (t > 10 && t < 14 ? "th" : u === 1 ? "st" : u === 2 ? "nd" : u === 3 ? "rd" : "th");
}

function short(name: string) {
  if (name.endsWith("St. Brown")) return "St. Brown";
  if (name.endsWith(" D/ST")) return name.slice(0, -5).split(" ").pop() ?? name;
  const w = name.split(" ");
  return /^(Jr\.|Sr\.|II|III|IV)$/.test(w[w.length - 1]) ? w.slice(-2).join(" ") : w[w.length - 1];
}

/** The three faces of a pylon standing on (x, y), as polygon points. */
function pylon(x: number, y: number, w: number, h: number) {
  const d = w * 0.26;
  const m = x + w / 2;
  const t = y - h;
  const points = (...a: [number, number][]) => a.map((q) => q.map((v) => Math.round(v * 10) / 10).join(",")).join(" ");
  return {
    l: points([x, t], [m, t + d], [m, y + d], [x, y]),
    r: points([m, t + d], [x + w, t], [x + w, y], [m, y + d]),
    t: points([m, t - d], [x + w, t], [m, t + d], [x, t]),
  };
}

/** The teams around the trade map, with the busiest traders set apart so their lines stay clear. */
function ring(A: WrapManager[]) {
  const N = A.length;
  const apart = [0, 0.6, 0.3, 0.8].map((f) => Math.round(f * N) % N);
  const slots = [...new Set([...apart, ...Array.from({ length: N }, (_, i) => i)])];
  const out: string[] = Array(N).fill("");
  [...A].sort((p, q) => q.trades - p.trades).forEach((t, i) => (out[slots[i]] = t.id));
  return out;
}

export interface Playing {
  sting: boolean;
  on: boolean;
  /** What the share button says once pressed. */
  said: string | null;
}

/** Everything the stage draws for slide `i` of `meId`'s Wrapped, or the league's when `all`. */
export function wrappedView(
  Z: WrapSeason,
  season: number,
  meId: string,
  all: boolean,
  i: number,
  st_: Playing,
  who: (name: string) => [string, string | null],
) {
  const A = Z.m,
    N = A.length,
    m = A.find((x) => x.id === meId) ?? A[0],
    by = Object.fromEntries(A.map((x) => [x.id, x])),
    d = deck(all),
    id = d[i],
    C = chapters(all),
    c = chapterOf(all, id),
    mine = (k: string) => !all && k === m.id;
  const f1 = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    f2 = (v: number) => v.toFixed(2),
    R = (v: number) => Math.round(v * 10) / 10,
    OR = "#FF8A3D",
    BL = "#8FD0FF",
    WD: string[] = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
    cap = (s: string) => s[0].toUpperCase() + s.slice(1),
    rec = (x: WrapManager) => x.w + "–" + x.l;
  const tm = (k: string) => ({
      k: mine(k) ? "You" : by[k].name,
      id: k,
      fr: by[k].fr,
      c: mine(k) ? OR : "#6DA5B0",
      ink: mine(k) ? "#FF9A52" : "#FFFFFF",
    }),
    pf = (n: string) => {
      const [pos, team] = who(n);
      return { name: n, pos, team, c1: clubColor(team) };
    },
    bare = (n: string) => n.replace(/ D\/ST$/, ""),
    nth = (n: number) => (n === 1 ? "the most" : n === N ? "the fewest" : ord(n) + " most"),
    dl = (k: number) => (0.15 + k * 0.06).toFixed(2) + "s";
  const xs = (n: number) => (340 * n) / (d.length - 1);
  // season
  const mx = 260,
    Wk = m.weeks,
    inn = m.sd.filter((s) => s <= Z.field).length,
    last_ = m.sd.length - 1,
    SX = (k: number) => 24 + k * (342 / Math.max(1, last_)),
    SY = (s: number) => 54 + (s - 1) * (326 / Math.max(1, N - 1)),
    b = m.best,
    won = b.s > b.o,
    lo = m.los ?? ([0, 0, 0, m.nem.id] as [number, number, number, string]),
    gap = lo[2] - lo[1],
    need = Math.floor(gap) + 1,
    td = Math.floor(need / 6),
    ca = need % 6,
    tds = td ? cap(WD[td]) + " touchdown" + (td > 1 ? "s" : "") : "",
    cas = ca ? WD[ca] + " catch" + (ca > 1 ? "es" : "") : "";
  const riv = (r: WrapManager["nem"], good: boolean) => ({
    ...tm(r.id),
    c: good ? "#FF9A52" : BL,
    rec: r.w + "–" + r.l,
    t: good ? "You owned " + by[r.id].name : by[r.id].name + " had your number",
    x:
      (good ? "You outscored him by " : "He outscored you by ") +
      f1(Math.abs(r.m)) +
      (r.w + r.l > 1 ? " over " + WD[r.w + r.l] + " games." : "."),
    bg: good
      ? "linear-gradient(200deg, rgba(255,138,61,.42), rgba(255,138,61,.06) 75%)"
      : "linear-gradient(20deg, rgba(143,208,255,.05) 25%, rgba(143,208,255,.32))",
  });
  // players
  const top = m.top[0],
    parts = bare(top[0]).split(" "),
    first = parts.shift() ?? "",
    last = parts.join(" ") || first,
    G = [m.big[1], m.big[0], m.big[2]];
  const AX = m.room.map((r, k) => {
      const a = -Math.PI / 2 + (k * Math.PI) / 3,
        z = 134;
      return { r, x: (v: number) => R(195 + Math.cos(a) * z * v), y: (v: number) => R(236 + Math.sin(a) * z * v) };
    }),
    poly = (f: (k: number) => number) => "M" + AX.map((q, k) => q.x(f(k)) + " " + q.y(f(k))).join("L") + "Z",
    PN: Record<string, string> = {
      QB: "Quarterback",
      RB: "Running back",
      WR: "Receiver",
      TE: "Tight end",
      K: "Kicker",
      "D/ST": "Defense",
    },
    PNS: Record<string, string> = {
      QB: "quarterbacks",
      RB: "running backs",
      WR: "receivers",
      TE: "tight ends",
      K: "kickers",
      "D/ST": "defenses",
    },
    br = [...m.room].sort((x, y) => x[2] - y[2])[0],
    cl = m.nfl,
    cn = CLUBS[cl[0]] ?? cl[0];
  // office
  const bmax = Math.max(...m.board.map((q) => q[3])),
    t3 = [...m.board].sort((x, y) => y[3] - x[3]).slice(0, 3),
    s = m.steal,
    z = m.miss,
    LY = (r: number) => R(66 + (Math.log(r) / Math.log(140)) * 380),
    far = (p: number, q: number) => (Math.abs(p - q) < 36 ? (p <= q ? q - 36 : q + 36) : p),
    a1 = LY(s.frm),
    a2 = LY(s.to),
    b1 = LY(z.frm),
    b2 = LY(z.to),
    PO = (p: string) => (p === "D/ST" ? "DST" : p);
  let y = 478;
  const SN = ["from your draft", "from pickups", "from trades"],
    SC = [
      ["#A6501C", "#FF8A3D", "#FFD9B8"],
      ["#4E8FB8", BL, "#E2F4FF"],
      ["#8D9EA3", "#F2FAFA", "#FFFFFF"],
    ],
    src = m.src
      .map((v, k) => {
        if (!v) return null;
        const h = v * 4,
          g = {
            p: pylon(36, y, 142, h),
            a: SC[k][0],
            b: SC[k][1],
            t: SC[k][2],
            v: v + "%",
            n: SN[k],
            y: R(y - h / 2 + 14),
            y2: R(y - h / 2 + 38),
            z: v < 12 ? 34 : 62,
            dl: dl(k * 5),
          };
        if (v < 12) {
          g.y = R(y - h / 2 - (k ? 2 : 0) + 8);
          g.y2 = g.y + 20;
        }
        y -= h;
        return g;
      })
      .filter((g) => g != null);
  const fr = m.p27[0]?.length ?? 0,
    own = m.p27.every((r) => r.length === 1 && r[0] === m.id),
    tot = m.p27.flat().length,
    pl = (n: number, w: string) => (n ? n + " " + w + (n > 1 ? "s" : "") : "no " + w + "s");
  // league
  const LK = [...A].sort((p, q) => q.luck - p.luck || p.name.localeCompare(q.name)),
    RO = ring(A),
    PX = (k: string) => {
      const a = -Math.PI / 2 + (RO.indexOf(k) * 2 * Math.PI) / N;
      return [R(195 + Math.cos(a) * 154), R(218 + Math.sin(a) * 172)];
    };
  const TR: [string, string, number][] = Z.pairs,
    tb = [...A].sort((p, q) => q.trades - p.trades)[0],
    np = A.filter((q) => !q.trades).length,
    AL = Z.best,
    one = (k: number) => {
      const q = AL[k];
      if (!q) return null;
      return {
        ...pf(q[1]),
        n: short(q[1]),
        pos: q[0] === "FLEX" ? "Flex" : PO(q[0]),
        v: q[2].toFixed(1),
        ink: q[3].some(mine) ? "#FF9A52" : "#FFFFFF",
      };
    },
    seeds = [...A].sort((p, q) => (p.place || p.seed) - (q.place || q.seed)),
    ti = Z.final,
    sigL = m.sig.big.length,
    champ = by[ti.a],
    second = by[ti.b],
    ps = m.post;
  return {
    season,
    is: Object.fromEntries(deck(all).map((k) => [k, k === id && !(st_.sting && k !== "cover")])) as Partial<
      Record<Slide, boolean>
    >,
    playing: i > 0,
    taps: i > 0 && id !== "share" && !st_.sting,
    stung: st_.sting,
    chap: C[c][0],
    part: "Part " + (c + 1) + " of " + C.length,
    at: i,
    of: d.length - 1,
    playSays: st_.on ? "Pause" : "Play",
    playD: st_.on ? "M3 2h4v12H3zM9 2h4v12H9z" : "M3 1.500L14 8L3 14.500z",
    tick: d.slice(1).map((k, n) => ({
      d: "M" + R(xs(n)) + " " + (n && chapterOf(all, k) !== chapterOf(all, d[n]) ? 9 : 14) + "V22",
      c: n < i ? OR : "#4F8794",
    })),
    ball: {
      d: "M0 18H" + R(xs(i - (i === d.length - 1 ? 0.4 : 0))),
      at: "translate(" + R(xs(i - (i === d.length - 1 ? 0.4 : 0))) + " 10)",
    },
    me: {
      ...tm(m.id),
      solo: !all,
      c: OR,
      fr: all ? "The whole league" : m.fr,
      name: all ? cap(WD[N] ?? String(N)) + " managers" : m.name,
      rec: rec(m),
      sub: all ? "The league edition" : m.name + ", " + rec(m),
    },
    playT: all ? "Play the league’s season" : "Play your season",
    pts: {
      n: f1(m.pf),
      z: 118,
      rank: nth(m.rk.pf) + " in the league",
      weeks: Wk.map((q, k) => {
        const w = q[1] > q[2];
        return {
          w: q[0],
          h: R((q[1] / mx) * 100) + "%",
          o: R((q[2] / mx) * 100) + "%",
          bg: w ? "linear-gradient(180deg, #FFB277, #FF8A3D)" : "#2F6B7C",
          g: w ? "0 0 14px rgba(255,138,61,.65)" : "none",
          ink: w ? "#FFB277" : "#A9C6CC",
          d: dl(k),
        };
      }),
    },
    seed: {
      n: ord(m.seed),
      t:
        inn === 14
          ? "You never left the playoff picture"
          : inn === 0
            ? "You never reached a playoff spot"
            : "You held a playoff spot for " + (WD[inn] || inn) + (inn === 1 ? " week" : " weeks"),
      d: "M" + m.sd.map((v, k) => R(SX(k)) + " " + R(SY(v))).join("L"),
      dots: m.sd.map((v, k) => ({
        x: R(SX(k)),
        y: R(SY(v)),
        r: k === last_ ? 9 : 4.5,
        f: k === last_ ? "#FFFFFF" : "#0B2A33",
        w: k + 1,
      })),
      lx: 352,
      ly: R(SY(m.seed) + (m.seed > N - 2 || (m.seed <= Z.field && m.seed > 3) ? -20 : 44)),
      cut: R(SY(Z.field + 0.5)),
      foot: "Your seed after every week. The top " + (WD[Z.field] ?? Z.field) + " got in.",
      alt: "Seed by week: " + m.sd.join(", "),
    },
    best: {
      w: b.w,
      s: f1(b.s),
      o: f1(b.o),
      opp: by[b.opp].name,
      r: won ? "Win" : "Loss",
      a: won ? "#FF7A1F" : "#2B6E8C",
      b: won ? "#FFB277" : "#8FD0FF",
      ink: "#10252B",
      says:
        m.note ||
        (b.rk === 1
          ? "Nobody in the league scored more that week."
          : "It was the " + ord(b.rk) + "-best score in the league that week."),
      top: b.top.map((p) => ({ ...pf(p[0]), n: bare(p[0]), v: f1(p[1]), w: R((p[1] / b.top[0][1]) * 100) + "%" })),
    },
    away: {
      gap: f2(gap).replace(/0$/, ""),
      who: by[lo[3]].name,
      w: lo[0],
      line: R((lo[2] / (lo[2] * 1.04)) * 100) + "%",
      bars: (
        [
          [all ? m.name : "You", lo[1], OR, "rgba(255,138,61,.6)", 600],
          [by[lo[3]].name, lo[2], BL, "rgba(143,208,255,.35)", 400],
        ] as [string, number, string, string, number][]
      ).map(([k, v, cx, g, fw]) => ({ k, v: f2(v), w: R((v / (lo[2] * 1.04)) * 100) + "%", c: cx, g, fw })),
      need: tds && cas ? tds + " and " + cas : tds || cap(cas),
      wins: (tds && cas) || td > 1 || ca > 1 ? "win" : "wins",
    },
    riv: [riv(m.nem, false), riv(m.vic, true)],
    mvp: {
      ...pf(top[0]),
      first,
      last,
      z: Math.min(76, Math.floor(358 / (last.length * 0.5))) + "px",
      v: f1(top[1]),
      rest: m.top.slice(1).map((p) => ({ n: short(p[0]), v: f1(p[1]) })),
    },
    gm: {
      l: G.map((g, k) => {
        const h = ((g[1] - 14) / Math.max(34, m.big[0][1] - 14)) * 320,
          x = 65 + k * 130,
          h1 = k === 1;
        return {
          p: pylon(x - 42, 412, 84, h),
          x,
          y: R(412 - h - 32),
          v: f1(g[1]),
          n: short(g[0]),
          w: g[2],
          a: h1 ? "#A6501C" : "#2B6176",
          b: h1 ? OR : "#5FA9D6",
          t: h1 ? "#FFF0DF" : "#CBE8FF",
          ink: h1 ? "#FFE14A" : "#FFFFFF",
          dl: dl([4, 0, 8][k]),
        };
      }),
      alt: G.map((g) => g[0] + " " + g[1]).join(", "),
      says: bare(m.big[0][0]) + "’s " + f1(m.big[0][1]) + " was the best game anyone played in your lineup.",
    },
    rm: {
      t:
        br[2] === 1
          ? "Your " + PNS[br[0]] + " were the best in the league"
          : "Your " + PNS[br[0]] + " ranked " + ord(br[2]) + " in the league",
      d: poly((k) => m.room[k][3] / 100),
      g1: poly(() => 1),
      g2: poly(() => 0.66),
      g3: poly(() => 0.33),
      sp: AX.map((q) => "M195 236L" + q.x(1) + " " + q.y(1)).join(""),
      alt: m.room.map((r) => PN[r[0]] + " " + ord(r[2])).join(", "),
      l: AX.map((q, k) => {
        const side = k === 0 || k === 3 ? 0 : k < 3 ? 1 : -1;
        return {
          x: side ? (side > 0 ? 374 : 16) : 195,
          an: side ? (side > 0 ? "end" : "start") : "middle",
          y: k === 0 ? 62 : k === 3 ? 408 : R(q.y(1) + (k === 1 || k === 5 ? -28 : 34)),
          y2: k === 0 ? 84 : k === 3 ? 430 : R(q.y(1) + (k === 1 || k === 5 ? -7 : 55)),
          rk: ord(q.r[2]),
          k: PN[q.r[0]],
          c: q.r[2] < 4 ? "#FFE14A" : "#FFFFFF",
        };
      }),
    },
    club: {
      k: cl[0],
      name: cn,
      an: /^[AEIO]/.test(cn) ? "an" : "a",
      c1: clubColor(cl[0]),
      v: f1(cl[1]),
      c: cl[3],
      l: cl[2].slice(0, 3).map((p) => ({ ...pf(p[0]), n: bare(p[0]), v: f1(p[1]) })),
    },
    dr: {
      sum: f1(m.board.reduce((q, x) => q + x[3], 0)),
      l: m.board.map((q, k) => {
        const v = Math.max(0, q[3]) / bmax,
          hot = t3.includes(q);
        return {
          r: q[0],
          pos: PO(q[2]),
          n: q[1],
          v: f1(q[3]),
          dl: dl(k * 0.6),
          bg: hot ? "linear-gradient(160deg, #FFB277, #FF8A3D)" : "rgba(255,138,61," + (0.05 + v * 0.5).toFixed(2) + ")",
          g: hot ? "0 0 20px rgba(255,138,61,.65)" : "inset 0 0 0 1px rgba(255,178,119," + (0.14 + v * 0.4).toFixed(2) + ")",
          ink: hot ? "#10252B" : "#FFFFFF",
          sub: hot ? "#10252B" : "#D9E6E8",
        };
      }),
    },
    st: {
      n: bare(s.p),
      rd: s.rd,
      pk: s.pk,
      pts: f1(s.pts),
      d: "M104 " + a1 + "L286 " + a2,
      m: "M104 " + b1 + "L286 " + b2,
      alt: s.p + " was drafted " + s.pos + s.frm + " and finished " + s.pos + s.to,
      l: (
        [
          [92, a1, "end", PO(s.pos) + " " + s.frm, "32px", "#FF9A52"],
          [298, a2, "start", PO(s.pos) + " " + s.to, "32px", "#FF9A52"],
          [92, far(b1, a1), "end", PO(z.pos) + " " + z.frm, "20px", BL],
          [298, far(b2, a2), "start", PO(z.pos) + " " + z.to, "20px", BL],
        ] as [number, number, string, string, string, string][]
      ).map(([x, yy, an, t, zz, cx]) => ({ x, y: R(yy + 9), an, t, z: zz, c: cx })),
      miss:
        "The blue line is " +
        bare(z.p) +
        ", your round " +
        z.rd +
        " pick." +
        (z.to - z.frm > 3 ? " We don’t have to talk about it." : ""),
    },
    src: {
      l: src,
      t: m.src[0] === 100 ? "Every point came from your draft" : "Where your points came from",
      alt: m.src.map((v, k) => v + "% " + SN[k]).join(", "),
      says:
        m.adds + m.trades
          ? "You made " +
            pl(m.adds, "pickup") +
            " and " +
            pl(m.trades, "trade") +
            ". " +
            (m.bestadd
              ? "The best was " + bare(m.bestadd[0]) + ", worth " + f1(m.bestadd[1]) + "."
              : "None of them scored for you.")
          : "You never made a pickup or a trade all season.",
    },
    pk: {
      t:
        fr > 1
          ? "You own " + WD[fr] + " of the " + (WD[N] ?? N) + " first-round picks"
          : fr === 0
            ? "Your first-round pick belongs to " + by[m.first].name
            : own
              ? `You kept all five of your ${season + 1} picks`
              : "You take " + WD[tot] + ` picks into ${season + 1}`,
      says: own
        ? "You never traded one away."
        : fr > 1
          ? `Nobody goes into the ${season + 1} draft with a better hand.`
          : "That’s " + WD[tot] + " pick" + (tot === 1 ? "" : "s") + ` in the ${season + 1} draft.`,
      l: m.p27.map((r, k) => ({
        n: k + 1,
        c: r.length > 1 ? "#FF9A52" : "#FFFFFF",
        none: !r.length,
        p: r.map((q) => ({ ...tm(q), k: q === m.id ? "Yours" : by[q].name })),
      })),
    },
    lk: {
      t: all
        ? LK[0].name + " got lucky. " + LK[N - 1].name + " didn’t."
        : m.luck > 0.75
          ? "You got away with it"
          : m.luck < -0.75
            ? "You deserved better"
            : "You got what you earned",
      x: all
        ? "The schedule gave some teams wins and took them from others."
        : "If you played everyone every week you’d be " +
          m.ap.join("–") +
          ". That’s worth " +
          f1(m.exp) +
          " wins. You got " +
          m.w +
          ".",
      l: LK.map((q) => {
        const w = Math.max(1, Math.abs(q.luck) * 20);
        return {
          ...tm(q.id),
          x: R(q.luck < 0 ? 50 - w : 50) + "%",
          w: R(w) + "%",
          c: mine(q.id) ? OR : q.luck < 0 ? "#4F9BC6" : BL,
          v: (q.luck > 0 ? "+" : q.luck < 0 ? "−" : "") + Math.abs(q.luck).toFixed(1),
        };
      }),
    },
    tr: {
      n: Z.trades ? Z.trades + (Z.trades === 1 ? " trade, and" : " trades, and") : "No trades, and",
      t: Z.trades ? (mine(tb.id) ? "you" : tb.name) + " made " + tb.trades : "nobody made an offer stick",
      x: TR[0]
        ? [TR[0][0], TR[0][1]]
            .sort((p, q) => Number(mine(q)) - Number(mine(p)))
            .map((q) => (mine(q) ? "You" : by[q].name))
            .join(" and ") +
          (TR[0][2] === 1 ? " made one of them." : " made " + TR[0][2] + " of them with each other.") +
          (np
            ? " " +
              cap(WD[np] ?? String(np)) +
              (np === 1 ? " manager" : " managers") +
              " never made a trade" +
              (all || m.trades ? "." : ", you included.")
            : "")
        : "Everybody kept what they had.",
      ln: TR.map(([p, q, n]) => {
        const u = PX(p),
          v = PX(q);
        return {
          d: "M" + u.join(" ") + "L" + v.join(" "),
          w: 2 + n * 1.6,
          c: n > 9 ? OR : BL,
          n,
          x: R((u[0] + v[0]) / 2),
          y: R((u[1] + v[1]) / 2),
          ty: R((u[1] + v[1]) / 2 + 6),
        };
      }),
      l: RO.map((k) => {
        const q = PX(k);
        return { ...tm(k), x: R(q[0] - 32) + "px", y: R(q[1] - 24) + "px", o: by[k].trades ? 1 : 0.5 };
      }),
    },
    al: [
      [3, 5, 4],
      [6, 0, 7],
      [1, 2],
      [8, 9],
    ].map((r) => ({ p: r.map(one).filter((p) => p != null) })),
    rec: Z.recs.map((r) => ({ ...tm(r[1]), t: r[0], x: r[3], v: r[2], vc: mine(r[1]) ? "#FF9A52" : "#FFFFFF" })),
    cls: seeds.map((q) => ({
      ...tm(q.id),
      n: q.place || q.seed,
      t: q.type[0],
      rec: rec(q),
      bg: mine(q.id) ? "linear-gradient(90deg, rgba(255,138,61,.34), rgba(255,138,61,.06))" : "transparent",
    })),
    sg: { k: m.sig.k, big: m.sig.big, sub: m.sig.sub, p: m.sig.p, z: Math.min(230, Math.floor(358 / (sigL * 0.47))) + "px" },
    ty: { t: m.type[0], x: m.type[1], f: m.type[2].map(([k, v]) => ({ k, v })) },
    ch: {
      ...tm(champ.id),
      t: mine(champ.id) ? "The " + season + " champion is" : "Your " + season + " champion",
      c: OR,
      fr: champ.fr,
      a: f1(ti.x),
      b: f1(ti.y),
    },
    ch2: tm(second.id),
    open: true,
    otherT: all ? "Back to your season" : "See the league’s season",
    fi: {
      t: m.place === 1 ? "You won it all" : "You finished",
      n: ord(m.place),
      of: "of " + (WD[N] ?? N) + ", after coming in seeded " + ord(m.seed),
      says:
        m.place === 1
          ? "Champion. Nobody can take this one back."
          : m.place === 2
            ? "One win short."
            : m.place < m.seed
              ? "You climbed " + WD[m.seed - m.place] + (m.seed - m.place === 1 ? " spot" : " spots") + " in the playoffs."
              : m.place > m.seed
                ? "You slipped " + WD[m.place - m.seed] + (m.place - m.seed === 1 ? " spot" : " spots") + " from your seed."
                : "Right where you were seeded.",
      l: ps.map((q) =>
        q.bye
          ? {
              ...tm(m.id),
              c: OR,
              t: "Week " + q.w + ", bye",
              x: "A top-two seed rests",
              s: "",
              o: "",
              bg: "rgba(143,208,255,.07)",
              e: BL,
              ink: "#FFFFFF",
            }
          : {
              ...tm(q.op),
              t: (q.won ? "Beat " : "Lost to ") + by[q.op].name,
              x:
                "Week " +
                q.w +
                ", " +
                (q.pl === 1
                  ? "title game"
                  : q.br === "title"
                    ? q.w === Z.regularWeeks + 1
                      ? "first round"
                      : "semifinal"
                    : q.br === "toilet"
                      ? "toilet bowl"
                      : q.pl
                        ? "for " + ord(q.pl)
                        : "consolation"),
              s: f1(q.s),
              o: f1(q.o),
              bg: q.won ? "linear-gradient(90deg, rgba(255,138,61,.3), rgba(255,138,61,.05))" : "rgba(143,208,255,.07)",
              e: q.won ? OR : "#4F9BC6",
              ink: q.won ? "#FF9A52" : "#FFFFFF",
            },
      ),
    },
    sh: all
      ? {
          t: "Pylon Fantasy, " + season,
          big: [
            { v: Z.pts.toLocaleString("en-US"), k: "points scored" },
            { v: String(Z.trades), k: "trades" },
          ],
          l: [
            ["Champion", champ.name],
            ["Highest score", by[Z.recs[0][1]].name + ", " + Z.recs[0][2]],
            ["Steal of the year", bare(Z.steal)],
            ["Unluckiest", LK[N - 1].name],
          ].map(([k, v]) => ({ k, v })),
        }
      : {
          t: m.type[0],
          big: [
            { v: ord(m.place || m.seed), k: m.place ? "place, " + rec(m) : "seed, " + rec(m) },
            { v: Math.round(m.pf).toLocaleString("en-US"), k: "points, " + ord(m.rk.pf) },
          ],
          l: [
            ["MVP", bare(top[0])],
            ["Best week", f1(b.s) + " in Week " + b.w],
            ["Steal", bare(s.p) + ", round " + s.rd],
            ["Champion", champ.name],
          ].map(([k, v]) => ({ k, v })),
        },
    shareT: st_.said ?? "Share",
  };
}
