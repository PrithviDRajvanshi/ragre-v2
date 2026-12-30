import { parseArgs } from 'node:util'
import { readFile } from 'node:fs/promises'
import { gate, compare } from './metrics.ts'
import { detail } from './api.ts'
import { db, local } from './db.ts'
try {
  const { values, positionals } = parseArgs({
    options: {
      baseline: { type: 'string' },
      candidate: { type: 'string' },
      rules: { type: 'string' },
      json: { type: 'boolean' },
    },
    allowPositionals: true,
  })
  const { baseline, candidate, rules, json } = values
  if (positionals.length !== 1 || positionals[0] !== 'gate' || !baseline || !candidate || !rules)
    throw Error('ragre gate --baseline ID --candidate ID --rules rules.json [--json]')
  const owner = local ? 'local' : 'anonymous'
  const [a, b] = await Promise.all([detail(owner, baseline), detail(owner, candidate)])
  compare(a, b)
  const result = gate(a.metrics, b.metrics, JSON.parse(await readFile(rules, 'utf8')))
  if (json) console.log(JSON.stringify(result))
  else console.table(result.checks)
  process.exitCode = result.passed ? 0 : 1
} catch (e) {
  const error = e instanceof Error ? e.message : 'Invalid input'
  if (process.argv.includes('--json')) console.log(JSON.stringify({ error }))
  else console.error(error)
  process.exitCode = 2
} finally {
  await db.end()
}
