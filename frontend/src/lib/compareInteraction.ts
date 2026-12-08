/**
 * Pure helpers for coordinated action-index brushing and zooming on the
 * Compare page. Ranges operate on discrete action indices and never renumber
 * the selected interval, so absolute action indices stay meaningful.
 */

export interface ActionRange {
  start: number
  end: number
}

function toMaxStep(maxStep: number): number {
  return Number.isFinite(maxStep) ? Math.max(0, Math.floor(maxStep)) : 0
}

export function fullActionDomain(maxStep: number): ActionRange {
  return { start: 0, end: toMaxStep(maxStep) }
}

/** Normalise an arbitrary pair of action indices into an inclusive range clamped to [0, maxStep]. */
export function normalizeActionRange(a: number, b: number, maxStep: number): ActionRange {
  const top = toMaxStep(maxStep)
  const low = Math.max(0, Math.min(top, Math.round(Math.min(a, b))))
  const high = Math.max(0, Math.min(top, Math.round(Math.max(a, b))))
  return { start: low, end: high }
}

/** Clamp an existing range (or restore the full domain when it is null). */
export function clampActionDomain(range: ActionRange | null, maxStep: number): ActionRange {
  if (!range) {
    return fullActionDomain(maxStep)
  }
  return normalizeActionRange(range.start, range.end, maxStep)
}

export function isFullActionDomain(range: ActionRange, maxStep: number): boolean {
  const full = fullActionDomain(maxStep)
  return range.start <= full.start && range.end >= full.end
}

export function actionRangeContains(range: ActionRange | null, step: number): boolean {
  if (!range) {
    return false
  }
  return step >= range.start && step <= range.end
}

export function actionRangeSpan(range: ActionRange): number {
  return Math.max(0, range.end - range.start)
}

export function actionRangeIsSingle(range: ActionRange): boolean {
  return range.start === range.end
}

/** Fraction (0..1) of an absolute action index within a range; single-step ranges sit at the centre. */
export function stepToFraction(step: number, range: ActionRange): number {
  const span = actionRangeSpan(range)
  if (span <= 0) {
    return 0.5
  }
  return (step - range.start) / span
}

/** Convert a plot fraction back to an absolute, rounded action index inside the range. */
export function fractionToStep(fraction: number, range: ActionRange): number {
  const clamped = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0
  const span = actionRangeSpan(range)
  if (span <= 0) {
    return Math.round(range.start)
  }
  return Math.round(range.start + clamped * span)
}

function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) {
    return 1
  }
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const normalized = raw / magnitude
  const factor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return Math.max(1, Math.round(factor * magnitude))
}

/** Action-index ticks for a range, in absolute indices, including both endpoints. */
export function actionTicks(range: ActionRange, maxTicks = 10): number[] {
  const span = actionRangeSpan(range)
  if (span <= 0) {
    return [Math.round(range.start)]
  }
  const step = niceStep(span / Math.max(1, Math.floor(maxTicks)))
  const ticks: number[] = []
  for (let value = Math.ceil(range.start / step) * step; value <= range.end; value += step) {
    ticks.push(value)
  }
  if (ticks.length === 0 || ticks[0] !== range.start) {
    ticks.unshift(range.start)
  }
  if (ticks[ticks.length - 1] !== range.end) {
    ticks.push(range.end)
  }
  return ticks
    .filter((value, index, list) => list.indexOf(value) === index)
    .sort((left, right) => left - right)
}

export function describeActionDomain(range: ActionRange): string {
  return actionRangeIsSingle(range)
    ? `Action ${range.start}`
    : `Actions ${range.start}–${range.end}`
}
