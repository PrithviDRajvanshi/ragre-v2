import { execFileSync } from 'node:child_process'
import { catalog } from './catalog.ts'
import { db, local, q } from './db.ts'
import { enqueue, work } from './jobs.ts'
const demo = process.argv.includes('--demo')
if (!demo) {
  if (!local) throw Error('Run npm run seed instead for hosted deployments')
  if (!process.env.DATABASE_URL) {
    console.log('Starting PostgreSQL')
    execFileSync('docker', ['compose', 'up', '-d', '--wait'], { stdio: 'inherit' })
  }
}
await catalog()
const lease = await db.connect()
if (!(await lease.query('select pg_try_advisory_lock(228140) ok')).rows[0].ok)
  throw Error('Stop the worker before setup')
await q(
  "update jobs set status='failed',error='Interrupted during setup' where status in ('queued','running')",
)
async function run(
  owner: string,
  dataset: string,
  strategy: string,
  name: string,
  model?: string,
  kind = 'run',
) {
  if (
    (
      await q(
        "select id from jobs where owner=$1 and dataset=$2 and name=$3 and kind=$4 and status='completed'",
        [owner, dataset, name, kind],
      )
    ).length
  )
    return
  console.log(name)
  const id = await enqueue(owner, { dataset, strategy, name, model, kind })
  await work()
  const result = (await q('select status,error,metrics from jobs where id=$1', [id]))[0]
  console.log(result)
  if (result.status !== 'completed') throw Error(result.error || 'Incomplete run')
}
for (const d of await q("select * from datasets where owner='public' order by name")) {
  await run('public', d.id, 'keyword', d.name + ' full-text')
  await run('public', d.id, 'bm25', d.name + ' BM25')
}
if (!demo) {
  const model = (
    await q(
      "insert into models(owner,name,provider) values('local','Xenova/all-MiniLM-L6-v2','local') on conflict(owner,name,provider,url) do update set name=excluded.name returning id",
    )
  )[0].id
  const d = (
    await q("select * from datasets where name='SciFact' and owner='public' order by created desc")
  )[0]
  if (
    (
      await q("select count(*)::int n from vectors where dataset=$1 and model=$2 and preset='whole'", [
        d.id,
        model,
      ])
    )[0].n < d.docs
  )
    await run('local', d.id, 'dense', 'Prepare MiniLM L6', model, 'embed')
  await run('local', d.id, 'dense', 'MiniLM L6', model)
  await run('local', d.id, 'hybrid', 'MiniLM L6 + full-text', model)
}
lease.release()
await db.end()
console.log('Ready. Run npm start.')
