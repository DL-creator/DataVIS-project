import { interpolateBlues, interpolateViridis } from 'd3'

export type FrequencyMapping = 'linear' | 'sqrt'

export interface FrequencyScale {
  min: number
  max: number
  mapping: FrequencyMapping
}

export const EDGE_WIDTH_SCALE: FrequencyScale = {
  min: 1.4,
  max: 5,
  mapping: 'sqrt',
}

export const NODE_FREQUENCY_MAPPING: FrequencyMapping = 'sqrt'

export function frequencyRatio(
  value: number,
  maximum: number,
  mapping: FrequencyMapping,
): number {
  if (!Number.isFinite(value) || !Number.isFinite(maximum) || maximum <= 1) {
    return 0
  }
  const linear = Math.max(0, Math.min(1, (value - 1) / (maximum - 1)))
  return mapping === 'sqrt' ? Math.sqrt(linear) : linear
}

export function scaledValue(value: number, maximum: number, scale: FrequencyScale): number {
  return scale.min + frequencyRatio(value, maximum, scale.mapping) * (scale.max - scale.min)
}

export function edgeWidth(
  value: number,
  maximum: number,
  scale: FrequencyScale = EDGE_WIDTH_SCALE,
): number {
  return scaledValue(value, maximum, scale)
}

export interface EdgeLegendSample {
  count: number
  width: number
}

export function edgeLegendSamples(
  maximum: number,
  scale: FrequencyScale = EDGE_WIDTH_SCALE,
): EdgeLegendSample[] {
  const safeMaximum = Math.max(1, Math.round(maximum))
  const linearMidpoint = scale.mapping === 'sqrt' ? 0.25 : 0.5
  const midpointCount = Math.round(1 + linearMidpoint * (safeMaximum - 1))
  const counts = [...new Set([1, midpointCount, safeMaximum])]
    .filter((count) => count >= 1 && count <= safeMaximum)
    .sort((left, right) => left - right)

  if (counts.length < 3 && safeMaximum >= 3) {
    for (let candidate = 2; candidate < safeMaximum && counts.length < 3; candidate += 1) {
      if (!counts.includes(candidate)) {
        counts.push(candidate)
      }
    }
    counts.sort((left, right) => left - right)
  }

  return counts.map((count) => ({ count, width: edgeWidth(count, safeMaximum, scale) }))
}

export type NodeColorMode = 'frequency' | 'distance' | 'outDegree' | 'completion' | 'availableProgress'

export type ValueMapping = 'linear' | 'sqrt'

export interface NodeColorModeOption {
  mode: NodeColorMode
  label: string
}

export const NODE_COLOR_MODE_OPTIONS: readonly NodeColorModeOption[] = [
  { mode: 'frequency', label: 'Visit frequency' },
  { mode: 'distance', label: 'Distance to target' },
  { mode: 'outDegree', label: 'Article out-degree' },
  { mode: 'completion', label: 'Session completion rate' },
  { mode: 'availableProgress', label: 'Available progress share' },
]

export type NodeColorPalette = 'blues' | 'viridis'

export interface NodeColorPaletteOption {
  palette: NodeColorPalette
  label: string
}

export const NODE_COLOR_PALETTE_OPTIONS: readonly NodeColorPaletteOption[] = [
  { palette: 'blues', label: 'ColorBrewer Blues' },
  { palette: 'viridis', label: 'Viridis' },
]

export const DEFAULT_NODE_COLOR_PALETTE: NodeColorPalette = 'blues'
export const NODE_COLOR_PALETTE_STORAGE_KEY = 'wikispeedia.explore.nodeColorPalette'

export const COMPLETION_RATE_DOMAIN = { min: 0, max: 1 } as const
export const DISTANCE_MAPPING: ValueMapping = 'linear'
export const OUT_DEGREE_MAPPING: ValueMapping = 'sqrt'
export const COMPLETION_MAPPING: ValueMapping = 'linear'
export const NODE_MISSING_COLOR = '#d6dde3'

// Shared light-to-dark range keeps low values light and high values dark.
export const NODE_COLOR_T_MIN = 0.06
export const NODE_COLOR_T_MAX = 0.88

