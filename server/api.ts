import express, { type RequestHandler } from 'express'
import helmet from 'helmet'
import session from 'express-session'
import connectPg from 'connect-pg-simple'
import { randomUUID } from 'node:crypto'
import multer from 'multer'
import { z } from 'zod'
import { mode, local, limits, Problem, db, required, q, log } from './db.ts'
import { parse, save, unpack } from './data.ts'
import { enqueue, cancel, forget, visible, preflight } from './jobs.ts'
import { rulesSchema } from './metrics.ts'
import { endpoint } from './retrieval.ts'
const env = process.env
const login = mode === 'github'
const hideBuiltin = (owner: string) => !local && owner === 'public' && env.SHOW_PUBLIC_TEXT !== 'true'
const id = (v: unknown) => z.uuid().parse(v)
const name = z.string().trim().min(1).max(90)
const upload = multer({ limits: { fileSize: 32 * 1024 * 1024, files: 3, fields: 3 } }).array('files', 3)
function auth(app: express.Express) {
  if (
    !env.PUBLIC_URL?.startsWith('https://') ||
    !env.GITHUB_ID ||
    !env.GITHUB_SECRET ||
    !env.SESSION_SECRET ||
    env.SESSION_SECRET.length < 32
  )
    throw Error('Configure PUBLIC_URL, GitHub credentials and SESSION_SECRET')
  const redirect_uri = env.PUBLIC_URL + '/auth/callback'
  app.set('trust proxy', 1)
  app.use(
    session({
      secret: env.SESSION_SECRET,
      store: new (connectPg(session))({ pool: db, createTableIfMissing: true }),
      saveUninitialized: false,
      resave: false,
      cookie: { secure: true, httpOnly: true, sameSite: 'lax', maxAge: 86400000 },
    }),
  )
  app.get('/auth/login', (req, res) => {
    const state = randomUUID()
    ;(req.session as any).state = state
    res.redirect(
      'https://github.com/login/oauth/authorize?' +
        new URLSearchParams({ client_id: env.GITHUB_ID!, redirect_uri, state, scope: 'read:user' }),
    )
  })
  app.get('/auth/callback', async (req, res) => {
    const s = req.session as any
    if (!s.state || s.state !== req.query.state || typeof req.query.code !== 'string')
      throw new Problem('Invalid OAuth state')
    delete s.state
    const r: any = await (
      await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams({
          client_id: env.GITHUB_ID!,
          client_secret: env.GITHUB_SECRET!,
          code: req.query.code,
          redirect_uri,
        }),
      })
    ).json()
    if (!r.access_token) throw new Problem('Sign-in failed')
    const user: any = await (
      await fetch('https://api.github.com/user', {
        headers: { Authorization: 'Bearer ' + r.access_token },
      })
    ).json()
    if (!user.id) throw new Problem('GitHub profile unavailable')
    await new Promise<void>((resolve, reject) =>
      req.session.regenerate((e) => (e ? reject(e) : resolve())),
    )
    Object.assign(req.session, { owner: 'gh:' + user.id, username: user.login })
    res.redirect('/')
  })
}
export async function detail(owner: string, run: string) {
  const j = required(
    (
      await q(
        'select j.*,d.hash,d.owner as source_owner,d.name as dataset_name,m.name as model_name from (select * from jobs where ' +
          visible +
          " and id=$2 and kind='run') j join datasets d on d.id=j.dataset left join models m on m.id=j.model",
        [owner, id(run)],
      )
    )[0],
  )
  const cases = await q(
    'select query,body,status,metrics,ms,error from cases c join queries t on t.dataset=$1 and t.id=c.query where job=$2 order by length(query),query',
    [j.dataset, j.id],
  )
  if (hideBuiltin(j.source_owner))
    for (const row of cases) row.body = 'Claim ' + row.query + ' (source text withheld)'
  return { ...j, cases }
}
export function appFor(identity?: RequestHandler) {
  const app = express()
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'upgrade-insecure-requests': null,
          'frame-ancestors': ["'self'", 'https://chatgpt.com', 'https://*.chatgpt.com'],
        },
      },
      xFrameOptions: false,
    }),
  )
  app.use((req, res, next) => {
    const requestId = randomUUID()
    res.set('X-Request-ID', requestId)
    res.on('finish', () =>
      log({ requestId, method: req.method, route: req.route?.path, status: res.statusCode }),
    )
    next()
  })
  app.get('/health', async (_, res) => {
    const bytes = +(await q('select pg_database_size(current_database()) bytes'))[0].bytes
    res.json({
      status: 'ok',
      bytes,
      storageWarning: bytes >= 0.7 * +(env.DB_LIMIT_MB || 10240) * 1048576,
    })
  })
  if (login) auth(app)
  if (identity) app.use(identity)
  app.use(
    '/api',
    (req, res, next) => {
      if (local && req.get('sec-fetch-site') === 'cross-site')
        throw new Problem('Request origin rejected', 403)
      const s = req.session as any
      res.set('Cache-Control', 'no-store')
      res.locals.owner ??= local ? 'local' : s?.owner || 'anonymous'
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        if (res.locals.owner === 'anonymous')
          throw new Problem('Sign in to change data or start a job', 401)
        if (req.headers['x-ragre'] !== 'v2' || (login && req.headers.origin !== env.PUBLIC_URL))
          throw new Problem('Request origin rejected', 403)
      }
      next()
    },
    express.json({ limit: '64kb' }),
  )
  if (login) app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({})))
  app.get('/api/state', async (req, res) => {
    const { owner } = res.locals
    const [datasets, runs, models, embeddings, gates, quota] = await Promise.all([
      q('select * from datasets where ' + visible + ' order by created desc', [owner]),
      q('select * from jobs where ' + visible + " and kind='run' order by created desc", [owner]),
      q('select * from models where owner=$1 order by name', [owner]),
      q(
        `select distinct on (dataset, model,config->'chunk') id,dataset,model,status,done,total,error,config->'chunk' chunk from jobs where owner=$1 and kind='embed' order by dataset,model,config->'chunk',created desc`,
        [owner],
      ),
      q('select dataset,rules from gates where owner=$1', [owner]),
      q('select count from usage where owner=$1 and day=current_date', [owner]),
    ])
    res.json({
      owner,
      username: (req.session as any)?.username,
      mode,
      datasets,
      runs,
      models,
      embeddings,
      gates,
      limits,
      used: quota[0]?.count || 0,
    })
  })
  app.post('/api/datasets', upload, async (req, res) => {
    const files = req.files as Express.Multer.File[]
    if (!files?.length) throw new Problem('Choose a ZIP or three BEIR files')
    if (files.length > 1 && new Set(files.map((f) => f.originalname)).size !== files.length)
      throw new Problem('Duplicate filename')
    const raw =
      files.length === 1 && files[0].originalname.toLowerCase().endsWith('.zip')
        ? unpack(files[0].buffer)
        : new Map(files.map((f) => [f.originalname, f.buffer]))
    const data = parse(raw)
    const dataset =
      req.body.validate === 'true' ? null : await save(res.locals.owner, name.parse(req.body.name), data)
    res.json({ ...data.summary, id: dataset })
  })
  app.post('/api/models', async (req, res) => {
    const input = z
      .object({ provider: z.enum(['local', 'api']), name, url: z.string().max(2048).default('') })
      .parse(req.body)
    if (input.provider === 'local') {
      if (!local || !/^([\w-]+\u002f)?[\w-][\w.-]*$/.test(input.name))
        throw new Problem('Provide a valid local Hugging Face ID in self-hosted mode')
      input.url = ''
    } else await endpoint(input.url)
    res.json(
      (
        await q(
          'insert into models(owner,name,provider,url) values($1,$2,$3,$4) on conflict(owner,name,provider,url) do update set name=excluded.name returning *',
          [res.locals.owner, input.name, input.provider, input.url],
        )
      )[0],
    )
  })
  app.post('/api/check', async (req, res) => res.json(await preflight(res.locals.owner, req.body)))
  app.post('/api/jobs', async (req, res) => {
    const { key, confirm, config } = z
      .object({
        key: z.string().max(4096).optional(),
        confirm: z.boolean().optional(),
        config: z.unknown(),
      })
      .parse(req.body)
    res.status(202).json({ id: await enqueue(res.locals.owner, config, key, confirm) })
  })
  app.post('/api/jobs/:id/cancel', async (req, res) => {
    await cancel(res.locals.owner, id(req.params.id))
    res.json({})
  })
  app.get('/api/curve/:id', async (req, res) => {
    const run = id(req.params.id)
    const j = required(
      (
        await q(
          'select dataset,config from jobs where ' + visible + ' and id=$2 and metrics is not null',
          [res.locals.owner, run],
        )
      )[0],
    )
    const cases = await q(
      "select hits,labels from cases c join queries t on t.dataset=$1 and t.id=c.query where job=$2 and c.status='completed'",
      [j.dataset, run],
    )
    const values = Array.from(
      { length: Math.min(j.config.topK, 10) },
      (_, i) =>
        cases.reduce(
          (s, r) =>
            s +
            r.hits.slice(0, i + 1).filter((h: any) => Object.hasOwn(r.labels, h.id)).length /
              Object.keys(r.labels).length,
          0,
        ) / cases.length,
    )
    res.json(values)
  })
  app.get('/api/runs/:id', async (req, res) => res.json(await detail(res.locals.owner, req.params.id)))
  app.get('/api/runs/:id/claim', async (req, res) => {
    const job = id(req.params.id)
    const { dataset } = required(
      (await q('select dataset from jobs where ' + visible + ' and id=$2', [res.locals.owner, job]))[0],
    )
    const row = required(
      (
        await q(
          'select c.*,t.body,t.labels from cases c join queries t on t.id=c.query and t.dataset=$1 where job=$2 and query=$3',
          [dataset, job, z.string().parse(req.query.q)],
        )
      )[0],
    )
    const docs = await q(
      "select id,coalesce(nullif(title,''),left(body,160)) title from docs where dataset=$1 and id=any($2)",
      [dataset, [...Object.keys(row.labels), ...(row.hits || []).map((h: any) => h.id)]],
    )
    const source = (await q('select owner from datasets where id=$1', [dataset]))[0]
    if (hideBuiltin(source.owner)) {
      row.body = 'Source text withheld pending licence review'
      return res.json({ ...row, titles: Object.fromEntries(docs.map((d) => [d.id, d.id])) })
    }
    res.json({ ...row, titles: Object.fromEntries(docs.map((d) => [d.id, d.title])) })
  })
  app.post('/api/gates/:dataset', async (req, res) => {
    const d = id(req.params.dataset),
      o = res.locals.owner
    required((await q('select id from datasets where ' + visible + ' and id=$2', [o, d]))[0])
    const rules = rulesSchema.parse(req.body)
    await q(
      'insert into gates values($1,$2,$3) on conflict(owner,dataset) do update set rules=excluded.rules',
      [o, d, rules],
    )
    res.json(rules)
  })
  app.delete('/api/datasets/:id', async (req, res) => {
    const rows = await q(
      'with removed as (delete from datasets where owner=$1 and id=$2 returning id) select jobs.id from removed left join jobs on jobs.dataset=removed.id',
      [res.locals.owner, id(req.params.id)],
    )
    required(rows[0])
    rows.forEach((r) => forget(r.id))
    res.json({})
  })
  app.delete('/api/runs/:id', async (req, res) => {
    required(
      (
        await q("delete from jobs where owner=$1 and id=$2 and kind='run' returning id", [
          res.locals.owner,
          id(req.params.id),
        ])
      )[0],
    )
    forget(req.params.id)
    res.json({})
  })
  app.use('/api', (_, res) => res.status(404).json({ error: 'Route not found' }))
  app.use(express.static('dist'))
  const handler: express.ErrorRequestHandler = (e, _, res, next) => {
    if (res.headersSent) return next(e)
    if (e instanceof z.ZodError)
      return res
        .status(400)
        .json({ error: e.issues.map((x) => x.path.join('.') + ' ' + x.message).join('\n') })
    if (e instanceof Problem || e instanceof multer.MulterError)
      return res.status(e instanceof Problem ? e.status : 400).json({ error: e.message })
    res.status(500).json({ error: 'Request failed. Check your input and server configuration.' })
  }
  app.use(handler)
  return app
}
