import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
import { spawnSync } from 'node:child_process'
const { db, q, migrate } = await import('../server/db.ts')
const { appFor, detail } = await import('../server/api.ts')
const { parse, save } = await import('../server/data.ts')
const { enqueue, work, cancel, recover } = await import('../server/jobs.ts')
import { strToU8 } from 'fflate'
test('PostgreSQL worker and tenant integration', { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
  assert.ok(process.env.DATABASE_URL?.endsWith('_test'), 'Use a dedicated *_test database')
  await migrate()
  const alice = 'a' + randomUUID(),
    bob = 'b' + randomUUID()
  const raw = new Map([
    ['corpus.jsonl', strToU8('{"_id":"dog","text":"dog"}\n{"_id":"cat","text":"cat"}')],
    [
      'queries.jsonl',
      strToU8('{"_id":"1","text":"cat"}\n{"_id":"2","text":"dog"}\n{"_id":"3","text":"skip"}'),
    ],
    ['test.tsv', strToU8('query-id\tcorpus-id\tscore\n1\tcat\t1\n2\tdog\t1')],
  ])
  const dataset = await save(alice, 'test', parse(raw))
  let cliDataset: string | undefined
  t.after(async () => {
    await q('delete from datasets where owner=any($1) or id=$2', [[alice, bob], cliDataset])
    await q('delete from models where owner=$1', [alice])
    await db.end()
  })
  const app = appFor((req, res, next) => {
    res.locals.owner = req.headers['x-user'] || 'anonymous'
    next()
  })
  const server = app.listen(0, '127.0.0.1')
  const mock = createServer(async (req, res) => {
    let body = ''
    for await (const buf of req) body += buf
    const { query, input } = JSON.parse(body)
    if (req.url === '/embeddings')
      res.end(
        JSON.stringify({
          data: input.map((s: string, index: number) => ({
            index,
            embedding: s === 'cat' ? [1, 0] : [0, 1],
          })),
        }),
      )
    else if (req.url === '/empty') res.end('{"results":[]}')
    else if (req.url === '/partial' && query === 'cat') res.end('bad')
    else res.end(JSON.stringify({ results: [{ id: req.url === '/bad' ? 'unknown' : query, score: 1 }] }))
  }).listen(0, '127.0.0.1')
  t.after(() => {
    mock.close()
    server.close()
  })
  await new Promise((r) => setImmediate(r))
  const url = 'http://127.0.0.1:' + (mock.address() as any).port
  const request = (path: string, owner: string, method = 'GET', body?: unknown) =>
    fetch('http://127.0.0.1:' + (server.address() as any).port + '/api/' + path, {
      method,
      headers: { 'x-user': owner, 'x-ragre': 'v2', 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
  const cfg = { dataset, name: 'test', strategy: 'keyword' }
  const run = async (config: object, owner = alice, key = '') => {
    const id = await enqueue(owner, config, key, true)
    assert.equal(await work(), true)
    return (await q('select * from jobs where id=$1', [id]))[0]
  }
  await t.test('hosted dispatch claims only the submitted job and respects its deadline', async () => {
    const queued = await enqueue(alice, cfg)
    const targeted = await enqueue(alice, cfg)
    assert.equal(await work(targeted, 0), true)
    assert.equal(await work(targeted), false)
    const [failed] = await q('select status,error from jobs where id=$1', [targeted])
    assert.equal(failed.status, 'failed')
    assert.match(failed.error, /Hosted time limit/)
    assert.equal((await q('select status from jobs where id=$1', [queued]))[0].status, 'queued')
    await cancel(alice, queued)
  })
  await t.test('immutable versions, private by default', async () => {
    assert.equal(await save(alice, 'reimport', parse(raw)), dataset)
    assert.notEqual(await save(bob, 'other', parse(raw)), dataset)
    assert.equal((await request('jobs', 'anonymous', 'POST', { config: cfg })).status, 401)
    assert.equal((await request('jobs', bob, 'POST', { config: cfg })).status, 404)
  })
  await t.test('cross-user run, cancellation, gate and deletion guards', async () => {
    const id = await enqueue(alice, cfg)
    for (const [path, method] of [
      ['runs/' + id, 'GET'],
      ['runs/' + id + '/claim?q=1', 'GET'],
      ['jobs/' + id + '/cancel', 'POST'],
      ['runs/' + id, 'DELETE'],
      ['datasets/' + dataset, 'DELETE'],
      ['gates/' + dataset, 'POST'],
    ])
      assert.equal((await request(path, bob, method)).status, 404)
    assert.equal((await request('state', bob).then((r) => r.text())).includes(dataset), false)
    await cancel(alice, id)
    await assert.rejects(cancel(alice, id), /Cannot cancel/)
  })
  await t.test('Postgres keyword, BM25 and chunk ranking fixture', async () => {
    for (const strategy of ['keyword', 'bm25']) {
      const j = await run({ ...cfg, strategy, chunk: { size: 64, overlap: 8 } })
      assert.equal(j.metrics.mrr, 1)
      assert.equal(j.done, 2)
      const r = await detail(alice, j.id)
      assert.equal(r.cases.length, 2)
      assert.equal(
        (await (await request('runs/' + j.id + '/claim?q=1', alice)).json()).hits[0].id,
        'cat',
      )
    }
  })
  await t.test('readiness, vector reuse, dense and hybrid, secret exclusion', async () => {
    const model = (
      await (await request('models', alice, 'POST', { name: 'fixture', provider: 'api', url })).json()
    ).id
    const conf = { ...cfg, model, strategy: 'dense' }
    await assert.rejects(enqueue(alice, conf, 'key', true), /2 embeddings missing/)
    assert.equal((await run({ ...conf, kind: 'embed' }, alice, 'secret-token')).status, 'completed')
    await assert.rejects(enqueue(alice, { ...conf, kind: 'embed' }, 'key', true), /Already embedded/)
    for (const strategy of ['dense', 'hybrid']) {
      const job = await run({ ...conf, strategy }, alice, 'secret-token')
      assert.equal(job.metrics.mrr, 1)
      assert.equal(JSON.stringify(job).includes('secret-token'), false)
    }
    assert.equal((await request('state', bob).then((r) => r.text())).includes(model), false)
  })
  await t.test('adapter failures excluded and all-empty run rejected', async () => {
    const partial = await run({ ...cfg, strategy: 'external', url: url + '/partial' })
    assert.equal(partial.status, 'completed_with_errors')
    assert.equal(partial.metrics.error_rate, 0.5)
    assert.equal(partial.metrics.mrr, 1)
    const empty = await run({ ...cfg, strategy: 'external', url: url + '/empty' })
    assert.equal(empty.status, 'failed')
    assert.equal(empty.metrics, null)
  })
  await t.test('interrupted work is failed and cannot resume with expired keys', async () => {
    const interrupted = await enqueue(alice, cfg)
    await q("update jobs set status='running' where id=$1", [interrupted])
    await recover()
    const result = await detail(alice, interrupted)
    assert.equal(result.status, 'failed')
    assert.match(result.error, /restarted/)
  })
  await t.test('CLI returns 0/1/2, names the failing metric', async () => {
    const cliRaw = new Map(raw)
    cliRaw.set(
      'queries.jsonl',
      strToU8(
        new TextDecoder().decode(raw.get('queries.jsonl')) +
          '\n' +
          JSON.stringify({ _id: alice, text: 'skip' }),
      ),
    )
    const d = (cliDataset = await save('local', 'cli', parse(cliRaw)))
    const base = await run({ ...cfg, dataset: d }, 'local')
    const bad = await run({ ...cfg, dataset: d, strategy: 'external', url: url + '/bad' }, 'local')
    for (const [candidate, code] of [
      [base.id, 0],
      [bad.id, 1],
      [randomUUID(), 2],
    ] as const) {
      const cli = spawnSync(
        process.execPath,
        [
          'bin/ragre.mjs',
          'gate',
          '--baseline',
          base.id,
          '--candidate',
          candidate,
          '--rules',
          'rules.json',
          '--json',
        ],
        { encoding: 'utf8' },
      )
      assert.equal(cli.status, code, cli.stderr)
      const out = JSON.parse(cli.stdout)
      if (code === 1) assert.equal(out.checks[0].metric, 'ndcg@10')
    }
  })
})
