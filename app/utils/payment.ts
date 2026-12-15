import { roundUp } from '#shared/money'

/** Saran nominal uang tunai di atas sisa tagihan (sama dengan cashSuggestions di Android). */
export function cashSuggestions(remaining: number): number[] {
  if (remaining <= 0) return []
  const xs = [1000, 5000, 10000, 20000, 50000, 100000].map((s) => roundUp(remaining, s))
    .concat([50000, 100000].filter((v) => v > remaining))
    .filter((v) => v > remaining)
  return [...new Set(xs)].sort((a, b) => a - b).slice(0, 4)
}
