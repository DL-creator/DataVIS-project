import type { ExploreFilters as FilterValues } from '../types'

interface ExploreFilterPanelProps {
  filters: FilterValues
  filteredTotal: number
  filteredFinished: number
  filteredUnfinished: number
  minSupport: number
  defaultStepCount: number
  onChange: (filters: FilterValues) => void
  onReset: () => void
}

export function ExploreFilterPanel({
  filters,
  filteredTotal,
  filteredFinished,
  filteredUnfinished,
  minSupport,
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

  return (
    <section className="panel filter-panel" aria-label="Session filters">
      <div className="filter-reset-row">
        <button type="button" className="text-button" onClick={onReset}>Reset</button>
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
                value={filters.minSteps ?? 1}
                onChange={(event) => {
                  const raw = event.target.value
                  onChange({
                    ...filters,
                    minSteps: raw === '' ? null : Math.max(1, Number(raw)),
                  })
                }}
              />
            </label>
            <label>
              <span>Max</span>
              <input
                type="number"
                min={1}
                value={filters.maxSteps ?? Math.max(1, defaultStepCount)}
                onChange={(event) => {
                  const raw = event.target.value
                  onChange({
                    ...filters,
                    maxSteps: raw === '' ? null : Math.max(1, Number(raw)),
                  })
                }}
              />
            </label>
          </div>
        </div>

        <div className="filter-group filter-pair-group" role="group" aria-label="Backtracking">
          <span className="filter-group-title">Backtracking</span>
          <select
            aria-label="Backtracking presence"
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

        <div className="filter-group" role="group" aria-label="Minimum transition sessions">
          <span className="filter-group-title">Min transition sessions</span>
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
          <span className="field-hint">Hides step transitions below this support.</span>
        </div>

        <details className="more-filters">
          <summary>
            More filters
            {amountFiltersActive ? <span className="filter-active-indicator">Active</span> : null}
          </summary>
          <div className="more-filters-body">
            <div className="filter-group" role="group" aria-label="Backtrack amount">
              <span className="filter-group-title">Backtracks</span>
              <div className="filter-inline-controls">
                <label>
                  <span>Min</span>
                  <input
                    type="number"
                    min={0}
                    value={filters.minBackClicks}
                    onChange={(event) => {
                      const min = Math.max(0, Number(event.target.value) || 0)
                      const max = filters.maxBackClicks !== null && filters.maxBackClicks < min
                        ? min
                        : filters.maxBackClicks
                      onChange({ ...filters, minBackClicks: min, maxBackClicks: max })
                    }}
                  />
                </label>
                <label>
                  <span>Max</span>
                  <input
                    type="number"
                    min={0}
                    placeholder="Any"
                    value={filters.maxBackClicks ?? ''}
                    onChange={(event) => {
                      const raw = event.target.value
                      if (raw === '') {
                        onChange({ ...filters, maxBackClicks: null })
                        return
                      }
                      const max = Math.max(0, Number(raw))
                      onChange({
                        ...filters,
                        minBackClicks: Math.min(filters.minBackClicks, max),
                        maxBackClicks: max,
                      })
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="filter-group" role="group" aria-label="Revisit amount">
              <span className="filter-group-title">Revisits</span>
              <div className="filter-inline-controls">
                <label>
                  <span>Min</span>
                  <input
                    type="number"
                    min={0}
                    value={filters.minRevisits}
                    onChange={(event) => {
                      const min = Math.max(0, Number(event.target.value) || 0)
                      const max = filters.maxRevisits !== null && filters.maxRevisits < min
                        ? min
                        : filters.maxRevisits
                      onChange({ ...filters, minRevisits: min, maxRevisits: max })
                    }}
                  />
                </label>
                <label>
                  <span>Max</span>
                  <input
                    type="number"
                    min={0}
                    placeholder="Any"
                    value={filters.maxRevisits ?? ''}
                    onChange={(event) => {
                      const raw = event.target.value
                      if (raw === '') {
                        onChange({ ...filters, maxRevisits: null })
                        return
                      }
                      const max = Math.max(0, Number(raw))
                      onChange({
                        ...filters,
                        minRevisits: Math.min(filters.minRevisits, max),
                        maxRevisits: max,
                      })
                    }}
                  />
                </label>
              </div>
            </div>
          </div>
        </details>
      </div>

      <p className="filter-summary-line">
        Showing <strong>{filteredTotal.toLocaleString()}</strong> filtered sessions
        ({filteredFinished.toLocaleString()} finished, {filteredUnfinished.toLocaleString()} unfinished).
        Filters are conjunctive; detailed routes are exported for pairs with at least {minSupport}{' '}
        resolvable sessions.
      </p>
    </section>
  )
}
