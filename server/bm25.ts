import { rank, type Hit } from './metrics.ts'
import type { Doc } from './retrieval.ts'
export const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
export function bm25(docs: Doc[]) {
  const postings = new Map<string, Map<number, number>>()
  const lengths = docs.map(({ body }, i) => {
    const tokens = words(body)
    for (const word of tokens) {
      let posting = postings.get(word)
      if (!posting) {
        posting = new Map()
        postings.set(word, posting)
      }
      posting.set(i, (posting.get(i) || 0) + 1)
    }
    return tokens.length
  })
  const n = docs.length,
    avg = lengths.reduce((s, t) => s + t, 0) / n
  return (query: string, k: number) => {
    const scores = new Map<number, number>()
    for (const w of new Set(words(query))) {
      const list = postings.get(w)
      if (!list) continue
      const idf = Math.log(1 + (n - list.size + 0.5) / (list.size + 0.5))
      for (const [i, tf] of list)
        scores.set(
          i,
          (scores.get(i) || 0) + (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * lengths[i]) / avg)),
        )
    }
    const best = new Map<string, number>()
    for (const [i, s] of scores) best.set(docs[i].id, Math.max(s, best.get(docs[i].id) || 0))
    return [...best]
      .map(([id, score]) => ({ id, score }))
      .sort(rank)
      .slice(0, k)
  }
}
