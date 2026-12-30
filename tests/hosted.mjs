// Smoke-test the actual built function, including session cookies and dispatch.
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import express from 'express'
const url = process.env.TEST_DATABASE_URL
assert.ok(url && new URL(url).pathname.endsWith('_test'), 'Provide a dedicated *_test database')
const key = randomBytes(32).toString('hex')
Object.assign(process.env, {
  VERCEL: '1',
  AUTH_MODE: 'owner',
  SESSION_SECRET: randomBytes(32).toString('hex'),
  RAGRE_OWNER_KEY: key,
  DATABASE_URL: url,
  DATABASE_URL_UNPOOLED: url,
})
for (let i = 0; i < 2; ++i) execFileSync(process.execPath, ['--import', 'tsx', 'server/bootstrap.ts'])
const { default: app } = await import('../api/index.mjs')
const host = express()
host.use(express.static('dist'))
host.use(app)
const server = host.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
function request(path, body, cookie = '', method = body ? 'POST' : 'GET') {
  return fetch(base + '/api/' + path, {
    method,
    headers: {
      'x-forwarded-proto': 'https',
      cookie,
      'x-ragre': 'v2',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}
try {
  assert.equal((await fetch(base + '/health')).status, 200)
  const demo = await (await request('state')).json()
  assert.equal(demo.owner, 'anonymous')
  const dataset = demo.datasets.find((d) => d.name === 'Help Desk').id
  assert.equal(demo.runs.filter((r) => r.dataset === dataset && r.status === 'completed').length, 2)
  assert.equal((await request('jobs', {})).status, 401)
  assert.equal((await request('login', { key: 'f'.repeat(64) })).status, 401)
  const login = await request('login', { key })
  assert.equal(login.status, 200)
  const session = login.headers.get('set-cookie')
  assert.match(session, /HttpOnly.*Secure.*SameSite=Lax/)
  const cookie = session.split(';')[0]
  const state = await (await request('state', undefined, cookie)).json()
  assert.equal(state.owner, 'workspace-owner')
  const result = await request(
    'jobs',
    { config: { name: 'Owner smoke test', dataset, strategy: 'bm25' } },
    cookie,
  )
  assert.equal(result.status, 202)
  const { id } = await result.json()
  for (let i = 0; i < 50; i++) {
    const run = await (await request('runs/' + id, undefined, cookie)).json()
    if (run.status === 'completed') break
    assert.ok(i < 49)
    await sleep(200)
  }
  assert.equal((await request('runs/' + id)).status, 404)
  assert.equal((await request('runs/' + id, undefined, cookie, 'DELETE')).status, 200)
  assert.equal((await request('logout', {}, cookie)).status, 200)
  assert.equal((await (await request('state', undefined, cookie)).json()).owner, 'anonymous')
  console.log('Hosted bootstrap, access controls and background evaluation passed')
} finally {
  server.close()
}
