export type Rating = '1' | '2' | '3' | '4' | '5' | 'NULL'

export type ExcessBinLabel = '0' | '1' | '2' | '3' | '4-5' | '6-10' | '11+'

export type ActionKind = 'forward' | 'revisit' | 'back'

export interface QualityCounts {
  sessionsTotal: number
  finishedSessions: number
  unfinishedSessions: number
  validFinishedSessions: number
  finishedExcludedFromDetourView: number
  invalidTransitionSessions: number
  unknownTargetSessions: number
  trailingBackClickSessions: number
  distanceExcludedSessions: number
  nullRatingFinishedSessions: number
}

export interface AxisMetadata {
  initialDistances: number[]
  excessMin: number
  excessMax: number
}

export interface DetourCell {
  initialDistance: number
  excessSteps: number
  rating: Rating
  count: number
  sessionIds: number[]
}

export interface DetourSession {
  id: number
  sourceId?: string
  status: 'finished'
  start: number
  target: number
  rating: Rating
  durationSeconds: number | null
  initialDistance: number
  excessSteps: number
  rawPath: string
  effectivePath: string
  rawStepArticles: string
  rawStepDistances: Array<number | null>
  rawActionKinds: string
  pathDistances: Array<number | null>
  effectiveRevisitFlags: string
  backClickPositions: number[]
  backClicks: number
  rawRevisits: number
  effectiveRevisits: number
  revisitedArticles: string
  endsWithBackClick: boolean
}

export type SessionStatus = 'finished' | 'unfinished'

export interface PairCount {
  key: string
  start: number
  target: number
  totalCount: number
  finishedCount: number
  unfinishedCount: number
  initialDistance: number | null
}

export interface SessionRecord {
  id: string
  status: SessionStatus
  start: number
  target: number
  targetKnown: boolean
  pairable: boolean
  rating: Rating | null
  durationSeconds: number | null
  initialDistance: number | null
  currentDistance: number | null
  excessSteps: number | null
  excessUndefinedReason: string | null
  progress: number | null
  invalidTransitions: number
  trailingBackClick: boolean
  rawLength: number
  effectiveLength: number
  backClicks: number
  rawRevisits: number
  effectiveRevisits: number
  revisitedArticles: string
  endsWithBackClick: boolean
  rawPath: string
  effectivePath: string
  rawStepArticles: string
  rawStepDistances: Array<number | null>
  rawActionKinds: string
  stepOpportunityShares?: Array<number | null>
  pathDistances: Array<number | null>
  effectiveRevisitFlags: string
  backClickPositions: number[]
  startOutDegree?: number | null
  firstClickOutDegree?: number | null
  firstClickOutDegreeChange?: number | null
  firstClickHubQuality?: number | null
  meanVisitedOutDegree?: number | null
  maxVisitedOutDegree?: number | null
  meanVisitedWordCount?: number | null
  firstClickProgress?: number | null
  progressMakingClickShare?: number | null
  distancePreservingClickShare?: number | null
  distanceIncreasingClickShare?: number | null
  meanProgressMakingLinkShare?: number | null
}

export interface ArticleSupport {
  articleId: number
  sessionCount: number
  share: number
}

export interface TransitionSupport {
  fromId: number
  toId: number
  kind: 'forward' | 'revisit' | 'back'
  sessionCount: number
  share: number
}

export interface BranchOutcome extends TransitionSupport {}

export interface BranchSupport {
  articleId: number
  sessionCount: number
  share: number
  outgoing: BranchOutcome[]
}

export interface RepeatedVisitSupport extends ArticleSupport {
  maxOccurrences: number
}

export interface PairSummary {
  key: string
  start: number
  target: number
  totalCount: number
  finishedCount: number
  unfinishedCount: number
  initialDistance: number | null
  uniqueSequenceCount: number
  commonArticles: ArticleSupport[]
  commonTransitions: TransitionSupport[]
  branchPoints: BranchSupport[]
  repeatedVisits: RepeatedVisitSupport[]
  omittedArticleCount: number
  omittedTransitionCount: number
  omittedBranchCount: number
}

export interface ShortestRouteReference {
  key: string
  start: number
  target: number
  distance: number | null
  articleIds: number[]
  verification: 'verified' | 'unreachable'
  uniqueness: null
}

export interface ExploreConfig {
  minSummarySupport: number
}

export interface AppData {
  schemaVersion: number
  ratings: Rating[]
  quality: QualityCounts
  articles: string[]
  articleOutDegree: Array<number | null>
  articleInDegree: Array<number | null>
  articleOutLinks: Array<string[] | null>
  articleCategories: Array<string[] | null>
  articleTextWordCount: Array<number | null>
  axes: AxisMetadata
  metricDefinitions: Record<string, string>
  exploreConfig: ExploreConfig
  pairCounts: PairCount[]
  records: SessionRecord[]
  pairSummaries: PairSummary[]
  shortestRoutes: ShortestRouteReference[]
}

export interface FilterState {
  distances: number[]
  excessBins: ExcessBinLabel[]
  ratings: Rating[]
}

export interface ExcessBin {
  label: ExcessBinLabel
  min: number
  max: number
  display: string
}

