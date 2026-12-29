/**
 * The lead, drawn as a curve down a field.
 *
 * Slot by slot, how far the left side is ahead so far. Negative x is the left
 * side's half, so the curve leans to whoever leads. Monotone between points
 * (Fritsch-Carlson), so it never bulges past a lead nobody had. The field is 100 tall and
 * a little wider at the bottom; a lead of `full` points or more sits on its edge.
 */
export function leadPath(slots: [number, number][], full = 30): { line: string; end: number } {
  const n = slots.length || 1;
  const pts: [number, number][] = [[0, 0]];
  let lead = 0;
  slots.forEach(([a, b], i) => {
    lead += a - b;
    const y = i === n - 1 ? 100 : ((i + 0.5) * 100) / n;
    const half = 20 + y / 10;
    pts.push([-Math.max(-1, Math.min(1, lead / full)) * half, y]);
  });
  const slope = pts.slice(1).map((p, i) => (p[0] - pts[i][0]) / (p[1] - pts[i][1] || 1));
  const tan = pts.map((_, i) => {
    const [before, after] = [slope[i - 1], slope[i]];
    if (before == null) return after ?? 0;
    if (after == null) return before;
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  const f = (v: number) => v.toFixed(2);
  const line = pts.slice(1).reduce((d, p, i) => {
    const q = pts[i];
    const h = (p[1] - q[1]) / 3;
    return `${d}C${f(q[0] + tan[i] * h)} ${f(q[1] + h)} ${f(p[0] - tan[i + 1] * h)} ${f(p[1] - h)} ${f(p[0])} ${f(p[1])}`;
  }, "M0 0");
  return { line, end: Math.round(pts[pts.length - 1][0] * 100) / 100 };
}
