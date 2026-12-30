import { z } from 'zod'
export type Metrics = Record<string, number>
export type Hit = { id: string; score: number; dense?: number; keyword?: number }
export function score(hits: Hit[], labels: Metrics, cutoffs: number[]) {
  const ideal = Object.values(labels)
    .filter((x) => x > 0)
    .sort((a, b) => b - a)
  if (!ideal.length) return null
  const gains = hits.map((h) => (Object.hasOwn(labels, h.id) ? labels[h.id] : 0))
  const first = gains.findIndex((x) => x > 0) + 1
  const metrics: Metrics = { mrr: first ? 1 / first : 0 }
  const dcg = (xs: number[]) => xs.reduce((s, v, i) => s + (2 ** v - 1) / Math.log2(i + 2), 0)
  for (const k of cutoffs) {
    const top = gains.slice(0, k),
      n = top.filter((v) => v > 0).length
    metrics['ndcg@' + k] = dcg(top) / dcg(ideal.slice(0, k))
    metrics['recall@' + k] = n / ideal.length
    metrics['precision@' + k] = n / k
  }
  return metrics
}
export function aggregate(rows: { metrics: Metrics | null; ms: number; status: string }[]) {
  const ok = rows.filter((r) => r.metrics),
    times = ok.map((r) => r.ms).sort((a, b) => a - b)
  if (!ok.length) return null
  const m: Metrics = {
    error_rate: 1 - ok.length / rows.length,
    p50_ms: times[Math.ceil(0.5 * times.length) - 1],
    p95_ms: times[Math.ceil(0.95 * times.length) - 1],
  }
  for (const k of Object.keys(ok[0].metrics!))
    m[k] = ok.reduce((n, r) => n + r.metrics![k], 0) / ok.length
  return m
}
export const rulesSchema = z.object({
  rules: z
    .array(
      z.object({
        metric: z.string().min(1),
        type: z.enum(['min', 'max', 'max_drop', 'max_increase_pct']),
        value: z.number(),
      }),
    )
    .min(1)
    .max(100),
})
export const defaults = {
  rules: [
    { metric: 'ndcg@10', type: 'min', value: 0.6 },
    { metric: 'recall@5', type: 'max_drop', value: 0.02 },
    { metric: 'p95_ms', type: 'max_increase_pct', value: 50 },
    { metric: 'error_rate', type: 'max', value: 0.01 },
  ],
}
export function gate(a: Metrics, b: Metrics, input: unknown) {
  const checks = rulesSchema.parse(input).rules.map((rule) => {
    const { metric, type, value: v } = rule,
      x = a[metric],
      y = b[metric]
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('Missing metric ' + metric)
    const passed =
      type === 'min'
        ? y >= v
        : type === 'max'
          ? y <= v
          : type === 'max_drop'
            ? x - y <= v + 1e-12
            : y <= x * (1 + v / 100) + 1e-12
    return { ...rule, baseline: x, candidate: y, passed }
  })
  return { passed: checks.every((c) => c.passed), checks }
}
export function compare(a: any, b: any) {
  if (a.dataset !== b.dataset) throw Error('Choose runs from the same dataset version.')
  if (
    !a.metrics ||
    !b.metrics ||
    ![a, b].every((x) => ['completed', 'completed_with_errors'].includes(x.status))
  )
    throw Error('Both runs must be complete.')
  const index = new Map<string, any>(b.cases.map((c: any) => [c.query, c]))
  if (a.cases.length !== index.size) throw Error('Different query sets')
  const claims = a.cases.map((c: any) => {
    const d = index.get(c.query)
    if (!d) throw Error('Different query sets')
    const x = c.metrics?.mrr,
      y = d.metrics?.mrr
    return {
      query: c.query,
      body: c.body,
      x,
      y,
      change:
        x == null || y == null
          ? 'Unscored'
          : Math.abs(y - x) < 1e-9
            ? 'Unchanged'
            : y > x
              ? 'Improved'
              : 'Regressed',
    }
  })
  const deltas = Object.keys(a.metrics)
    .filter((k) => Object.hasOwn(b.metrics, k))
    .map((metric) => {
      const x = a.metrics[metric],
        y = b.metrics[metric]
      return { metric, x, y, delta: y - x, pct: x ? ((y - x) * 100) / x : null }
    })
  return { claims, deltas }
}
export const rank = (a: Hit, b: Hit) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
