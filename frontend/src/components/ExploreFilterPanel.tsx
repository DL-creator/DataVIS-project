import type { ArticleOption, ExploreFilters as FilterValues, PairCount } from '../types'
import { FilterChip, FilterToolbar } from './FilterToolbar'
import { PairSelector } from './PairSelector'
import { articleLabel } from '../lib/sessionRecords'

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
  open: boolean
  onToggleOpen: () => void
  onChange: (filters: FilterValues) => void
  onReset: () => void
  pairCount: PairCount | null
  onChangePair: (startId: number | null, targetId: number | null) => void
  selectionStartId: number | null
  selectionTargetId: number | null
  options: ArticleOption[]
  startOptions: ArticleOption[]
  targetOptions: ArticleOption[]
}

function describeRange(label: string, min: number | null, max: number | null): string | null {
  const low = min !== null && min > 0 ? min : null
  if (low === null && max === null) return null
  if (low !== null && max !== null) return `${label} ${low}–${max}`
  return low !== null ? `${label} ≥ ${low}` : `${label} ≤ ${max}`
}

/** Compact, human-readable list of the filters that differ from "show everything". */
export function describeActiveFilters(filters: FilterValues): string[] {
  const parts: Array<string | null> = []
  const finished = filters.statuses.includes('finished')
  const unfinished = filters.statuses.includes('unfinished')
  if (finished !== unfinished) parts.push(finished ? 'Finished only' : 'Unfinished only')
  else if (!finished && !unfinished) parts.push('No outcome selected')
  parts.push(describeRange('Steps', filters.minSteps, filters.maxSteps))
  if (filters.backtracking !== 'all') parts.push(`${filters.backtracking === 'with' ? 'With' : 'Without'} back clicks`)
  parts.push(describeRange('Back clicks', filters.minBackClicks, filters.maxBackClicks))
  if (filters.revisits !== 'all') parts.push(`${filters.revisits === 'with' ? 'With' : 'Without'} revisits`)
  parts.push(describeRange('Revisits', filters.minRevisits, filters.maxRevisits))
  return parts.filter((part): part is string => part !== null)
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
  open,
  onToggleOpen,
  onChange,
  onReset,
  pairCount,
  onChangePair,
  selectionStartId,
  selectionTargetId,
  options,
  startOptions,
  targetOptions,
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
  const activeFilters = describeActiveFilters(filters)

  return (
    <FilterToolbar
      id="explore-filters"
      open={open}
      onToggle={onToggleOpen}
      ariaLabel="Session filters"
      status={(
        <>
          <p className="filter-count" role="status">
            <strong>{filteredTotal.toLocaleString()}</strong>
            {showPairTotal ? <> of {pairTotal.toLocaleString()}</> : null}
            {' '}{filteredTotal === 1 ? 'session' : 'sessions'}
            <span>
              {filteredFinished.toLocaleString()} finished · {filteredUnfinished.toLocaleString()} unfinished
            </span>
          </p>
          {notes.map((note) => (
            <FilterChip key={note.label} tone={note.tone} title={note.title}>{note.label}</FilterChip>
          ))}
        </>
      )}
      collapsedSummary={selectionStartId !== null || selectionTargetId !== null ? (
        <span>
          {selectionStartId !== null && selectionTargetId !== null ? (
            `${articleLabel(options, selectionStartId)} → ${articleLabel(options, selectionTargetId)}`
          ) : ''} ·
          {filteredTotal.toLocaleString()} of {pairTotal?.toLocaleString() ?? '—'} sessions ·
          {filteredFinished.toLocaleString()} finished · {filteredUnfinished.toLocaleString()} unfinished
        </span>
      ) : (
        activeFilters.map((label) => (
          <FilterChip key={label} tone="warn">{label}</FilterChip>
        ))
      )}
      actions={<button type="button" className="text-button" onClick={onReset}>Reset</button>}
    >
      <div className="filter-row">
        <PairSelector
          options={options}
          startOptions={startOptions}
          targetOptions={targetOptions}
          showSwap={false}
          compact={false}
          selection={{ startId: selectionStartId, targetId: selectionTargetId }}
          pairCount={pairCount}
          onChange={onChangePair}
        />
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
          <span className="filter-field-title">Back clicks per session</span>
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
          <span className="filter-field-title">Revisits per session</span>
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
    </FilterToolbar>
  )
}