export interface HeatmapCell {
  key: string
  initialDistance: number
  excessBin: ExcessBinLabel
  count: number
  sessionIds: number[]
  ratingCounts: Partial<Record<Rating, number>>
}

export interface RouteAction {
  index: number
  kind: ActionKind
  articleId: number | null
  currentArticleId: number | null
  distance: number | null
  revisit: boolean
}

export interface RouteStep {
  index: number
  articleId: number
  distance: number | null
  revisit: boolean
}

export interface RouteViewModel {
  actions: RouteAction[]
  steps: RouteStep[]
}

export type StepSource = 'raw' | 'path'

export interface StepSelection {
  sessionId: number
  source: StepSource
  index: number
}

export interface PairSuggestion {
  session: DetourSession | null
  sameStartTarget: boolean
}

export type AppPage = 'patterns' | 'compare' | 'explore'

export interface CompareSelectionTransfer {
  target: 'a' | 'b' | 'complement'
  sessionIds: string[]
  label: string
}

export interface ArticleOption {
  id: number
  identifier: string
  label: string
  searchText: string
}

export interface PairDefinition {
  startIdentifier: string
  targetIdentifier: string
  rationale: string
}

export interface ResolvedPair {
  startId: number
  targetId: number
  sessionCount: number
  source: 'default' | 'largest'
}

export interface SuggestedPair {
  startId: number
  targetId: number
  startLabel: string
  targetLabel: string
  startIdentifier: string
  targetIdentifier: string
  sessionCount: number
  rationale: string
}

export interface SelectionState {
  startId: number | null
  targetId: number | null
  filters: ExploreFilters
  primarySessionId: string | null
  comparisonSessionId: string | null
  focusedArticleId: number | null
  stepIndex: number | null
  selectedOccurrences: Array<{ key: string; step: number; articleId: number }>
  inspectedRouteSessionId: string | null
}

export interface ExploreFilters {
  statuses: SessionStatus[]
  minSteps: number | null
  maxSteps: number | null
  backtracking: 'all' | 'with' | 'without'
  minBackClicks: number
  maxBackClicks: number | null
  revisits: 'all' | 'with' | 'without'
  minRevisits: number
  maxRevisits: number | null
  minTransitionSessions: number
}

export type GraphEdgeKind = 'forward' | 'revisit' | 'back'

export interface GraphSessionEvent {
  fromId: number
  toId: number
  kind: GraphEdgeKind
  actionIndex: number
}

export interface GraphNodeStats {
  articleId: number
  sessionCount: number
  visitCount: number
  revisitSessionCount: number
  backFromSessionCount: number
  backToSessionCount: number
  sessionIds: string[]
}

export interface GraphEdgeStats {
  key: string
  fromId: number
  toId: number
  kind: GraphEdgeKind
  sessionCount: number
  traversalCount: number
  sessionIds: string[]
}

export interface GraphSessionRoute {
  sessionId: string
  events: GraphSessionEvent[]
}

export interface StepNodeStats {
  key: string
  step: number
  articleId: number
  sessionCount: number
  visitCount: number
  revisitCount: number
  backArrivalCount: number
  sessionIds: string[]
  arrivalKinds: Record<GraphEdgeKind, number>
  outDegree: number | null
  distanceToTarget: number | null
  completionFinishedCount: number
  completionRate: number
}

export interface StepLinkStats {
  key: string
  fromKey: string
  toKey: string
  fromStep: number
  toStep: number
  fromArticleId: number
  toArticleId: number
  kind: GraphEdgeKind
  sessionCount: number
  traversalCount: number
  sessionIds: string[]
}

export interface StepColumn {
  step: number
  nodeKeys: string[]
}

export interface StepPath {
  sessionId: string
  nodeKeys: string[]
  linkKeys: string[]
  isComplete: boolean
}

export interface NavigationStepData {
  columns: StepColumn[]
  nodes: StepNodeStats[]
  links: StepLinkStats[]
  paths: StepPath[]
  totalSessions: number
  totalStepCount: number
  omittedLinkCount: number
  omittedNodeCount: number
}

export interface NavigationGraphData {
  nodes: GraphNodeStats[]
  edges: GraphEdgeStats[]
  routes: GraphSessionRoute[]
  sessionCount: number
  startId: number
  targetId: number
  totalNodeCount: number
  totalEdgeCount: number
  omittedByFrequencyCount: number
  omittedByFrequencyNodeCount: number
  omittedByLimitNodeCount: number
  omittedIsolatedNodeCount: number
  omittedByLimitEdgeCount: number
}

export interface NavigationGraphConfig {
  minTransitionSessions: number
  maxNodes: number
  startId: number
  targetId: number
  requiredArticleIds: number[]
}

export interface NavigationStepConfig {
  minTransitionSessions: number
  maxSteps: number | null
  requiredArticleIds: number[]
  outDegreeByArticle?: Array<number | null>
}

export type ShortestRouteStatus = 'verified' | 'unreachable' | 'missing' | 'mismatch'

export interface ShortestRouteInfo {
  status: ShortestRouteStatus
  articleIds: number[]
  edgeKeys: string[]
  distance: number | null
  note: string
}

export interface SequenceGroup {
  key: string
  sessionIds: string[]
  sessionCount: number
  rawPath: string
}

export interface FocusedTransition {
  fromId: number
  toId: number
}
