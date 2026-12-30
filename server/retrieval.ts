import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import ipaddr from 'ipaddr.js'
import { z } from 'zod'
import { rerank, crossEncoder } from './rerank.ts'
import { Problem, local, q } from './db.ts'
import { rank, type Hit } from './metrics.ts'
export const chunkSchema = z
  .object({ size: z.number().int().min(64).max(32000), overlap: z.number().int().min(0) })
  .refine((c) => c.overlap <= c.size * 0.8, 'Overlap cannot exceed 80%')
export type Chunk = z.infer<typeof chunkSchema>
export type Doc = { id: string; body: string }
export type Model = { id: string; provider: string; url: string; name: string; dims: number | null }
export const preset = (c?: Chunk) => (c ? c.size + '-' + c.overlap : 'whole')
export function parts(d: Doc, c?: Chunk) {
  if (!c) return [{ ...d, part: 0 }]
  const chars = Array.from(d.body),
    a = []
  for (let i = 0; i < chars.length; i += c.size - c.overlap) {
    a.push({ id: d.id, body: chars.slice(i, i + c.size).join(''), part: a.length })
    if (i + c.size >= chars.length) break
  }
  return a
}
export function fusion(d: Hit[], k: Hit[], c = 60) {
  const hits = new Map<string, Hit>()
  for (const [name, list] of [
    ['dense', d],
    ['keyword', k],
  ] as const)
    list.forEach(({ id }, i) => {
      const item: Hit = hits.get(id) || { id, score: 0 }
      item[name] = i + 1
      item.score += 1 / (c + i + 1)
      hits.set(id, item)
    })
  return [...hits.values()].sort(rank)
}
const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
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
export async function endpoint(raw: string, hosted = !local) {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Problem('Invalid endpoint URL')
  }
  if (
    (url.protocol !== 'https:' && (hosted || url.protocol !== 'http:')) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Problem('Use an HTTPS URL without credentials, query or fragment')
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = await Promise.race([
    lookup(hostname, { all: true }),
    new Promise<never>((_, reject) => setTimeout(() => reject(Error()), 4000).unref()),
  ]).catch(() => {
    throw new Problem('Cannot resolve endpoint')
  })
  if (
    !addresses.length ||
    (hosted && addresses.some((a) => ipaddr.process(a.address).range() !== 'unicast'))
  )
    throw new Problem('Only public endpoints are allowed')
  return { url, hostname, ...addresses[0] }
}
export async function post(raw: string, payload: unknown, key: string, timeout = 15000) {
  const { url, hostname, address, family } = await endpoint(raw)
  const proto = url.protocol === 'https:' ? https : http
  return new Promise<any>((resolve, reject) => {
    const req = proto.request(
      {
        hostname: address,
        family,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        agent: false,
        servername: hostname,
        signal: AbortSignal.timeout(timeout),
        headers: {
          host: url.host,
          'content-type': 'application/json',
          ...(key ? { Authorization: 'Bearer ' + key } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = []
        let size = 0
        res.on('error', reject)
        res.on('data', (b) => {
          if ((size += b.length) > 4 * 1024 * 1024) res.destroy(Error('Response too large'))
          else chunks.push(b)
        })
        res.on('end', () => {
          if (res.statusCode !== 200)
            return reject(new Problem('Provider returned HTTP ' + res.statusCode))
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString()))
          } catch {
            reject(new Problem('Invalid JSON response'))
          }
        })
      },
    )
    req.on('error', () => reject(new Problem('Request failed or timed out')))
    req.end(JSON.stringify(payload))
  })
}
const response = z.object({
  results: z.array(z.object({ id: z.string().min(1).max(256), score: z.number() })),
})
export async function external(url: string, query: string, topK: number, key: string, timeout?: number) {
  const { results } = response.parse(await post(url, { query, topK }, key, timeout))
  if (results.length > topK || new Set(results.map((x) => x.id)).size !== results.length)
    throw new Problem('Invalid result count or duplicate IDs')
  return results
}
let cached: { name: string; fn: any } | undefined
export async function embed(m: Model, texts: string[], key: string): Promise<number[][]> {
  let vectors: number[][]
  if (m.provider === 'local' && local) {
    if (cached?.name !== m.name) {
      const { env, pipeline } = await import('@huggingface/transformers')
      env.cacheDir = '.cache'
      env.localModelPath = '.cache/'
      const make: any = pipeline
      const settings = { session_options: { intraOpNumThreads: 2 } }
      const fn = await make('feature-extraction', m.name, { ...settings, dtype: 'q8' }).catch(() =>
        make('feature-extraction', m.name, { ...settings, dtype: 'fp32' }),
      )
      cached = { name: m.name, fn }
    }
    vectors = (await cached!.fn(texts, { pooling: 'mean', normalize: true })).tolist()
  } else if (m.provider === 'api') {
    const r = await post(
      m.url.replace(/\/$/, '') + '/embeddings',
      { model: m.name, input: texts },
      key,
      45000,
    )
    const rows = z
      .array(z.object({ index: z.number().int(), embedding: z.array(z.number()) }))
      .parse(r.data)
      .sort((a, b) => a.index - b.index)
    if (rows.some((v, i) => v.index !== i)) throw new Problem('Invalid embedding indices')
    vectors = rows.map((x) => x.embedding)
  } else throw new Problem('Local models are disabled')
  const dims = m.dims || vectors[0]?.length
  if (
    !dims ||
    vectors.length !== texts.length ||
    vectors.some((v) => v.length !== dims || !v.every(Number.isFinite) || !v.some((x) => x !== 0))
  )
    throw new Problem('Embedding count, dimension or value mismatch')
  return vectors
}
export const jobSchema = z
  .object({
    dataset: z.uuid(),
    name: z.string().trim().min(1).max(90),
    kind: z.enum(['run', 'embed']).default('run'),
    model: z.uuid().optional(),
    strategy: z.enum(['dense', 'keyword', 'bm25', 'hybrid', 'external']).default('dense'),
    reranker: z.literal(crossEncoder).optional(),
    chunk: chunkSchema.optional(),
    topK: z.number().int().min(1).max(100).default(10),
    cutoffs: z.array(z.number().int().positive()).min(1).max(20).default([1, 5, 10]),
    c: z.number().int().min(1).max(10000).default(60),
    url: z.string().max(2048).optional(),
  })
  .refine((x) => x.cutoffs.every((k) => k <= x.topK), 'Cutoffs must be at most top K')
