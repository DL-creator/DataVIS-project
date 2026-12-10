import { useId, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import type {
  CompareMetricDefinition,
  CompareStepAggregation,
  CompareStepSupport,
  OpportunityChoicePoint,
  StepPoint,
} from '../lib/compareNavigation'
import { COMPARE_METRIC_BY_KEY } from '../lib/compareNavigation'
import {
  actionRangeContains,
  actionTicks,
  fractionToStep,
  isFullActionDomain,
  normalizeActionRange,
  stepToFraction,
} from '../lib/compareInteraction'
import type { ActionRange } from '../lib/compareInteraction'
import { AXIS_TICK_FONT_SIZE, AXIS_TITLE_FONT_SIZE } from '../lib/chartTheme'
import { formatFixed } from '../lib/sessionAttributes'

export const GROUP_COLORS = {
  a: '#1f5d87',
  b: '#b8541c',
} as const

const CHART_WIDTH = 820
const CHART_HEIGHT = 188
const MARGIN = { top: 16, right: 16, bottom: 40, left: 54 }
const PLOT_WIDTH = CHART_WIDTH - MARGIN.left - MARGIN.right
const SUPPORT_HEIGHT = 116
const OPPORTUNITY_HEIGHT = 178

function niceCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 1
  }
  const exponent = Math.floor(Math.log10(value))
  const base = 10 ** exponent
  const fraction = value / base
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10
  return niceFraction * base
}

function stepX(step: number, range: ActionRange): number {
  return MARGIN.left + stepToFraction(step, range) * PLOT_WIDTH
}

function svgFraction(event: ReactMouseEvent<SVGSVGElement>): number {
  const rect = event.currentTarget.getBoundingClientRect()
  const x = ((event.clientX - rect.left) / rect.width) * CHART_WIDTH
  return PLOT_WIDTH > 0 ? (x - MARGIN.left) / PLOT_WIDTH : 0
}

interface BrushInteraction {
  preview: ActionRange | null
  onMouseDown: (event: ReactMouseEvent<SVGSVGElement>) => void
  onMouseMove: (event: ReactMouseEvent<SVGSVGElement>) => void
  onMouseUp: (event: ReactMouseEvent<SVGSVGElement>) => void
  onMouseLeave: () => void
  onClick: (event: ReactMouseEvent<SVGSVGElement>) => void
  onKeyDown: (event: React.KeyboardEvent<SVGSVGElement>) => void
}

/**
 * Pointer interaction for action-index charts:
 * - hover updates linked highlight
 * - horizontal drag previews an interval and commits it on release (brush-to-zoom)
 * - click selects a single action index for details
 * - Escape cancels an active drag
 * A small pixel threshold distinguishes clicks from drags.
 */
function useChartBrush(
  range: ActionRange,
  onSelectStep: (step: number) => void,
  onHoverStep: (step: number | null) => void,
  onBrush: (range: ActionRange) => void,
): BrushInteraction {
  const [preview, setPreview] = useState<ActionRange | null>(null)
  const anchorRef = useRef<number | null>(null)
  const pointerStartXRef = useRef<number | null>(null)
  const draggedRef = useRef(false)
  const suppressClickRef = useRef(false)
  const DRAG_THRESHOLD_PX = 4

  function stepAt(event: ReactMouseEvent<SVGSVGElement>): number {
    return fractionToStep(svgFraction(event), range)
  }

  function cancelDrag() {
    anchorRef.current = null
    pointerStartXRef.current = null
    draggedRef.current = false
    suppressClickRef.current = false
    setPreview(null)
  }

  function commit(current: number | null): void {
    const anchor = anchorRef.current
    anchorRef.current = null
    pointerStartXRef.current = null
    if (anchor === null) {
      setPreview(null)
      return
    }
    const target = current === null ? anchor : current
    const next = normalizeActionRange(anchor, target, range.end)
    if (draggedRef.current && next.end > next.start) {
      onBrush(next)
      suppressClickRef.current = true
    }
    draggedRef.current = false
    setPreview(null)
  }

  return {
    preview,
    onMouseDown(event) {
      if (event.button !== 0) return
      const step = stepAt(event)
      anchorRef.current = step
      pointerStartXRef.current = event.clientX
      draggedRef.current = false
      suppressClickRef.current = false
      setPreview({ start: step, end: step })
      onHoverStep(step)
    },
    onMouseMove(event) {
      const step = stepAt(event)
      onHoverStep(step)
      const anchor = anchorRef.current
      if (anchor !== null) {
        const startX = pointerStartXRef.current
        if (startX !== null && Math.abs(event.clientX - startX) >= DRAG_THRESHOLD_PX) {
          draggedRef.current = true
        }
        if (step !== anchor) {
          // Keep step-level fallback for keyboard-like/very small SVGs.
          draggedRef.current = draggedRef.current || Math.abs(step - anchor) > 0
        }
        setPreview(normalizeActionRange(anchor, step, range.end))
      }
    },
    onMouseUp(event) {
      commit(stepAt(event))
    },
    onMouseLeave() {
      onHoverStep(null)
      if (anchorRef.current !== null) {
        commit(preview ? preview.end : null)
      }
    },
    onClick(event) {
      if (suppressClickRef.current) {
        suppressClickRef.current = false
        return
      }
      onSelectStep(stepAt(event))
    },
    onKeyDown(event) {
      if (event.key === 'Escape' && anchorRef.current !== null) {
        event.preventDefault()
        cancelDrag()
      }
    },
  }
}

