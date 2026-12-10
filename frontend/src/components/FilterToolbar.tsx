import type { ReactNode } from 'react'

export type FilterChipTone = 'neutral' | 'good' | 'warn'

interface FilterChipProps {
  tone?: FilterChipTone
  title?: string
  children: ReactNode
}

/** Small status / summary label used in every filter toolbar. */
export function FilterChip({ tone = 'neutral', title, children }: FilterChipProps) {
  return <span className={`filter-chip is-${tone}`} title={title}>{children}</span>
}

interface FilterToolbarProps {
  /** Unique id; the collapsible region gets `${id}-fields` so aria-controls resolves. */
  id: string
  open: boolean
  onToggle: () => void
  /** Always visible next to the toggle (counts, warnings). */
  status?: ReactNode
  /** Visible only while collapsed: a compact description of the active filters. */
  collapsedSummary?: ReactNode
  /** Right-aligned buttons, always visible. */
  actions?: ReactNode
  /** The filter fields; rendered only while open. */
  children?: ReactNode
  ariaLabel?: string
}

/**
 * One collapse/expand pattern for the Patterns, Compare and Explore filters:
 * a chevron + "Filters" toggle on the left, status and (when collapsed) an active-filter summary
 * in the middle, actions on the right, and the fields underneath.
 */
export function FilterToolbar({
  id, open, onToggle, status, collapsedSummary, actions, children, ariaLabel = 'Filters',
}: FilterToolbarProps) {
  const fieldsId = `${id}-fields`
  return (
    <div className="filter-toolbar" role="group" aria-label={ariaLabel}>
      <div className="filter-toolbar-head">
        <button
          type="button"
          className="filter-toggle"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={fieldsId}
        >
          <span className={`filter-chevron${open ? ' is-open' : ''}`} aria-hidden="true" />
          Filters
        </button>
        <div className="filter-toolbar-status">
          {status}
          {!open ? collapsedSummary : null}
        </div>
        {actions ? <div className="filter-toolbar-actions">{actions}</div> : null}
      </div>
      {open ? <div id={fieldsId} className="filter-toolbar-fields">{children}</div> : null}
    </div>
  )
}
