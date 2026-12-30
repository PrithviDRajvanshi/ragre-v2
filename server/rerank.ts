import { local, Problem } from './db.ts'
import type { Hit } from './metrics.ts'
import { rank } from './metrics.ts'
export const crossEncoder = 'Xenova/ms-marco-MiniLM-L-6-v2'
let classifier: any, tokenize: any
export async function rerank(query: string, hits: Hit[], texts: Map<string, string>) {
  if (!local) throw new Problem('Reranking is available only in local mode')
  if (!hits.length) return hits
  if (!classifier) {
    const { env, AutoTokenizer, AutoModelForSequenceClassification } =
      await import('@huggingface/transformers')
    env.cacheDir = '.cache'
    env.localModelPath = '.cache/'
    tokenize = await AutoTokenizer.from_pretrained(crossEncoder)
    classifier = await AutoModelForSequenceClassification.from_pretrained(crossEncoder, {
      dtype: 'q8',
      session_options: { intraOpNumThreads: 2 },
    })
  }
  const results = []
  for (let i = 0; i < hits.length; i += 8) {
    const batch = hits.slice(i, i + 8)
    const input = tokenize(
      batch.map(() => query),
      {
        text_pair: batch.map((hit) => texts.get(hit.id)),
        padding: true,
        truncation: true,
        max_length: 512,
      },
    )
    const scores = (await classifier(input)).logits.data
    if (scores.length !== batch.length || !scores.every(Number.isFinite))
      throw new Problem('Invalid reranking scores')
    results.push(
      ...batch.map((hit, j) => ({
        ...hit,
        firstScore: hit.score,
        firstRank: i + j + 1,
        score: scores[j],
      })),
    )
  }
  return results.sort(rank)
}