const COLOR_RAMP_SAMPLES = 512

export function normalizeRatio(
  value: number | null | undefined,
  minimum: number,
  maximum: number,
  mapping: ValueMapping,
): number | null {
  if (
    value === null || value === undefined
    || !Number.isFinite(value)
    || !Number.isFinite(minimum)
    || !Number.isFinite(maximum)
  ) {
    return null
  }
  if (maximum <= minimum) {
    return 0
  }
  const linear = Math.max(0, Math.min(1, (value - minimum) / (maximum - minimum)))
  return mapping === 'sqrt' ? Math.sqrt(linear) : linear
}

export function nodeColorFraction(
  mode: NodeColorMode,
  value: number | null | undefined,
  domainMax: number,
): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null
  }
  switch (mode) {
    case 'frequency':
      return frequencyRatio(value, domainMax, NODE_FREQUENCY_MAPPING)
    case 'distance':
      return normalizeRatio(value, 0, domainMax, DISTANCE_MAPPING)
    case 'outDegree':
      return normalizeRatio(value, 0, domainMax, OUT_DEGREE_MAPPING)
    case 'completion':
      return normalizeRatio(
        value,
        COMPLETION_RATE_DOMAIN.min,
        COMPLETION_RATE_DOMAIN.max,
        COMPLETION_MAPPING,
      )
    case 'availableProgress':
      return normalizeRatio(value, 0, 1, 'linear')
  }
}

export interface NodeColorLegend {
  mode: NodeColorMode
  title: string
  unit: string
  mapping: ValueMapping
  mappingLabel: string
  domainMin: number
  domainMax: number
  minLabel: string
  maxLabel: string
  missingLabel: string | null
}

export function nodeColorLegend(
  mode: NodeColorMode,
  domainMax: number,
  hasMissing = false,
): NodeColorLegend {
  const safeMax = Number.isFinite(domainMax) ? Math.max(0, domainMax) : 0
  switch (mode) {
    case 'frequency': {
      const maximum = Math.max(1, Math.round(safeMax))
      return {
        mode,
        title: 'Sessions at node',
        unit: 'sessions',
        mapping: NODE_FREQUENCY_MAPPING,
        mappingLabel: 'square-root scaling',
        domainMin: 1,
        domainMax: maximum,
        minLabel: '1',
        maxLabel: maximum.toLocaleString(),
        missingLabel: null,
      }
    }
    case 'distance': {
      const maximum = Math.max(0, Math.round(safeMax))
      return {
        mode,
        title: 'Distance to target',
        unit: 'steps',
        mapping: DISTANCE_MAPPING,
        mappingLabel: 'linear scaling',
        domainMin: 0,
        domainMax: maximum,
        minLabel: '0',
        maxLabel: maximum.toLocaleString(),
        missingLabel: hasMissing ? 'Unreachable / unavailable' : null,
      }
    }
    case 'outDegree': {
      const maximum = Math.max(0, Math.round(safeMax))
      return {
        mode,
        title: 'Article out-degree',
        unit: 'links',
        mapping: OUT_DEGREE_MAPPING,
        mappingLabel: 'square-root scaling',
        domainMin: 0,
        domainMax: maximum,
        minLabel: '0',
        maxLabel: maximum.toLocaleString(),
        missingLabel: hasMissing ? 'Unknown out-degree' : null,
      }
    }
    case 'completion': {
      return {
        mode,
        title: 'Completion rate',
        unit: '%',
        mapping: COMPLETION_MAPPING,
        mappingLabel: 'linear scaling',
        domainMin: COMPLETION_RATE_DOMAIN.min,
        domainMax: COMPLETION_RATE_DOMAIN.max,
        minLabel: '0%',
        maxLabel: '100%',
        missingLabel: null,
      }
    }
    case 'availableProgress': {
      return {
        mode,
        title: 'Available progress share',
        unit: '%',
        mapping: 'linear',
        mappingLabel: 'linear scaling',
        domainMin: 0,
        domainMax: 1,
        minLabel: '0%',
        maxLabel: '100%',
        missingLabel: hasMissing ? 'Unavailable' : null,
      }
    }
  }
}

