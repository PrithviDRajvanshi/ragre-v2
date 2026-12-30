import 'dotenv/config'
import pg from 'pg'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
export const mode = z.enum(['none', 'github', 'demo', 'owner']).parse(process.env.AUTH_MODE || 'none')
export const local = mode === 'none'
// A chunked full-text search uses a session-scoped temporary table.
const hostedFunction = process.env.VERCEL === '1'
const url = hostedFunction
  ? process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL
  : process.env.DATABASE_URL
if (hostedFunction && (local || !url || new URL(url).hostname.includes('-pooler.')))
  throw Error('Vercel requires a hosted AUTH_MODE and a direct database URL')
export const db = new pg.Pool({
  ...(hostedFunction && { max: 6, idleTimeoutMillis: 5000, allowExitOnIdle: true }),
  connectionString: url || 'postgres://ragre:ragre@127.0.0.1:55432/ragre',
})
export const q = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>) {
  const c = await db.connect()
  try {
    await c.query('BEGIN')
    let r = await fn(c)
    await c.query('COMMIT')
    return r
  } catch (e) {
    await c.query('ROLLBACK')
    throw e
  } finally {
    c.release()
  }
}
export async function migrate() {
  await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'))
}
export class Problem extends Error {
  constructor(
    msg: string,
    public status = 400,
  ) {
    super(msg)
  }
}
export function required<T>(x: T): NonNullable<T> {
  if (x == null) throw new Problem('Record not found', 404)
  return x
}
export const limits = {
  uploadBytes: hostedFunction ? 4400000 : undefined,
  docs: local ? 20000 : Math.min(20000, +(process.env.MAX_DOCS || 10000)),
  queries: local ? Infinity : +(process.env.MAX_QUERIES || 1000),
  datasets: local ? Infinity : +(process.env.MAX_DATASETS || 5),
  runs: local ? Infinity : +(process.env.MAX_RUNS || 20),
}
export const log = (data: object) => console.log(JSON.stringify({ time: new Date(), ...data }))
