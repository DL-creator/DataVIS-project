/**
 * Shared typography and neutral surfaces for charts.
 *
 * CSS owns the same values (`--wiki-body`, `--wiki-paper`, `--wiki-surface`, `--wiki-line` in
 * styles.css). Canvas cannot read CSS variables in a `font` string, so Canvas code takes them from here.
 * SVG text needs nothing: it inherits `font-family` from the document, which styles.css sets.
 */
export const FONT_SANS = 'Arial, Helvetica, sans-serif'

/** Build a canvas `font` string, e.g. canvasFont(11, 600) -> "600 11px Arial, Helvetica, sans-serif". */
export function canvasFont(sizePx: number, weight: number | 'normal' | 'bold' = 'normal'): string {
  return `${weight === 'normal' ? '' : `${weight} `}${sizePx}px ${FONT_SANS}`
}

export const CHART_PAPER = '#ffffff'
export const CHART_CELL = '#f8f9fa'
export const CHART_GRID = '#dfe2e6'
export const CHART_FRAME = '#c8ccd1'
export const CHART_INK = '#202122'
export const CHART_MUTED = '#54595d'

/**
 * Shared SVG/Canvas axis text sizes (in chart user units for SVG, CSS pixels for
 * Canvas). Kept in sync with `--text-axis-tick` and `--text-axis-title` in styles.css.
 */
export const AXIS_TICK_FONT_SIZE = 11
export const AXIS_TITLE_FONT_SIZE = 12

/**
 * Shared styling for individual session marks. Both the SPLOM cells and the
 * focused detail view draw on Canvas in CSS pixels, so using one configuration
 * keeps point shape, colour, opacity and radius identical across the two views.
 * The larger focused plot naturally spreads the same marks further apart; do
 * not inflate the radius with the plot area.
 */
export const SESSION_POINT_STYLE = {
  fill: 'rgba(31, 93, 135, 0.72)',
  dimmedFill: 'rgba(31, 93, 135, 0.18)',
  selectedFill: 'rgba(199, 81, 42, 0.92)',
  radius: 2,
  selectedRadius: 2.75,
} as const
