import { useState } from 'react'
import { ArrowRight, GitBranch, LockKeyhole, Play, Search } from 'lucide-react'
import { useApp, Notice, format, Label, Page } from './core'
import { bm25, words } from '../server/bm25'
import { score, rank } from '../server/metrics'

export function SignIn() {
  const { providers, mode, limits } = useApp()
  return (
    <section className="access pad stack">
      <span className="tile">
        <LockKeyhole size={24} />
      </span>
      <h1>Your private workspace</h1>
      <p>
        Import a dataset, connect a model or RAG bot, and compare retrieval results. Only the reports you
        choose to share are public.
      </p>
      <Notice
        error={
          location.hash.includes('/retry')
            ? 'Sign-in was cancelled or expired. Please try again.'
            : undefined
        }
      />
      {providers.google && (
        <a className="btn" href="/auth/google">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76A6.61 6.61 0 0 1 12 18.64a6.6 6.6 0 0 1-6.2-4.58H2.1v2.84A11 11 0 0 0 12 23Z"
            />
            <path fill="#FBBC05" d="M5.8 14.06a6.62 6.62 0 0 1 0-4.12V7.1H2.1a11 11 0 0 0 0 9.8Z" />
            <path
              fill="#EA4335"
              d="M12 5.36a6 6 0 0 1 4.22 1.65l3.15-3.15A10.58 10.58 0 0 0 12 1a11 11 0 0 0-9.9 6.1l3.7 2.84A6.6 6.6 0 0 1 12 5.36Z"
            />
          </svg>
          Continue with Google
        </a>
      )}
      {providers.github && (
        <a className="btn" href="/auth/login">
          <GitBranch size={19} />
          Continue with GitHub
        </a>
      )}
      <small>
        {limits.runs} jobs per day. Use the same provider each time to return to your workspace.
      </small>
      <div className="line rule">
        <a href="#try">Try without signing in</a>
        {mode === 'owner' && <a href="#owner">Owner access</a>}
      </div>
    </section>
  )
}

export function Allowance() {
  const { used, limits, mode, demo } = useApp()
  if (demo || mode === 'none') return null
  return (
    <div className="allowance">
      <b>
        {Math.max(0, limits.runs - used)} of {limits.runs} jobs left today
      </b>{' '}
      · Each run or embedding job uses one. Resets at midnight UTC.
    </div>
  )
}

const docs = [
  { id: '1', title: 'Account access', text: 'Reset your password from the sign-in screen.' },
  { id: '2', title: 'Returns', text: 'Return a purchase within 30 days for a refund.' },
  { id: '3', title: 'Delivery', text: 'Your dispatch email includes a tracking link.' },
  { id: '4', title: 'Damaged items', text: 'Send a photo for a refund.' },
].map((d) => ({ ...d, body: d.title + ' ' + d.text }))
const search = bm25(docs)

export function Trial() {
  const { demo, providers } = useApp()
  const [query, edit] = useState('refund damaged purchase')
  const [expected, choose] = useState('4')
  const [test, set] = useState<{ query: string; expected: string }>()
  const terms = new Set(words(test?.query || ''))
  const overlap = docs
    .map((d) => ({ id: d.id, score: [...new Set(words(d.body))].filter((w) => terms.has(w)).length }))
    .filter((h) => h.score > 0)
    .sort(rank)
  return (
    <Page
      title="Try a retrieval test"
      sub="Run two search methods on four Help Desk articles. This example stays in your browser."
    >
      <section className="pad">
        <form
          className="trial-form"
          onSubmit={(e) => {
            e.preventDefault()
            set({ query: query.trim(), expected })
          }}
        >
          <label>
            Search query
            <input
              required
              maxLength={250}
              value={query}
              onChange={(e) => {
                edit(e.target.value)
                set(undefined)
              }}
            />
          </label>
          <label>
            Which article should rank first?
            <select
              value={expected}
              onChange={(e) => {
                choose(e.target.value)
                set(undefined)
              }}
            >
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </label>
          <button className="btn primary" disabled={!query.trim()}>
            <Play size={16} />
            Run evaluation
          </button>
        </form>
      </section>
      {test ? (
        <div className="columns" aria-live="polite">
          {[
            { name: 'Word overlap', hits: overlap },
            { name: 'BM25', hits: search(test.query, 4) },
          ].map(({ name, hits }) => {
            const metrics = score(hits, { [test.expected]: 1 }, [1, 3])!
            const index = hits.findIndex((h) => h.id === test.expected)
            return (
              <section className="pad stack" key={name}>
                <div className="line">
                  <h2>{name}</h2>
                  <span className={'badge ' + (index === 0 ? '' : 'queued')}>
                    {index < 0 ? 'Missed' : 'Expected article at #' + (index + 1)}
                  </span>
                </div>
                <div className="values">
                  {['mrr', 'ndcg@3', 'recall@1'].map((k) => (
                    <div key={k}>
                      <Label k={k} />
                      <b>{format(metrics[k])}</b>
                    </div>
                  ))}
                </div>
                {hits.map((h, i) => {
                  const doc = docs.find((d) => d.id === h.id)!
                  return (
                    <div className="rule trial-hit" key={h.id}>
                      <b>
                        #{i + 1} · {doc.title}
                      </b>
                      {h.id === test.expected && <span className="good"> · Relevant</span>}
                      <p>{doc.text}</p>
                    </div>
                  )
                })}
                {!hits.length && <p>No matching words. Try “tracking link”.</p>}
              </section>
            )
          })}
        </div>
      ) : (
        <section className="pad stack">
          <h2>
            <Search size={18} />
            Help Desk articles
          </h2>
          {docs.map((d) => (
            <div key={d.id}>
              <b>{d.title}</b>
              <p>{d.text}</p>
            </div>
          ))}
        </section>
      )}
      <div className="line trial-end">
        <p>
          Word overlap counts matching terms. BM25 also weighs how rare they are and how long the article
          is.
        </p>
        <a
          className="link"
          href={demo && (providers.github || providers.google) ? '#login' : demo ? '#home' : '#datasets'}
        >
          {demo ? 'Open workspace' : 'Use my data'} <ArrowRight size={17} />
        </a>
      </div>
    </Page>
  )
}
