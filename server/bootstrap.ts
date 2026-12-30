import { readFile } from 'node:fs/promises'
import { db, migrate, q, local } from './db.ts'
import { parse, save, unpack } from './data.ts'
import { enqueue, work } from './jobs.ts'

// Only the distributable fixture goes into a new hosted database. Do not run
// local setup here: it recovers interrupted jobs and downloads external corpora.
if (
  local ||
  !(process.env.DATABASE_URL || (process.env.VERCEL === '1' && process.env.DATABASE_URL_UNPOOLED))
)
  throw Error('Configure a dedicated hosted database and hosted authentication before setup')
const lock = await db.connect()
try {
  await lock.query('select pg_advisory_lock(228141)')
  await migrate()
  const data = parse(unpack(await readFile('public/examples/help-desk.zip')))
  const dataset = await save('public', 'Help Desk', data, 'RAGRE practice dataset · MIT')
  for (const [strategy, name] of [
    ['keyword', 'Desk full-text'],
    ['bm25', 'Desk BM25'],
  ]) {
    const existing = await q(
      "select id from jobs where owner='public' and dataset=$1 and name=$2 and status='completed'",
      [dataset, name],
    )
    if (existing.length) continue
    const id = await enqueue('public', { dataset, strategy, name })
    await work(id)
    if (!(await q("select id from jobs where id=$1 and status='completed'", [id])).length)
      throw Error('Could not complete example evaluation')
  }
} finally {
  lock.release(true)
  await db.end()
}