function BrushRegion({
  brush = null,
  range,
  height,
}: {
  brush?: ActionRange | null
  range: ActionRange
  height: number
}) {
  if (!brush) {
    return null
  }
  const rawLeft = stepX(brush.start, range)
  const rawRight = stepX(brush.end, range)
  const left = Math.max(MARGIN.left, Math.min(MARGIN.left + PLOT_WIDTH, rawLeft))
  const right = Math.max(MARGIN.left, Math.min(MARGIN.left + PLOT_WIDTH, rawRight))
  const width = Math.max(1, right - left)
  return (
    <g pointerEvents="none">
      <rect x={left} y={MARGIN.top} width={width} height={height} fill="#1f5d87" opacity={0.1} />
      <line x1={left} x2={left} y1={MARGIN.top} y2={MARGIN.top + height} stroke="#1f5d87" strokeOpacity={0.45} />
      <line x1={left + width} x2={left + width} y1={MARGIN.top} y2={MARGIN.top + height} stroke="#1f5d87" strokeOpacity={0.45} />
    </g>
  )
}

function valueOf(
  point: StepPoint | undefined,
  definition: CompareMetricDefinition,
  aggregation: CompareStepAggregation,
): number | null {
  if (!point) {
    return null
  }
  return definition.supportsMedian && aggregation === 'median' ? point.median : point.mean
}

function formatValue(definition: CompareMetricDefinition, value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—'
  }
  if (definition.unit === 'share') {
    return `${formatFixed(value * 100, value === 0 || value === 1 ? 0 : 1)}%`
  }
  if (definition.unit === 'words') {
    return value >= 1000 ? `${formatFixed(value / 1000, 1)}k` : Math.round(value).toLocaleString()
  }
  return Math.abs(value) >= 10 ? Math.round(value).toLocaleString() : formatFixed(value, 1)
}

interface ChartDomain {
  maximum: number
  ticks: number[]
}

function chartDomain(
  pointsA: StepPoint[],
  pointsB: StepPoint[],
  definition: CompareMetricDefinition,
  aggregation: CompareStepAggregation,
  minSupport: number,
): ChartDomain {
  if (definition.unit === 'share') {
    return { maximum: 1, ticks: [0, 0.5, 1] }
  }
  let maximum = 0
  for (const point of [...pointsA, ...pointsB]) {
    if (point.count < minSupport) {
      continue
    }
    const value = valueOf(point, definition, aggregation)
    if (value !== null && Number.isFinite(value)) {
      maximum = Math.max(maximum, value)
    }
  }
  const top = niceCeil(Math.max(1, maximum))
  return { maximum: top, ticks: [0, top / 2, top] }
}

