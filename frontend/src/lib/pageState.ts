import type { ExploreFilters } from '../types.js'
import type { ActionRange } from './compareInteraction.js'
import type { CompareGroupDefinition } from './compareNavigation.js'
import type { SessionAttributeKey, SessionOutcomeFilter } from './sessionAttributes.js'

export interface PatternsPageState {
  outcome: 'split' | SessionOutcomeFilter
  attributes: SessionAttributeKey[]
  focusedPair: { x: SessionAttributeKey; y: SessionAttributeKey; display: 'standard' | 'binned' | 'histogram' } | null
  focusedOutcome: 'finished' | 'unfinished' | null
  selectedIds: string[]
  filterToSelection: boolean
  colorScale: 'log' | 'linear'
  densityMode: 'count' | 'proportion'
  binCount: number
  overviewBinCount: number
  fullRange: boolean
  controlsOpen: boolean
  attributesOpen: boolean
  advancedOpen: boolean
  detailsOpen: boolean
  maximized: boolean
  distanceMin: number | null
  distanceMax: number | null
  startArticle: number | null
  targetArticle: number | null
  matrixViewport: { width: number; height: number }
}

export interface ComparePageState {
  groupA: CompareGroupDefinition
  groupB: CompareGroupDefinition
  distance: number | null
  startId: number | null
  targetId: number | null
  excludeOverlap: boolean
  aggregation: 'mean' | 'median'
  minSupport: number
  maxStep: number
  selectedStep: number
  zoomRange: ActionRange | null
  rangeStartInput: string
  rangeEndInput: string
  highlightedGroup: 'a' | 'b' | null
  pairMinSupport: number
  pairRequireBoth: boolean
  filtersOpen: boolean
  settingsOpen: boolean
  stepDetailsOpen: boolean
  detailsOpen: boolean
  pairsOpen: boolean
}

export interface ExplorePageState {
  filters: ExploreFilters
  controlsOpen: boolean
  selectedOccurrences: Array<{ key: string; step: number; articleId: number }>
  inspectedRouteSessionId: string | null
}

export function savePatternsState(state: PatternsPageState): void {
  sessionStorage.setItem('patternsState', JSON.stringify(state))
}

export function loadPatternsState(): PatternsPageState | null {
  const stored = sessionStorage.getItem('patternsState')
  return stored ? JSON.parse(stored) : null
}

export function saveCompareState(state: ComparePageState): void {
  sessionStorage.setItem('compareState', JSON.stringify(state))
}

export function loadCompareState(): ComparePageState | null {
  const stored = sessionStorage.getItem('compareState')
  return stored ? JSON.parse(stored) : null
}

export function saveExploreState(state: ExplorePageState): void {
  sessionStorage.setItem('exploreState', JSON.stringify(state))
}

export function loadExploreState(): ExplorePageState | null {
  const stored = sessionStorage.getItem('exploreState')
  return stored ? JSON.parse(stored) : null
}

export function clearPatternsState(): void {
  sessionStorage.removeItem('patternsState')
}

export function clearCompareState(): void {
  sessionStorage.removeItem('compareState')
}

export function clearExploreState(): void {
  sessionStorage.removeItem('exploreState')
}