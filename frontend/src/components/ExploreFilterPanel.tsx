import type { ExploreFilters as FilterValues } from '../types'

export interface FilterPanelNote {
  label: string
  tone: 'good' | 'warn' | 'neutral'
  title?: string
}

interface ExploreFilterPanelProps {
  filters: FilterValues
  filteredTotal: number
  filteredFinished: number
  filteredUnfinished: number
  pairTotal: number | null
  defaultStepCount: number
  notes: FilterPanelNote[]
  onChange: (filters: FilterValues) => void
  onReset: () => void
}

interface AmountInputsProps {
  label: string
  min: number
  max: number | null
  onChange: (min: number, max: number | null) => void
}

function AmountInputs({ label, min, max, onChange }: AmountInputsProps) {
  return (
    <>
      <input
        type="number"
        min={0}
        placeholder="0"
        aria-label={`Minimum ${label}`}
        title={`Minimum ${label}`}
        value={min}
        onChange={(event) => {
          const nextMin = Math.max(0, Number(event.target.value) || 0)
          onChange(nextMin, max !== null && max < nextMin ? nextMin : max)
        }}
      />
      <span aria-hidden="true">–</span>
      <input
        type="number"
        min={0}
        placeholder="Any"
        aria-label={`Maximum ${label}`}
        title={`Maximum ${label}`}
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
    </>
  )
}

export function ExploreFilterPanel({
  filters,
  filteredTotal,
  filteredFinished,
  filteredUnfinished,
  pairTotal,
  defaultStepCount,
  notes,
  onChange,
  onReset,
}: ExploreFilterPanelProps) {
  function toggleStatus(status: 'finished' | 'unfinished') {
    const statuses = filters.statuses.includes(status)
      ? filters.statuses.filter((item) => item !== status)
      : [...filters.statuses, status]
    onChange({ ...filters, statuses })
  }

  function setStepLimit(key: 'minSteps' | 'maxSteps', raw: string) {
    onChange({ ...filters, [key]: raw === '' ? null : Math.max(1, Number(raw)) })
  }

  const showPairTotal = pairTotal !== null && pairTotal !== filteredTotal

  return (
    <section className="panel filter-panel" aria-label="Session filters">
      <div className="filter-summary-row">
        <p className="filter-count" role="status">
          <strong>{filteredTotal.toLocaleString()}</strong>
          {showPairTotal ? <> of {pairTotal.toLocaleString()}</> : null}
          {' '}{filteredTotal === 1 ? 'session' : 'sessions'}
          <span>
            {filteredFinished.toLocaleString()} finished · {filteredUnfinished.toLocaleString()} unfinished
          </span>
          {notes.map((note) => (
            <span
              key={note.label}
              className={`filter-note is-${note.tone}`}
              title={note.title}
            >
              {note.label}
            </span>
          ))}
        </p>
        <button type="button" className="text-button" onClick={onReset}>Reset</button>
      </div>

      <div className="filter-row">
        <div className="filter-field" role="group" aria-label="Outcome">
          <span className="filter-field-title">Outcome</span>
          <div className="filter-checks">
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
        </div>

        <div className="filter-field" role="group" aria-label="Steps">
          <span className="filter-field-title">Steps</span>
          <div className="filter-range">
            <input
              type="number"
              min={1}
              placeholder="1"
              aria-label="Minimum steps"
              value={filters.minSteps ?? ''}
              onChange={(event) => setStepLimit('minSteps', event.target.value)}
            />
            <span aria-hidden="true">–</span>
            <input
              type="number"
              min={1}
              placeholder={String(Math.max(1, defaultStepCount))}
              aria-label="Maximum steps"
              value={filters.maxSteps ?? ''}
              onChange={(event) => setStepLimit('maxSteps', event.target.value)}
            />
          </div>
        </div>

        <div className="filter-field" role="group" aria-label="Back clicks">
          <span className="filter-field-title">Back clicks · count per session</span>
          <div className="filter-range">
            <select
              aria-label="Back click presence"
              value={filters.backtracking}
              onChange={(event) => onChange({
                ...filters,
                backtracking: event.target.value as FilterValues['backtracking'],
              })}
            >
              <option value="all">Any</option>
              <option value="with">With</option>
              <option value="without">Without</option>
            </select>
            <AmountInputs
              label="back clicks per session"
              min={filters.minBackClicks}
              max={filters.maxBackClicks}
              onChange={(minBackClicks, maxBackClicks) => onChange({
                ...filters,
                minBackClicks,
                maxBackClicks,
              })}
            />
          </div>
        </div>

        <div className="filter-field" role="group" aria-label="Revisits">
          <span className="filter-field-title">Revisits · count per session</span>
          <div className="filter-range">
            <select
              aria-label="Revisit presence"
              value={filters.revisits}
              onChange={(event) => onChange({
                ...filters,
                revisits: event.target.value as FilterValues['revisits'],
              })}
            >
              <option value="all">Any</option>
              <option value="with">With</option>
              <option value="without">Without</option>
            </select>
            <AmountInputs
              label="revisits per session"
              min={filters.minRevisits}
              max={filters.maxRevisits}
              onChange={(minRevisits, maxRevisits) => onChange({
                ...filters,
                minRevisits,
                maxRevisits,
              })}
            />
          </div>
        </div>
      </div>
    </section>
  )
}
