import { Allowance } from './Access'
import React, { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Database, Plus, Trash2, Upload, Box } from 'lucide-react'
import {
  active,
  api,
  Badge,
  count,
  DatasetPicker,
  Demo,
  go,
  msg,
  Notice,
  Page,
  Select,
  strategies,
  Strategy,
  useApp,
} from './core'
export function Datasets() {
  const { datasets, demo, reload, owner, limits } = useApp()
  const [open, set] = useState(!datasets.length),
    [files, choose] = useState<File[]>([]),
    [name, rename] = useState(''),
    [summary, report] = useState<any>(),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  function data(validate: boolean) {
    const f = new FormData()
    files.forEach((x) => f.append('files', x))
    f.append('name', name)
    f.append('validate', String(validate))
    return f
  }
  useEffect(() => {
    report(null)
    warn('')
    if (!files.length) return
    if (limits.uploadBytes && files.reduce((total, file) => total + file.size, 0) > limits.uploadBytes) {
      warn(
        'This hosted workspace accepts up to 4.4 MB per import. Use a smaller ZIP or a self-hosted workspace.',
      )
      return
    }
    let keep = true
    api('datasets', data(true))
      .then((s) => keep && report(s))
      .catch((e) => keep && warn(msg(e)))
    return () => {
      keep = false
    }
  }, [files])
  async function upload() {
    wait(true)
    try {
      await api('datasets', data(false))
      await reload()
      set(false)
      choose([])
      rename('')
    } catch (e) {
      warn(msg(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Page
      title="Datasets"
      sub="Each import is an immutable version of your corpus, queries and relevance labels."
      actions={
        demo ? (
          <a className="btn primary" href="#login">
            Sign in to import
          </a>
        ) : (
          <button className="btn primary" onClick={() => set(!open)}>
            <Upload size={16} />
            Import dataset
          </button>
        )
      }
    >
      <Demo />
      {open && !demo && (
        <section className="pad form">
          <h2>Private BEIR import</h2>
          <p>
            Choose corpus.jsonl, queries.jsonl and test.tsv together, or one ZIP containing all three.
            Use UTF-8. Up to {count(limits.docs)} documents
            {limits.queries ? ' and ' + count(limits.queries) + ' labelled queries' : ''}.
            {limits.uploadBytes && ' Maximum upload size is 4.4 MB across all files.'}
          </p>
          <label>
            Dataset name
            <input value={name} onChange={(e) => rename(e.target.value)} maxLength={90} />
          </label>
          <input
            aria-label="BEIR files"
            type="file"
            multiple
            accept=".jsonl,.tsv,.zip"
            onChange={(e) => choose([...(e.target.files || [])])}
          />
          <Notice error={error} />
          {summary && (
            <Notice>
              {count(summary.docs)} documents · {count(summary.labelled)} labelled queries ·{' '}
              {summary.skipped.length} without positive labels (skipped)
              {summary.skipped.length > 0 && (
                <details>
                  <summary>Skipped query IDs</summary>
                  {summary.skipped.join(', ')}
                </details>
              )}
              {datasets.some((d: any) => d.hash === summary.hash && d.owner === owner) && (
                <p>Already imported. This will reuse your saved version.</p>
              )}
            </Notice>
          )}
          <button className="btn primary" onClick={upload} disabled={!summary || !name.trim() || busy}>
            {busy ? 'Importing…' : 'Save version'}
          </button>
        </section>
      )}
      <div className="columns">
        {datasets.map((d: any) => (
          <section key={d.id} className="pad stack">
            <div className="line">
              <h2>
                <Database size={20} /> {d.name}
              </h2>
              <span className="tag">{owner === d.owner ? 'Private' : 'Built-in'}</span>
            </div>
            <div className="values">
              {[
                [d.docs, 'Documents'],
                [d.labelled, 'Test queries'],
                [d.queries - d.labelled, 'Skipped'],
              ].map(([n, k]) => (
                <div key={k}>
                  <b>{count(n)}</b>
                  {k}
                </div>
              ))}
            </div>
            <p>{d.license}</p>
            <details>
              <summary>
                Version {d.hash.slice(0, 10)} · {new Date(d.created).toLocaleDateString()}
              </summary>
              <code>SHA-256 {d.hash}</code>
            </details>
            <div className="line">
              <a className="link" href={'#new/' + d.id}>
                New run <ArrowRight size={15} />
              </a>
              {owner === d.owner && (
                <button
                  className="danger"
                  onClick={async () => {
                    if (confirm('Delete this version and all its runs, rules and embeddings?')) {
                      await api('datasets/' + d.id, undefined, 'DELETE')
                      await reload()
                    }
                  }}
                >
                  <Trash2 size={16} />
                  Delete
                </button>
              )}
            </div>
          </section>
        ))}
      </div>
    </Page>
  )
}
function Secret({ paid, tokens, onKey, confirm, checked }: any) {
  return (
    <>
      <label>
        {paid ? 'Embedding API key' : 'Bearer token (optional)'}
        <input type="password" autoComplete="off" onChange={(e) => onKey(e.target.value)} />
      </label>
      <small>Held in memory for this job only. Check the destination before sending data.</small>
      {paid && (
        <label className="check">
          <input type="checkbox" checked={checked} onChange={(e) => confirm(e.target.checked)} />I
          approve sending approximately {count(tokens)} tokens to this provider. Charges may apply.
        </label>
      )}
    </>
  )
}
function ChunkFields({ value, set }: any) {
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={!!value}
          onChange={(e) => set(e.target.checked ? { size: 800, overlap: 100 } : undefined)}
        />
        Split into character chunks
      </label>
      {value && (
        <div className="columns">
          {['size', 'overlap'].map((k) => (
            <label key={k}>
              {k === 'size' ? 'Size' : 'Overlap'} in characters
              <input
                type="number"
                value={value[k]}
                onChange={(e) => set({ ...value, [k]: +e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
    </>
  )
}
function useCheck(cfg: any) {
  const [result, set] = useState<any>({})
  const payload = JSON.stringify(cfg)
  useEffect(() => {
    if (!cfg) return
    let valid = true
    const t = setTimeout(
      () =>
        api('check', cfg)
          .then((data) => valid && set({ payload, ...data }))
          .catch((e) => valid && set({ payload, error: msg(e) })),
      120,
    )
    return () => {
      valid = false
      clearTimeout(t)
    }
  }, [payload])
  return cfg && result.payload === payload ? result : {}
}
function ModelRow({ m, d, chunk }: any) {
  const { embeddings, reload } = useApp()
  const [key, secret] = useState(''),
    [confirmed, confirm] = useState(false),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const config = {
    model: m.id,
    dataset: d,
    chunk,
    name: 'Prepare ' + m.name.slice(0, 80),
    kind: 'embed',
  }
  const job = embeddings.find(
    (r: any) =>
      r.dataset === d &&
      r.model === m.id &&
      r.chunk?.size === chunk?.size &&
      r.chunk?.overlap === chunk?.overlap,
  )
  const check = useCheck(!active(job) && config)
  const ready = check.counts?.missing === 0,
    paid = m.provider === 'api'
  async function prepare() {
    warn('')
    wait(true)
    try {
      await api('jobs', { key, config, confirm: confirmed })
      secret('')
      confirm(false)
      await reload()
    } catch (e) {
      warn(msg(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="pad stack">
      <div className="line">
        <h2>
          <Box size={20} />
          {m.name}
        </h2>
        {active(job) ? (
          <Badge r={job} />
        ) : (
          <span className="tag">
            {ready ? 'Ready' : job?.status === 'failed' ? 'Failed' : 'Not embedded'}
          </span>
        )}
      </div>
      <p>
        {paid ? m.url : 'Local · Transformers.js'} ·{' '}
        {m.dims ? m.dims + ' dimensions' : 'Dimensions detected on first use'}
      </p>
      <Notice error={error || check.error || job?.error} />
      {active(job) ? (
        <button
          className="btn"
          onClick={async () => {
            await api('jobs/' + job.id + '/cancel', {})
            await reload()
          }}
        >
          Cancel embedding
        </button>
      ) : (
        check.counts && (
          <>
            <div>
              {count(check.counts.stored)} / {count(check.counts.expected)} vectors ·{' '}
              {count(check.counts.missing)} missing
            </div>
            {!ready && paid && (
              <Secret paid tokens={check.tokens} onKey={secret} confirm={confirm} checked={confirmed} />
            )}
            {ready ? (
              <a
                className="link"
                href={'#new/' + d + '/' + m.id + (chunk ? '/' + chunk.size + '/' + chunk.overlap : '')}
              >
                Use in a run →
              </a>
            ) : (
              <button
                className="btn primary"
                disabled={busy || (paid && (!key || !confirmed))}
                onClick={prepare}
              >
                Prepare embeddings
              </button>
            )}
          </>
        )
      )}
    </section>
  )
}
export function Models() {
  const { models, defaultId, mode, demo, reload } = useApp()
  const [d, set] = useState(defaultId),
    [open, toggle] = useState(!models.length),
    [provider, select] = useState(mode === 'none' ? 'local' : 'api'),
    [name, rename] = useState(''),
    [url, address] = useState(''),
    [error, warn] = useState(''),
    [chunk, split] = useState<any>()
  async function add() {
    try {
      await api('models', { name, url, provider })
      await reload()
      toggle(false)
      rename('')
      warn('')
    } catch (e) {
      warn(msg(e))
    }
  }
  return (
    <Page
      title="Models"
      sub="Prepare reusable document vectors for dense and hybrid search."
      actions={
        demo ? (
          <a className="btn primary" href="#login">
            Sign in to connect
          </a>
        ) : (
          <>
            <a className="btn" href="#bot">
              Connect RAG bot
            </a>
            <button className="btn primary" onClick={() => toggle(!open)}>
              <Plus size={18} />
              Add model
            </button>
          </>
        )
      }
    >
      <Demo />
      <Allowance />
      {open && !demo && (
        <section className="form pad">
          <h2>Add embedding model</h2>
          <label>
            Provider
            <select value={provider} onChange={(e) => select(e.target.value)}>
              {mode === 'none' && <option value="local">Local Hugging Face ONNX</option>}
              <option value="api">OpenAI-compatible API</option>
            </select>
          </label>
          <label>
            {provider === 'local' ? 'Hugging Face ID' : 'Model name'}
            <input
              placeholder={provider === 'local' ? 'Xenova/all-MiniLM-L6-v2' : 'text-embedding-3-small'}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          {provider === 'api' && (
            <label>
              Base URL
              <input
                placeholder="https://api.openai.com/v1"
                value={url}
                onChange={(e) => address(e.target.value)}
              />
            </label>
          )}
          <Notice error={error} />
          <button className="btn primary" onClick={add}>
            Save model
          </button>
        </section>
      )}
      {models.length > 0 && (
        <>
          <section className="pad form">
            <label>
              Dataset version
              <DatasetPicker version value={d} set={set} />
            </label>
            <ChunkFields value={chunk} set={split} />
          </section>
          <div className="columns">
            {models.map((m: any) => (
              <ModelRow key={m.id + d + JSON.stringify(chunk)} m={m} d={d} chunk={chunk} />
            ))}
          </div>
        </>
      )}
    </Page>
  )
}
export function Wizard() {
  const { datasets, defaultId, dataset, models, demo, reload, mode } = useApp()
  const [rerank, enable] = useState(false)
  const bot = location.hash === '#bot'
  const steps = bot ? ['Dataset', 'Endpoint', 'Review'] : ['Dataset', 'Model', 'Strategy', 'Review']
  const [, preset, modelId, size, overlap] = location.hash.split('/')
  const [stage, next] = useState(0),
    [d, set] = useState(preset || defaultId),
    [model, choose] = useState(modelId || ''),
    [s, pick] = useState(bot ? 'external' : modelId ? 'dense' : 'bm25'),
    [top, limit] = useState(10),
    [cuts, cut] = useState('1, 5, 10'),
    [c, fuse] = useState(60),
    [chunk, split] = useState<any>(size ? { size: +size, overlap: +overlap } : undefined),
    [url, address] = useState(''),
    [name, rename] = useState(''),
    [key, secret] = useState(''),
    [confirmed, confirm] = useState(false),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const step = bot && stage > 0 ? stage + 1 : stage
  const dense = ['dense', 'hybrid'].includes(s)
  const config = {
    reranker: rerank && s !== 'external' ? 'Xenova/ms-marco-MiniLM-L-6-v2' : undefined,
    name: name || dataset(d)?.name + ' · ' + strategies[s],
    dataset: d,
    model: dense ? model : undefined,
    strategy: s,
    topK: top,
    cutoffs: cuts.split(',').map(Number),
    chunk: s !== 'external' ? chunk : undefined,
    url: s === 'external' ? url : undefined,
    c,
  }
  const check = useCheck(step === 3 && !demo && config)
  async function start() {
    wait(true)
    try {
      const r = await api('jobs', { config, key, confirm: confirmed })
      await reload()
      go('run/' + r.id)
    } catch (e) {
      warn(msg(e))
      wait(false)
    }
  }
  const data = dataset(d)
  const missing = check.counts?.missing
  return (
    <Page
      title={bot ? 'Connect RAG bot' : 'New run'}
      sub="Configure a retrieval evaluation."
      actions={<a href="#runs">Cancel</a>}
    >
      <Demo />
      <Allowance />
      <section className="wizard pad">
        <div className="steps">
          {steps.map((n, i) => (
            <button
              key={i}
              disabled={i > stage || demo}
              className={stage === i ? 'current' : ''}
              onClick={() => next(i)}
            >
              <b>{i < stage ? '✓' : i + 1}</b>
              {n}
            </button>
          ))}
        </div>
        <fieldset disabled={demo || busy} className="form">
          {step === 0 && (
            <>
              <h2>Choose a dataset version</h2>
              <DatasetPicker version value={d} set={set} />
              {data && (
                <p>
                  {count(data.docs)} documents · {count(data.labelled)} labelled queries ·{' '}
                  {count(data.queries - data.labelled)} skipped
                </p>
              )}
              <a className="link" href="#datasets">
                Manage datasets →
              </a>
            </>
          )}
          {step === 1 && (
            <>
              <h2>Select a model</h2>
              <Select
                label="Embedding model"
                value={model}
                set={(v: string) => {
                  choose(v)
                  pick(v ? 'dense' : 'bm25')
                }}
                items={models}
                prompt="No embedding model"
              />
              <p>BM25, full-text and external search work without an embedding model.</p>
              <a className="link" href="#models">
                Prepare a model →
              </a>
            </>
          )}
          {step === 2 && (
            <>
              {bot ? (
                <h2>Connect your retriever</h2>
              ) : (
                <>
                  <h2>Retrieval strategy</h2>
                  <div className="choices">
                    {Object.keys(strategies).map((k) => (
                      <button
                        key={k}
                        disabled={!model && ['dense', 'hybrid'].includes(k)}
                        className={s === k ? 'chosen' : ''}
                        onClick={() => pick(k)}
                      >
                        <Strategy s={k} />
                        {strategies[k]}
                      </button>
                    ))}
                  </div>
                  <p>
                    {
                      (
                        {
                          dense: 'Exact pgvector cosine similarity.',
                          keyword: 'PostgreSQL full-text search using ts_rank_cd.',
                          hybrid:
                            'Dense and Postgres full-text results combined by reciprocal rank fusion.',
                          bm25: 'Okapi BM25 · k1 = 1.2, b = 0.75.',
                          external: 'Send each query to your HTTP search service.',
                        } as any
                      )[s]
                    }
                  </p>
                </>
              )}
              {s === 'hybrid' && (
                <label>
                  RRF constant
                  <input type="number" value={c} onChange={(e) => fuse(+e.target.value)} />
                </label>
              )}
              {s === 'external' ? (
                <>
                  <label>
                    RAG bot retrieval endpoint
                    <input
                      type="url"
                      value={url}
                      placeholder="https://example.com/search"
                      onChange={(e) => address(e.target.value)}
                    />
                  </label>
                  <p>
                    RAGRE sends each query to this endpoint. Return ranked document IDs from the selected
                    dataset. Add a bearer token on the review step if required.
                  </p>
                  <details>
                    <summary>Request and response format</summary>
                    <pre>
                      {
                        'POST · application/json\n{"query":"reset password","topK":10}\n\nResponse\n{"results":[{"id":"d1","score":0.92}]}'
                      }
                    </pre>
                  </details>
                </>
              ) : (
                <ChunkFields value={chunk} set={split} />
              )}
              {mode === 'none' && s !== 'external' && (
                <label className="check">
                  <input type="checkbox" checked={rerank} onChange={(e) => enable(e.target.checked)} />
                  Rerank the top 50 with a local MiniLM cross-encoder
                </label>
              )}
              <div className="columns">
                <label>
                  Top K<input type="number" value={top} onChange={(e) => limit(+e.target.value)} />
                </label>
                <label>
                  Cutoffs
                  <input value={cuts} onChange={(e) => cut(e.target.value)} />
                </label>
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <h2>Review and start</h2>
              <label>
                Run name
                <input value={name} placeholder={config.name} onChange={(e) => rename(e.target.value)} />
              </label>
              <p>
                {data.name} · {data.hash.slice(0, 9)} · {data.labelled} queries
                <br />
                {strategies[s]} {dense && models.find((m: any) => m.id === model)?.name} · Top {top} ·
                Cutoffs {cuts}
                {config.chunk && ' · Chunks ' + chunk.size + ' / ' + chunk.overlap}
                {s === 'external' && ' · ' + url}
                {s === 'hybrid' && ' · RRF ' + c}
                {config.reranker && ' · Rerank top 50'}
              </p>
              <Notice
                error={
                  check.error ||
                  error ||
                  (missing
                    ? count(missing) + ' embeddings missing. Prepare this configuration in Models.'
                    : null)
                }
              >
                {check.cfg ? 'Preflight passed. Inputs are ready.' : 'Checking inputs…'}
              </Notice>
              {(check.needsKey || s === 'external') && (
                <>
                  <small>{check.model?.url}</small>
                  <Secret
                    paid={check.needsKey}
                    tokens={check.tokens}
                    onKey={secret}
                    confirm={confirm}
                    checked={confirmed}
                  />
                </>
              )}
            </>
          )}
          <div className="line">
            <button className="btn" disabled={!step} onClick={() => next(stage - 1)}>
              Back
            </button>
            {step < 3 ? (
              <button
                className="btn primary"
                disabled={!data || (step === 2 && s === 'external' && !url.trim())}
                onClick={() => {
                  warn('')
                  confirm(false)
                  secret('')
                  next(stage + 1)
                }}
              >
                Continue <ArrowRight size={16} />
              </button>
            ) : (
              <button
                className="btn primary"
                disabled={!check.cfg || !!missing || (check.needsKey && (!key || !confirmed))}
                onClick={start}
              >
                Start run
              </button>
            )}
          </div>
        </fieldset>
      </section>
    </Page>
  )
}
