/**
 * Season Wrapped, worked out.
 *
 * In: every graded game with its frozen lineups, the draft, the pickups and
 * the trades. Out: one Wrapped per manager, and the league's own. Nothing here
 * is written for one team or one result — the manager types and the lines are
 * rules that score every manager and give the strongest claim first — so it is
 * right for whoever wins, and for next season.
 *
 * Pure, so it is tested without a database.
 */

/** A player: name, position, NFL team, points over the season. */
export type WrapPlayer = [string, string, string | null, number];
/** A lineup line: which player, and what he scored in it. */
export type WrapLine = [number, number];

export interface WrapTeam {
  id: string;
  name: string;
  fr: string;
  div: string;
  adds: number;
  trades: number;
  /** Next year's picks by round: whose each one was. */
  p27: string[][];
  /** Who owns this team's own first-rounder now. */
  first: string;
}

export interface WrapInput {
  regularWeeks: number;
  /** How many teams make the playoffs. */
  field: number;
  players: WrapPlayer[];
  teams: WrapTeam[];
  /** Week, home, away, their points, bracket, the place it decided, lineups, winner. */
  games: [number, string, string, number, number, string, number | null, WrapLine[], WrapLine[], string | null][];
  /** Overall, round, team, player. */
  draft: [number, number, string, number][];
  /** How each team came by each player, and from which week: 0 draft, 1 pickup, 2 trade. */
  src: Record<string, Record<number, [number, number][]>>;
  /** Who each team traded away, and the week. */
  traded: Record<string, [number, number][]>;
  pairs: [string, string, number][];
  trades: number;
  places: Record<string, number>;
  champion: string;
}

interface Game {
  w: number;
  a: string;
  b: string;
  x: number;
  y: number;
  br: string;
  pl: number | null;
  la: WrapLine[];
  lb: WrapLine[];
  win: string | null;
}
interface Side {
  g: Game;
  w: number;
  me: string;
  op: string;
  s: number;
  o: number;
  l: WrapLine[];
}
interface Pick {
  i: number;
  frm: number;
  to: number;
  r: number;
  pk: number;
  pts: number;
  val: number;
}
interface Post {
  w: number;
  bye: boolean;
  op: string;
  s: number;
  o: number;
  won: boolean;
  br: string;
  pl: number | null;
}
interface Cut {
  i: number;
  x: [number, number];
  y: [number, number];
  d: number;
}
interface Swing {
  p: string;
  pos: string;
  frm: number;
  to: number;
  rd: number;
  pk: number;
  pts: number;
  val: number;
}
interface Versus {
  id: string;
  w: number;
  l: number;
  m: number;
  n: number;
}
/** A manager type: its name, a line, three facts. */
type TypeOf = [string, string, [string, string][]];
type TypeRow = [number, string, [string, string][]];
type SigRow = [number, string, string, string, string];
interface Typed {
  t: TypeOf;
  th: string;
}

export interface WrapManager {
  id: string;
  name: string;
  fr: string;
  w: number;
  l: number;
  pf: number;
  pa: number;
  weeks: [number, number, number, string][];
  ap: [number, number];
  exp: number;
  luck: number;
  seed: number;
  place: number;
  post: Post[];
  sd: number[];
  type: TypeOf;
  sig: { k: string; big: string; sub: string; p: string };
  adds: number;
  trades: number;
  p27: string[][];
  first: string;
  best: { w: number; s: number; o: number; opp: string; rk: number; top: [string, number][] };
  note: string;
  top: [string, number, string][];
  nem: Versus;
  vic: Versus;
  steal: Swing;
  miss: Swing;
  src: number[];
  bestadd: [string, number, string] | null;
  starters: number;
  big: [string, number, number][];
  nfl: [string, number, [string, number][], number];
  los: [number, number, number, string] | null;
  room: [string, number, number, number][];
  board: [number, string, string, number][];
  rk: { pf: number; pa: number; luck: number };
  share: number;
  val: number;
}
type M1 = WrapManager;

interface Rule<V, O> {
  theme: string;
  rule: (m: M1) => V | 0;
  out: (v: V) => O;
}

/** The strongest claim goes first and nobody shares one, until the claims run out. */
function deal<V extends [number, ...unknown[]], O>(
  M: M1[],
  rules: Rule<V, O>[],
  repeats?: (m: M1, theme: string) => boolean,
): Record<string, O> {
  const claims: { score: number; id: string; rule: number; v: V }[] = [];
  for (const m of M)
    rules.forEach((r, rule) => {
      const v = r.rule(m);
      if (v) claims.push({ score: v[0] - (repeats?.(m, r.theme) ? 3 : 0), id: m.id, rule, v });
    });
  claims.sort((a, b) => b.score - a.score);
  const used = new Set<number>();
  const out: Record<string, O> = {};
  for (const c of claims)
    if (!out[c.id] && !used.has(c.rule)) {
      out[c.id] = rules[c.rule].out(c.v);
      used.add(c.rule);
    }
  for (const c of claims) if (!out[c.id]) out[c.id] = rules[c.rule].out(c.v);
  return out;
}

