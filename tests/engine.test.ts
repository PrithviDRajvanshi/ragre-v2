import test from 'node:test'
import assert from 'node:assert/strict'
import { score, aggregate, gate, compare } from '../server/metrics.ts'
import { parts, bm25, fusion, endpoint, external } from '../server/retrieval.ts'
import { parse, unpack } from '../server/data.ts'
import { strToU8, zipSync } from 'fflate'
import { createServer } from 'node:http'
const hits = [
  { id: 'x', score: 4 },
  { id: 'a', score: 2 },
  { id: 'b', score: 1 },
]
test('graded nDCG, RR and binary precision/recall', () => {
  const m = score(hits, { a: 1, b: 2 }, [1, 2, 3])!
  assert.equal(m.mrr, 0.5)
  assert.equal(m['recall@2'], 0.5)
  assert.equal(m['recall@3'], 1)
  assert.equal(m['precision@3'], 2 / 3)
  assert.ok(Math.abs(m['ndcg@3'] - (1 / Math.log2(3) + 1.5) / (3 + 1 / Math.log2(3))) < 1e-12)
  assert.equal(score(hits, {}, [1]), null)
  assert.equal(score([], { a: 1 }, [1])!.mrr, 0)
  const summary = aggregate([
    { metrics: m, ms: 12, status: 'completed' },
    { metrics: null, ms: 0, status: 'failed' },
  ])!
  assert.equal(summary.mrr, 0.5)
  assert.equal(summary.error_rate, 0.5)
  assert.equal(summary.p95_ms, 12)
})
test('BM25 and stable ties; best chunk wins once', () => {
  const search = bm25([
    { id: 'b', body: 'dog' },
    { id: 'a', body: 'dog' },
    { id: 'c', body: 'dog dog dog' },
    { id: 'c', body: 'cat' },
  ])
  assert.deepEqual(
    search('dog', 4).map((x) => x.id),
    ['c', 'a', 'b'],
  )
  assert.deepEqual(
    parts({ id: 'a', body: 'ab😀cde' }, { size: 4, overlap: 2 }).map((p) => p.body),
    ['ab😀c', '😀cde'],
  )
  const fused = fusion(hits, [hits[1], hits[2]])
  assert.deepEqual(
    fused.map((x) => x.id),
    ['a', 'b', 'x'],
  )
  assert.deepEqual(fused[0], { id: 'a', dense: 2, keyword: 1, score: 1 / 62 + 1 / 61 })
})
test('BEIR content versions and accumulated diagnostics', () => {
  const f = {
    'data/corpus.jsonl': strToU8('{"_id":"d","title":"","text":"t"}'),
    'data/queries.jsonl': strToU8('{"_id":"q","text":"a"}\n{"_id":"q2","text":"b"}'),
    'data/qrels/test.tsv': strToU8('query-id\tcorpus-id\tscore\nq\td\t1'),
  }
  const raw = unpack(zipSync(f)),
    a = parse(raw)
  assert.deepEqual(a.summary.skipped, ['q2'])
  assert.equal(a.summary.hash, parse(raw).summary.hash)
  raw.set('corpus.jsonl', strToU8('{"_id":"d","text":"a"}\n{"_id":"d","text":""}\nBAD'))
  raw.set('test.tsv', strToU8('bad\nnone\tmissing\t?'))
  assert.throws(() => parse(raw), /line 2 .*duplicate.*empty.*line 3.*unknown query.*unknown document/s)
  raw.set('corpus.jsonl', new Uint8Array([255]))
  assert.throws(() => parse(raw), /UTF-8/)
})
test('gate thresholds and comparison compatibility', () => {
  const a = {
    dataset: 'v1',
    status: 'completed',
    metrics: { mrr: 0.6 },
    cases: [
      { query: 'a', metrics: { mrr: 1 } },
      { query: 'b', metrics: null },
    ],
  }
  const b = {
    ...a,
    metrics: { mrr: 0.5 },
    cases: [
      { query: 'a', metrics: { mrr: 0.5 } },
      { query: 'b', metrics: { mrr: 1 } },
    ],
  }
  assert.deepEqual(
    compare(a, b).claims.map((r: any) => r.change),
    ['Regressed', 'Unscored'],
  )
  assert.throws(() => compare(a, { ...b, dataset: 'v2' }), /version/)
  assert.throws(() => compare(a, { ...b, cases: [] }), /query sets/)
  const rules = { rules: [{ metric: 'mrr', type: 'max_drop', value: 0.02 }] }
  assert.equal(gate(a.metrics, b.metrics, rules).passed, false)
  assert.equal(gate(a.metrics, a.metrics, rules).passed, true)
  assert.throws(() => gate(a.metrics, {}, rules), /Missing metric/)
})
test('hosted private and non-HTTPS endpoints rejected', async () => {
  for (const url of [
    'https://127.0.0.1',
    'https://[::1]',
    'https://[::ffff:127.0.0.1]',
    'https://10.0.0.1',
    'https://169.254.169.254',
    'http://example.com',
  ])
    await assert.rejects(endpoint(url, true))
})
test('adapter sends expected contract and rejects malformed and slow responses', async (t) => {
  const server = createServer((req, res) => {
    let data = ''
    req.on('data', (d) => (data += d))
    req.on('end', () => {
      if (req.url === '/slow') return
      if (req.url === '/bad') return res.end('{}')
      assert.deepEqual(JSON.parse(data), { query: 'test', topK: 3 })
      res.end(JSON.stringify({ results: hits }))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const url = 'http://127.0.0.1:' + (server.address() as any).port
  assert.equal(score(await external(url, 'test', 3, ''), { a: 1 }, [1])?.mrr, 0.5)
  await assert.rejects(external(url + '/bad', 'test', 3, ''))
  await assert.rejects(external(url + '/slow', 'test', 3, '', 50))
})
test(
  'local ONNX reranker preserves initial ranks',
  { skip: process.env.TEST_ONNX !== '1' },
  async () => {
    const { rerank } = await import('../server/rerank.ts')
    const out = await rerank(
      'How many people live in Berlin?',
      [
        { id: 'a', score: 1 },
        { id: 'b', score: 0.5 },
      ],
      new Map([
        ['a', 'New York City is famous for its museums.'],
        ['b', 'Berlin has a population of 3,520,031 people.'],
      ]),
    )
    assert.equal(out[0].id, 'b')
    assert.equal((out[0] as any).firstRank, 2)
  },
)
test(
  'real local encoder detects dimensions and normalizes output',
  { skip: process.env.TEST_ONNX !== '1' },
  async () => {
    const { embed } = await import('../server/retrieval.ts')
    const vectors = await embed(
      { name: 'Xenova/all-MiniLM-L6-v2', id: 'fixture', provider: 'local', url: '', dims: null },
      ['cat', 'dog'],
      '',
    )
    assert.equal(vectors.length, 2)
    assert.equal(vectors[0].length, 384)
    assert.ok(Math.abs(Math.hypot(...vectors[0]) - 1) < 1e-5)
  },
)
