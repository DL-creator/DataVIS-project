import type { MouseEvent as ReactMouseEvent } from 'react'
import type {
  CompareMetricDefinition,
  CompareStepAggregation,
  CompareStepSupport,
  OpportunityChoicePoint,
  StepPoint,
} from '../lib/compareNavigation'

export const GROUP_COLORS = {
  a: '#1f5d87',
  b: '#b8541c',
} as const

const CHART_WIDTH = 820
const CHART_HEIGHT = 188
const MARGIN = { top: 16, right: 16, bottom: 28, left: 54 }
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

function stepX(step: number, maxStep: number): number {
  const width = CHART_WIDTH - MARGIN.left - MARGIN.right
  if (maxStep <= 0) {
    return MARGIN.left + width / 2
  }
  return MARGIN.left + (step / maxStep) * width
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
    return `${(value * 100).toFixed(value === 0 || value === 1 ? 0 : 1)}%`
  }
  if (definition.unit === 'words') {
    return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : Math.round(value).toLocaleString()
  }
  return Math.abs(value) >= 10 ? Math.round(value).toLocaleString() : value.toFixed(1)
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
  maxStep: number,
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
    const value = point.count >= minSupport ? valueOf(point, definition, aggregation) : null
    if (value === null || !Number.isFinite(value)) {
      if (current.length > 0) {
        segments.push(`M${current.join('L')}`)
        current = []
      }
      continue
    }
    current.push(`${stepX(point.step, maxStep)},${y(value)}`)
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
}: {
  maximum: number
  ticks: number[]
  unit: CompareMetricDefinition['unit']
}) {
  const height = CHART_HEIGHT - MARGIN.top - MARGIN.bottom
  return (
    <>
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
            <text x={MARGIN.left - 8} y={y + 3} textAnchor="end" fontSize={10} fill="#5d6d7b">
              {label}
            </text>
          </g>
        )
      })}
    </>
  )
}

function StepAxis({ maxStep }: { maxStep: number }) {
  const height = CHART_HEIGHT - MARGIN.top - MARGIN.bottom
  const tickStep = Math.max(1, Math.ceil(maxStep / 10))
  const ticks: number[] = []
  for (let step = 0; step <= maxStep; step += tickStep) {
    ticks.push(step)
  }
  if (ticks[ticks.length - 1] !== maxStep) {
    ticks.push(maxStep)
  }
  return (
    <>
      <line
        x1={MARGIN.left}
        x2={CHART_WIDTH - MARGIN.right}
        y1={MARGIN.top + height}
        y2={MARGIN.top + height}
        stroke="#bcc8d1"
        strokeWidth={1}
      />
      {ticks.map((step) => (
        <text
          key={step}
          x={stepX(step, maxStep)}
          y={CHART_HEIGHT - 8}
          textAnchor="middle"
          fontSize={10}
          fill="#5d6d7b"
        >
          {step}
        </text>
      ))}
      <text
        x={(MARGIN.left + CHART_WIDTH - MARGIN.right) / 2}
        y={CHART_HEIGHT}
        textAnchor="middle"
        fontSize={10}
        fill="#7b8a96"
      >
        action index
      </text>
    </>
  )
}

function fromSvgClick(
  event: ReactMouseEvent<SVGSVGElement>,
  maxStep: number,
): number {
  const rect = event.currentTarget.getBoundingClientRect()
  const width = CHART_WIDTH - MARGIN.left - MARGIN.right
  const x = ((event.clientX - rect.left) / rect.width) * CHART_WIDTH
  const ratio = Math.max(0, Math.min(1, (x - MARGIN.left) / width))
  return Math.round(ratio * maxStep)
}

interface CompareLineChartProps {
  definition: CompareMetricDefinition
  pointsA: StepPoint[]
  pointsB: StepPoint[]
  maxStep: number
  aggregation: CompareStepAggregation
  minSupport: number
  selectedStep: number
  highlightedGroup: 'a' | 'b' | null
  onSelectStep: (step: number) => void
}

