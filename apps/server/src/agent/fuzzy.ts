import { normalize } from "../../../../packages/shared/geo.ts";

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = ` ${s} `;
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Sørensen–Dice on character bigrams (typo tolerant). */
export function dice(a: string, b: string): number {
  if (!a || !b) return 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const [g, n] of A) inter += Math.min(n, B.get(g) ?? 0);
  return (2 * inter) / (a.length + 1 + b.length + 1);
}

/**
 * 0..1 similarity of a query against a candidate text, diacritics-insensitive.
 * Exact/substring > all-tokens-prefix > partial tokens > bigram similarity.
 */
export function fuzzyScore(query: string, text: string): number {
  const q = normalize(query);
  const t = normalize(text);
  if (!q || !t) return 0;
  if (q === t) return 1;
  if (t.includes(q)) return 0.9;
  const qTokens = q.split(" ").filter((w) => w.length > 1);
  const tTokens = t.split(" ");
  if (qTokens.length === 0) return 0;
  let hit = 0;
  for (const w of qTokens) {
    if (tTokens.some((tt) => tt.startsWith(w) || (w.length >= 4 && tt.startsWith(w.slice(0, 4))) || dice(w, tt) > 0.7)) hit++;
  }
  const tokenScore = (hit / qTokens.length) * 0.8;
  return Math.max(tokenScore, dice(q, t) * 0.7);
}