export type WrapSeason = ReturnType<typeof wrapSeason>;

export function wrapSeason(R: WrapInput) {
  const P = R.players,
    T = R.teams,
    ids = T.map((t) => t.id),
    N = ids.length,
    REG = R.regularWeeks,
    rd = (v: number, n = 2) => Math.round(v * 10 ** n) / 10 ** n,
    sum = (a: number[]) => a.reduce((x, y) => x + y, 0),
    by = <X>(k: (id: string) => X): Record<string, X> => Object.fromEntries(T.map((t) => [t.id, k(t.id)]));
  const G: Game[] = R.games.map((g) => ({
    w: g[0],
    a: g[1],
    b: g[2],
    x: g[3],
    y: g[4],
    br: g[5],
    pl: g[6],
    la: g[7],
    lb: g[8],
    win: g[9],
  }));
  const ord = (n: number) => {
      const t = n % 100,
        u = n % 10;
      return n + (t > 10 && t < 14 ? "th" : u === 1 ? "st" : u === 2 ? "nd" : u === 3 ? "rd" : "th");
    },
    f1 = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    WD = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
    wd = (n: number) => WD[n] || String(n),
    MAX = Math.max(...R.games.map((g) => g[0]));
  const nm = by((k) => T.find((t) => t.id === k)!.name),
    bare = (n: string) => n.replace(/ D\/ST$/, ""),
    last = (n: string) =>
      n.endsWith(" D/ST")
        ? bare(n).split(" ").pop()!
        : bare(n)
            .replace(/ (Jr\.|Sr\.|II|III|IV)$/, "")
            .split(" ")
            .slice(1)
            .join(" ") || n;
  const sides: Side[] = G.flatMap((g) => [
      { g, w: g.w, me: g.a, op: g.b, s: g.x, o: g.y, l: g.la },
      { g, w: g.w, me: g.b, op: g.a, s: g.y, o: g.x, l: g.lb },
    ]),
    of = by((k) => sides.filter((s) => s.me === k).sort((p, q) => p.w - q.w)),
    reg = by((k) => of[k].filter((s) => s.w <= REG));
  const rank = (f: (id: string) => number, up = false) => {
    const v = by(f);
    return by((k) => 1 + ids.filter((j) => (up ? v[j] < v[k] : v[j] > v[k])).length);
  };
  const wins = (l: Side[]) => l.filter((s) => s.s > s.o).length,
    pf = by((k) => rd(sum(reg[k].map((s) => s.s)))),
    pa = by((k) => rd(sum(reg[k].map((s) => s.o))));
  // seeds: division winners, then record, then points, as the app does it
  const seedAt = (w: number) => {
    const r = (k: string) => reg[k].filter((s) => s.w <= w),
      v = by((k) => [wins(r(k)) / Math.max(1, r(k).length), sum(r(k).map((s) => s.s))]),
      cmp = (p: string, q: string) => v[q][0] - v[p][0] || v[q][1] - v[p][1] || ids.indexOf(p) - ids.indexOf(q),
      dv = by((k) => T.find((t) => t.id === k)!.div),
      top = [...new Set(Object.values(dv))].map((d) => ids.filter((k) => dv[k] === d).sort(cmp)[0]);
    return [...ids].sort((p, q) => Number(top.includes(q)) - Number(top.includes(p)) || cmp(p, q));
  };
  const sd = by<number[]>(() => []);
  for (let w = 1; w <= REG; w++) seedAt(w).forEach((k, i) => sd[k].push(i + 1));
  const seed = by((k) => sd[k][REG - 1]);
  // luck: your record if you played all nine others every week
  const wk = (w: number) => sides.filter((s) => s.w === w),
    ap = by((k): [number, number] => {
      let a = 0,
        b = 0;
      for (const s of reg[k])
        for (const o of wk(s.w))
          if (o.me !== k)
            if (o.s < s.s) a++;
            else b++;
      return [a, b];
    }),
    W = by((k) => wins(reg[k])),
    exp = by((k) => rd((ap[k][0] / (ap[k][0] + ap[k][1])) * reg[k].length, 1)),
    luck = by((k) => rd(W[k] - (ap[k][0] / (ap[k][0] + ap[k][1])) * reg[k].length, 1)),
    luckR = rank((k) => W[k] - ap[k][0] / (N - 1));
  // The places and the champion are the league's own, written when the last game was graded.
  const place = R.places,
    fin = G.find((g) => g.pl === 1),
    champ = R.champion;
  // player totals inside each lineup, and season totals anywhere
  const inL = by((k) => {
    const m: Record<number, number> = {};
    for (const s of of[k]) for (const [p, v] of s.l) m[p] = (m[p] || 0) + v;
    return m;
  });
  const tot = P.map((p) => p[3]),
    POS = ["QB", "RB", "WR", "TE", "K", "D/ST"],
    sorted = Object.fromEntries(
      POS.map((q) => [
        q,
        tot
          .map((v, i) => [v, i])
          .filter(([, i]) => P[i][1] === q)
          .sort((a, b) => b[0] - a[0]),
      ]),
    ),
    pr: Record<number, number> = {};
  for (const q of POS)
    sorted[q].forEach(([, i], n) => {
      pr[i] = n + 1;
    });
  const cnt: Record<string, number> = {},
    D = R.draft.map(([pk, r, k, i]) => {
      const q = P[i][1];
      cnt[q] = (cnt[q] || 0) + 1;
      const frm = cnt[q],
        exq = sorted[q]?.[Math.min(frm, sorted[q].length) - 1]?.[0] ?? 0;
      return { pk, r, k, i, frm, to: pr[i] ?? frm, pts: tot[i], val: tot[i] - exq };
    });
  const all = sides.filter((s) => s.s || s.o),
    maxS = Math.max(...all.map((s) => s.s)),
    lossS = Math.max(...all.filter((s) => s.s < s.o).map((s) => s.s)),
    how = (k: string, p: number, w: number) => {
      let c = 0;
      for (const [a, v] of R.src[k][p] || []) if (a <= w) c = v;
      return c;
    },
    rm = by((k) => {
      const o: Record<string, number> = Object.fromEntries(POS.map((q) => [q, 0]));
      for (const s of reg[k]) for (const [p, v] of s.l) o[P[p][1]] += v;
      return o;
    });
  const dev = by((k) => {
      const v = reg[k].map((s) => s.s),
        m = sum(v) / v.length;
      return Math.sqrt(sum(v.map((x) => (x - m) ** 2)) / v.length);
    }),
    streak = by((k) => {
      let b: [number, number] = [0, 0],
        c = 0;
      for (const s of of[k]) {
        c = s.s > s.o ? c + 1 : 0;
        if (c > b[0]) b = [c, s.w];
      }
      return b;
    });
  const M: M1[] = T.map((t) => {
    const k = t.id,
      L = of[k],
      tp = Object.entries(inL[k])
        .map(([p, v]): [number, number] => [Number(p), rd(v, 1)])
        .sort((a, b) => b[1] - a[1]),
      all_ = sum(tp.map((x) => x[1])),
      b = L.reduce((x, s) => (s.s > x.s ? s : x)),
      ls_ = L.filter((s) => s.s < s.o),
      ls = ls_.some((s) => s !== b) ? ls_.filter((s) => s !== b) : ls_,
      lo = ls.length ? ls.reduce((x, s) => (s.o - s.s < x.o - x.s ? s : x)) : null;
    const h2 = ids
        .filter((j) => j !== k)
        .map((j) => {
          const g = L.filter((s) => s.op === j);
          return { id: j, w: wins(g), l: g.length - wins(g), m: rd(sum(g.map((s) => s.s - s.o)), 1), n: g.length };
        })
        .filter((x) => x.n),
      nem = [...h2].sort((x, y) => x.w - x.l - (y.w - y.l) || x.m - y.m)[0],
      vic = [...h2].sort((x, y) => y.w - y.l - (x.w - x.l) || y.m - x.m)[0];
    const mine = D.filter((d) => d.k === k),
      stl = mine.filter((d) => d.r > 3).reduce((x, d) => (d.val > x.val ? d : x)),
      mis = mine.filter((d) => d.r < 6 && d.i !== stl.i).reduce((x, d) => (d.val < x.val ? d : x)),
      dx = (d: Pick) => ({
        p: P[d.i][0],
        pos: P[d.i][1],
        frm: d.frm,
        to: d.to,
        rd: d.r,
        pk: d.pk,
        pts: rd(d.pts, 1),
        val: d.val,
      });
    const sc = [0, 0, 0],
      gt: Record<number, [number, number]> = {};
    for (const s of L)
      for (const [p, v] of s.l) {
        const c = how(k, p, s.w);
        sc[c] += v;
        if (c) {
          gt[p] = gt[p] || [0, c];
          gt[p][0] += v;
        }
      }
    const pc = sc.map((v) => Math.round((v / all_) * 100));
    pc[0] = 100 - pc[1] - pc[2];
    const ba = Object.entries(gt)
      .map(([p, v]): [number, [number, number]] => [Number(p), v])
      .sort((x, y) => y[1][0] - x[1][0])[0];
    const clubs: Record<string, [string, number][]> = {};
    for (const [p, v] of tp) {
      const c = P[p][2];
      if (c) (clubs[c] = clubs[c] || []).push([P[p][0], v]);
    }
    const cl = Object.entries(clubs)
      .map(([c, l]) => [c, rd(sum(l.map((x) => x[1])), 1), l] as const)
      .sort((x, y) => y[1] - x[1])[0];
    const games = L.flatMap((s) => s.l.map(([p, v]): [string, number, number] => [P[p][0], v, s.w]))
        .sort((x, y) => y[1] - x[1])
        .slice(0, 3),
      wr = 1 + wk(b.w).filter((s) => s.s > b.s).length;
    const post = Array.from({ length: MAX - REG }, (_, n) => REG + 1 + n).map((w): Post => {
      const s = L.find((q) => q.w === w);
      return s
        ? { w, op: s.op, s: s.s, o: s.o, won: s.g.win ? s.g.win === k : s.s > s.o, br: s.g.br, pl: s.g.pl, bye: false }
        : { w, bye: true, op: "", s: 0, o: 0, won: false, br: "", pl: null };
    });
    return {
      id: k,
      name: t.name,
      fr: t.fr,
      w: W[k],
      l: reg[k].length - W[k],
      pf: pf[k],
      pa: pa[k],
      weeks: reg[k].map((s): [number, number, number, string] => [s.w, s.s, s.o, s.op]),
      ap: ap[k],
      exp: exp[k],
      luck: luck[k],
      seed: seed[k],
      place: place[k] || 0,
      type: ["", "", []] as TypeOf,
      sig: { k: "", big: "", sub: "", p: "" },
      post,
      sd: sd[k],
      adds: t.adds,
      trades: t.trades,
      p27: t.p27,
      first: t.first,
      best: {
        w: b.w,
        s: b.s,
        o: b.o,
        opp: b.op,
        rk: wr,
        top: [...b.l]
          .sort((x, y) => y[1] - x[1])
          .slice(0, 4)
          .map(([p, v]): [string, number] => [P[p][0], v]),
      },
      note:
        b.s === maxS
          ? "Nobody scored more in a week all season."
          : b.s < b.o && b.s === lossS
            ? "Nobody scored more in a loss all season."
            : b.w > REG
              ? "You saved it for the playoffs."
              : "",
      top: tp.slice(0, 5).map(([p, v]): [string, number, string] => [P[p][0], v, P[p][1]]),
      nem,
      vic,
      steal: dx(stl),
      miss: dx(mis),
      src: pc,
      bestadd: ba ? ([P[ba[0]][0], rd(ba[1][0], 1), ba[1][1] === 2 ? "trade" : "pickup"] as [string, number, string]) : null,
      starters: tp.length,
      big: games,
      nfl: [cl[0], cl[1], cl[2], Object.keys(clubs).length] as [string, number, [string, number][], number],
      los: lo ? ([lo.w, lo.s, lo.o, lo.op] as [number, number, number, string]) : null,
      room: POS.map((q): [string, number, number, number] => {
        const v = rm[k][q],
          mx = Math.max(...ids.map((j) => rm[j][q]));
        return [q, rd(v, 1), 1 + ids.filter((j) => rm[j][q] > v).length, Math.max(4, Math.round((v / mx) * 100))];
      }),
      board: mine.map((d): [number, string, string, number] => [d.r, last(P[d.i][0]), P[d.i][1], rd(d.pts, 1)]),
      rk: { pf: rank((j) => pf[j])[k], pa: rank((j) => pa[j])[k], luck: luckR[k] },
      share: tp[0][1] / all_,
      val: sum(mine.map((d) => d.val)),
    };
  });
  const m_: Record<string, M1> = Object.fromEntries(M.map((m) => [m.id, m])),
    most = (f: (m: M1) => number) => M.reduce((x, m) => (f(m) > f(x) ? m : x)).id,
    least = (f: (m: M1) => number) => most((m) => -f(m)),
    rec = (m: M1) => m.w + "–" + m.l,
    half = (m: M1, a: number, b: number): [number, number] => {
      const g = m.weeks.filter((q) => q[0] >= a && q[0] <= b),
        w = g.filter((q) => q[1] > q[2]).length;
      return [w, g.length - w];
    },
    pctOf = ([a, b]: [number, number]) => a / Math.max(1, a + b),
    cut = (m: M1): Cut => {
      let b: Cut | null = null;
      for (let i = 4; i <= REG - 4; i++) {
        const x = half(m, 1, i),
          y = half(m, i + 1, REG),
          d = pctOf(y) - pctOf(x);
        if (!b || Math.abs(d) > Math.abs(b.d)) b = { i, x, y, d };
      }
      return b!;
    },
    mv = (m: M1) => m.adds + m.trades,
    high = by((k) =>
      G.length ? [...new Set(G.map((g) => g.w))].filter((w) => wk(w).reduce((x, s) => (s.s > x.s ? s : x)).me === k).length : 0,
    ),
    fst = (m: M1) => "You finished " + ord(m.place) + ".";
  const fg = fin ? (champ === fin.a ? [fin.x, fin.y] : [fin.y, fin.x]) : [0, 0],
    end = (m: M1): [string, string] => (m.place ? ["Finished", ord(m.place)] : ["Seed", ord(m.seed)]);
  // manager types: every rule scores every manager, the strongest claims go first, nobody shares one
  const TY: [string, string, (m: M1) => TypeRow | 0][] = [
    [
      "The Champion",
      "title",
      (m) =>
        m.id === champ
          ? [
              20,
              m.seed === 1
                ? "You had the top seed. You were supposed to win it, and you did."
                : "You came in as the " + ord(m.seed) + " seed and left with the title.",
              [
                ["Title game", f1(fg[0]) + " to " + f1(fg[1])],
                ["Record", rec(m)],
                ["Points", ord(m.rk.pf)],
              ],
            ]
          : 0,
    ],
    [
      "The Dealmaker",
      "moves",
      (m) =>
        m.trades >= 5 && m.id === most((q) => q.trades)
          ? [
              9,
              "If a phone was ringing in this league, it was you on the other end.",
              [["Trades", m.trades + " of the league’s " + R.trades], ["Pickups", String(m.adds)], end(m)],
            ]
          : 0,
    ],
    [
      "The Hard-Luck Case",
      "luck",
      (m) =>
        m.rk.luck === N && m.luck <= -1.5
          ? [
              8.5,
              (m.rk.pa === 1 ? "Nobody had more points scored against you, and nobody" : "Nobody") +
                " lost more wins to the schedule.",
              [["Points against", f1(m.pa) + (m.rk.pa === 1 ? ", the most" : "")], ["Wins lost to luck", f1(-m.luck)], end(m)],
            ]
          : 0,
    ],
    [
      "The Escape Artist",
      "luck",
      (m) =>
        m.rk.luck === 1 && m.luck >= 1.5
          ? [
              8.4,
              "You scored like a team that should have won " +
                wd(Math.round(m.exp)) +
                " games and walked away with " +
                wd(m.w) +
                ".",
              [["Points", ord(m.rk.pf)], ["Extra wins from luck", "+" + f1(m.luck)], end(m)],
            ]
          : 0,
    ],
    [
      "The Playoff Riser",
      "finish",
      (m) =>
        m.place && m.seed - m.place >= 3
          ? [
              6 + (m.seed - m.place) * 0.3,
              "You were seeded " + ord(m.seed) + ", then played your way up to " + ord(m.place) + ".",
              [
                ["Seed", ord(m.seed)],
                ["Finished", ord(m.place)],
                ["Record", rec(m)],
              ],
            ]
          : 0,
    ],
    [
      "The Purist",
      "moves",
      (m) =>
        !mv(m) && m.rk.pf <= 5
          ? [
              8,
              "You trusted your draft completely, and it scored like a " + Math.round(m.exp) + "-win team.",
              [["Roster moves", "0"], ["Points", ord(m.rk.pf)], end(m)],
            ]
          : 0,
    ],
    [
      "The Favorite",
      "points",
      (m) =>
        m.rk.pf === 1 && m.id !== champ
          ? [
              7.8,
              "You led the league in scoring" +
                (m.place ? " and finished " + ord(m.place) : "") +
                ". The best team doesn’t always win it.",
              [["Points", "1st"], ["Weekly high scores", String(high[m.id])], end(m)],
            ]
          : 0,
    ],
    [
      "The Late Bloomer",
      "halves",
      (m) => {
        const c = cut(m);
        return c.d >= 0.35 && m.id === most((q) => cut(q).d)
          ? [
              7.6,
              "It took a while. By the end nobody wanted to see you on the schedule.",
              [["Through Week " + c.i, c.x.join("–")], ["After that", c.y.join("–")], end(m)],
            ]
          : 0;
      },
    ],
    [
      "The Roller Coaster",
      "swing",
      (m) =>
        m.id === most((q) => dev[q.id])
          ? [
              7.4,
              "Nobody’s scores swung harder from week to week.",
              [
                ["Best week", f1(Math.max(...m.weeks.map((q) => q[1])))],
                ["Worst week", f1(Math.min(...m.weeks.map((q) => q[1])))],
                end(m),
              ],
            ]
          : 0,
    ],
    [
      "The One-Man Show",
      "star",
      (m) =>
        m.id === most((q) => q.share)
          ? [
              7.2,
              bare(m.top[0][0]) + " carried you further than anyone carried anybody.",
              [
                [last(m.top[0][0]), f1(m.top[0][1]) + " points"],
                ["Share of your scoring", Math.round(m.share * 100) + "%"],
                end(m),
              ],
            ]
          : 0,
    ],
    [
      "The Scout",
      "draft",
      (m) =>
        m.id === most((q) => q.steal.val) || m.id === most((q) => q.val)
          ? [
              7,
              "You found value the rest of the league walked right past.",
              [
                [last(m.steal.p), m.steal.pos + " " + m.steal.to + " from pick " + m.steal.pk],
                ["Draft points", f1(sum(m.board.map((q) => q[3])))],
                end(m),
              ],
            ]
          : 0,
    ],
    [
      "The Fast Starter",
      "halves",
      (m) => {
        const c = cut(m);
        return c.d <= -0.4
          ? [
              6.4,
              "You came out flying. Then the calendar turned.",
              [["Through Week " + c.i, c.x.join("–")], ["After that", c.y.join("–")], end(m)],
            ]
          : 0;
      },
    ],
    [
      "The Waiver Hawk",
      "moves",
      (m) =>
        m.src[1] >= 12 && m.id === most((q) => q.src[1])
          ? [
              6.2,
              "You found your points where nobody else was looking.",
              [["Pickups", String(m.adds)], ["Points from them", m.src[1] + "%"], end(m)],
            ]
          : 0,
    ],
    [
      "The Autopilot",
      "moves",
      (m) =>
        mv(m) <= 5 && m.rk.pf <= 6
          ? [
              6,
              "You drafted well, took your hands off the wheel and landed at " + rec(m) + ".",
              [["Pickups", String(m.adds)], ["Trades", String(m.trades)], end(m)],
            ]
          : 0,
    ],
    [
      "The Runner-Up",
      "finish",
      (m) =>
        m.place === 2
          ? [
              5.8,
              "One win short of the whole thing.",
              [
                ["Title game", f1(fg[1]) + " to " + f1(fg[0])],
                ["Record", rec(m)],
                ["Points", ord(m.rk.pf)],
              ],
            ]
          : 0,
    ],
    [
      "The Tinkerer",
      "moves",
      (m) =>
        m.adds >= 15
          ? [
              5.5,
              "There was always one more move to make, and you made it.",
              [["Pickups", String(m.adds)], ["Players used", String(m.starters)], end(m)],
            ]
          : 0,
    ],
    [
      "The Steady Hand",
      "swing",
      (m) =>
        m.id === least((q) => dev[q.id])
          ? [
              5,
              "You put up about the same score every week and let everyone else panic.",
              [["Average", f1(m.pf / REG)], ["Worst week", f1(Math.min(...m.weeks.map((q) => q[1])))], end(m)],
            ]
          : 0,
    ],
    [
      "The Spoiler",
      "rival",
      (m) => {
        const v = m.weeks
          .concat(m.post.filter((q) => !q.bye).map((q) => [q.w, q.s, q.o, q.op]))
          .filter((q) => q[1] > q[2] && seed[q[3]] <= 2);
        return v.length && m.seed > 4
          ? [
              3 + v.length * 0.3,
              "You didn’t have the best season. You did ruin somebody else’s.",
              [["Beat " + nm[v[0][3]], f1(v[0][1]) + " to " + f1(v[0][2])], ["Wins over the top two", String(v.length)], end(m)],
            ]
          : 0;
      },
    ],
    [
      "The Contender",
      "points",
      (m) =>
        m.rk.pf <= 5
          ? [2, "You were in it every week that mattered.", [["Points", ord(m.rk.pf)], ["Record", rec(m)], end(m)]]
          : 0,
    ],
    [
      "The Loyalist",
      "moves",
      (m) =>
        m.src[0] >= 90
          ? [
              1.5,
              "You stuck with your guys, right to the end.",
              [["Points from your draft", m.src[0] + "%"], ["Players used", String(m.starters)], end(m)],
            ]
          : 0,
    ],
    [
      "The Rebuilder",
      "draft",
      (m) => [
        1 + m.seed * 0.01,
        "This was the year before the year.",
        [["Record", rec(m)], ["Best find", last(m.steal.p)], end(m)],
      ],
    ],
    [
      "The Survivor",
      "x",
      (m) => [0.8, "A whole season, and you made it through every one.", [["Record", rec(m)], ["Points", ord(m.rk.pf)], end(m)]],
    ],
    [
      "The Wild Card",
      "y",
      (m) => [
        0.6,
        "Nobody ever knew which version of you would show up.",
        [["Best week", f1(m.best.s)], ["Record", rec(m)], end(m)],
      ],
    ],
    [
      "The Neighbor",
      "z",
      (m) => [0.4, "Easy to play, hard to put away.", [["Record", rec(m)], ["Points", ord(m.rk.pf)], end(m)]],
    ],
  ];
  // the one number: same idea
  const SG: [string, (m: M1) => SigRow | 0][] = [
    [
      "title",
      (m) =>
        m.id === champ
          ? [
              20,
              "The last one standing",
              f1(fg[0]),
              "in the title game",
              "You beat " + nm[champ === fin!.a ? fin!.b : fin!.a] + " by " + f1(fg[0] - fg[1]) + " to win it all.",
            ]
          : 0,
    ],
    [
      "name",
      (m) => {
        const q = (R.traded[m.id] ?? []).find((x) => {
          const f = P[x[0]][0].split(" ")[0],
            l = last(P[x[0]][0]);
          return (f.length > 4 && m.fr.includes(f)) || (l.length > 4 && m.fr.includes(l));
        });
        return q
          ? [
              12,
              "About that team name",
              "Week " + q[1],
              "is when you traded " + bare(P[q[0]][0]),
              "The name stayed. He scored " + f1(inL[m.id][q[0]] || 0) + " for you first.",
            ]
          : 0;
      },
    ],
    [
      "rival",
      (m) => {
        const n = m.nem;
        if (n.l < 2 || n.w) return 0;
        const all_ = m.weeks.concat(m.post.filter((q) => !q.bye).map((q) => [q.w, q.s, q.o, q.op])).filter((q) => q[3] !== n.id),
          w = all_.filter((q) => q[1] > q[2]).length,
          l = all_.length - w;
        return w / all_.length > 0.6
          ? [
              6 + (w / all_.length) * 5,
              "The " + nm[n.id] + " problem",
              w + "–" + l,
              "against everyone who isn’t " + nm[n.id],
              nm[n.id] + " beat you " + (n.l === 2 ? "twice" : wd(n.l) + " times") + ", by " + f1(-n.m) + " in all.",
            ]
          : 0;
      },
    ],
    [
      "streak",
      (m) => {
        const [n, w] = streak[m.id];
        return n >= 4 && n === Math.max(...ids.map((j) => streak[j][0]))
          ? [
              7 + n * 0.3,
              "The heater",
              String(n),
              "wins in a row",
              "Weeks " + (w - n + 1) + " to " + w + ". Nobody in the league had a longer run.",
            ]
          : 0;
      },
    ],
    [
      "halves",
      (m) => {
        const c = cut(m);
        return Math.abs(c.d) >= 0.4
          ? [
              6.5 + Math.abs(c.d) * 3,
              c.d > 0 ? "The second act" : "The season in two halves",
              c.x.join("–"),
              "and then " + c.y.join("–"),
              (c.d > 0 ? "It turned around after Week " : "It all changed after Week ") +
                c.i +
                "." +
                (m.place ? " " + fst(m) : ""),
            ]
          : 0;
      },
    ],
    [
      "moves",
      (m) =>
        !mv(m)
          ? [
              8,
              "Your transaction history",
              "0",
              "roster moves",
              "No pickups, no drops, no trades. You finished with the " + m.board.length + " players you drafted.",
            ]
          : m.id === most((q) => q.starters)
            ? [
                8.6,
                "The revolving door",
                String(m.starters),
                "different players scored for you",
                nm[M.filter((q) => q.id !== m.id).sort((x, y) => y.starters - x.starters)[0].id] +
                  " was next with " +
                  M.filter((q) => q.id !== m.id).sort((x, y) => y.starters - x.starters)[0].starters +
                  ".",
              ]
            : 0,
    ],
    [
      "swing",
      (m) =>
        m.id === M.reduce((x, q) => (Math.min(...q.weeks.map((z) => z[1])) < Math.min(...x.weeks.map((z) => z[1])) ? q : x)).id
          ? [
              8.2,
              "The week we don’t talk about",
              f1(Math.min(...m.weeks.map((q) => q[1]))),
              "in Week " + m.weeks.reduce((x, q) => (q[1] < x[1] ? q : x))[0],
              "The lowest score anyone posted all season. Your best was " + f1(m.best.s) + ".",
            ]
          : 0,
    ],
    [
      "star",
      (m) => [
        4 + m.share * 14,
        "Your main man",
        Math.round(m.share * 1000) / 10 + "%",
        "of your points were " + bare(m.top[0][0]),
        "He gave you " +
          f1(m.top[0][1]) +
          " in all, and " +
          f1(Math.max(...of[m.id].flatMap((s) => s.l.filter(([p]) => P[p][0] === m.top[0][0]).map((x) => x[1])))) +
          " in his best game.",
      ],
    ],
    [
      "draft",
      (m) => [
        4 + m.steal.val / 45,
        "The pick of your draft",
        String(m.steal.pk),
        "is where you got " + bare(m.steal.p),
        "He was the " +
          ord(m.steal.frm) +
          " " +
          (m.steal.pos === "D/ST" ? "defense" : m.steal.pos) +
          " drafted and finished " +
          ord(m.steal.to) +
          ".",
      ],
    ],
    [
      "finish",
      (m) =>
        m.place && m.seed - m.place >= 3
          ? [
              6.8 + (m.seed - m.place) * 0.4,
              "The climb",
              "+" + (m.seed - m.place),
              "places in the playoffs",
              "You were seeded " + ord(m.seed) + " and finished " + ord(m.place) + ".",
            ]
          : 0,
    ],
    [
      "points",
      (m) =>
        m.best.s === maxS ? [7.5, "The big one", f1(maxS), "in Week " + m.best.w, "The best score anyone put up all season."] : 0,
    ],
    [
      "close",
      (m) => {
        const tight = of[m.id].filter((q) => Math.abs(q.s - q.o) < 10);
        const w = wins(tight);
        if (tight.length < 3) return 0;
        return [
          3 + tight.length * 0.2,
          "The nail-biters",
          w + "–" + (tight.length - w),
          "in games decided by less than 10",
          w * 2 > tight.length
            ? "When it got tight, you were the one still standing."
            : "One more catch here and there and this is a different season.",
        ];
      },
    ],
    [
      "clubs",
      (m) => [
        2 + m.nfl[3] / 100,
        "All over the map",
        String(m.nfl[3]),
        "NFL teams scored for you",
        "Nobody helped more than " + bare(m.nfl[2][0][0]) + ".",
      ],
    ],
    ["any", (m) => [1, "Week in, week out", f1(m.pf / REG), "points a week", "That was " + ord(m.rk.pf) + " in the league."]],
  ];
  const ty = deal(
    M,
    TY.map(([name, theme, rule]) => ({ theme, rule, out: (v: TypeRow): Typed => ({ t: [name, v[1], v[2]], th: theme }) })),
  );
  const sg = deal(
    M,
    SG.map(([theme, rule]) => ({ theme, rule, out: (v: SigRow) => ({ k: v[1], big: v[2], sub: v[3], p: v[4] }) })),
    (m, theme) => theme === ty[m.id].th,
  );
  for (const m of M) {
    m.type = ty[m.id].t;
    m.sig = sg[m.id];
  }
  const AG = G.filter((g) => g.x || g.y),
    mg = AG.map((g) => ({ g, d: Math.abs(g.x - g.y), w: g.x > g.y ? g.a : g.b, l: g.x > g.y ? g.b : g.a })),
    hi = all.reduce((x, s) => (s.s > x.s ? s : x)),
    lw = all.reduce((x, s) => (s.s < x.s ? s : x)),
    bw = mg.reduce((x, q) => (q.d > x.d ? q : x)),
    cw = mg.reduce((x, q) => (q.d < x.d ? q : x)),
    bl = all.filter((s) => s.s < s.o).reduce((x, s) => (s.s > x.s ? s : x)),
    pg = sides.flatMap((s) => s.l.map(([p, v]): [number, number, Side] => [v, p, s])).reduce((x, q) => (q[0] > x[0] ? q : x)),
    sk = most((m) => streak[m.id][0]),
    mt = most((m) => m.trades);
  const recs: [string, string, string, string][] = [
    ["Highest score", hi.me, f1(hi.s), "Week " + hi.w],
    ["Lowest score", lw.me, f1(lw.s), "Week " + lw.w],
    ["Biggest win", bw.w, f1(bw.d), "over " + nm[bw.l] + ", Week " + bw.g.w],
    ["Closest win", cw.w, cw.d.toFixed(2), "over " + nm[cw.l] + ", Week " + cw.g.w],
    ["Best score in a loss", bl.me, f1(bl.s), "Week " + bl.w],
    ["Best game, " + bare(P[pg[1]][0]), pg[2].me, f1(pg[0]), "Week " + pg[2].w],
    ["Longest win streak", sk, String(streak[sk][0]), "Weeks " + (streak[sk][1] - streak[sk][0] + 1) + " to " + streak[sk][1]],
    ["Most trades", mt, String(m_[mt].trades), R.trades + " in all"],
  ];
  const pool: Record<string, { v: number; o: [string, number][] }> = {};
  for (const k of ids)
    for (const [p, v] of Object.entries(inL[k])) {
      pool[p] = pool[p] || { v: 0, o: [] };
      pool[p].v += v;
      pool[p].o.push([k, v]);
    }
  const LQ = (q: string[]) =>
      Object.entries(pool)
        .filter(([p]) => q.includes(P[Number(p)][1]))
        .sort((x, y) => y[1].v - x[1].v),
    used = new Set<string>(),
    best: [string, string, number, string[]][] = [];
  const slots: [string, string[]][] = [
    ["QB", ["QB"]],
    ["RB", ["RB"]],
    ["RB", ["RB"]],
    ["WR", ["WR"]],
    ["WR", ["WR"]],
    ["TE", ["TE"]],
    ["FLEX", ["RB", "WR", "TE"]],
    ["FLEX", ["RB", "WR", "TE"]],
    ["K", ["K"]],
    ["D/ST", ["D/ST"]],
  ];
  for (const [s, q] of slots) {
    const x = LQ(q).find(([p]) => !used.has(p));
    if (!x) continue;
    used.add(x[0]);
    best.push([s, P[Number(x[0])][0], rd(x[1].v, 1), x[1].o.sort((a, b) => b[1] - a[1]).map((a) => a[0])]);
  }
  const late = D.filter((d) => d.r > 7),
    sl = (late.length ? late : D).reduce((x, d) => (d.val > x.val ? d : x));
  return {
    field: R.field,
    regularWeeks: R.regularWeeks,
    final: { a: champ, b: fin ? (champ === fin.a ? fin.b : fin.a) : champ, x: fg[0], y: fg[1] },
    m: M,
    best,
    recs,
    pairs: R.pairs,
    trades: R.trades,
    pts: rd(sum(Object.values(pf)), 0),
    steal: sl ? P[sl.i][0] : "",
  };
}