function lineSegments(
  points: StepPoint[],
  range: ActionRange,
  maximum: number,
  definition: CompareMetricDefinition,
  aggregation: CompareStepAggregation,
  minSupport: number,
): string[] {
  const height = CHART_HEIGHT - MARGIN.top - MARGIN.bottom
  const segments: string[] = []
  let current: string[] = []
  const y = (value: number) => MARGIN.top + height - (value / maximum) * height
  for (const point of points) {
    const raw = point.count >= minSupport ? valueOf(point, definition, aggregation) : null
    if (raw === null || !Number.isFinite(raw)) {
      if (current.length > 0) {
        segments.push(`M${current.join('L')}`)
        current = []
      }
      continue
    }
    const value = definition.unit === 'share' ? Math.max(0, Math.min(1, raw)) : raw
    current.push(`${stepX(point.step, range)},${y(value)}`)
  }
  if (current.length > 0) {
    segments.push(`M${current.join('L')}`)
  }
  return segments
}

function ChartAxes({
  maximum,
  ticks,
  unit,
  yLabel,
}: {
  maximum: number
  ticks: number[]
  unit: CompareMetricDefinition['unit']
  yLabel?: string
}) {
  const height = CHART_HEIGHT - MARGIN.top - MARGIN.bottom
  const titleX = MARGIN.left / 2
  const titleY = MARGIN.top + height / 2
  return (
    <>
      {yLabel && (
        <text
          className="axis-title"
          x={titleX}
          y={titleY}
          textAnchor="middle"
          fontSize={AXIS_TITLE_FONT_SIZE}
          fill="#7b8a96"
          transform={`rotate(-90 ${titleX} ${titleY})`}
        >
          {yLabel}
        </text>
      )}
      {ticks.map((tick) => {
        const y = MARGIN.top + height - (tick / maximum) * height
        const label = unit === 'share' ? `${Math.round(tick * 100)}%` : String(tick)
        return (
          <g key={tick}>
            <line
              x1={MARGIN.left}
              x2={CHART_WIDTH - MARGIN.right}
              y1={y}
              y2={y}
              stroke="#e3e9ee"
              strokeWidth={1}
            />
            <text x={MARGIN.left - 8} y={y + 3} textAnchor="end" fontSize={AXIS_TICK_FONT_SIZE} fill="#5d6d7b">
              {label}
            </text>
          </g>
        )
      })}
    </>
  )
}

function StepAxis({ range, height, label }: { range: ActionRange; height: number; label?: string }) {
  const ticks = actionTicks(range)
  const baseline = height - MARGIN.bottom
  const tickY = baseline + 14
  const titleY = baseline + 30
  return (
    <>
      <line
        x1={MARGIN.left}
        x2={CHART_WIDTH - MARGIN.right}
        y1={baseline}
        y2={baseline}
        stroke="#bcc8d1"
        strokeWidth={1}
      />
      {ticks.map((step) => (
        <text
          key={step}
          x={stepX(step, range)}
          y={tickY}
          textAnchor="middle"
          fontSize={AXIS_TICK_FONT_SIZE}
          fill="#5d6d7b"
        >
          {step}
        </text>
      ))}
      <text
        className="axis-title"
        x={(MARGIN.left + CHART_WIDTH - MARGIN.right) / 2}
        y={titleY}
        textAnchor="middle"
        fontSize={AXIS_TITLE_FONT_SIZE}
        fill="#7b8a96"
      >
        {label ?? 'navigation step'}
      </text>
    </>
  )
}

interface CompareLineChartProps {
  definition: CompareMetricDefinition
  pointsA: StepPoint[]
  pointsB: StepPoint[]
  domain: ActionRange
  aggregation: CompareStepAggregation
  minSupport: number
  selectedStep: number
  hoveredStep: number | null
  highlightedGroup: 'a' | 'b' | null
  brush?: ActionRange | null
  onSelectStep: (step: number) => void
  onHoverStep: (step: number | null) => void
  onBrush: (range: ActionRange) => void
  yLabel?: string
  isFirstClickConnectivity?: boolean
}

