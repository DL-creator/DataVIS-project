import type { ActionKind, ArticleOption } from '../types.js'

const ACTION_CODES: Record<string, ActionKind> = {
  f: 'forward',
  r: 'revisit',
  b: 'back',
}

export function parseArticleIds(value: string): number[] {
  return value.split(';').filter(Boolean).map(Number).filter(Number.isFinite)
}

export function actionKindFromCode(code: string): ActionKind {
  return ACTION_CODES[code] ?? 'forward'
}

export function articleLabel(
  options: ArticleOption[],
  articleId: number | null | undefined,
  fallback = 'Unknown article',
): string {
  if (articleId === null || articleId === undefined || articleId < 0) {
    return fallback
  }
  return options[articleId]?.label ?? `Article ${articleId}`
}

export function truncateText(
  label: string,
  maximum: number,
  suffix = '\u2026',
): string {
  if (label.length <= maximum) {
    return label
  }
  return `${label.slice(0, Math.max(0, maximum - suffix.length))}${suffix}`
}
