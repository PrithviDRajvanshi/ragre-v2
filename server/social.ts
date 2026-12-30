import type { Express, Request } from 'express'
import { randomUUID } from 'node:crypto'
import { createAuthServer, handleAuthRequest } from '@neon/auth/server'
import { z } from 'zod'

const env = process.env
export function providers() {
  const enabled = env.PUBLIC_URL?.startsWith('https://')
  return {
    google: Boolean(enabled && env.NEON_AUTH_BASE_URL),
    github: Boolean(enabled && env.GITHUB_ID && env.GITHUB_SECRET),
  }
}

// Persist before sending Location, even when the redirect is followed immediately.
function persist(req: Request) {
  return new Promise<void>((resolve, reject) => req.session.save((e) => (e ? reject(e) : resolve())))
}

async function enter(req: Request, owner: string, username: string) {
  await new Promise<void>((resolve, reject) =>
    req.session.regenerate((e) => (e ? reject(e) : resolve())),
  )
  Object.assign(req.session, { owner, username })
  await persist(req)
}

export function social(app: Express) {
  const origin = env.PUBLIC_URL
  const failure = '/#login/retry'
  if (!origin) return
  app.use('/auth', (_, res, next) => {
    res.set('Cache-Control', 'no-store')
    res.set('Referrer-Policy', 'no-referrer')
    next()
  })
  if (providers().google) {
    const baseUrl = env.NEON_AUTH_BASE_URL!
    const callbackURL = origin + '/auth/google/callback'
    app.get('/auth/google', async (req, res) => {
      // Only forward the short-lived challenge on the matching browser session.
      // Neon cookies, OAuth tokens and account IDs never come from client JSON.
      const challenge: string[] = []
      const neon = createAuthServer({
        baseUrl,
        cookieSecret: env.SESSION_SECRET!,
        context: () => ({
          getCookies: () => '',
          getHeader: () => null,
          getOrigin: () => origin,
          getFramework: () => 'express',
          setCookie: (name, value) => {
            if (/^__Secure-neon-auth\.session_chall[ae]nge$/.test(name))
              challenge.push(name + '=' + value)
          },
        }),
      })
      try {
        const { data } = await neon.signIn.social({
          provider: 'google',
          callbackURL,
          disableRedirect: true,
        })
        if (!data?.url || !challenge.length) return res.redirect(failure)
        const url = new URL(data.url)
        if (![new URL(baseUrl).origin, 'https://accounts.google.com'].includes(url.origin))
          return res.redirect(failure)
        Object.assign(req.session, {
          google: { cookie: challenge.join('; '), expires: Date.now() + 600000 },
        })
        await persist(req)
        res.redirect(url.href)
      } catch {
        res.redirect(failure)
      }
    })
    app.get('/auth/google/callback', async (req, res) => {
      const s = req.session as any
      const challenge = s.google
      delete s.google
      const verifier = req.query.neon_auth_session_verifier
      if (!challenge || challenge.expires < Date.now() || typeof verifier !== 'string' || !verifier)
        return res.redirect(failure)
      try {
        const url = new URL(callbackURL)
        url.searchParams.set('neon_auth_session_verifier', verifier)
        const response = await handleAuthRequest(
          baseUrl,
          new Request(url, {
            headers: { cookie: challenge.cookie, origin },
          }),
          'get-session',
        )
        if (!response.ok) return res.redirect(failure)
        const { user, session } = z
          .object({
            user: z.object({ id: z.string().min(1), emailVerified: z.literal(true), name: z.string() }),
            session: z.object({ userId: z.string(), expiresAt: z.coerce.date() }),
          })
          .parse(await response.json())
        if (session.userId !== user.id || session.expiresAt.getTime() <= Date.now())
          return res.redirect(failure)
        await enter(req, 'neon:' + user.id, user.name.trim().slice(0, 64) || 'Google user')
        res.redirect('/')
      } catch {
        res.redirect(failure)
      }
    })
  }
  if (!providers().github) return
  const redirect_uri = origin + '/auth/callback'
  app.get('/auth/login', async (req, res) => {
    const state = randomUUID()
    Object.assign(req.session, { github: { state, expires: Date.now() + 600000 } })
    await persist(req)
    res.redirect(
      'https://github.com/login/oauth/authorize?' +
        new URLSearchParams({
          client_id: env.GITHUB_ID!,
          redirect_uri,
          state,
          scope: 'read:user',
        }),
    )
  })
  app.get('/auth/callback', async (req, res) => {
    const s = req.session as any
    const pending = s.github
    delete s.github
    if (
      !pending ||
      pending.expires < Date.now() ||
      pending.state !== req.query.state ||
      typeof req.query.code !== 'string'
    )
      return res.redirect(failure)
    try {
      const response = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
        body: new URLSearchParams({
          client_id: env.GITHUB_ID!,
          client_secret: env.GITHUB_SECRET!,
          code: req.query.code,
          redirect_uri,
        }),
      })
      const { access_token } = z.object({ access_token: z.string().min(1) }).parse(await response.json())
      const profile = await fetch('https://api.github.com/user', {
        headers: { Authorization: 'Bearer ' + access_token },
        signal: AbortSignal.timeout(12000),
      })
      const user = z
        .object({ id: z.number().int().positive(), login: z.string().min(1) })
        .parse(await profile.json())
      await enter(req, 'gh:' + user.id, user.login)
      res.redirect('/')
    } catch {
      res.redirect(failure)
    }
  })
}