export function CompareLineChart({
  definition,
  pointsA,
  pointsB,
  domain,
  aggregation,
  minSupport,
  selectedStep,
  hoveredStep,
  highlightedGroup,
  brush = null,
  onSelectStep,
  onHoverStep,
  onBrush,
  isFirstClickConnectivity,
}: CompareLineChartProps) {
  const valueDomain = chartDomain(pointsA, pointsB, definition, aggregation, minSupport)
  const [showInfoTooltip, setShowInfoTooltip] = useState(false)
  const segmentsA = lineSegments(pointsA, domain, valueDomain.maximum, definition, aggregation, minSupport)
  const segmentsB = lineSegments(pointsB, domain, valueDomain.maximum, definition, aggregation, minSupport)
  const height = CHART_HEIGHT - MARGIN.top - MARGIN.bottom
  const y = (value: number) => MARGIN.top + height - (value / valueDomain.maximum) * height
  const opacityA = highlightedGroup === null || highlightedGroup === 'a' ? 1 : 0.18
  const opacityB = highlightedGroup === null || highlightedGroup === 'b' ? 1 : 0.18
  const aggregationLabel = aggregation === 'median' && definition.supportsMedian ? 'median' : 'mean'
  const brushInteraction = useChartBrush(domain, onSelectStep, onHoverStep, onBrush)
  const activeBrush = brushInteraction.preview ?? brush
  const clipId = `compare-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const showHover = hoveredStep !== null
    && hoveredStep !== selectedStep
    && actionRangeContains(domain, hoveredStep)
  const showSelected = selectedStep > 0 && actionRangeContains(domain, selectedStep)

  const hoveredPointA = pointsA.find((p) => p.step === hoveredStep)
  const hoveredPointB = pointsB.find((p) => p.step === hoveredStep)

  function formatTooltipValue(
    point: StepPoint | undefined,
    definition: CompareMetricDefinition,
    aggregation: CompareStepAggregation,
  ): string {
    if (!point) return '—'
    const value = valueOf(point, definition, aggregation)
    const count = point.count.toLocaleString()
    const formatted = formatValue(definition, value)
    if (definition.unit === 'share') {
      return `${formatted} (n=${count})`
    }
    return `${formatted} ${definition.unit} (n=${count})`
  }

  function dots(points: StepPoint[], color: string, opacity: number) {
    return points.flatMap((point) => {
      if (point.count < minSupport) {
        return []
      }
      const value = valueOf(point, definition, aggregation)
      if (value === null || !Number.isFinite(value)) {
        return []
      }
      const plotted = definition.unit === 'share' ? Math.max(0, Math.min(1, value)) : value
      return [
        <circle
          key={`${color}-${point.step}`}
          cx={stepX(point.step, domain)}
          cy={y(plotted)}
          r={point.step === selectedStep ? 3.4 : 2.4}
          fill={color}
          opacity={opacity}
        />,
      ]
    })
  }

  return (
    <figure className="compare-chart" style={{ position: 'relative' }}>
      <figcaption>
        <span>{definition.label}</span>
        {isFirstClickConnectivity && (
          <>
            <span
              onMouseEnter={() => setShowInfoTooltip(true)}
              onMouseLeave={() => setShowInfoTooltip(false)}
              title="Show first-click connectivity explanation"
              style={{ cursor: 'help', marginLeft: 4, fontWeight: 'bold' }}
            >
              ℹ
            </span>
            <div
              className="compare-tooltip"
              style={{
                position: 'absolute',
                left: 'calc(100% + 8px)',
                top: -4,
                display: showInfoTooltip ? 'block' : 'none',
                minWidth: 250,
                maxWidth: 300,
              }}
            >
              <div>
                The groups are defined by their first-click connectivity change. Differences in the direction of this change are therefore expected by construction. The magnitude of the change and subsequent navigation behaviour remain relevant for exploration.
              </div>
            </div>
          </>
        )}
        <small>{aggregationLabel} · {definition.unit}</small>
      </figcaption>
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        role="img"
        tabIndex={0}
        aria-label={`${definition.label}, ${aggregationLabel}, Group A and Group B by navigation step. Drag to zoom into an action interval.`}
        onMouseDown={brushInteraction.onMouseDown}
        onMouseMove={brushInteraction.onMouseMove}
        onMouseUp={brushInteraction.onMouseUp}
        onMouseLeave={brushInteraction.onMouseLeave}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          const clickX = event.clientX - rect.left
          const inPlottingArea = clickX >= MARGIN.left && clickX < MARGIN.left + PLOT_WIDTH
          if (inPlottingArea) {
            brushInteraction.onClick(event)
          }
        }}
        onKeyDown={brushInteraction.onKeyDown}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={MARGIN.left} y={MARGIN.top} width={PLOT_WIDTH} height={height} />
          </clipPath>
        </defs>
        <ChartAxes maximum={valueDomain.maximum} ticks={valueDomain.ticks} unit={definition.unit} yLabel={definition.shortLabel} />
        <BrushRegion brush={activeBrush} range={domain} height={height} />
        {showHover ? (
          <line
            x1={stepX(hoveredStep, domain)}
            x2={stepX(hoveredStep, domain)}
            y1={MARGIN.top}
            y2={MARGIN.top + height}
            stroke="#c7d2db"
            strokeDasharray="2 3"
          />
        ) : null}
        {showSelected ? (
          <line
            x1={stepX(selectedStep, domain)}
            x2={stepX(selectedStep, domain)}
            y1={MARGIN.top}
            y2={MARGIN.top + height}
            stroke="#6f8292"
            strokeDasharray="3 3"
          />
        ) : null}
        {showHover && (
          <div
            className="compare-tooltip"
            style={{
              left: stepX(hoveredStep, domain) - 80,
              top: 10,
            }}
          >
            <div>
              Navigation step {hoveredStep}
            </div>
            <div>
              - Group A: {formatTooltipValue(hoveredPointA, definition, aggregation)}<br />
              - Group B: {formatTooltipValue(hoveredPointB, definition, aggregation)}
            </div>
          </div>
        )}
        <g clipPath={`url(#${clipId})`}>
          {segmentsA.map((segment) => (
            <path key={`a-${segment}`} d={segment} fill="none" stroke={GROUP_COLORS.a} strokeWidth={2.2} opacity={opacityA} />
          ))}
          {segmentsB.map((segment) => (
            <path key={`b-${segment}`} d={segment} fill="none" stroke={GROUP_COLORS.b} strokeWidth={2.2} opacity={opacityB} />
          ))}
          {dots(pointsA, GROUP_COLORS.a, opacityA)}
          {dots(pointsB, GROUP_COLORS.b, opacityB)}
        </g>
        <StepAxis range={domain} height={CHART_HEIGHT} />
      </svg>
    </figure>
  )
}

