import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ArrowRight,
  BookOpen,
  Box,
  ChartNoAxesCombined,
  Check,
  CircleDot,
  ChevronDown,
  Database,
  GitCompareArrows,
  Layers3,
  Menu,
  Plus,
  ScanSearch,
  Server,
  X,
} from 'lucide-react'
import '@fontsource-variable/manrope'
import '@fontsource-variable/ibm-plex-sans'
import {
  api,
  count,
  Ctx,
  DatasetPicker,
  go,
  msg,
  Notice,
  Runs,
  RunsTable,
  strategies,
  useApp,
  active,
} from './core'
import { Heatwave } from './Heatwave'
import { Datasets, Models, Wizard } from './Build'
import { Compare, Detail, Manual } from './Inspect'
import './style.css'
const pages = [
  ['home', 'Overview'],
  ['datasets', 'Datasets'],
  ['models', 'Models'],
  ['runs', 'Runs'],
  ['compare', 'Compare'],
  ['leaderboard', 'Leaderboard'],
]
const colors = ['#087352', '#7460c5', '#bf8310', '#387abc']
function Recall() {
  const { runs, defaultId } = useApp()
  const [id, set] = useState(defaultId),
    [lines, update] = useState<any[]>([]),
    [hover, focus] = useState(-1)
  const rows = runs.filter((r: any) => r.metrics && r.dataset === id).slice(0, 4)
  const palette: any = { hybrid: colors[0], bm25: colors[2], dense: colors[1], keyword: colors[3] }
  const color = (r: any, j: number) =>
    new Set(rows.map((x: any) => x.config.strategy)).size === rows.length
      ? palette[r.config.strategy] || '#a34225'
      : colors[j]
  const ids = rows.map((r: any) => r.id).join()
  useEffect(() => {
    let ok = true
    update([])
    Promise.all(rows.map(async (r: any) => ({ ...r, values: await api('curve/' + r.id) })))
      .then((x) => ok && update(x))
      .catch(() => {})
    return () => {
      ok = false
    }
  }, [ids])
  const x = (i: number) => 36 + i * 36,
    y = (v: number) => 185 - v * 168
  return (
    <section className="chart">
      <div className="line pad">
        <h2>Recall by rank</h2>
        <DatasetPicker value={id} set={set} />
      </div>
      {!rows.length ? (
        <p className="pad">Complete a run to see its recall curve.</p>
      ) : (
        <>
          <div
            className="plot"
            tabIndex={0}
            role="group"
            aria-label="Recall at ranks 1 to 10 for the latest four completed runs. Use left and right arrows to inspect."
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
                focus(Math.max(0, Math.min(9, hover + (e.key === 'ArrowRight' ? 1 : -1))))
            }}
            onBlur={() => focus(-1)}
            onPointerLeave={() => focus(-1)}
            onPointerMove={(e) => {
              const b = e.currentTarget.getBoundingClientRect()
              focus(
                Math.min(9, Math.max(0, Math.round((((e.clientX - b.left) * 375) / b.width - 36) / 36))),
              )
            }}
          >
            <svg viewBox="0 0 375 218" width="100%">
              {[0, 0.2, 0.4, 0.6, 0.8, 1].map((v) => (
                <g key={v}>
                  <text x="23" y={y(v) + 4} textAnchor="end">
                    {v.toFixed(1)}
                  </text>
                  <path d={'M36 ' + y(v) + ' H360'} stroke="#dde4df" strokeDasharray={v ? '3,4' : ''} />
                </g>
              ))}
              {Array.from({ length: 10 }, (_, i) => (
                <text key={i} x={x(i)} y="208" textAnchor="middle">
                  {i + 1}
                </text>
              ))}
              {hover >= 0 && <line x1={x(hover)} x2={x(hover)} y1={15} y2={185} stroke="#899b93" />}
              {lines.map((r, j) => (
                <g key={r.id} stroke={color(r, j)}>
                  <polyline
                    fill="none"
                    strokeWidth={2.4}
                    strokeLinejoin="round"
                    points={r.values.map((v: number, i: number) => x(i) + ',' + y(v)).join(' ')}
                  />
                  {r.values.map((v: number, i: number) => (
                    <circle
                      key={i}
                      cx={x(i)}
                      cy={y(v)}
                      r={hover === i ? 4 : 2.7}
                      fill="white"
                      strokeWidth="1.8"
                    />
                  ))}
                </g>
              ))}
            </svg>
            {hover >= 0 && (
              <div className="pop" style={{ left: hover > 4 ? '10%' : '48%' }}>
                Recall@{hover + 1}
                {lines.map((r, j) => (
                  <div key={r.id}>
                    {strategies[r.config.strategy]} {r.values[hover]?.toFixed(4) ?? '—'}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="legend">
            {rows.map((r: any, j: number) => (
              <a href={'#run/' + r.id} title={r.name} key={r.id}>
                <i style={{ background: color(r, j) }} />
                {rows.filter((s: any) => s.config.strategy === r.config.strategy).length > 1
                  ? r.name
                  : strategies[r.config.strategy]}
              </a>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
function Home() {
  const { runs, models, datasets } = useApp()
  const stats = [
    ['Total runs', runs.length, Activity, 'runs'],
    ['Datasets', datasets.length, Database, 'datasets'],
    ['Models', models.length, Box, 'models'],
    [
      'Queries evaluated',
      runs.filter((r: any) => r.metrics).reduce((s: number, r: any) => s + r.done, 0),
      ScanSearch,
      'runs',
    ],
  ] as const
  return (
    <>
      <div className="hero">
        <Heatwave />
        <div className="copy">
          <div className="eyebrow">
            <span />
            RAG Reliability Engine
          </div>
          <h1>Evaluation workspace</h1>
          <p>Benchmark retrieval quality, compare runs, and catch regressions.</p>
          <div className="actions">
            <a href="#new" className="btn gold">
              <Plus size={19} />
              New run
            </a>
            <a href="#compare" className="btn outline">
              <GitCompareArrows size={18} />
              Compare runs
            </a>
          </div>
        </div>
      </div>
      <div className="stats">
        {stats.map(([title, n, I, path]) => (
          <a href={'#' + path} key={title}>
            <span className="tile">
              <I strokeWidth={1.8} size={24} />
            </span>
            <span>
              {title}
              <strong>{count(n)}</strong>
            </span>
          </a>
        ))}
      </div>
      <div className="dashboard">
        <section>
          <div className="line pad">
            <h2>Recent runs</h2>
            <a href="#runs" className="link">
              View all <ArrowRight size={16} />
            </a>
          </div>
          <RunsTable rows={runs.slice(0, 5)} compact />
        </section>
        <Recall />
      </div>
    </>
  )
}
function Nav({ page }: any) {
  const { mode, username, demo, used, limits } = useApp()
  const [open, set] = useState('')
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set('')
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [])
  return (
    <header>
      {open && <div className="backdrop" onClick={() => set('')} />}
      <div className="wrap nav">
        <a className="logo" href="#home" onClick={() => set('')}>
          <img src="/mark.svg" />
          RAGRE <span>v2</span>
        </a>
        <nav className={open === 'nav' ? 'open' : ''}>
          {pages.map(([id, title]) => (
            <a
              key={id}
              aria-current={page === id ? 'page' : undefined}
              href={'#' + id}
              onClick={() => set('')}
            >
              {title}
            </a>
          ))}
        </nav>
        <div className="tools">
          <a className="manual" href="#manual" aria-label="Manual" onClick={() => set('')}>
            <BookOpen size={18} />
            <span>Manual</span>
          </a>
          {demo && mode === 'github' ? (
            <a className="btn primary" href="/auth/login">
              Sign in
            </a>
          ) : (
            <button
              className="account"
              aria-expanded={open === 'account'}
              onClick={() => set(open === 'account' ? '' : 'account')}
            >
              <i />
              {username || (demo ? 'Demo' : 'Local')}
              <ChevronDown size={15} />
            </button>
          )}
          <button
            className="mobile"
            aria-label="Menu"
            aria-expanded={open === 'nav'}
            onClick={() => set(open === 'nav' ? '' : 'nav')}
          >
            {open === 'nav' ? <X /> : <Menu />}
          </button>
        </div>
        {open === 'account' && (
          <section className="dropdown">
            <b>{username || (demo ? 'Public demo' : 'Local workspace')}</b>
            <p>
              {demo
                ? 'Read-only access'
                : mode === 'none'
                  ? 'Single-user mode · No daily quota'
                  : used + ' / ' + limits.runs + ' jobs today'}
            </p>
            <a href="#manual" onClick={() => set('')}>
              Open manual →
            </a>
            {username && (
              <button
                onClick={async () => {
                  await api('logout', {})
                  location.reload()
                }}
              >
                Sign out
              </button>
            )}
          </section>
        )}
      </div>
    </header>
  )
}
function App() {
  const [state, set] = useState<any>(),
    [error, warn] = useState(''),
    [hash, route] = useState(location.hash)
  async function reload() {
    try {
      set(await api('state'))
      warn('')
    } catch (e) {
      warn(msg(e))
    }
  }
  useEffect(() => {
    void reload()
    const on = () => {
      route(location.hash)
      window.scrollTo(0, 0)
      void reload()
    }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const live = state && [...state.runs, ...state.embeddings].some(active)
  useEffect(() => {
    if (!live) return
    const i = setInterval(reload, 1400)
    return () => clearInterval(i)
  }, [live])
  if (!state) return <div className="wrap pad">{error || 'Loading workspace…'}</div>
  const [page, id, q] = hash.slice(1).split('/')
  const dataset = (id: string) => state.datasets.find((d: any) => d.id === id)
  const defaultId =
    state.datasets.find((d: any) => d.name === 'SciFact' && d.owner === 'public')?.id ||
    state.datasets[0]?.id ||
    ''
  const view = (
    {
      runs: <Runs />,
      datasets: <Datasets />,
      new: <Wizard />,
      models: <Models />,
      run: <Detail id={id} claim={q} />,
      compare: <Compare initial={id} />,
      leaderboard: <Runs board />,
      manual: <Manual />,
    } as any
  )[page] || <Home />
  return (
    <Ctx.Provider value={{ ...state, dataset, defaultId, reload, demo: state.owner === 'anonymous' }}>
      <Nav page={page === 'run' || page === 'new' ? 'runs' : page || 'home'} />
      <main key={page + id} className="wrap">
        <Notice error={error} />
        {view}
      </main>
      <footer className="wrap">
        RAGRE v2 <span>Scores apply only to the selected dataset version and run configuration.</span>
      </footer>
    </Ctx.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
