// Exercise the built function with two simulated OAuth providers and real Postgres.
import { randomBytes, randomUUID, randomInt } from 'node:crypto'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import pg from 'pg'
const url = process.env.TEST_DATABASE_URL
assert.ok(url && new URL(url).pathname.endsWith('_test'), 'Provide a dedicated *_test database')
const origin = 'https://app.example.test'
const auth = 'https://auth.example.test/auth'
Object.assign(process.env, {
  VERCEL: '1',
  AUTH_MODE: 'owner',
  SESSION_SECRET: randomBytes(32).toString('hex'),
  RAGRE_OWNER_KEY: randomBytes(32).toString('hex'),
  DATABASE_URL: url,
  DATABASE_URL_UNPOOLED: url,
  PUBLIC_URL: origin,
  NEON_AUTH_BASE_URL: auth,
  GITHUB_ID: 'test-id',
  GITHUB_SECRET: 'test-secret',
  MAX_RUNS: '1',
})
execFileSync(process.execPath, ['--import', 'tsx', 'server/bootstrap.ts'])
const alice = randomUUID(),
  bob = randomInt(1, 2 ** 40)
const challenge = '__Secure-neon-auth.session_challenge=test'
const network = globalThis.fetch
globalThis.fetch = async (input, options) => {
  const req = new Request(input, options)
  const target = new URL(req.url)
  if (target.pathname === '/auth/sign-in/social') {
    assert.equal((await req.json()).callbackURL, origin + '/auth/google/callback')
    return Response.json(
      { url: auth + '/sign-in/social/init', redirect: false },
      { headers: { 'set-cookie': challenge + '; Secure; HttpOnly; SameSite=Lax; Path=/' } },
    )
  }
  if (target.pathname === '/auth/get-session') {
    if (
      !req.headers.get('cookie')?.includes(challenge) ||
      target.searchParams.get('neon_auth_session_verifier') !== 'valid'
    )
      return new Response(null, { status: 401 })
    return Response.json({
      session: { userId: alice, expiresAt: new Date(Date.now() + 60000) },
      user: { id: alice, emailVerified: true, name: 'Alice' },
    })
  }
  if (req.url === 'https://github.com/login/oauth/access_token') {
    assert.equal((await req.formData()).get('code'), 'valid')
    return Response.json({ access_token: 'test-token' })
  }
  if (
    req.url === 'https://api.github.com/user' &&
    req.headers.get('authorization') === 'Bearer test-token'
  )
    return Response.json({ id: bob, login: 'Bob' })
  throw Error('Unexpected request ' + target.pathname)
}
const { default: app } = await import('../api/index.mjs')
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
function client() {
  let cookie = ''
  return async (path, body, method = body ? 'POST' : 'GET') => {
    const multipart = body instanceof FormData
    const r = await network(base + path, {
      method,
      redirect: 'manual',
      headers: {
        cookie,
        'x-forwarded-proto': 'https',
        'x-ragre': 'v2',
        origin,
        ...(!multipart && { 'content-type': 'application/json' }),
      },
      body: multipart ? body : JSON.stringify(body),
    })
    const next = r.headers.get('set-cookie')?.split(';')[0]
    if (next) cookie = next
    return r
  }
}
const a = client(),
  b = client(),
  guest = client()
const state = async (c) => (await c('/api/state')).json()
const location = async (c, path) => (await c(path)).headers.get('location')
try {
  assert.deepEqual((await state(guest)).providers, { google: true, github: true })
  const callback = '/auth/google/callback?neon_auth_session_verifier=valid'
  assert.equal(await location(guest, callback), '/#login/retry')
  assert.equal(await location(a, '/auth/google'), auth + '/sign-in/social/init')
  assert.equal(await location(a, callback), '/')
  assert.equal((await state(a)).owner, 'neon:' + alice)
  const login = new URL(await location(b, '/auth/login'))
  assert.equal(login.searchParams.get('redirect_uri'), origin + '/auth/callback')
  const github = '/auth/callback?code=valid&state=' + login.searchParams.get('state')
  assert.equal(await location(guest, github), '/#login/retry')
  assert.equal(await location(b, github), '/')
  assert.equal((await state(b)).owner, 'gh:' + bob)
  const data = new FormData()
  data.append('files', new Blob([await readFile('public/examples/help-desk.zip')]), 'help-desk.zip')
  data.append('name', 'Confidential dataset')
  const dataset = (await (await a('/api/datasets', data)).json()).id
  assert.ok(dataset)
  const model = (
    await (
      await a('/api/models', { provider: 'api', name: 'Private model', url: 'https://1.1.1.1/v1' })
    ).json()
  ).id
  assert.ok(model)
  const other = await state(b)
  assert.ok(!other.datasets.some((d) => d.id === dataset) && !other.models.some((m) => m.id === model))
  assert.equal(
    (await b('/api/check', { dataset: other.datasets[0].id, name: 'check', strategy: 'dense', model }))
      .status,
    404,
  )
  const config = { name: 'Confidential run', dataset, strategy: 'bm25' }
  assert.equal((await b('/api/jobs', { config })).status, 404)
  assert.equal((await b('/api/datasets/' + dataset, undefined, 'DELETE')).status, 404)
  const attempts = await Promise.all([a('/api/jobs', { config }), a('/api/jobs', { config })])
  assert.deepEqual(attempts.map((r) => r.status).sort(), [202, 429])
  const run = '/api/runs/' + (await attempts.find((r) => r.status === 202).json()).id
  for (let i = 0; i < 50; i++) {
    if ((await (await a(run)).json()).status === 'completed') break
    assert.ok(i < 49)
    await sleep(100)
  }
  assert.equal((await state(a)).used, 1)
  assert.equal((await state(b)).used, 0)
  assert.equal((await b(run)).status, 404)
  assert.equal((await guest(run)).status, 404)
  const title = 'Public score'
  assert.equal((await b(run + '/report', { title })).status, 404)
  const { token } = await (await a(run + '/report', { title })).json()
  const link = '/api/reports/' + token
  const report = await (await guest(link)).json()
  assert.deepEqual(Object.keys(report).sort(), [
    'depth',
    'done',
    'metrics',
    'published',
    'status',
    'strategy',
    'title',
    'total',
  ])
  assert.equal(report.title, title)
  assert.ok(report.metrics.mrr >= 0)
  assert.equal((await b(run + '/report', undefined, 'DELETE')).status, 404)
  assert.equal((await a(run + '/report', undefined, 'DELETE')).status, 200)
  assert.equal((await guest(link)).status, 404)
  await a('/api/logout', {})
  assert.equal((await state(a)).owner, 'anonymous')
  assert.equal(await location(a, '/auth/google'), auth + '/sign-in/social/init')
  assert.equal(await location(a, callback), '/')
  assert.equal((await state(a)).used, 1)
  assert.equal((await a(run)).status, 200)
  await a('/api/logout', {})
  await b('/api/logout', {})
  console.log(
    'Two OAuth identities, workspace isolation, concurrent quota, return login and report revocation passed',
  )
} finally {
  globalThis.fetch = network
  server.close()
  const pool = new pg.Pool({ connectionString: url })
  for (const table of ['datasets', 'models', 'usage'])
    await pool.query('delete from ' + table + ' where owner=any($1)', [['neon:' + alice, 'gh:' + bob]])
  await pool.end()
}
