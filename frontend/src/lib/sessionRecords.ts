import type { ActionKind, ArticleOption, GraphEdgeKind, SessionRecord } from '../types.js'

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

export function reconstructTransitions(
  record: SessionRecord,
): { fromId: number; toId: number; kind: GraphEdgeKind }[] {
  const articles = parseArticleIds(record.rawStepArticles)
  const kinds = record.rawActionKinds.split('')
  const history: number[] = []
  const events: { fromId: number; toId: number; kind: GraphEdgeKind }[] = []
  for (let i = 0; i < kinds.length; i += 1) {
    const code = kinds[i]
    const observed = articles[i]
    if (code === 'b') {
      const fromId = history[history.length - 1] ?? record.start
      const toId = Number.isFinite(observed) && observed >= 0 ? observed : fromId
      events.push({ fromId, toId, kind: 'back' })
      if (history.length > 1) history.pop()
      continue
    }
    if (!Number.isFinite(observed) || observed < 0) continue
    if (history.length === 0) {
      history.push(observed)
      continue
    }
    const fromId = history[history.length - 1]
    events.push({ fromId, toId: observed, kind: code === 'r' ? 'revisit' : 'forward' })
    history.push(observed)
  }
  return events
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
