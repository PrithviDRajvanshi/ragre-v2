import React, { createContext, useContext, useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  Layers3,
  Braces,
  Network,
  ALargeSmall,
  Globe,
  Info,
  Search,
  Check,
  Database,
  SlidersHorizontal,
} from 'lucide-react'
export const Ctx = createContext<any>({})
export const useApp = () => useContext(Ctx)
export const strategies: any = {
  hybrid: 'Hybrid',
  dense: 'Dense',
  bm25: 'BM25',
  keyword: 'Full-text',
  external: 'External',
}
export const format = (v?: number, k = '') =>
  v == null
    ? '—'
    : k === 'error_rate'
      ? (v * 100).toFixed(1) + '%'
      : k.endsWith('_ms')
        ? v.toFixed(1) + ' ms'
        : v.toFixed(4)
export const count = (v: number) => v.toLocaleString('en-US')
export const active = (r: any) => r && ['queued', 'running'].includes(r.status)
export const go = (path: string) => {
  location.hash = path
}
export const msg = (e: unknown) => (e instanceof Error ? e.message : 'Request failed')
export async function api(path: string, body?: any, method = body ? 'POST' : 'GET') {
  const data = body instanceof FormData
  const r = await fetch('/api/' + path, {
    method,
    body: data ? body : JSON.stringify(body),
    headers: { 'x-ragre': 'v2', ...(!data && body ? { 'content-type': 'application/json' } : {}) },
  })
  if (r.status === 413)
    throw Error('Request too large. Reduce the upload size or use a smaller dataset.')
  const out = await r.json()
  if (!r.ok) throw Error(out.error || 'Request failed')
  return out
}
export function useLoad(path: string, version = '') {
  const [result, set] = useState<any>({})
  useEffect(() => {
    if (!path) return
    let keep = true
    api(path)
      .then((data) => keep && set({ data, path }))
      .catch((e) => keep && set({ error: msg(e), path }))
    return () => {
      keep = false
    }
  }, [path, version])
  return result.path === path ? result : {}
}
export function Label({ k }: { k: string }) {
  const help =
    k === 'rerank_ms'
      ? 'Mean cross-encoder stage time, included in retrieval time.'
      : k.startsWith('ndcg')
        ? 'Ranking quality with higher weight for relevant documents near the top.'
        : k.startsWith('recall')
          ? 'Fraction of all relevant documents retrieved by this rank.'
          : k.startsWith('precision')
            ? 'Relevant documents divided by the cutoff.'
            : k === 'mrr'
              ? 'Mean reciprocal rank of the first relevant document.'
              : k === 'error_rate'
                ? 'Share of attempted searches that failed.'
                : k === 'p50_ms'
                  ? 'Median successful retrieval time.'
                  : '95% of successful searches took this long or less.'
  return (
    <span className="metric">
      {k
        .replace('ndcg', 'nDCG')
        .replace('mrr', 'MRR')
        .replace('recall', 'Recall')
        .replace('precision', 'Precision')
        .replace('error_rate', 'Error rate')
        .replace('rerank_ms', 'Rerank time')
        .replace('_ms', ' latency')}{' '}
      <button type="button" className="hint" aria-label={help} title={help}>
        <Info size={13} />
        <span>{help}</span>
      </button>
    </span>
  )
}
export function Page({ title, sub, actions, children }: any) {
  return (
    <>
      <div className="line heading">
        <div>
          <h1>{title}</h1>
          {sub && <p>{sub}</p>}
        </div>
        <div className="actions">{actions}</div>
      </div>
      {children}
    </>
  )
}
export function Notice({ error, children }: any) {
  return error || children ? (
    <div role={error ? 'alert' : 'status'} className={'notice ' + (error ? 'error' : '')}>
      {error || children}
    </div>
  ) : null
}
export function Demo() {
  const { demo, mode } = useApp()
  return demo ? (
    <Notice>
      This demo is read-only.{' '}
      {mode === 'github' ? (
        <a href="/auth/login">Sign in with GitHub to start a run.</a>
      ) : mode === 'owner' ? (
        <a href="#login">Sign in as the owner to start a run.</a>
      ) : (
        'Use a self-hosted workspace to run evaluations.'
      )}
    </Notice>
  ) : null
}
export function Select({ value, set, items, prompt, label, icon }: any) {
  return (
    <span className="select">
      {icon}
      <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
        {prompt && <option value="">{prompt}</option>}
        {items.map((i: any) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
      </select>
      <ChevronDown size={15} />
    </span>
  )
}
export function DatasetPicker({ value, set, all, version = false }: any) {
  const { datasets } = useApp()
  return (
    <Select
      label="Dataset"
      value={value}
      set={set}
      prompt={all ? 'All datasets' : null}
      items={datasets.map((d: any) => ({
        ...d,
        name:
          d.name +
          (version || datasets.filter((x: any) => x.name === d.name).length > 1
            ? ' · ' + d.hash.slice(0, 7)
            : ''),
      }))}
    />
  )
}
export function Badge({ r }: any) {
  return (
    <span className={'badge ' + r.status}>
      <i />
      {r.status.replaceAll('_', ' ')}
      {active(r) && ' ' + r.done + '/' + r.total}
    </span>
  )
}
export function Strategy({ s }: any) {
  const Icon =
    ({ dense: Network, hybrid: Layers3, bm25: Braces, keyword: ALargeSmall, external: Globe } as any)[
      s
    ] || Search
  return (
    <span className={'icon ' + s}>
      <Icon size={19} />
    </span>
  )
}
export function RunsTable({ rows, compact = false }: any) {
  const { dataset, models } = useApp()
  if (!rows.length) return <p className="pad">No runs found.</p>
  return (
    <div className="scroll">
      <table className="runs">
        <thead>
          <tr>
            <th>Run name</th>
            <th>Dataset</th>
            {!compact && (
              <>
                <th>Strategy</th>
                <th>Model</th>
              </>
            )}
            <th>
              <Label k="ndcg@10" />
            </th>
            {!compact && (
              <>
                <th>
                  <Label k="mrr" />
                </th>
                <th>
                  <Label k="recall@10" />
                </th>
                <th>
                  <Label k="p95_ms" />
                </th>
              </>
            )}
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r: any) => (
            <tr key={r.id} onClick={() => go('run/' + r.id)}>
              <td>
                <a className="runname" href={'#run/' + r.id}>
                  <Strategy s={r.config.strategy} />
                  <span>
                    {r.name}
                    <small>
                      {compact ? strategies[r.config.strategy] : new Date(r.created).toLocaleString()}
                    </small>
                  </span>
                </a>
              </td>
              <td>{dataset(r.dataset)?.name}</td>
              {!compact && (
                <>
                  <td>{strategies[r.config.strategy]}</td>
                  <td>{models.find((m: any) => m.id === r.model)?.name || '—'}</td>
                </>
              )}
              <td className="number">{format(r.metrics?.['ndcg@10'])}</td>
              {!compact && (
                <>
                  <td>{format(r.metrics?.mrr)}</td>
                  <td>{format(r.metrics?.['recall@10'])}</td>
                  <td>{format(r.metrics?.p95_ms, 'p95_ms')}</td>
                </>
              )}
              <td>
                <Badge r={r} />
              </td>
              <td>
                <ChevronRight size={16} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export function Runs({ board = false }) {
  const { defaultId, runs } = useApp()
  const [id, set] = useState(board ? defaultId : ''),
    [term, search] = useState(''),
    [metric, sort] = useState('ndcg@10')
  const rows = runs.filter(
    (r: any) =>
      (!id || r.dataset === id) &&
      (!board || r.metrics) &&
      r.name.toLowerCase().includes(term.toLowerCase()),
  )
  if (board)
    rows.sort((a: any, b: any) =>
      a.metrics[metric] == null
        ? 1
        : b.metrics[metric] == null
          ? -1
          : (b.metrics[metric] - a.metrics[metric]) *
            (metric.endsWith('_ms') || metric === 'error_rate' ? -1 : 1),
    )
  return (
    <Page
      title={board ? 'Leaderboard' : 'Evaluation runs'}
      sub={
        board
          ? 'Completed runs on the selected dataset version.'
          : 'Inspect rankings, timing and configuration for each run.'
      }
      actions={
        <a className="btn primary" href="#new">
          + New run
        </a>
      }
    >
      <section>
        <div className="line pad">
          <input
            className="search"
            type="search"
            placeholder="Search runs"
            aria-label="Search runs"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <div className="actions">
            <DatasetPicker all={!board} value={id} set={set} />
            {board && (
              <Select
                label="Sort by"
                icon={<SlidersHorizontal size={15} />}
                value={metric}
                set={sort}
                items={[
                  ...new Set([
                    'ndcg@10',
                    'mrr',
                    'recall@10',
                    'p95_ms',
                    ...rows.flatMap((r: any) => Object.keys(r.metrics)),
                  ]),
                ].map((id) => ({ id, name: id }))}
              />
            )}
          </div>
        </div>
        <RunsTable rows={rows} />
      </section>
    </Page>
  )
}
