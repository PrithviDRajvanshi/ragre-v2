import { createHash } from 'node:crypto'
import { unzipSync } from 'fflate'
import { Problem, tx, limits } from './db.ts'
export const names = ['corpus.jsonl', 'queries.jsonl', 'test.tsv']
export function unpack(zip: Uint8Array) {
  const files = new Map<string, Uint8Array>()
  let size = 0
  try {
    const selected = unzipSync(zip, {
      filter(f) {
        const name = f.name.split('/').pop()!
        if (!names.includes(name) || f.name.includes('__MACOSX/')) return false
        if (files.has(name) || !f.originalSize || (size += f.originalSize) > 64 * 1024 * 1024)
          throw new Problem('Duplicate or empty file, or ZIP exceeds 64 MiB unpacked')
        files.set(name, new Uint8Array())
        return true
      },
    })
    for (const [path, v] of Object.entries(selected)) files.set(path.split('/').pop()!, v)
  } catch (e) {
    if (e instanceof Problem) throw e
    throw new Problem('Cannot read ZIP. Check the archive format.')
  }
  return files
}
export function parse(files: Map<string, Uint8Array>) {
  const hash = createHash('sha256'),
    errors: string[] = []
  const docs = new Map<string, { id: string; title: string; body: string }>(),
    queries = new Map<string, { id: string; body: string; labels: Record<string, number> }>()
  const valid = (s: unknown): s is string =>
    typeof s === 'string' && !!s.trim() && !s.includes('\0') && Buffer.from(s).toString() === s
  const idOk = (s: unknown): s is string => valid(s) && s.length <= 256 && s === s.trim()
  for (const name of names) {
    const bytes = files.get(name)
    if (!bytes) {
      errors.push('Missing ' + name)
      continue
    }
    hash.update(name + ':' + bytes.length + ':').update(bytes)
    let lines: string[]
    try {
      lines = new TextDecoder('utf8', { fatal: true }).decode(bytes).split(/\r?\n/)
    } catch {
      errors.push(name + ' must be UTF-8')
      continue
    }
    if (lines.at(-1) === '') lines.pop()
    const seen = new Map<string, number>()
    lines.forEach((line, i) => {
      const error = (s: string) => errors.push(name + ' line ' + (i + 1) + ' — ' + s)
      function duplicate(k: string) {
        if (seen.has(k)) error('duplicate ID or label, first seen on line ' + seen.get(k))
        else seen.set(k, i + 1)
      }
      if (name === 'test.tsv') {
        if (!i) {
          if (line !== 'query-id\tcorpus-id\tscore')
            error('expected tab-separated query-id, corpus-id, score')
          return
        }
        const [a, b, v, ...rest] = line.split('\t')
        const query = queries.get(a)
        if (!query) error('unknown query ' + a)
        if (!docs.has(b)) error('unknown document ' + b)
        duplicate(JSON.stringify([a, b]))
        if (rest.length || !v?.trim() || !Number.isFinite(+v) || +v < 0 || +v > 100)
          error('expected three columns and a score from 0 to 100')
        else if (query && docs.has(b) && +v > 0) query.labels[b] = +v
        return
      }
      let row
      try {
        row = JSON.parse(line)
      } catch {
        error('invalid JSON')
        return
      }
      const { _id: id, title = '', text } = row || {}
      if (!idOk(id)) error('expected a nonempty string _id up to 256 characters')
      else duplicate(id)
      if (!valid(text)) error('empty or invalid text')
      if (!idOk(id) || !valid(text)) return
      if (name === 'corpus.jsonl') {
        if (typeof title !== 'string' || title.includes('\0')) {
          error('title must be a string')
          return
        }
        docs.set(id, { id, title, body: title.trim() ? title + '\n\n' + text : text })
      } else queries.set(id, { id, body: text, labels: Object.create(null) })
    })
  }
  if (!docs.size || !queries.size) errors.push('Corpus and queries must contain records')
  const skipped = [...queries.values()].filter((x) => !Object.keys(x.labels).length).map((x) => x.id)
  if (skipped.length === queries.size) errors.push('At least one positive relevance label is required')
  if (docs.size > limits.docs || queries.size - skipped.length > limits.queries)
    errors.push('Limit exceeded for documents or labelled queries')
  if (errors.length) throw new Problem(errors.join('\n'))
  const tokens = Math.ceil([...docs.values()].reduce((s, d) => s + d.body.length, 0) / 4)
  return {
    docs: [...docs.values()],
    queries: [...queries.values()],
    summary: {
      docs: docs.size,
      queries: queries.size,
      labelled: queries.size - skipped.length,
      skipped,
      tokens,
      hash: hash.digest('hex'),
    },
  }
}
export async function save(
  owner: string,
  name: string,
  data: ReturnType<typeof parse>,
  license = "Private upload · Check your source's terms",
) {
  const { docs, queries, summary: s } = data
  return tx(async (c) => {
    await c.query('select pg_advisory_xact_lock(hashtext($1))', [owner])
    const existing = (
      await c.query('select id from datasets where owner=$1 and hash=$2', [owner, s.hash])
    ).rows[0]
    if (existing) return existing.id as string
    if (
      owner !== 'public' &&
      (await c.query('select count(*)::int n from datasets where owner=$1', [owner])).rows[0].n >=
        limits.datasets
    )
      throw new Problem('Dataset quota reached')
    const id = (
      await c.query(
        'insert into datasets(owner,name,hash,license,docs,queries,labelled,tokens) values($1,$2,$3,$4,$5,$6,$7,$8) returning id',
        [owner, name, s.hash, license, s.docs, s.queries, s.labelled, s.tokens],
      )
    ).rows[0].id as string
    await c.query(
      'insert into docs(dataset,id,title,body) select $1,* from jsonb_to_recordset($2) as d(id text,title text,body text)',
      [id, JSON.stringify(docs)],
    )
    await c.query(
      'insert into queries select $1,* from jsonb_to_recordset($2) as t(id text,body text,labels jsonb)',
      [id, JSON.stringify(queries)],
    )
    return id
  })
}
