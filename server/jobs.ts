import { db, tx, q, Problem, required, limits, local, log } from './db.ts'
import {
  jobSchema,
  embed,
  endpoint,
  parts,
  preset,
  retriever,
  type Config,
  type Model,
} from './retrieval.ts'
import { score, aggregate } from './metrics.ts'
import { randomUUID } from 'node:crypto'
const secrets = new Map<string, string>()
export const visible = "(owner=$1 or owner='public')"
export async function progress(cfg: Config) {
  const { dataset, model, chunk } = cfg
  const count = (
    await q(
      `select count(*)::int stored,count(distinct doc)::int covered from vectors where dataset=$1 and model=$2 and preset=$3`,
      [dataset, model, preset(chunk)],
    )
  )[0]
  let expected: number, tokens: number
  if (chunk) {
    const row = (
      await q(
        `with t as (select char_length(body) len from docs where dataset=$1), n as (select len,1+ceil(greatest(0,len-$2)::numeric/($2-$3)) extra from t) select sum(extra)::int expected,ceil(sum(len+(extra-1)*$3)/4)::int tokens from n`,
        [dataset, chunk.size, chunk.overlap],
      )
    )[0]
    expected = row.expected
    tokens = row.tokens
  } else {
    const d = (await q('select docs,tokens from datasets where id=$1', [dataset]))[0]
    expected = d.docs
    tokens = d.tokens
  }
  return { ...count, expected, tokens, missing: expected - count.stored }
}
export async function preflight(owner: string, raw: unknown) {
  const cfg = jobSchema.parse(raw)
  const data = required(
    (await q('select * from datasets where ' + visible + ' and id=$2', [owner, cfg.dataset]))[0],
  )
  let model: Model | undefined
  let counts: any = { missing: 0, tokens: 0 }
  const embedding = cfg.kind === 'embed'
  if (cfg.reranker && (!local || embedding || cfg.strategy === 'external' || cfg.topK > 50))
    throw new Problem('Use reranking locally with a built-in strategy and top K at most 50.')
  if (cfg.chunk && !embedding && !['dense', 'hybrid'].includes(cfg.strategy)) {
    delete cfg.model
    const check = await progress(cfg)
    if (check.expected > 200000) throw new Problem('Choose larger chunks. Maximum 200,000 chunks.')
  }
  if (embedding || ['dense', 'hybrid'].includes(cfg.strategy)) {
    if (!cfg.model) throw new Problem('Choose an embedding model')
    model = required(
      (await q('select * from models where owner=$1 and id=$2', [owner, cfg.model]))[0],
    ) as Model
    if (!local && model.provider === 'local') throw new Problem('Local models are disabled')
    counts = await progress(cfg)
    if (counts.expected > 200000) throw new Problem('Choose larger chunks. Maximum 200,000 vectors.')
  } else delete cfg.model
  if (cfg.strategy === 'external') {
    if (cfg.chunk || !cfg.url) throw new Problem('Supply a search URL without chunking')
    await endpoint(cfg.url)
  } else delete cfg.url
  const queryTokens =
    model?.provider === 'api' && !embedding
      ? (
          await q(
            "select ceil(sum(length(body))/4.0)::int n from queries where dataset=$1 and labels<>'{}'",
            [cfg.dataset],
          )
        )[0].n
      : 0
  return {
    cfg,
    model,
    counts,
    total: embedding ? data.docs : data.labelled,
    needsKey: model?.provider === 'api',
    tokens: embedding ? counts.tokens : queryTokens,
  }
}
export async function enqueue(owner: string, raw: unknown, key = '', confirm = false) {
  const { cfg, model, counts, total, needsKey } = await preflight(owner, raw)
  if (needsKey && (!key || !confirm)) throw new Problem('Supply a key and confirm estimated usage')
  if (cfg.kind === 'run' && counts.missing)
    throw new Problem(counts.missing + ' embeddings missing. Prepare this model first.')
  if (cfg.kind === 'embed' && !counts.missing) throw new Problem('Already embedded')
  const id = randomUUID()
  if (key) secrets.set(id, key)
  try {
    await tx(async (c) => {
      if (!local && owner !== 'public') {
        const usage = await c.query(
          "insert into usage values($1,(now() at time zone 'UTC')::date,1) on conflict(owner,day) do update set count=usage.count+1 returning count",
          [owner],
        )
        if (usage.rows[0].count > limits.runs) throw new Problem('Daily job limit reached', 429)
      }
      await c.query(
        'insert into jobs(id,owner,dataset,model,kind,config,name,total) values($1,$2,$3,$4,$5,$6,$7,$8)',
        [id, owner, cfg.dataset, model?.id, cfg.kind, cfg, cfg.name, total],
      )
    })
    return id
  } catch (e) {
    secrets.delete(id)
    throw e
  }
}
export function forget(id: string) {
  secrets.delete(id)
}
export async function cancel(owner: string, id: string) {
  const row = required((await q('select status from jobs where id=$1 and owner=$2', [id, owner]))[0])
  if (
    !(
      await q(
        "update jobs set status='cancelled' where owner=$1 and id=$2 and status in ('running','queued') returning id",
        [owner, id],
      )
    ).length
  )
    throw new Problem('Cannot cancel a ' + row.status + ' job', 409)
  secrets.delete(id)
}
function withinBudget(deadline: number) {
  if (Date.now() >= deadline)
    throw new Problem('Hosted time limit reached. Use a smaller dataset or the long-running worker.')
}
async function active(id: string) {
  return !!(await q("select 1 from jobs where id=$1 and status='running'", [id])).length
}
async function prepare(id: string, cfg: Config, m: Model, key: string, deadline: number) {
  const { dataset, chunk } = cfg
  const docs = await q('select id,body from docs where dataset=$1 order by length(body),id', [dataset])
  const previous = new Set(
    (
      await q('select doc,part from vectors where dataset=$1 and model=$2 and preset=$3', [
        dataset,
        m.id,
        preset(chunk),
      ])
    ).map((x) => JSON.stringify([x.doc, x.part])),
  )
  const todo = docs
    .flatMap((d: any) => parts(d, chunk))
    .filter((x) => !previous.has(JSON.stringify([x.id, x.part])))
  for (let i = 0; i < todo.length; i += 12) {
    withinBudget(deadline)
    if (!(await active(id))) return
    const batch = todo.slice(i, i + 12),
      vectors = await embed(
        m,
        batch.map((x) => x.body),
        key,
      )
    if (!m.dims) {
      m.dims = vectors[0].length
      await q('update models set dims=$1 where id=$2', [m.dims, m.id])
    }
    const data = batch.map((x, j) => ({ doc: x.id, part: x.part, v: JSON.stringify(vectors[j]) }))
    await q(
      'insert into vectors select $1,doc,$2,$3,part,v::vector from jsonb_to_recordset($4) as row(doc text,part int,v text) on conflict do nothing',
      [dataset, m.id, preset(chunk), JSON.stringify(data)],
    )
    const done = (
      await q(
        "update jobs set done=(select count(distinct doc) from vectors where dataset=$2 and model=$3 and preset=$4) where id=$1 and status='running' returning done",
        [id, dataset, m.id, preset(chunk)],
      )
    )[0]?.done
    if (i % 120 === 0) log({ id, done, total: docs.length })
  }
  const counts = await progress(cfg)
  if (counts.missing || counts.covered !== docs.length) throw new Problem('Embedding count mismatch')
  await q("update jobs set status='completed',done=total where id=$1 and status='running'", [id])
}
async function evaluate(id: string, cfg: Config, m: Model | undefined, key: string, deadline: number) {
  const queries = await q("select * from queries where dataset=$1 and labels<>'{}' order by id", [
    cfg.dataset,
  ])
  const engine = await retriever(cfg, m, key)
  const rows = []
  let found = false
  try {
    for (const query of queries) {
      withinBudget(deadline)
      if (!(await active(id))) return
      let hits = null,
        metrics = null,
        ms = 0,
        error = null
      try {
        const result = await engine.search(query.body)
        hits = result.hits
        ms = result.ms
        if (hits.length) found = true
        metrics = score(hits, query.labels, cfg.cutoffs)
        if (metrics && result.rerank_ms != null) metrics.rerank_ms = result.rerank_ms
      } catch (e) {
        error = e instanceof Problem ? e.message : 'Search failed or response was malformed'
      }
      const status = error ? 'failed' : 'completed'
      rows.push({ metrics, ms, status })
      await q(
        `with saved as (insert into cases select id,$2,$3,$4::jsonb,$5::jsonb,$6,$7 from jobs where id=$1 and status='running' returning job)
 update jobs set done=done+1 from saved where id=saved.job and status='running'`,
        [id, query.id, status, metrics, hits ? JSON.stringify(hits) : null, ms, error],
      )
    }
  } finally {
    await engine.close()
  }
  const metrics = aggregate(rows)
  if (!found || !metrics)
    throw new Problem(metrics ? 'Every successful search returned an empty list' : 'Every search failed')
  await q("update jobs set metrics=$1,status=$2 where id=$3 and status='running'", [
    metrics,
    metrics.error_rate ? 'completed_with_errors' : 'completed',
    id,
  ])
}
export async function work(jobId?: string, deadline = Infinity) {
  const job = (
    await q(
      `update jobs set status='running' where id=(select id from jobs where status='queued' and ($1::uuid is null or id=$1) order by created limit 1 for update skip locked) returning *`,
      [jobId ?? null],
    )
  )[0]
  if (!job) return false
  const { id, owner } = job
  log({ id, status: 'running' })
  try {
    const { cfg, model, needsKey, counts } = await preflight(owner, job.config)
    const key = secrets.get(id) || ''
    if (needsKey && !key) throw new Problem('Credentials expired. Submit a new job.')
    if (cfg.kind === 'embed') await prepare(id, cfg, model!, key, deadline)
    else {
      if (counts.missing) throw new Problem('Missing vectors')
      await evaluate(id, cfg, model, key, deadline)
    }
  } catch (e) {
    const message =
      e instanceof Problem ? e.message : 'Job failed. Check the model, dataset and provider settings.'
    await q("update jobs set status='failed',error=$1 where id=$2 and status='running'", [message, id])
    log({ id, error: message })
  } finally {
    secrets.delete(id)
  }
  return true
}
export async function startWorker() {
  const lock = await db.connect()
  if (!(await lock.query('select pg_try_advisory_lock(228140) ok')).rows[0].ok)
    throw Error('Another worker owns this database')
  lock.on('error', () => process.exit(1))
  await recover()
  async function poll() {
    try {
      while (await work()) {}
    } catch {
      log({ error: 'Worker unavailable' })
    } finally {
      setTimeout(poll, 400)
    }
  }
  void poll()
}

export async function recover() {
  return q(
    "update jobs set status='failed',error='Server restarted. Start a new job.' where status in ('running','queued') returning id",
  )
}