type SupportMode = 'counts' | 'share'

export interface CompareSupportChartProps {
  support: CompareStepSupport[]
  maxStep: number
  minSupport: number
  selectedStep: number
  hoveredStep: number | null
  highlightedGroup: 'a' | 'b' | null
  domain: ActionRange
  brush?: ActionRange | null
  zoom: ActionRange | null
  groupTotalA: number
  groupTotalB: number
  onSelectStep: (step: number) => void
  onHoverStep: (step: number | null) => void
  onBrush: (range: ActionRange) => void
  yLabel?: string
}

export function CompareSupportChart({
  support,
  maxStep,
  minSupport,
  selectedStep,
  hoveredStep,
  highlightedGroup,
  domain,
  brush = null,
  zoom,
  groupTotalA,
  groupTotalB,
  onSelectStep,
  onHoverStep,
  onBrush,
  yLabel,
}: CompareSupportChartProps) {
  const [mode, setMode] = useState<SupportMode>('counts')
  const shareMode = mode === 'share'
  const maximum = shareMode
    ? 1
    : niceCeil(Math.max(1, ...support.map((entry) => Math.max(entry.presentA, entry.presentB))))
  const height = SUPPORT_HEIGHT - MARGIN.top - MARGIN.bottom
  const y = (value: number) => MARGIN.top + height - (value / maximum) * height
  const band = Math.max(4, Math.min(20, PLOT_WIDTH / Math.max(1, maxStep + 1)))
  const barWidth = Math.max(2, band * 0.32)
  const opacityA = highlightedGroup === null || highlightedGroup === 'a' ? 1 : 0.22
  const opacityB = highlightedGroup === null || highlightedGroup === 'b' ? 1 : 0.22
  const ticks = shareMode ? [0, 0.5, 1] : [0, maximum / 2, maximum]
  const brushInteraction = useChartBrush(domain, onSelectStep, onHoverStep, onBrush)
  const activeBrush = brushInteraction.preview ?? brush
  const zoomActive = zoom !== null && !isFullActionDomain(zoom, maxStep)

  function shareValue(present: number, total: number): number {
    return total > 0 ? present / total : 0
  }

  function barValue(present: number, total: number): number {
    return shareMode ? shareValue(present, total) : present
  }

  const hoveredSupportEntry = support.find((entry) => entry.step === hoveredStep)
  const showHover = hoveredStep !== null
    && hoveredStep !== selectedStep
    && actionRangeContains(domain, hoveredStep)

  return (
    <figure className="compare-chart compare-support-chart">
      <figcaption>
        <span>Contributing sessions by navigation step</span>
        {yLabel && <small>{yLabel}</small>}
        <span className="compare-overview-meta">
          <small>{zoomActive ? 'overview · full range' : 'overview'} · {shareMode ? 'share of group' : 'absolute counts'}</small>
          <span className="compare-overview-toggle" role="group" aria-label="Contributing-session scale">
            <button type="button" className={mode === 'counts' ? 'is-active' : ''} onClick={() => setMode('counts')} aria-pressed={mode === 'counts'}>Counts</button>
            <button type="button" className={mode === 'share' ? 'is-active' : ''} onClick={() => setMode('share')} aria-pressed={mode === 'share'}>Share</button>
          </span>
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${SUPPORT_HEIGHT}`}
        role="img"
        tabIndex={0}
        aria-label="Contributing session counts by navigation step for Group A and Group B. Drag to adjust the zoomed interval."
        onMouseDown={brushInteraction.onMouseDown}
        onMouseMove={brushInteraction.onMouseMove}
        onMouseUp={brushInteraction.onMouseUp}
        onMouseLeave={brushInteraction.onMouseLeave}
        onClick={brushInteraction.onClick}
        onKeyDown={brushInteraction.onKeyDown}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={MARGIN.left}
              x2={CHART_WIDTH - MARGIN.right}
              y1={y(tick)}
              y2={y(tick)}
              stroke="#e3e9ee"
            />
            <text x={MARGIN.left - 8} y={y(tick) + 3} textAnchor="end" fontSize={AXIS_TICK_FONT_SIZE} fill="#5d6d7b">
              {shareMode ? `${Math.round(tick * 100)}%` : Math.round(tick).toLocaleString()}
            </text>
          </g>
        ))}
        {zoomActive ? (
          <g pointerEvents="none">
            <rect x={MARGIN.left} y={MARGIN.top} width={Math.max(0, stepX(zoom.start, domain) - MARGIN.left)} height={height} fill="#8a97a2" opacity={0.12} />
            <rect x={stepX(zoom.end, domain)} y={MARGIN.top} width={Math.max(0, MARGIN.left + PLOT_WIDTH - stepX(zoom.end, domain))} height={height} fill="#8a97a2" opacity={0.12} />
            <rect x={stepX(zoom.start, domain)} y={MARGIN.top} width={Math.max(1, stepX(zoom.end, domain) - stepX(zoom.start, domain))} height={height} fill="none" stroke="#1f5d87" strokeOpacity={0.5} />
          </g>
        ) : null}
        {hoveredStep !== null && hoveredStep !== selectedStep && actionRangeContains(domain, hoveredStep) ? (
          <rect x={stepX(hoveredStep, domain) - band / 2} y={MARGIN.top} width={band} height={height} fill="#95a3ae" opacity={0.08} />
        ) : null}
        {selectedStep > 0 && actionRangeContains(domain, selectedStep) ? (
          <rect
            x={stepX(selectedStep, domain) - band / 2}
            y={MARGIN.top}
            width={band}
            height={height}
            fill="#1f5d87"
            opacity={0.07}
          />
        ) : null}
        {showHover && hoveredStep !== null && hoveredSupportEntry && (
          <div
            className="compare-tooltip"
            style={{
              left: stepX(hoveredStep, domain) - 60,
              top: 10,
            }}
          >
            <div>
              Step {hoveredStep}
              <br />
              Contributing sessions
            </div>
            <div>
              {mode === 'counts' ? (
                <>
                  Group A: {hoveredSupportEntry?.presentA.toLocaleString()} sessions<br />
                  Group B: {hoveredSupportEntry?.presentB.toLocaleString()} sessions
                </>
              ) : (
                <>
                  Group A: {Math.round(shareValue(hoveredSupportEntry.presentA, groupTotalA) * 100)}% ({hoveredSupportEntry?.presentA.toLocaleString()} sessions)<br />
                  Group B: {Math.round(shareValue(hoveredSupportEntry.presentB, groupTotalB) * 100)}% ({hoveredSupportEntry?.presentB.toLocaleString()} sessions)
                </>
              )}
            </div>
          </div>
        )}
        {support.map((entry) => {
          const center = stepX(entry.step, domain)
          const valueA = barValue(entry.presentA, groupTotalA)
          const valueB = barValue(entry.presentB, groupTotalB)
          return (
            <g key={entry.step}>
              <rect
                x={center - barWidth - 1}
                y={y(valueA)}
                width={barWidth}
                height={Math.max(0, y(0) - y(valueA))}
                fill={GROUP_COLORS.a}
                opacity={opacityA}
              />
              <rect
                x={center + 1}
                y={y(valueB)}
                width={barWidth}
                height={Math.max(0, y(0) - y(valueB))}
                fill={GROUP_COLORS.b}
                opacity={opacityB}
              />
            </g>
          )
        })}
        <BrushRegion brush={activeBrush} range={domain} height={height} />
        {!shareMode ? (
          <>
            <line
              x1={MARGIN.left}
              x2={CHART_WIDTH - MARGIN.right}
              y1={y(minSupport)}
              y2={y(minSupport)}
              stroke="#7b8a96"
              strokeDasharray="4 3"
            />
            <text
              x={CHART_WIDTH - MARGIN.right}
              y={y(minSupport) - 4}
              textAnchor="end"
              fontSize={AXIS_TICK_FONT_SIZE}
              fill="#6b7b89"
            >
              min support {minSupport}
            </text>
          </>
        ) : null}
        <StepAxis range={domain} height={SUPPORT_HEIGHT} />
      </svg>
    </figure>
  )
}

interface CompareOpportunityChartProps {
  points: OpportunityChoicePoint[]
  domain: ActionRange
  minSupport: number
  selectedStep: number
  hoveredStep: number | null
  highlightedGroup: 'a' | 'b' | null
  brush?: ActionRange | null
  onSelectStep: (step: number) => void
  onHoverStep: (step: number | null) => void
  onBrush: (range: ActionRange) => void
  yLabel?: string
}

function opportunitySegments(
  points: OpportunityChoicePoint[],
  key: 'availableA' | 'observedA' | 'availableB' | 'observedB',
  countKey: 'countA' | 'countB',
  range: ActionRange,
  minSupport: number,
): string[] {
  const height = OPPORTUNITY_HEIGHT - MARGIN.top - MARGIN.bottom
  const y = (value: number) => MARGIN.top + height - value * height
  const segments: string[] = []
  let current: string[] = []
  for (const point of points) {
    const raw = point[countKey] >= minSupport ? point[key] : null
    if (raw === null) {
      if (current.length > 0) {
        segments.push(`M${current.join('L')}`)
        current = []
      }
      continue
    }
    const value = Math.max(0, Math.min(1, raw))
    current.push(`${stepX(point.step, range)},${y(value)}`)
  }
  if (current.length > 0) {
    segments.push(`M${current.join('L')}`)
  }
  return segments
}

export function CompareOpportunityChart({
  points,
  domain,
  minSupport,
  selectedStep,
  hoveredStep,
  highlightedGroup,
  brush = null,
  onSelectStep,
  onHoverStep,
  onBrush,
  yLabel,
}: CompareOpportunityChartProps) {
  const height = OPPORTUNITY_HEIGHT - MARGIN.top - MARGIN.bottom
  const y = (value: number) => MARGIN.top + height - value * height
  const opacityA = highlightedGroup === null || highlightedGroup === 'a' ? 1 : 0.18
  const opacityB = highlightedGroup === null || highlightedGroup === 'b' ? 1 : 0.18
  const brushInteraction = useChartBrush(domain, onSelectStep, onHoverStep, onBrush)
  const activeBrush = brushInteraction.preview ?? brush
  const clipId = `compare-opp-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const definitions = [
    { key: 'observedA' as const, countKey: 'countA' as const, color: GROUP_COLORS.a, dash: undefined, opacity: opacityA },
    { key: 'availableA' as const, countKey: 'countA' as const, color: GROUP_COLORS.a, dash: '5 3', opacity: opacityA },
    { key: 'observedB' as const, countKey: 'countB' as const, color: GROUP_COLORS.b, dash: undefined, opacity: opacityB },
    { key: 'availableB' as const, countKey: 'countB' as const, color: GROUP_COLORS.b, dash: '5 3', opacity: opacityB },
  ]
  const hoveredPointA = points.find((p) => p.step === hoveredStep)
  const hoveredPointB = points.find((p) => p.step === hoveredStep)
  const showHover = hoveredStep !== null
    && hoveredStep !== selectedStep
    && actionRangeContains(domain, hoveredStep)

  return (
    <figure className="compare-chart compare-opportunity-chart">
      <figcaption>
        <span>Available opportunities versus observed forward choices</span>
        <small>{yLabel}</small>
        <small>solid = observed · dashed = available</small>
      </figcaption>
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${OPPORTUNITY_HEIGHT}`}
        role="img"
        tabIndex={0}
        aria-label="Observed progress-making forward clicks versus available progress-making hyperlinks at the decision article. Drag to zoom into an action interval."
        onMouseDown={brushInteraction.onMouseDown}
        onMouseMove={brushInteraction.onMouseMove}
        onMouseUp={brushInteraction.onMouseUp}
        onMouseLeave={brushInteraction.onMouseLeave}
        onClick={brushInteraction.onClick}
        onKeyDown={brushInteraction.onKeyDown}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={MARGIN.left} y={MARGIN.top} width={PLOT_WIDTH} height={height} />
          </clipPath>
        </defs>
        {[0, 0.5, 1].map((tick) => (
          <g key={tick}>
            <line
              x1={MARGIN.left}
              x2={CHART_WIDTH - MARGIN.right}
              y1={y(tick)}
              y2={y(tick)}
              stroke="#e3e9ee"
            />
            <text x={MARGIN.left - 8} y={y(tick) + 3} textAnchor="end" fontSize={AXIS_TICK_FONT_SIZE} fill="#5d6d7b">
              {Math.round(tick * 100)}%
            </text>
          </g>
        ))}
        <BrushRegion brush={activeBrush} range={domain} height={height} />
        {showHover ? (
          <rect x={stepX(hoveredStep, domain) - 6} y={MARGIN.top} width={12} height={height} fill="#95a3ae" opacity={0.08} />
        ) : null}
        {selectedStep > 0 && actionRangeContains(domain, selectedStep) ? (
          <rect
            x={stepX(selectedStep, domain) - 6}
            y={MARGIN.top}
            width={12}
            height={height}
            fill="#1f5d87"
            opacity={0.07}
          />
        ) : null}
        {showHover && hoveredStep !== null && actionRangeContains(domain, hoveredStep) && (
          <div
            className="compare-tooltip"
            style={{
              left: stepX(hoveredStep, domain) - 80,
              top: 10,
            }}
          >
            <div>
              Navigation step {hoveredStep}
            </div>
            <div>
              Group A:
              <br />
              - Observed: {formatValue(COMPARE_METRIC_BY_KEY.observedProgressShare, hoveredPointA?.observedA ?? null)}<br />
              - Available: {formatValue(COMPARE_METRIC_BY_KEY.availableProgressShare, hoveredPointA?.availableA ?? null)}<br />
              Group B:
              <br />
              - Observed: {formatValue(COMPARE_METRIC_BY_KEY.observedProgressShare, hoveredPointB?.observedB ?? null)}<br />
              - Available: {formatValue(COMPARE_METRIC_BY_KEY.availableProgressShare, hoveredPointB?.availableB ?? null)}
            </div>
            <div>
              Group A contributing sessions: {hoveredPointA?.countA.toLocaleString() ?? '—'}<br />
              Group B contributing sessions: {hoveredPointB?.countB.toLocaleString() ?? '—'}
            </div>
          </div>
        )}
        <g clipPath={`url(#${clipId})`}>
          {definitions.map((definition) => (
            opportunitySegments(points, definition.key, definition.countKey, domain, minSupport).map((segment) => (
              <path
                key={`${definition.key}-${segment}`}
                d={segment}
                fill="none"
                stroke={definition.color}
                strokeWidth={definition.dash ? 1.7 : 2.3}
                strokeDasharray={definition.dash}
                opacity={definition.opacity}
              />
            ))
          ))}
        </g>
        <StepAxis range={domain} height={OPPORTUNITY_HEIGHT} />
      </svg>
    </figure>
  )
}

export function formatChartValue(
  definition: CompareMetricDefinition,
  value: number | null,
): string {
  return formatValue(definition, value)
}
