import assert from 'node:assert/strict'
import test from 'node:test'
import { interpolateBlues, interpolateViridis } from 'd3'
import {
  COMPLETION_RATE_DOMAIN,
  contrastRatio,
  DEFAULT_NODE_COLOR_PALETTE,
  EDGE_WIDTH_SCALE,
  edgeLegendSamples,
  edgeWidth,
  frequencyRatio,
  isMonotonic,
  luminanceSeries,
  minContrastAgainst,
  NODE_COLOR_PALETTE_STORAGE_KEY,
  NODE_FREQUENCY_MAPPING,
  NODE_MISSING_COLOR,
  nodeColorFromFraction,
  nodeColorFraction,
  nodeColorLegend,
  normalizeRatio,
  parseRgbColor,
  perceptuallyUniformColorInterpolator,
  readStoredNodeColorPalette,
  readableNodeLabelColors,
  relativeLuminance,
  sampleNodeColors,
  storeNodeColorPalette,
} from './visualEncoding.js'

function labColor(color: string): [number, number, number] {
  const rgb = parseRgbColor(color)!
  const linearize = (channel: number) => {
    const normalized = channel / 255
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4
  }
  const x = (linearize(rgb.r) * 0.4124564 + linearize(rgb.g) * 0.3575761 + linearize(rgb.b) * 0.1804375) / 0.95047
  const y = linearize(rgb.r) * 0.2126729 + linearize(rgb.g) * 0.7151522 + linearize(rgb.b) * 0.072175
  const z = (linearize(rgb.r) * 0.0193339 + linearize(rgb.g) * 0.119192 + linearize(rgb.b) * 0.9503041) / 1.08883
  const transform = (value: number) => value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116
  const fx = transform(x)
  const fy = transform(y)
  const fz = transform(z)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

function labDistance(first: string, second: string): number {
  const a = labColor(first)
  const b = labColor(second)
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function assertEvenPerceptualSteps(colors: readonly string[], label: string): void {
  const distances = colors.slice(1).map((color, index) => labDistance(colors[index], color))
  const ratio = Math.max(...distances) / Math.min(...distances)
  assert.ok(
    ratio < 1.6,
    `${label} adjacent CIELAB distances should be near-even; max/min ratio was ${ratio.toFixed(2)}`,
  )
}

test('square-root mapping spreads skewed low frequencies more than linear', () => {
  const maximum = 168
  const lowFrequency = 6

  const linear = frequencyRatio(lowFrequency, maximum, 'linear')
  const squareRoot = frequencyRatio(lowFrequency, maximum, 'sqrt')

  assert.ok(squareRoot > linear, 'sqrt should lift low frequencies above a linear ramp')
  assert.ok(squareRoot > 2 * linear, 'sqrt should roughly double the low-frequency response')
})

test('frequency ratio is continuous and monotonic between observations', () => {
  const maximum = 100
  const ratios = Array.from({ length: 100 }, (_, index) => (
    frequencyRatio(index + 1, maximum, NODE_FREQUENCY_MAPPING)
  ))

  for (let index = 1; index < ratios.length; index += 1) {
    assert.ok(ratios[index] > ratios[index - 1], 'each extra session should increase the ratio')
    assert.ok(ratios[index] - ratios[index - 1] < 1, 'ratio should change continuously, not in bins')
  }
  assert.equal(ratios[0], 0)
  assert.equal(ratios[ratios.length - 1], 1)
})

test('edge width is continuous, monotonic and bounded by the scale', () => {
  const maximum = 40
  const widths = Array.from({ length: maximum }, (_, index) => (
    edgeWidth(index + 1, maximum)
  ))

  assert.equal(widths[0], EDGE_WIDTH_SCALE.min)
  assert.equal(widths[widths.length - 1], EDGE_WIDTH_SCALE.max)
  for (let index = 1; index < widths.length; index += 1) {
    assert.ok(widths[index] > widths[index - 1], 'thicker lines should encode more sessions')
    assert.ok(widths[index] <= EDGE_WIDTH_SCALE.max)
  }
})

test('edge legend gives three representative widths for real task ranges', () => {
  const samples = edgeLegendSamples(134)

  assert.equal(samples.length, 3)
  assert.deepEqual(samples.map((sample) => sample.count), [1, 34, 134])
  assert.ok(samples[0].width === EDGE_WIDTH_SCALE.min)
  assert.ok(samples[2].width === EDGE_WIDTH_SCALE.max)
  assert.ok(samples[0].width < samples[1].width && samples[1].width < samples[2].width)
})

test('edge legend degrades gracefully when a task has one or two frequencies', () => {
  assert.deepEqual(edgeLegendSamples(1).map((sample) => sample.count), [1])
  assert.deepEqual(edgeLegendSamples(2).map((sample) => sample.count), [1, 2])
})

test('linear normalization maps the domain endpoints and midpoint exactly', () => {
  assert.equal(normalizeRatio(0, 0, 10, 'linear'), 0)
  assert.equal(normalizeRatio(5, 0, 10, 'linear'), 0.5)
  assert.equal(normalizeRatio(10, 0, 10, 'linear'), 1)
  assert.equal(normalizeRatio(-4, 0, 10, 'linear'), 0)
  assert.equal(normalizeRatio(14, 0, 10, 'linear'), 1)
})

test('square-root normalization lifts low values while preserving endpoints', () => {
  assert.equal(normalizeRatio(0, 0, 100, 'sqrt'), 0)
  assert.equal(normalizeRatio(25, 0, 100, 'sqrt'), 0.5)
  assert.equal(normalizeRatio(100, 0, 100, 'sqrt'), 1)
  assert.ok(normalizeRatio(10, 0, 100, 'sqrt')! > normalizeRatio(10, 0, 100, 'linear')!)
})

test('normalization returns null for missing values and handles a zero domain', () => {
  assert.equal(normalizeRatio(null, 0, 10, 'linear'), null)
  assert.equal(normalizeRatio(undefined, 0, 10, 'sqrt'), null)
  assert.equal(normalizeRatio(Number.NaN, 0, 10, 'linear'), null)
  assert.equal(normalizeRatio(0, 0, 0, 'sqrt'), 0)
  assert.equal(normalizeRatio(0, 0, 0, 'linear'), 0)
})

test('node color fractions distinguish missing values from valid zeros', () => {
  assert.equal(nodeColorFraction('outDegree', null, 100), null)
  assert.equal(nodeColorFraction('outDegree', 0, 100), 0)
  assert.equal(nodeColorFraction('distance', null, 4), null)
  assert.equal(nodeColorFraction('distance', 0, 4), 0)
  assert.equal(nodeColorFraction('completion', 0, COMPLETION_RATE_DOMAIN.max), 0)
  assert.equal(nodeColorFraction('completion', 1, COMPLETION_RATE_DOMAIN.max), 1)
  assert.equal(nodeColorFraction('frequency', 1, 1), 0)
  assert.equal(nodeColorFraction('frequency', 9, 9), 1)
})

test('completion rate always uses the fixed zero-to-one-hundred percent domain', () => {
  const legend = nodeColorLegend('completion', 500)

  assert.equal(legend.domainMin, 0)
  assert.equal(legend.domainMax, 1)
  assert.equal(legend.minLabel, '0%')
  assert.equal(legend.maxLabel, '100%')
  assert.equal(legend.mapping, 'linear')
  assert.equal(nodeColorFraction('completion', 0.5, 500), 0.5)
})

test('legend describes each mode with the correct units and normalization', () => {
  const frequency = nodeColorLegend('frequency', 168)
  assert.equal(frequency.title, 'Sessions at node')
  assert.equal(frequency.unit, 'sessions')
  assert.equal(frequency.mapping, 'sqrt')
  assert.equal(frequency.minLabel, '1')
  assert.equal(frequency.maxLabel, '168')

  const distance = nodeColorLegend('distance', 4, true)
  assert.equal(distance.title, 'Distance to target')
  assert.equal(distance.unit, 'steps')
  assert.equal(distance.mapping, 'linear')
  assert.equal(distance.minLabel, '0')
  assert.equal(distance.maxLabel, '4')
  assert.equal(distance.missingLabel, 'Unreachable / unavailable')

  const outDegree = nodeColorLegend('outDegree', 294, true)
  assert.equal(outDegree.title, 'Article out-degree')
  assert.equal(outDegree.unit, 'links')
  assert.equal(outDegree.mapping, 'sqrt')
  assert.equal(outDegree.domainMin, 0)
  assert.equal(outDegree.maxLabel, '294')
  assert.equal(outDegree.missingLabel, 'Unknown out-degree')

  assert.equal(nodeColorLegend('outDegree', 294, false).missingLabel, null)
  assert.equal(nodeColorLegend('availableProgress', 1, true).missingLabel, 'Unavailable')
  assert.equal(nodeColorLegend('availableProgress', 1, false).missingLabel, null)
})

test('node label colors keep readable contrast against light and dark fills', () => {
  const light = readableNodeLabelColors('rgb(247, 251, 255)')
  const dark = readableNodeLabelColors('rgb(8, 48, 107)')
  const missing = readableNodeLabelColors(NODE_MISSING_COLOR)

  assert.ok(contrastRatio(light.fill, 'rgb(247, 251, 255)') >= 4.5)
  assert.ok(contrastRatio(dark.fill, 'rgb(8, 48, 107)') >= 4.5)
  assert.ok(contrastRatio(missing.fill, NODE_MISSING_COLOR) >= 4.5)
  assert.notEqual(light.fill, dark.fill)
})

test('colour parsing supports rgb, rgba, and hex notation', () => {
  assert.deepEqual(parseRgbColor('rgb(1, 2, 3)'), { r: 1, g: 2, b: 3 })
  assert.deepEqual(parseRgbColor('rgba(1, 2, 3, 0.5)'), { r: 1, g: 2, b: 3 })
  assert.deepEqual(parseRgbColor('#fff'), { r: 255, g: 255, b: 255 })
  assert.deepEqual(parseRgbColor('#102030'), { r: 16, g: 32, b: 48 })
  assert.equal(parseRgbColor('not-a-colour'), null)
  assert.equal(relativeLuminance('not-a-colour'), 0)
})

test('both palettes map low values to light colors and high values to dark colors', () => {
  for (const palette of ['blues', 'viridis'] as const) {
    const samples = sampleNodeColors(palette, 0, 100, 11)
    const luminance = luminanceSeries(samples.map((sample) => sample.color))
    assert.ok(isMonotonic(luminance, 'decreasing'), `${palette} should darken as value increases`)
    assert.ok(luminance[0] - luminance[luminance.length - 1] > 0.2, `${palette} should have visible luminance range`)
  }
})

test('palette interpolation spaces colors evenly in CIELAB', () => {
  for (const [name, palette] of [
    ['Blues', interpolateBlues],
    ['Viridis', interpolateViridis],
  ] as const) {
    const uniform = perceptuallyUniformColorInterpolator(palette)
    const colors = Array.from({ length: 9 }, (_, index) => uniform(index / 8))
    assertEvenPerceptualSteps(colors, name)
    assert.equal(uniform(-1), palette(0))
    assert.equal(uniform(2), palette(1))
    assert.throws(() => uniform(Number.NaN), RangeError)
  }

  for (const palette of ['blues', 'viridis'] as const) {
    const colors = Array.from({ length: 9 }, (_, index) => (
      nodeColorFromFraction(palette, index / 8)
    ))
    assertEvenPerceptualSteps(colors, `Node ${palette}`)
  }
})

test('palette legend samples are deterministic and keep endpoints stable', () => {
  const blues = sampleNodeColors('blues', 0, 10, 5).map((sample) => sample.color)
  const viridis = sampleNodeColors('viridis', 0, 10, 5).map((sample) => sample.color)
  assert.deepEqual(blues, sampleNodeColors('blues', 0, 10, 5).map((sample) => sample.color))
  assert.deepEqual(viridis, sampleNodeColors('viridis', 0, 10, 5).map((sample) => sample.color))
  assert.equal(blues[0], nodeColorFromFraction('blues', 0))
  assert.equal(blues[4], nodeColorFromFraction('blues', 1))
  assert.equal(viridis[0], nodeColorFromFraction('viridis', 0))
  assert.equal(viridis[4], nodeColorFromFraction('viridis', 1))
  assert.notEqual(blues[2], viridis[2])
})

test('palette choice does not create misleading missing values', () => {
  assert.equal(nodeColorFromFraction('blues', null), NODE_MISSING_COLOR)
  assert.equal(nodeColorFromFraction('viridis', null), NODE_MISSING_COLOR)
  assert.equal(nodeColorFromFraction('blues', Number.NaN), NODE_MISSING_COLOR)
})

test('node labels remain readable against sampled palette colors', () => {
  for (const palette of ['blues', 'viridis'] as const) {
    for (const sample of sampleNodeColors(palette, 0, 1, 9)) {
      const label = readableNodeLabelColors(sample.color)
      assert.ok(minContrastAgainst(label.fill, [sample.color]) >= 4.5, `${palette} label contrast`)
    }
  }
})

test('palette preference storage falls back safely', () => {
  const memory = new Map<string, string>()
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value) },
  }
  assert.equal(readStoredNodeColorPalette(storage), DEFAULT_NODE_COLOR_PALETTE)
  storeNodeColorPalette(storage, 'viridis')
  assert.equal(memory.get(NODE_COLOR_PALETTE_STORAGE_KEY), 'viridis')
  assert.equal(readStoredNodeColorPalette(storage), 'viridis')
  memory.set(NODE_COLOR_PALETTE_STORAGE_KEY, 'invalid')
  assert.equal(readStoredNodeColorPalette(storage), DEFAULT_NODE_COLOR_PALETTE)
})
