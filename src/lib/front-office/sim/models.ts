/**
 * The small statistical models the game sim shares with the script that fits
 * them, so a feature means the same thing on both sides.
 *
 * - Play calling, fourth-down and kick-or-punt choices are logistic models
 *   fit to nflverse play-by-play (scripts/front-office/league-metrics.mts).
 * - Yardage comes from empirical quantile tables, sampled by inverse CDF and
 *   nudged up or down by a matchup shift in logit space, so the league's real
 *   shape (lots of short gains, a long tail) survives the ratings.
 */
import { clamp, type Rng } from "../rng";

/** The game situation a call is made in, from the offense's side. */
export interface Situation {
  down: number;
  togo: number;
  /** Yards to the opponent's goal line (nflverse yardline_100). */
  yardline: number;
  /** Offense score minus defense score. */
  diff: number;
  /** Seconds left in the game (regulation; 0 in overtime). */
  gameSecs: number;
  /** Seconds left in the half. */
  halfSecs: number;
}

const late = (s: Situation) => (s.gameSecs < 1800 ? (1800 - s.gameSecs) / 1800 : 0);
const d7 = (s: Situation) => clamp(s.diff, -21, 21) / 7;

/** Features for the run/pass call on any down. */
export function callFeatures(s: Situation): number[] {
  const trailingLate = s.diff < 0 && s.gameSecs < 300 ? 1 : 0;
  const leadingLate = s.diff > 0 && s.gameSecs < 300 ? 1 : 0;
  return [
    1,
    s.down === 2 ? 1 : 0,
    s.down >= 3 ? 1 : 0,
    Math.log(Math.max(1, s.togo)),
    d7(s),
    d7(s) * late(s),
    s.halfSecs < 120 ? 1 : 0,
    s.yardline / 100,
    s.yardline <= s.togo ? 1 : 0,
    trailingLate,
    leadingLate,
  ];
}

/** Features for going for it on fourth down (against kicking). */
export function goFeatures(s: Situation): number[] {
  const y = s.yardline / 100;
  return [
    1,
    Math.log(Math.max(1, s.togo)),
    s.togo <= 1 ? 1 : 0,
    y,
    y * y,
    d7(s),
    d7(s) * late(s),
    s.diff < 0 && s.gameSecs < 600 ? 1 : 0,
    s.diff < 0 && s.gameSecs < 180 ? 1 : 0,
    s.diff > 0 && s.gameSecs < 180 ? 1 : 0,
  ];
}

/** Features for a field goal try against a punt, once the offense kicks. */
export function fgFeatures(s: Situation): number[] {
  const y = s.yardline / 100;
  return [1, y, y * y, s.halfSecs < 120 ? 1 : 0, d7(s)];
}

export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
export const logit = (p: number) => Math.log(p / (1 - p));

export function linear(coef: number[], x: number[]): number {
  let z = 0;
  for (let i = 0; i < coef.length; i++) z += coef[i] * (x[i] ?? 0);
  return z;
}

/** Probability levels every quantile table is stored at. */
export const QUANTILE_LEVELS = [
  0, 0.01, 0.025, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65,
  0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.975, 0.99, 0.995, 0.999, 1,
];

/** The value at probability u of a table stored at QUANTILE_LEVELS. */
export function quantileAt(table: number[], u: number): number {
  const L = QUANTILE_LEVELS;
  if (u <= 0) return table[0];
  if (u >= 1) return table[table.length - 1];
  let i = 1;
  while (i < L.length - 1 && L[i] < u) i++;
  const t = (u - L[i - 1]) / (L[i] - L[i - 1]);
  return table[i - 1] + t * (table[i] - table[i - 1]);
}

/**
 * Draw from a quantile table with a matchup shift: positive shift moves the
 * draw toward the good end. Shift 0 is the league's own distribution.
 */
export function drawShifted(table: number[], rng: Rng, shift = 0): number {
  let u = rng();
  if (shift !== 0) u = sigmoid(logit(clamp(u, 1e-6, 1 - 1e-6)) + shift);
  return quantileAt(table, u);
}

/** Quantiles of a sample at QUANTILE_LEVELS (used by the fitting script). */
export function quantiles(values: number[]): number[] {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return QUANTILE_LEVELS.map(() => 0);
  return QUANTILE_LEVELS.map((p) => {
    const idx = p * (v.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return +(v[lo] + (idx - lo) * (v[hi] - v[lo])).toFixed(2);
  });
}

/**
 * Logistic regression by Newton's method with a little ridge, for the
 * fitting script. Small inputs only (a few dozen features).
 */
export function fitLogistic(X: number[][], y: number[], iters = 25, ridge = 1e-3): number[] {
  const p = X[0].length;
  let w = new Array(p).fill(0);
  for (let it = 0; it < iters; it++) {
    const g = new Array(p).fill(0);
    const H = Array.from({ length: p }, () => new Array(p).fill(0));
    for (let r = 0; r < X.length; r++) {
      const x = X[r];
      const mu = sigmoid(linear(w, x));
      const s = mu * (1 - mu);
      for (let i = 0; i < p; i++) {
        g[i] += (y[r] - mu) * x[i];
        const sx = s * x[i];
        for (let j = i; j < p; j++) H[i][j] += sx * x[j];
      }
    }
    for (let i = 0; i < p; i++) {
      g[i] -= ridge * w[i];
      H[i][i] += ridge;
      for (let j = 0; j < i; j++) H[i][j] = H[j][i];
    }
    const step = solve(H, g);
    w = w.map((v, i) => v + step[i]);
    if (step.every((s) => Math.abs(s) < 1e-7)) break;
  }
  return w.map((v) => +v.toFixed(4));
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-12));
}
