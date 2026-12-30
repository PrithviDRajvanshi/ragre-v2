import React, { useState, useEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight, Check, GitCompareArrows, Trash2, X } from 'lucide-react'
import {
  active,
  api,
  Badge,
  count,
  format,
  go,
  Label,
  msg,
  Notice,
  Page,
  Select,
  strategies,
  useApp,
  useLoad,
} from './core'
import { ShareReport } from './Reports'
import { compare, defaults, gate } from '../server/metrics'
function Drawer({ id, query }: any) {
  const { data: r, error } = useLoad('runs/' + id + '/claim?q=' + query)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const back = () => go('run/' + id)
  return (
    <dialog
      ref={ref}
      onCancel={back}
      onClick={(e) => {
        if (e.target === ref.current) back()
      }}
    >
      <div className="stack pad">
        <div className="line">
          <h2>Claim {decodeURIComponent(query)}</h2>
          <button aria-label="Close" onClick={back}>
            <X />
          </button>
        </div>
        <Notice error={error || r?.error} />
        {r && (
          <>
            <h3>{r.body}</h3>
            {r.metrics?.rerank_ms != null && (
              <p>Reranking took {format(r.metrics.rerank_ms, 'rerank_ms')}</p>
            )}
            <h2>Answer key</h2>
            {Object.entries(r.labels).map(([k, v]) => (
              <div key={k}>
                {r.titles[k]}
                <small>
                  {k} · Relevance {String(v)} ·{' '}
                  {r.hits?.some((h: any) => h.id === k) ? 'Retrieved' : 'Missed'}
                </small>
              </div>
            ))}
            <h2>Ranked documents</h2>
            {r.hits?.map((h: any, i: number) => (
              <div className={Object.hasOwn(r.labels, h.id) ? 'notice' : 'result'} key={h.id}>
                <b>{i + 1}. </b>
                {r.titles[h.id] || h.id}
                <small>
                  {h.id} · Score {format(h.score)}
                  {h.firstRank && ' · Initial #' + h.firstRank}
                  {h.dense && ' · Dense #' + h.dense}
                  {h.keyword && ' · Full-text #' + h.keyword}
                  {Object.hasOwn(r.labels, h.id) && ' · Relevant'}
                </small>
              </div>
            ))}
            {!r.hits?.length && <p>No documents returned.</p>}
          </>
        )}
      </div>
    </dialog>
  )
}
export function Detail({ id, claim }: any) {
  const { runs, owner, reload } = useApp()
  const row = runs.find((r: any) => r.id === id)
  const { data: r, error } = useLoad('runs/' + id, row?.status + row?.done)
  const [term, set] = useState(''),
    [limit, more] = useState(50)
  if (!r) return <Notice error={error}>Loading run…</Notice>
  const cases = r.cases.filter((c: any) =>
    (c.body + ' ' + c.query + ' ' + c.status).toLowerCase().includes(term.toLowerCase()),
  )
  return (
    <>
      <a className="link" href="#runs">
        <ArrowLeft size={16} />
        All runs
      </a>
      <Page
        title={r.name}
        sub={
          r.dataset_name +
          ' · ' +
          r.hash.slice(0, 9) +
          ' · ' +
          strategies[r.config.strategy] +
          ' · Top ' +
          r.config.topK +
          ' · ' +
          r.done +
          ' / ' +
          r.total +
          ' queries'
        }
        actions={
          <>
            <Badge r={r} />
            {r.metrics && (
              <a href={'#compare/' + id} className="btn primary">
                Compare
              </a>
            )}
            {owner === r.owner &&
              (active(r) ? (
                <button
                  className="btn"
                  onClick={async () => {
                    await api('jobs/' + id + '/cancel', {})
                    await reload()
                  }}
                >
                  Cancel run
                </button>
              ) : (
                <button
                  aria-label="Delete run"
                  className="danger"
                  onClick={async () => {
                    if (confirm('Permanently delete this run and its results?')) {
                      await api('runs/' + id, undefined, 'DELETE')
                      await reload()
                      go('runs')
                    }
                  }}
                >
                  <Trash2 size={18} />
                </button>
              ))}
          </>
        }
      >
        <Notice error={r.error} />
        {active(r) && <progress max={r.total} value={r.done} />}
        {r.metrics && (
          <section className="metrics">
            {['ndcg@10', 'mrr', 'recall@10', 'p50_ms', 'p95_ms', 'error_rate']
              .filter((k) => k in r.metrics)
              .map((k) => (
                <div key={k}>
                  <Label k={k} />
                  <strong>{format(r.metrics[k], k)}</strong>
                </div>
              ))}
          </section>
        )}
        {owner === r.owner && r.metrics && <ShareReport run={r} />}
        <section className="pad">
          <details>
            <summary>Configuration and all metrics</summary>
            <pre>
              {JSON.stringify(
                {
                  run: r.id,
                  created: r.created,
                  hash: r.hash,
                  model: r.model_name,
                  config: r.config,
                  metrics: r.metrics,
                },
                null,
                2,
              )}
            </pre>
          </details>
        </section>
        <section>
          <div className="line pad">
            <h2>Claims ({cases.length})</h2>
            <input
              type="search"
              className="search"
              placeholder="Search claims or status"
              aria-label="Search claims"
              value={term}
              onChange={(e) => set(e.target.value)}
            />
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Claim</th>
                  <th>RR</th>
                  <th>
                    <Label k="ndcg@10" />
                  </th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {cases.slice(0, limit).map((c: any) => (
                  <tr key={c.query}>
                    <td>{c.query}</td>
                    <td className="wide">
                      <a href={'#run/' + id + '/' + encodeURIComponent(c.query)}>{c.body}</a>
                    </td>
                    <td>{c.error ? 'Failed' : format(c.metrics?.mrr)}</td>
                    <td>{format(c.metrics?.['ndcg@10'])}</td>
                    <td>{c.error ? '—' : format(c.ms, 'p50_ms')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {limit < cases.length && (
            <button className="btn" onClick={() => more(limit + 100)}>
              Show more
            </button>
          )}
        </section>
        {claim && <Drawer id={id} query={claim} />}
      </Page>
    </>
  )
}
function Gate({ a, b }: any) {
  const { gates, reload, demo } = useApp()
  const [text, set] = useState(
      JSON.stringify(gates.find((g: any) => g.dataset === a.dataset)?.rules || defaults, null, 2),
    ),
    [info, status] = useState('')
  let result, error
  try {
    result = gate(a.metrics, b.metrics, JSON.parse(text))
  } catch (e) {
    error = msg(e)
  }
  async function save() {
    try {
      await api('gates/' + a.dataset, JSON.parse(text))
      await reload()
      status('Rules saved for this dataset version.')
    } catch (e) {
      status(msg(e))
    }
  }
  return (
    <section className="pad stack">
      <div className="line">
        <h2>Regression gate</h2>
        {result && (
          <span className={'badge ' + (result.passed ? 'completed' : 'failed')}>
            {result.passed ? 'Passed' : 'Failed'}
          </span>
        )}
      </div>
      <Notice error={error} />
      {result?.checks.map((c: any, i: number) => (
        <div className="line rule" key={i}>
          <Label k={c.metric} />
          <span>
            {c.type.replaceAll('_', ' ')} {c.value}
            {c.type.endsWith('pct') ? '%' : ''}
          </span>
          <span>
            {format(c.baseline, c.metric)} → {format(c.candidate, c.metric)}
          </span>
          <b className={c.passed ? 'good' : 'bad'}>{c.passed ? 'Pass' : 'Fail'}</b>
        </div>
      ))}
      <details>
        <summary>Configure rules</summary>
        <p>Changes are evaluated immediately. Save to reuse these rules on this dataset version.</p>
        <textarea
          aria-label="Rules JSON"
          value={text}
          rows={13}
          onChange={(e) => {
            set(e.target.value)
            status('')
          }}
        />
        <button className="btn" onClick={save} disabled={!result || demo}>
          Save rules
        </button>
        {info}
      </details>
    </section>
  )
}
export function Compare({ initial }: any) {
  const { runs, dataset } = useApp()
  const done = runs
    .filter((r: any) => r.metrics)
    .map((r: any) => ({
      ...r,
      name: dataset(r.dataset)?.name + ' · ' + r.name + ' · ' + r.id.slice(0, 6),
    }))
  const [b, setB] = useState(initial || done[0]?.id || ''),
    [a, setA] = useState(
      done.find((r: any) => r.id !== b && r.dataset === done.find((s: any) => s.id === b)?.dataset)
        ?.id || '',
    ),
    [filter, choose] = useState('Improved')
  const A = useLoad(a && 'runs/' + a),
    B = useLoad(b && 'runs/' + b)
  let data, error
  if (a && b && A.data && B.data) {
    try {
      data = compare(A.data, B.data)
    } catch (e) {
      error = msg(e)
    }
  }
  return (
    <Page
      title="Compare runs"
      sub="Changes show the candidate relative to the baseline. Use the same dataset version and test queries."
    >
      <section className="pad columns">
        <label>
          Baseline
          <Select value={a} set={setA} items={done} prompt="Choose baseline" />
        </label>
        <label>
          Candidate
          <Select value={b} set={setB} items={done} prompt="Choose candidate" />
        </label>
      </section>
      <Notice error={error || A.error || B.error} />
      {data && (
        <>
          <section>
            <div className="pad">
              <h2>Metric changes</h2>
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Baseline</th>
                    <th>Candidate</th>
                    <th>Change</th>
                    <th>Relative</th>
                  </tr>
                </thead>
                <tbody>
                  {data.deltas.map(({ metric: k, x, y, delta, pct }: any) => (
                    <tr key={k}>
                      <td>
                        <Label k={k} />
                      </td>
                      <td>{format(x, k)}</td>
                      <td>{format(y, k)}</td>
                      <td
                        className={
                          !delta
                            ? ''
                            : delta > 0 !== (k === 'error_rate' || k.endsWith('_ms'))
                              ? 'good'
                              : 'bad'
                        }
                      >
                        {delta > 0 ? '+' : ''}
                        {format(delta, k)}
                      </td>
                      <td>{pct == null ? '—' : pct.toFixed(2) + '%'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <Gate key={A.data.dataset} a={A.data} b={B.data} />
          <section>
            <div className="pad stack">
              <h2>Claims by reciprocal rank</h2>
              <div className="actions">
                {['Improved', 'Regressed', 'Unchanged', 'Unscored'].map((v) => (
                  <button
                    className={'btn ' + (v === filter ? 'primary' : '')}
                    key={v}
                    onClick={() => choose(v)}
                  >
                    {v} ({data.claims.filter((r: any) => r.change === v).length})
                  </button>
                ))}
              </div>
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Claim</th>
                    <th>Baseline RR</th>
                    <th>Candidate RR</th>
                  </tr>
                </thead>
                <tbody>
                  {data.claims
                    .filter((c: any) => c.change === filter)
                    .map((c: any) => (
                      <tr key={c.query}>
                        <td className="wide">{c.body}</td>
                        {[a, b].map((id, i) => (
                          <td key={i}>
                            <a href={'#run/' + id + '/' + encodeURIComponent(c.query)}>
                              {format(i ? c.y : c.x)} ↗
                            </a>
                          </td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </Page>
  )
}
export function Manual() {
  return (
    <Page
      title="RAGRE manual"
      sub="Measure the ranked documents returned by search. Answer generation is outside this evaluation."
    >
      <section className="pad guide">
        <div className="actions">
          <a className="btn primary" href="/RAGRE-V2-Manual.pdf" download>
            Download full manual (PDF)
          </a>
          <a className="btn" href="/examples/help-desk.zip" download>
            Download practice dataset
          </a>
        </div>
        <p>
          Follow the Help Desk exercise in the full manual to compare Full-text and BM25 on four labelled
          questions without an API key.
        </p>
        <h2>Personal workspaces</h2>
        <p>
          Try a <a href="#try">sample search</a> without signing in. Sign in from Menu to import private
          datasets, prepare embedding models or connect a retrieval API. Use the same provider each
          visit. Each run or embedding job uses one daily credit, including cancelled or failed jobs. The
          allowance resets at midnight UTC.
        </p>
        <p>
          Open a finished run and select <b>Share report</b>. Choose a public title and create a link.
          Anyone with it can read aggregate results. Revoke the link from that run to stop future access.
        </p>
        <h2>Run your first evaluation</h2>
        <p>
          Choose a version in <a href="#datasets">Datasets</a>, open <a href="#new">New run</a>, leave
          the model empty and choose BM25. Keep top K at 10. Start the run and select a claim to inspect
          the answer key and missed documents.
        </p>
        <h2>Workspace appearance</h2>
        <p>
          Use the moon or sun beside Menu to switch between light and dark mode. Your browser remembers
          your choice. Select Pause animation to freeze the stripes or Play animation to resume. Small
          screens, browsers without WebGL 2 and devices set to reduce motion show a still background.
        </p>
        <h2>Datasets and labels</h2>
        <p>
          Import three UTF-8 files together or in a ZIP. A content hash identifies the exact version. Use
          a positive score for a relevant document. RAGRE skips queries without positive labels and
          reports failed searches separately.
        </p>
        <pre>
          {
            'corpus.jsonl\n{"_id":"d1","title":"Example","text":"Water freezes at 0 °C."}\n\nqueries.jsonl\n{"_id":"q1","text":"When does water freeze?"}\n\nqrels/test.tsv (tab-separated)\nquery-id\tcorpus-id\tscore\nq1\td1\t1'
          }
        </pre>
        <h2>Retrieval strategies</h2>
        <p>
          <b>Full-text</b> uses PostgreSQL English full-text search. Most unquoted terms must occur
          together. <b>BM25</b> weights term frequency, rarity and document length. Its tokenizer differs
          from Lucene.
        </p>
        <p>
          <b>Dense</b> ranks by cosine similarity. Prepare the same dataset and model in{' '}
          <a href="#models">Models</a> first. A <b>chunk</b> is a fixed number of characters, with
          optional overlap. The highest scoring chunk represents each document. Use identical settings
          when preparing and running.
        </p>
        <p>
          <b>Hybrid</b> merges dense and full-text rankings using reciprocal rank fusion (RRF). Each list
          contributes 1 / (constant + rank). The default constant is 60. Inspect each component in the
          claim drawer.
        </p>
        <p>
          The optional local <b>reranker</b> scores the top 50 candidate documents against the query with
          a MiniLM cross-encoder. It uses the start of each document within a 512-token window. Rerank
          time includes document loading and is part of total latency.
        </p>
        <p>
          <b>BYOK</b> means bring your own key. An embedding API receives document text at preparation
          and query text at evaluation. Token estimates divide character counts by four. Credentials stay
          in server memory during the job.
        </p>
        <p>
          The <b>external adapter</b> sends each query and topK to an HTTP endpoint. Return ranked
          results with matching document IDs. Hosted endpoints require public HTTPS.
        </p>
        <pre>
          {
            'POST {"query":"When does water freeze?","topK":10}\n← {"results":[{"id":"d1","score":0.92}]}'
          }
        </pre>
        <h2>Read the results</h2>
        <p>
          Recall@k measures how many relevant documents appear in the first k positions, divided by all
          relevant documents. Precision divides hits by k. Reciprocal rank (RR) is one divided by the
          first relevant rank or zero on a miss. MRR averages RR. nDCG rewards high-ranked, strongly
          relevant documents relative to an ideal ranking.
        </p>
        <p>
          p50 and p95 are the median and 95th percentile of successful retrieval times. Hardware,
          workload and cold starts matter. Error rate counts failures across attempted queries. Check
          coverage when comparing partial runs.
        </p>
        <h2>Catch regressions</h2>
        <p>
          Use <a href="#compare">Compare</a> to inspect per-claim movement. A gate checks minimums,
          maximums, absolute drops or percentage increases. A candidate must satisfy every rule. With a
          zero baseline, a percentage increase rule permits only zero. Edit the example rules before
          using them in CI.
        </p>
      </section>
    </Page>
  )
}
