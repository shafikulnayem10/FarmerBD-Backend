/** Deterministic rating split (not NLP): positive 4–5, neutral 3, negative 1–2. */
export function summarizeRatings(counts: Record<number, number>) {
  const distribution: Record<'1' | '2' | '3' | '4' | '5', number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  let total = 0;
  let sum = 0;
  for (let star = 1; star <= 5; star += 1) {
    const n = counts[star] ?? 0;
    distribution[String(star) as '1'] = n;
    total += n;
    sum += n * star;
  }
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 1000) / 10);
  return {
    average: total === 0 ? null : Math.round((sum / total) * 100) / 100,
    total,
    distribution,
    positivePct: pct(distribution['4'] + distribution['5']),
    neutralPct: pct(distribution['3']),
    negativePct: pct(distribution['1'] + distribution['2']),
  };
}