export function CompareLineChart({
  definition,
  pointsA,
  pointsB,
  maxStep,
  aggregation,
  minSupport,
  selectedStep,
  highlightedGroup,
  onSelectStep,
}: CompareLineChartProps) {
  const domain = chartDomain(pointsA, pointsB, definition, aggregation, minSupport)
  const segmentsA = lineSegments(pointsA, maxStep, domain.maximum, definition, aggregation, minSupport)
  const segmentsB = lineSegments(pointsB, maxStep, domain.maximum, definition, aggregation, minSupport)
  const height = CHART_HEIGHT - MARGIN.top - MARGIN.bottom
  const y = (value: number) => MARGIN.top + height - (value / domain.maximum) * height
  const opacityA = highlightedGroup === null || highlightedGroup === 'a' ? 1 : 0.18
  const opacityB = highlightedGroup === null || highlightedGroup === 'b' ? 1 : 0.18
  const aggregationLabel = aggregation === 'median' && definition.supportsMedian ? 'median' : 'mean'

  function dots(points: StepPoint[], color: string, opacity: number) {
    return points.flatMap((point) => {
      if (point.count < minSupport) {
        return []
      }
      const value = valueOf(point, definition, aggregation)
      if (value === null || !Number.isFinite(value)) {
        return []
      }
      return [
        <circle
          key={`${color}-${point.step}`}
          cx={stepX(point.step, maxStep)}
          cy={y(value)}
          r={point.step === selectedStep ? 3.4 : 2.4}
          fill={color}
          opacity={opacity}
        />,
      ]
    })
  }

  return (
    <figure className="compare-chart">
      <figcaption>
        <span>{definition.label}</span>
        <small>{aggregationLabel} · {definition.unit}</small>
      </figcaption>
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        role="img"
        aria-label={`${definition.label}, ${aggregationLabel}, Group A and Group B by action index`}
        onClick={(event) => onSelectStep(fromSvgClick(event, maxStep))}
      >
        <ChartAxes maximum={domain.maximum} ticks={domain.ticks} unit={definition.unit} />
        <line
          x1={stepX(selectedStep, maxStep)}
          x2={stepX(selectedStep, maxStep)}
          y1={MARGIN.top}
          y2={MARGIN.top + height}
          stroke="#95a3ae"
          strokeDasharray="3 3"
        />
        {segmentsA.map((segment) => (
          <path key={`a-${segment}`} d={segment} fill="none" stroke={GROUP_COLORS.a} strokeWidth={2.2} opacity={opacityA} />
        ))}
        {segmentsB.map((segment) => (
          <path key={`b-${segment}`} d={segment} fill="none" stroke={GROUP_COLORS.b} strokeWidth={2.2} opacity={opacityB} />
        ))}
        {dots(pointsA, GROUP_COLORS.a, opacityA)}
        {dots(pointsB, GROUP_COLORS.b, opacityB)}
        <StepAxis maxStep={maxStep} />
      </svg>
    </figure>
  )
}

interface CompareSupportChartProps {
  support: CompareStepSupport[]
  maxStep: number
  minSupport: number
  selectedStep: number
  highlightedGroup: 'a' | 'b' | null
  onSelectStep: (step: number) => void
}

