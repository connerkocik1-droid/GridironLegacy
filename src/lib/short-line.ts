/**
 * A stat line short enough for half a phone: "7 rec · 103 rec yds · 1 rec TD"
 * becomes "7 for 103, 1 TD". Yards and touchdowns are added up across the ways
 * he got them; anything this cannot read is left as it came.
 */
export function shortLine(line: string, position: string): string {
  if (!line) return "";
  const parts = line.split(/\s*[·,]\s*/);
  const sum = (re: RegExp) => parts.reduce((n, p) => n + (re.test(p) ? parseFloat(p) || 0 : 0), 0);
  const made = (re: RegExp) => parts.find((p) => re.test(p))?.match(/\d+/)?.[0];
  const say = (bits: (string | false | undefined)[]) => bits.filter(Boolean).join(", ") || line;
  if (position === "K") return say([made(/FG/) && `${made(/FG/)} FG`, made(/XP/) && `${made(/XP/)} XP`]);
  if (position === "D/ST") {
    const [sacks, turnovers, allowed] = [sum(/sack/i), sum(/\bINT\b|\bFR\b/), parts.find((p) => /pts? allowed|points allowed/i.test(p))?.match(/\d+/)?.[0]];
    const td = sum(/TD/);
    return say([sacks > 0 && `${sacks} sack${sacks === 1 ? "" : "s"}`, turnovers > 0 && `${turnovers} TO`, td > 0 && `${td} TD`, allowed && `${allowed} pts`]);
  }
  const [yards, td, rec] = [sum(/yds?/i), sum(/TD/), sum(/\brec$/i)];
  const recYards = sum(/rec yds?/i);
  const catches = position !== "QB" && rec > 0 && recYards >= yards / 2;
  if (!yards && !td && !rec) return line;
  return say([catches ? `${rec} for ${yards}` : `${yards} yd`, td > 0 && `${td} TD`]);
}