export function isNodeColorPalette(value: unknown): value is NodeColorPalette {
  return value === 'blues' || value === 'viridis'
}

export function readStoredNodeColorPalette(storage: Pick<Storage, 'getItem'> | null | undefined): NodeColorPalette {
  if (!storage) {
    return DEFAULT_NODE_COLOR_PALETTE
  }
  try {
    const value = storage.getItem(NODE_COLOR_PALETTE_STORAGE_KEY)
    return isNodeColorPalette(value) ? value : DEFAULT_NODE_COLOR_PALETTE
  } catch {
    return DEFAULT_NODE_COLOR_PALETTE
  }
}

export function storeNodeColorPalette(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  palette: NodeColorPalette,
): void {
  if (!storage) {
    return
  }
  try {
    storage.setItem(NODE_COLOR_PALETTE_STORAGE_KEY, palette)
  } catch {
    // Ignore storage failures (private mode / blocked storage).
  }
}

export function perceptuallyUniformColorInterpolator(
  interpolator: (value: number) => string,
): (value: number) => string {
  const cumulativeDistances = [0]
  let previousLab = colorLab(interpolator(0))

  for (let index = 1; index <= COLOR_RAMP_SAMPLES; index += 1) {
    const currentLab = colorLab(interpolator(index / COLOR_RAMP_SAMPLES))
    const distance = Math.hypot(
      currentLab[0] - previousLab[0],
      currentLab[1] - previousLab[1],
      currentLab[2] - previousLab[2],
    )
    cumulativeDistances.push(cumulativeDistances[index - 1] + distance)
    previousLab = currentLab
  }

  const totalDistance = cumulativeDistances[COLOR_RAMP_SAMPLES]
  if (totalDistance === 0) {
    return (value: number): string => {
      if (!Number.isFinite(value)) {
        throw new RangeError('Color fraction must be finite')
      }
      return interpolator(0)
    }
  }

  return (value: number): string => {
    if (!Number.isFinite(value)) {
      throw new RangeError('Color fraction must be finite')
    }
    const targetDistance = Math.max(0, Math.min(1, value)) * totalDistance
    let lower = 0
    let upper = COLOR_RAMP_SAMPLES

    while (upper - lower > 1) {
      const middle = Math.floor((lower + upper) / 2)
      if (cumulativeDistances[middle] < targetDistance) {
        lower = middle
      } else {
        upper = middle
      }
    }

    const segmentDistance = cumulativeDistances[upper] - cumulativeDistances[lower]
    const segmentFraction = segmentDistance === 0
      ? 0
      : (targetDistance - cumulativeDistances[lower]) / segmentDistance
    const paletteFraction = (lower + segmentFraction) / COLOR_RAMP_SAMPLES
    return interpolator(paletteFraction)
  }
}

export const PATTERN_DENSITY_COLOR = perceptuallyUniformColorInterpolator(interpolateBlues)

const bluesInterpolator = perceptuallyUniformColorInterpolator(
  (value) => interpolateBlues(NODE_COLOR_T_MIN + (NODE_COLOR_T_MAX - NODE_COLOR_T_MIN) * value),
)

const viridisInterpolator = perceptuallyUniformColorInterpolator(
  (value) => interpolateViridis(NODE_COLOR_T_MIN + (NODE_COLOR_T_MAX - NODE_COLOR_T_MIN) * (1 - value)),
)

export function nodeColorPaletteInterpolator(palette: NodeColorPalette): (value: number) => string {
  return palette === 'viridis' ? viridisInterpolator : bluesInterpolator
}

export function nodeColorFromFraction(palette: NodeColorPalette, fraction: number | null): string {
  if (fraction === null || !Number.isFinite(fraction)) {
    return NODE_MISSING_COLOR
  }
  return nodeColorPaletteInterpolator(palette)(Math.max(0, Math.min(1, fraction)))
}

export interface ColorSample {
  value: number
  color: string
}

