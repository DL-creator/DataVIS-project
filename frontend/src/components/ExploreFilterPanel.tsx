import type { ExploreFilters as FilterValues } from '../types'

interface ExploreFilterPanelProps {
  filters: FilterValues
  filteredTotal: number
  filteredFinished: number
  filteredUnfinished: number
  defaultStepCount: number
  onChange: (filters: FilterValues) => void
  onReset: () => void
}

interface AmountRangeProps {
  label: string
  min: number
  max: number | null
  onChange: (min: number, max: number | null) => void
}

function AmountRange({ label, min, max, onChange }: AmountRangeProps) {
  return (
    <div className="filter-group" role="group" aria-label={label}>
      <span className="filter-group-title">{label}</span>
      <div className="filter-inline-controls">
        <label>
          <span>Min</span>
          <input
            type="number"
            min={0}
            value={min}
            onChange={(event) => {
              const nextMin = Math.max(0, Number(event.target.value) || 0)
              onChange(nextMin, max !== null && max < nextMin ? nextMin : max)
            }}
          />
        </label>
        <label>
          <span>Max</span>
          <input
            type="number"
            min={0}
            placeholder="Any"
            value={max ?? ''}
            onChange={(event) => {
              const raw = event.target.value
              if (raw === '') {
                onChange(min, null)
                return
              }
              const nextMax = Math.max(0, Number(raw))
              onChange(Math.min(min, nextMax), nextMax)
            }}
          />
        </label>
      </div>
    </div>
  )
}

export function ExploreFilterPanel({
  filters,
  filteredTotal,
  filteredFinished,
  filteredUnfinished,
  defaultStepCount,
  onChange,
  onReset,
}: ExploreFilterPanelProps) {
  const amountFiltersActive =
    filters.minBackClicks > 0
    || filters.maxBackClicks !== null
    || filters.minRevisits > 0
    || filters.maxRevisits !== null

  function toggleStatus(status: 'finished' | 'unfinished') {
    const statuses = filters.statuses.includes(status)
      ? filters.statuses.filter((item) => item !== status)
      : [...filters.statuses, status]
    onChange({ ...filters, statuses })
  }

  function setStepLimit(key: 'minSteps' | 'maxSteps', raw: string) {
    onChange({ ...filters, [key]: raw === '' ? null : Math.max(1, Number(raw)) })
  }

  return (
    <section className="panel filter-panel" aria-label="Session and display filters">
      <div className="filter-reset-row">
        <p className="filter-count" role="status">
          <strong>{filteredTotal.toLocaleString()}</strong>{' '}
          {filteredTotal === 1 ? 'session' : 'sessions'}
          <span>
            {filteredFinished.toLocaleString()} finished, {filteredUnfinished.toLocaleString()} unfinished
          </span>
        </p>
        <button type="button" className="text-button" onClick={onReset}>Reset filters</button>
      </div>

      <div className="filter-grid explore-filter-grid">
        <div className="filter-group" role="group" aria-label="Outcome">
          <span className="filter-group-title">Outcome</span>
          <label>
            <input
              type="checkbox"
              checked={filters.statuses.includes('finished')}
              onChange={() => toggleStatus('finished')}
            />
            Finished
          </label>
          <label>
            <input
              type="checkbox"
              checked={filters.statuses.includes('unfinished')}
              onChange={() => toggleStatus('unfinished')}
            />
            Unfinished
          </label>
        </div>

        <div className="filter-group" role="group" aria-label="Steps">
          <span className="filter-group-title">Steps</span>
          <div className="filter-inline-controls">
            <label>
              <span>Min</span>
              <input
                type="number"
                min={1}
                placeholder="1"
                value={filters.minSteps ?? ''}
                onChange={(event) => setStepLimit('minSteps', event.target.value)}
              />
            </label>
            <label>
              <span>Max</span>
              <input
                type="number"
                min={1}
                placeholder={String(Math.max(1, defaultStepCount))}
                value={filters.maxSteps ?? ''}
                onChange={(event) => setStepLimit('maxSteps', event.target.value)}
              />
            </label>
          </div>
        </div>

        <div className="filter-group filter-pair-group" role="group" aria-label="Back clicks">
          <span className="filter-group-title">Back clicks</span>
          <select
            aria-label="Back click presence"
            value={filters.backtracking}
            onChange={(event) => onChange({
              ...filters,
              backtracking: event.target.value as FilterValues['backtracking'],
            })}
          >
            <option value="all">All sessions</option>
            <option value="with">With back clicks</option>
            <option value="without">Without back clicks</option>
          </select>
        </div>

        <div className="filter-group filter-pair-group" role="group" aria-label="Revisits">
          <span className="filter-group-title">Revisits</span>
          <select
            aria-label="Revisit presence"
            value={filters.revisits}
            onChange={(event) => onChange({
              ...filters,
              revisits: event.target.value as FilterValues['revisits'],
            })}
          >
            <option value="all">All sessions</option>
            <option value="with">With revisits</option>
            <option value="without">Without revisits</option>
          </select>
        </div>

        <details className="more-filters">
          <summary>
            More filters
            {amountFiltersActive ? <span className="filter-active-indicator">Active</span> : null}
          </summary>
          <div className="more-filters-body">
            <AmountRange
              label="Back clicks per session"
              min={filters.minBackClicks}
              max={filters.maxBackClicks}
              onChange={(minBackClicks, maxBackClicks) => onChange({
                ...filters,
                minBackClicks,
                maxBackClicks,
              })}
            />
            <AmountRange
              label="Revisits per session"
              min={filters.minRevisits}
              max={filters.maxRevisits}
              onChange={(minRevisits, maxRevisits) => onChange({
                ...filters,
                minRevisits,
                maxRevisits,
              })}
            />
          </div>
        </details>
      </div>

      <div className="filter-display-row">
        <div className="filter-scope-heading is-display">
          <span>Diagram only</span>
          <small>Session counts stay the same.</small>
        </div>
        <div className="filter-group" role="group" aria-label="Minimum transition sessions">
          <label>
            Hide transitions in fewer than
            <input
              type="number"
              aria-label="Minimum transition sessions"
              min={1}
              value={filters.minTransitionSessions}
              onChange={(event) => onChange({
                ...filters,
                minTransitionSessions: Math.max(1, Number(event.target.value) || 1),
              })}
            />
            sessions
          </label>
        </div>
      </div>
    </section>
  )
}