export function CompareSupportChart({
  support,
  maxStep,
  minSupport,
  selectedStep,
  highlightedGroup,
  onSelectStep,
}: CompareSupportChartProps) {
  const maximum = niceCeil(Math.max(
    1,
    ...support.map((entry) => Math.max(entry.presentA, entry.presentB)),
  ))
  const height = SUPPORT_HEIGHT - MARGIN.top - MARGIN.bottom
  const y = (value: number) => MARGIN.top + height - (value / maximum) * height
  const band = Math.max(4, Math.min(20, (CHART_WIDTH - MARGIN.left - MARGIN.right) / Math.max(1, maxStep + 1)))
  const barWidth = Math.max(2, band * 0.32)
  const opacityA = highlightedGroup === null || highlightedGroup === 'a' ? 1 : 0.22
  const opacityB = highlightedGroup === null || highlightedGroup === 'b' ? 1 : 0.22
  const ticks = [0, maximum / 2, maximum]

  return (
    <figure className="compare-chart compare-support-chart">
      <figcaption>
        <span>Contributing sessions with an observation at each step</span>
        <small>counts · metric-specific denominators differ</small>
      </figcaption>
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${SUPPORT_HEIGHT}`}
        role="img"
        aria-label="Contributing session counts by action index for Group A and Group B"
        onClick={(event) => onSelectStep(fromSvgClick(event, maxStep))}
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
            <text x={MARGIN.left - 8} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="#5d6d7b">
              {Math.round(tick).toLocaleString()}
            </text>
          </g>
        ))}
        <rect
          x={stepX(selectedStep, maxStep) - band / 2}
          y={MARGIN.top}
          width={band}
          height={height}
          fill="#1f5d87"
          opacity={0.07}
        />
        {support.map((entry) => {
          const center = stepX(entry.step, maxStep)
          return (
            <g key={entry.step}>
              <rect
                x={center - barWidth - 1}
                y={y(entry.presentA)}
                width={barWidth}
                height={Math.max(0, y(0) - y(entry.presentA))}
                fill={GROUP_COLORS.a}
                opacity={opacityA}
              />
              <rect
                x={center + 1}
                y={y(entry.presentB)}
                width={barWidth}
                height={Math.max(0, y(0) - y(entry.presentB))}
                fill={GROUP_COLORS.b}
                opacity={opacityB}
              />
            </g>
          )
        })}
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
          fontSize={9}
          fill="#6b7b89"
        >
          min support {minSupport}
        </text>
        <line
          x1={MARGIN.left}
          x2={CHART_WIDTH - MARGIN.right}
          y1={MARGIN.top + height}
          y2={MARGIN.top + height}
          stroke="#bcc8d1"
        />
        {support.map((entry) => (
          <text
            key={entry.step}
            x={stepX(entry.step, maxStep)}
            y={SUPPORT_HEIGHT - 8}
            textAnchor="middle"
            fontSize={10}
            fill="#5d6d7b"
          >
            {entry.step}
          </text>
        ))}
        <text
          x={(MARGIN.left + CHART_WIDTH - MARGIN.right) / 2}
          y={SUPPORT_HEIGHT}
          textAnchor="middle"
          fontSize={10}
          fill="#7b8a96"
        >
          action index
        </text>
      </svg>
    </figure>
  )
}

interface CompareOpportunityChartProps {
  points: OpportunityChoicePoint[]
  maxStep: number
  minSupport: number
  selectedStep: number
  highlightedGroup: 'a' | 'b' | null
  onSelectStep: (step: number) => void
}

function opportunitySegments(
  points: OpportunityChoicePoint[],
  key: 'availableA' | 'observedA' | 'availableB' | 'observedB',
  countKey: 'countA' | 'countB',
  maxStep: number,
  minSupport: number,
): string[] {
  const height = OPPORTUNITY_HEIGHT - MARGIN.top - MARGIN.bottom
  const y = (value: number) => MARGIN.top + height - value * height
  const segments: string[] = []
  let current: string[] = []
  for (const point of points) {
    const value = point[countKey] >= minSupport ? point[key] : null
    if (value === null) {
      if (current.length > 0) {
        segments.push(`M${current.join('L')}`)
        current = []
      }
      continue
    }
    current.push(`${stepX(point.step, maxStep)},${y(value)}`)
  }
  if (current.length > 0) {
    segments.push(`M${current.join('L')}`)
  }
  return segments
}

export function CompareOpportunityChart({
  points,
  maxStep,
  minSupport,
  selectedStep,
  highlightedGroup,
  onSelectStep,
}: CompareOpportunityChartProps) {
  const height = OPPORTUNITY_HEIGHT - MARGIN.top - MARGIN.bottom
  const y = (value: number) => MARGIN.top + height - value * height
  const opacityA = highlightedGroup === null || highlightedGroup === 'a' ? 1 : 0.18
  const opacityB = highlightedGroup === null || highlightedGroup === 'b' ? 1 : 0.18
  const definitions = [
    { key: 'observedA' as const, countKey: 'countA' as const, color: GROUP_COLORS.a, dash: undefined, opacity: opacityA },
    { key: 'availableA' as const, countKey: 'countA' as const, color: GROUP_COLORS.a, dash: '5 3', opacity: opacityA },
    { key: 'observedB' as const, countKey: 'countB' as const, color: GROUP_COLORS.b, dash: undefined, opacity: opacityB },
    { key: 'availableB' as const, countKey: 'countB' as const, color: GROUP_COLORS.b, dash: '5 3', opacity: opacityB },
  ]

  return (
    <figure className="compare-chart compare-opportunity-chart">
      <figcaption>
        <span>Available opportunities versus observed forward choices</span>
        <small>solid = observed · dashed = available</small>
      </figcaption>
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${OPPORTUNITY_HEIGHT}`}
        role="img"
        aria-label="Observed progress-making forward clicks versus available progress-making hyperlinks at the decision article"
        onClick={(event) => onSelectStep(fromSvgClick(event, maxStep))}
      >
        {[0, 0.5, 1].map((tick) => (
          <g key={tick}>
            <line
              x1={MARGIN.left}
              x2={CHART_WIDTH - MARGIN.right}
              y1={y(tick)}
              y2={y(tick)}
              stroke="#e3e9ee"
            />
            <text x={MARGIN.left - 8} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="#5d6d7b">
              {Math.round(tick * 100)}%
            </text>
          </g>
        ))}
        <rect
          x={stepX(selectedStep, maxStep) - 6}
          y={MARGIN.top}
          width={12}
          height={height}
          fill="#1f5d87"
          opacity={0.07}
        />
        {definitions.map((definition) => (
          opportunitySegments(points, definition.key, definition.countKey, maxStep, minSupport).map((segment) => (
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
        <line
          x1={MARGIN.left}
          x2={CHART_WIDTH - MARGIN.right}
          y1={MARGIN.top + height}
          y2={MARGIN.top + height}
          stroke="#bcc8d1"
        />
        {points.map((point) => (
          <text
            key={point.step}
            x={stepX(point.step, maxStep)}
            y={OPPORTUNITY_HEIGHT - 8}
            textAnchor="middle"
            fontSize={10}
            fill="#5d6d7b"
          >
            {point.step}
          </text>
        ))}
        <text
          x={(MARGIN.left + CHART_WIDTH - MARGIN.right) / 2}
          y={OPPORTUNITY_HEIGHT}
          textAnchor="middle"
          fontSize={10}
          fill="#7b8a96"
        >
          action index
        </text>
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