export function sampleNodeColors(
  palette: NodeColorPalette,
  domainMin: number,
  domainMax: number,
  count = 9,
): ColorSample[] {
  const safeCount = Math.max(2, Math.round(count))
  const min = Number.isFinite(domainMin) ? domainMin : 0
  const max = Number.isFinite(domainMax) ? domainMax : min
  return Array.from({ length: safeCount }, (_, index) => {
    const fraction = index / (safeCount - 1)
    return {
      value: min + (max - min) * fraction,
      color: nodeColorFromFraction(palette, fraction),
    }
  })
}

export function luminanceSeries(colors: readonly string[]): number[] {
  return colors.map((color) => relativeLuminance(color))
}

export function isMonotonic(values: readonly number[], direction: 'increasing' | 'decreasing'): boolean {
  for (let index = 1; index < values.length; index += 1) {
    if (direction === 'increasing' ? values[index] < values[index - 1] : values[index] > values[index - 1]) {
      return false
    }
  }
  return true
}

export function minContrastAgainst(color: string, backgrounds: readonly string[]): number {
  return Math.min(...backgrounds.map((background) => contrastRatio(color, background)))
}

interface RgbColor {
  r: number
  g: number
  b: number
}

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

export function parseRgbColor(color: string): RgbColor | null {
  const value = color.trim().toLowerCase()
  const rgbMatch = value.match(/^rgba?\(([^)]+)\)$/)
  if (rgbMatch) {
    const parts = rgbMatch[1].split(',').map((part) => Number(part.trim()))
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
      return {
        r: clampChannel(parts[0]),
        g: clampChannel(parts[1]),
        b: clampChannel(parts[2]),
      }
    }
    return null
  }
  const hexMatch = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/)
  if (!hexMatch) {
    return null
  }
  const hex = hexMatch[1].length === 3
    ? hexMatch[1].split('').map((part) => part + part).join('')
    : hexMatch[1]
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  }
}

function colorLab(color: string): [number, number, number] {
  const rgb = parseRgbColor(color)
  if (!rgb) {
    throw new Error(`Unsupported interpolated color: ${color}`)
  }

  const linearize = (channel: number): number => {
    const normalized = channel / 255
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4
  }
  const x = (linearize(rgb.r) * 0.4124564 + linearize(rgb.g) * 0.3575761 + linearize(rgb.b) * 0.1804375) / 0.95047
  const y = linearize(rgb.r) * 0.2126729 + linearize(rgb.g) * 0.7151522 + linearize(rgb.b) * 0.072175
  const z = (linearize(rgb.r) * 0.0193339 + linearize(rgb.g) * 0.119192 + linearize(rgb.b) * 0.9503041) / 1.08883
  const labTransform = (value: number): number => (
    value > 0.008856
      ? Math.cbrt(value)
      : 7.787 * value + 16 / 116
  )
  const fx = labTransform(x)
  const fy = labTransform(y)
  const fz = labTransform(z)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

function linearChannel(channel: number): number {
  const normalized = channel / 255
  return normalized <= 0.03928
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4
}

export function relativeLuminance(color: string): number {
  const rgb = parseRgbColor(color)
  if (!rgb) {
    return 0
  }
  return (
    0.2126 * linearChannel(rgb.r)
    + 0.7152 * linearChannel(rgb.g)
    + 0.0722 * linearChannel(rgb.b)
  )
}

export function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background))
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background))
  return (lighter + 0.05) / (darker + 0.05)
}

export interface NodeLabelColors {
  fill: string
  halo: string
}

const LABEL_DARK = '#000000'
const LABEL_LIGHT = '#ffffff'

export function readableNodeLabelColors(background: string): NodeLabelColors {
  const darkContrast = contrastRatio(LABEL_DARK, background)
  const lightContrast = contrastRatio(LABEL_LIGHT, background)
  if (lightContrast >= darkContrast) {
    return { fill: LABEL_LIGHT, halo: 'rgba(8, 20, 32, 0.72)' }
  }
  return { fill: LABEL_DARK, halo: 'rgba(255, 255, 255, 0.85)' }
}