export type Config = z.infer<typeof jobSchema>
export interface Retriever {
  search(query: string): Promise<{ hits: Hit[]; ms: number; rerank_ms?: number }>
  close(): Promise<void>
}
import { db } from './db.ts'
export async function retriever(cfg: Config, m: Model | undefined, key: string): Promise<Retriever> {
  const { dataset, strategy, chunk, topK } = cfg
  const depth = cfg.reranker ? 50 : topK
  const size = strategy === 'hybrid' ? Math.max(50, depth) : depth
  const keyword = ['keyword', 'hybrid'].includes(strategy)
  const client = await db.connect()
  try {
    const corpus =
      strategy === 'bm25' || (keyword && chunk)
        ? (await q('select id,body from docs where dataset=$1', [dataset])).flatMap((d: any) =>
            parts(d, chunk),
          )
        : []
    const bm = strategy === 'bm25' ? bm25(corpus) : null
    if (keyword && chunk) {
      await client.query(
        "create temp table fragments as select $1::uuid dataset,id,to_tsvector('english',body) terms from jsonb_to_recordset($2) as t(id text,body text)",
        [dataset, JSON.stringify(corpus)],
      )
      await client.query('create index on fragments using gin(terms)')
    }
    async function search(query: string): Promise<Hit[]> {
      if (strategy === 'external') return external(cfg.url!, query, topK, key)
      if (bm) return bm(query, depth)
      const lex = keyword
        ? (
            await client.query(
              `select id,max(ts_rank_cd(terms,t)) score from ${chunk ? 'fragments' : 'docs'},websearch_to_tsquery('english',$2) t where dataset=$1 and terms @@ t group by id order by score desc,id collate "C" limit $3`,
              [dataset, query, size],
            )
          ).rows
        : []
      if (strategy === 'keyword') return lex
      const [vector] = await embed(m!, [query], key)
      const dense = (
        await client.query(
          'select doc as id,max(1-(embedding <=> $4::vector)) score from vectors where dataset=$1 and model=$2 and preset=$3 group by doc order by score desc,doc collate "C" limit $5',
          [dataset, m!.id, preset(chunk), JSON.stringify(vector), size],
        )
      ).rows
      return strategy === 'hybrid' ? fusion(dense, lex, cfg.c).slice(0, depth) : dense
    }
    return {
      async search(query) {
        const start = performance.now(),
          hits = await search(query)
        if (!cfg.reranker) return { hits, ms: performance.now() - start }
        const second = performance.now()
        const text = await client.query('select id,body from docs where dataset=$1 and id=any($2)', [
          dataset,
          hits.map((h) => h.id),
        ])
        const ranked = await rerank(query, hits, new Map(text.rows.map((d) => [d.id, d.body])))
        return {
          hits: ranked.slice(0, topK),
          ms: performance.now() - start,
          rerank_ms: performance.now() - second,
        }
      },
      async close() {
        client.release(!!(chunk && keyword))
      },
    }
  } catch (e) {
    client.release(true)
    throw e
  }
}
