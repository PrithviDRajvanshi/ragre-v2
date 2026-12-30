import { useState } from 'react'
import { ArrowRight, Copy, Link2, Share2, ShieldCheck } from 'lucide-react'
import { api, format, Label, msg, Notice, Page, strategies, useLoad } from './core'

type Link = { token: string; title: string }
export function ShareReport({ run }: { run: { id: string; report?: Link } }) {
  const [link, set] = useState(run.report)
  const [title, rename] = useState('Retrieval benchmark')
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [copied, copy] = useState(false)
  const url = location.origin + '/#report/' + link?.token
  async function publish() {
    wait(true)
    warn('')
    try {
      if (link) {
        await api('runs/' + run.id + '/report', undefined, 'DELETE')
        set(undefined)
        copy(false)
      } else set(await api('runs/' + run.id + '/report', { title }))
    } catch (e) {
      warn(msg(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="pad">
      <details>
        <summary>
          <Share2 size={17} /> {link ? 'Manage public report' : 'Share report'}
        </summary>
        <div className="form share-settings">
          <p>
            Anyone with the link can see the report title, strategy, retrieval depth, query count and
            aggregate scores. Your dataset, queries, model credentials and endpoint stay private.
          </p>
          {link ? (
            <>
              <label>
                Public link
                <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
              </label>
              <div className="actions">
                <button
                  className="btn primary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(url)
                      copy(true)
                    } catch {
                      warn('Select the public link and copy it manually.')
                    }
                  }}
                >
                  <Copy size={16} />
                  {copied ? 'Copied' : 'Copy link'}
                </button>
                <a className="btn" href={url} target="_blank" rel="noreferrer">
                  View report
                </a>
                <button className="btn danger" disabled={busy} onClick={publish}>
                  Revoke link
                </button>
              </div>
            </>
          ) : (
            <>
              <label>
                Public report title
                <input value={title} maxLength={90} onChange={(e) => rename(e.target.value)} />
              </label>
              <button disabled={busy || !title.trim()} className="btn primary" onClick={publish}>
                <Link2 size={17} />
                Create public link
              </button>
            </>
          )}
          <Notice error={error} />
        </div>
      </details>
    </section>
  )
}
export function Report({ token }: { token: string }) {
  const { data: r, error } = useLoad('reports/' + encodeURIComponent(token))
  if (!r)
    return (
      <Notice error={error ? 'This report link is invalid or has been revoked.' : ''}>
        Loading report…
      </Notice>
    )
  const scores = Object.keys(r.metrics).filter((k) => k.includes('@'))
  return (
    <Page
      title={r.title}
      sub={'Public benchmark · ' + new Date(r.published).toLocaleDateString()}
      actions={
        <a className="btn primary" href="#try">
          Try RAGRE <ArrowRight size={17} />
        </a>
      }
    >
      <section className="metrics">
        <div>
          Strategy<strong>{strategies[r.strategy]}</strong>
        </div>
        <div>
          Top K<strong>{r.depth}</strong>
        </div>
        <div>
          Queries<strong>{r.total}</strong>
        </div>
        {['mrr', 'p95_ms', 'error_rate'].map((k) => (
          <div key={k}>
            <Label k={k} />
            <strong>{format(r.metrics[k], k)}</strong>
          </div>
        ))}
      </section>
      <section>
        <div className="line pad">
          <h2>Retrieval quality</h2>
          <span className="badge">
            <ShieldCheck size={16} />
            Aggregate results
          </span>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Rank cutoff</th>
                <th>nDCG</th>
                <th>Recall</th>
                <th>Precision</th>
              </tr>
            </thead>
            <tbody>
              {scores
                .filter((k) => k.startsWith('ndcg@'))
                .map((k) => Number(k.split('@')[1]))
                .sort((a, b) => a - b)
                .map((k) => (
                  <tr key={k}>
                    <td>Top {k}</td>
                    {['ndcg', 'recall', 'precision'].map((m) => (
                      <td key={m}>{format(r.metrics[m + '@' + k])}</td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <p className="pad">
          Scores are averaged over successful searches. The error rate includes failed searches.
        </p>
      </section>
    </Page>
  )
}
