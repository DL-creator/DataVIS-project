import type { SessionRecord } from '../types'

interface ComparisonMetricsProps {
  primary: SessionRecord
  comparison: SessionRecord
}

interface MetricRow {
  label: string
  primary: string
  comparison: string
  note?: string
}

function numberOrDash(value: number | string | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toLocaleString()
}

function statusLabel(record: SessionRecord): string {
  return record.status === 'finished' ? 'finished' : 'unfinished'
}

export function ComparisonMetrics({ primary, comparison }: ComparisonMetricsProps) {
  const rows: MetricRow[] = [
    { label: 'Status', primary: statusLabel(primary), comparison: statusLabel(comparison) },
    { label: 'Raw actions', primary: numberOrDash(primary.rawLength), comparison: numberOrDash(comparison.rawLength) },
    { label: 'Effective steps', primary: numberOrDash(primary.effectiveLength), comparison: numberOrDash(comparison.effectiveLength) },
    { label: 'Back clicks', primary: numberOrDash(primary.backClicks), comparison: numberOrDash(comparison.backClicks) },
    { label: 'Raw revisits', primary: numberOrDash(primary.rawRevisits), comparison: numberOrDash(comparison.rawRevisits) },
    { label: 'Effective revisits', primary: numberOrDash(primary.effectiveRevisits), comparison: numberOrDash(comparison.effectiveRevisits) },
    { label: 'Initial distance', primary: numberOrDash(primary.initialDistance), comparison: numberOrDash(comparison.initialDistance) },
    { label: 'Current distance', primary: numberOrDash(primary.currentDistance), comparison: numberOrDash(comparison.currentDistance) },
    { label: 'Progress', primary: numberOrDash(primary.progress), comparison: numberOrDash(comparison.progress) },
    {
      label: 'Excess steps',
      primary: numberOrDash(primary.excessSteps),
      comparison: numberOrDash(comparison.excessSteps),
      note: primary.excessUndefinedReason ?? comparison.excessUndefinedReason ?? undefined,
    },
    { label: 'Rating', primary: numberOrDash(primary.rating), comparison: numberOrDash(comparison.rating) },
  ]

  return (
    <section className="panel compare-metrics" aria-labelledby="compare-metrics-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">C3</p>
          <h2 id="compare-metrics-title">Comparable session metrics</h2>
        </div>
        <span className="badge">Same task</span>
      </div>
      <div className="metric-table-scroll">
        <table className="metric-table">
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th scope="col">A · {primary.id}</th>
              <th scope="col">B · {comparison.id}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.primary}</td>
                <td>{row.comparison}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="footnote">
        {rows.find((row) => row.note)?.note
          ?? 'Excess steps appear only where the source session defines them. “—” means undefined.'}
      </p>
    </section>
  )
}
