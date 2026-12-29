import { create } from 'zustand'
import type { DashboardActionItem } from '@/types'
import { log } from '@/utils/logger'
import { safeUrl } from '@/utils/sanitizeHtml'

/** Active filter applied by an action to the rows of a target widget */
export interface ActionFilter {
  sourceWidgetId: number
  field: string
  value: unknown
  /** Belongs to an open drill: the "Back" button of the drill removes it */
  drill?: boolean
  /** Lasts while the pointer is over the element of the source widget */
  hover?: boolean
}

export interface DrillReplaceEntry {
  sourceWidgetId: number
  targetWidgetIds: number[]
  filters: ActionFilter[]               // legacy client-side filters (no paramName configured)
  paramOverrides: Record<string, unknown> // param-based drill (action.config.paramName set)
  label: string
  seriesName?: string
}

interface ActionContext {
  /** Widgets of the report: the targets of an action set for all of them ("*") */
  widgetIds?: number[]
  navigate?: (path: string) => void
}

interface ActionState extends ActionContext {
  actions: DashboardActionItem[]
  activeFilters: Record<number, ActionFilter[]>  // targetWidgetId -> filters
  highlights: Record<number, ActionFilter>       // targetWidgetId -> highlighted value
  drillReplaceStack: DrillReplaceEntry[]

  setActions: (actions: DashboardActionItem[], context?: ActionContext) => void

  /** A click on an element or a row (CLICK, also runs the SELECT actions) or the pointer over it (HOVER) */
  triggerAction: (sourceWidgetId: number, triggerType: 'CLICK' | 'HOVER', data: Record<string, unknown>) => void

  /** The pointer left the element of the source widget */
  clearHover: (sourceWidgetId: number) => void

  /** Removes one filter or highlight set by a click from all widgets */
  removeFilter: (filter: ActionFilter) => void
  clearFilters: () => void

  // Undo a drill replace (back button)
  undoDrillReplace: (sourceWidgetId: number) => void

  // Reset all
  reset: () => void
}

const sameField = (a: ActionFilter, b: ActionFilter) =>
  a.sourceWidgetId === b.sourceWidgetId && a.field === b.field && !a.drill === !b.drill
const sameFilter = (a: ActionFilter, b: ActionFilter) => sameField(a, b) && String(a.value) === String(b.value)

/** The filters of all widgets without those that match; a widget left without filters has no entry */
function dropFilters(filters: Record<number, ActionFilter[]>, matches: (f: ActionFilter) => boolean): Record<number, ActionFilter[]> {
  return Object.fromEntries(Object.entries(filters)
    .map(([id, list]) => [id, list.filter(f => !matches(f))] as const)
    .filter(([, list]) => list.length > 0))
}

function dropHighlights(highlights: Record<number, ActionFilter>, matches: (f: ActionFilter) => boolean): Record<number, ActionFilter> {
  return Object.fromEntries(Object.entries(highlights).filter(([, h]) => !matches(h)))
}

export const useActionStore = create<ActionState>((set, get) => ({
  actions: [],
  activeFilters: {},
  highlights: {},
  drillReplaceStack: [],

  setActions: (actions, context) => set({ actions, ...context }),

  triggerAction: (sourceWidgetId, triggerType, data) => {
    const hover = triggerType === 'HOVER'
    const { actions, widgetIds = [], navigate } = get()

    // Find matching actions; the pointer over an element must not open pages or replace widgets
    const matching = actions.filter(a =>
      a.isActive &&
      a.sourceWidgetId === sourceWidgetId &&
      (hover
        ? a.triggerType === 'HOVER' && (a.actionType === 'FILTER' || a.actionType === 'HIGHLIGHT')
        : a.triggerType !== 'HOVER')
    )
    if (matching.length === 0) return
    log.action('triggerAction', { sourceWidgetId, triggerType, dataKeys: Object.keys(data), name: data.name, seriesName: data.seriesName })

    let activeFilters = get().activeFilters
    let highlights = get().highlights

    // Batch DRILL_REPLACE actions from the same trigger into ONE stack entry.
    // Each action may contribute either a parameter override (preferred) or a
    // client-side field filter (legacy, for actions without config.paramName).
    const drillParamOverrides: Record<string, unknown> = {}
    const drillFilters: ActionFilter[] = []
    const drillTargets = new Set<number>()
    const drillLabels: string[] = []
    let drillSeries: string | undefined
    let hasDrillAction = false

    for (const action of matching) {
      const sourceValue = data[action.sourceField || '']
      const hasValue = sourceValue !== undefined && sourceValue !== null
      const filter: ActionFilter = {
        sourceWidgetId,
        field: action.targetField || action.sourceField || '',
        value: sourceValue,
        ...(hover ? { hover } : {}),
      }

      switch (action.actionType) {
        case 'FILTER': {
          const targetIds = resolveTargetWidgets(action, widgetIds)
          // A second click on the same element takes the filter away
          const applied = !hover && targetIds.some(id => activeFilters[id]?.some(f => sameFilter(f, filter)))
          activeFilters = { ...activeFilters }
          for (const targetId of targetIds) {
            const kept = (activeFilters[targetId] || []).filter(f => !sameField(f, filter))
            if (hasValue && !applied) kept.push(filter)
            if (kept.length > 0) activeFilters[targetId] = kept
            else delete activeFilters[targetId]
          }
          break
        }

        case 'HIGHLIGHT': {
          const targetIds = resolveTargetWidgets(action, widgetIds)
          const applied = !hover && targetIds.some(id => highlights[id] && sameFilter(highlights[id], filter))
          highlights = { ...highlights }
          for (const targetId of targetIds) {
            if (hasValue && !applied) highlights[targetId] = filter
            else delete highlights[targetId]
          }
          break
        }

        case 'NAVIGATE': {
          if (action.targetReportId) {
            const params = mappedParams(action, data)
            if (Object.keys(params).length === 0 && filter.field && hasValue) params[filter.field] = sourceValue
            const query = new URLSearchParams(Object.entries(params).map(([name, value]) => [name, String(value)])).toString()
            const path = `/reports/${action.targetReportId}${query ? `?${query}` : ''}`
            if (navigate) navigate(path)
            else window.location.href = path
          }
          break
        }

        case 'URL': {
          const url = safeUrl(fillTemplate(action.urlTemplate || '', data))
          if (url) window.open(url, '_blank', 'noopener')
          break
        }

        case 'DRILL_REPLACE': {
          hasDrillAction = true
          const targetIds = namedWidgets(action)
          targetIds.forEach(t => drillTargets.add(t))
          if (data.seriesName != null) drillSeries = String(data.seriesName)
          if (!hasValue) break

          const params = mappedParams(action, data)
          if (hasParamConfig(action)) {
            // The SQL of the target runs again with the values in its WHERE
            Object.assign(drillParamOverrides, params)
          } else {
            // Legacy field-based drill: client-side filter on widget data.
            const drillFilter: ActionFilter = { ...filter, drill: true }
            drillFilters.push(drillFilter)
            activeFilters = { ...activeFilters }
            for (const targetId of targetIds) {
              activeFilters[targetId] = [
                ...(activeFilters[targetId] || []).filter(f => !sameField(f, drillFilter)),
                drillFilter,
              ]
            }
          }
          drillLabels.push(String(sourceValue))
          break
        }
      }
    }

    // Combine all DRILL_REPLACE actions from this trigger into one stack entry
    const entry: DrillReplaceEntry | null = hasDrillAction && drillTargets.size > 0 ? {
      sourceWidgetId,
      targetWidgetIds: [...drillTargets],
      filters: drillFilters,
      paramOverrides: drillParamOverrides,
      label: drillLabels.join(' / '),
      seriesName: drillSeries,
    } : null

    set(state => ({
      activeFilters,
      highlights,
      ...(entry ? { drillReplaceStack: [...state.drillReplaceStack, entry] } : {}),
    }))
  },

  clearHover: (sourceWidgetId) => {
    const { activeFilters, highlights } = get()
    const ofHover = (f: ActionFilter) => !!f.hover && f.sourceWidgetId === sourceWidgetId
    const filtered = Object.values(activeFilters).some(list => list.some(ofHover))
    const highlighted = Object.values(highlights).some(ofHover)
    if (!filtered && !highlighted) return
    set({
      activeFilters: filtered ? dropFilters(activeFilters, ofHover) : activeFilters,
      highlights: highlighted ? dropHighlights(highlights, ofHover) : highlights,
    })
  },

  removeFilter: (filter) => set(state => ({
    activeFilters: dropFilters(state.activeFilters, f => sameFilter(f, filter)),
    highlights: dropHighlights(state.highlights, f => sameFilter(f, filter)),
  })),

  clearFilters: () => set(state => ({
    activeFilters: dropFilters(state.activeFilters, f => !f.drill),
    highlights: {},
  })),

  undoDrillReplace: (sourceWidgetId: number) => {
    log.action('undoDrillReplace', { sourceWidgetId })
    const { drillReplaceStack, activeFilters } = get()
    const idx = drillReplaceStack.findIndex(e => e.sourceWidgetId === sourceWidgetId)
    if (idx === -1) return
    set({
      drillReplaceStack: drillReplaceStack.filter((_, i) => i !== idx),
      activeFilters: dropFilters(activeFilters, f => !!f.drill && f.sourceWidgetId === sourceWidgetId),
    })
  },

  reset: () => set({
    actions: [], widgetIds: undefined, navigate: undefined, activeFilters: {}, highlights: {}, drillReplaceStack: [],
  }),
}))

// Expose store on window for diagnostic console access:
//   __actionStore.getState().activeFilters
//   __actionStore.getState().drillReplaceStack
if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__actionStore = useActionStore
}

const targetParts = (action: DashboardActionItem) =>
  (action.targetWidgetIds || '').split(',').map(s => s.trim()).filter(Boolean)

/** Targets listed by id */
function namedWidgets(action: DashboardActionItem): number[] {
  return targetParts(action).filter(s => s !== '*' && !s.startsWith('-')).map(Number).filter(n => !isNaN(n))
}

/** "2,3" are these widgets, "*" all except the source, "*,-4" all except the source and widget 4 */
function resolveTargetWidgets(action: DashboardActionItem, widgetIds: number[]): number[] {
  const parts = targetParts(action)
  if (!parts.includes('*')) return namedWidgets(action)
  const excluded = new Set(parts.filter(s => s.startsWith('-')).map(s => Number(s.slice(1))))
  return widgetIds.filter(id => id !== action.sourceWidgetId && !excluded.has(id))
}

interface SplitConfig { separator?: string; index?: number }
interface ParamConfig {
  paramName?: string
  split?: SplitConfig
  paramMappings?: Array<{ paramName: string; sourceField?: string; split?: SplitConfig }>
}

const paramConfig = (action: DashboardActionItem) => (action.config ?? {}) as ParamConfig

function hasParamConfig(action: DashboardActionItem): boolean {
  const { paramName, paramMappings } = paramConfig(action)
  return !!paramName || (Array.isArray(paramMappings) && paramMappings.length > 0)
}

function splitValue(raw: unknown, split?: SplitConfig): unknown {
  if (!split?.separator || typeof raw !== 'string') return raw
  return raw.split(split.separator)[typeof split.index === 'number' ? split.index : 0] ?? raw
}

/** Report parameters set by one click: config.paramMappings, each with its own column, or config.paramName */
function mappedParams(action: DashboardActionItem, data: Record<string, unknown>): Record<string, unknown> {
  const { paramName, split, paramMappings } = paramConfig(action)
  const mappings = Array.isArray(paramMappings) && paramMappings.length > 0
    ? paramMappings
    : paramName ? [{ paramName, split, sourceField: undefined }] : []
  const params: Record<string, unknown> = {}
  for (const mapping of mappings) {
    if (!mapping.paramName) continue
    const raw = data[mapping.sourceField || action.sourceField || '']
    if (raw != null) params[mapping.paramName] = splitValue(raw, mapping.split)
  }
  return params
}

/** {column} takes the value of the clicked row; one that starts the template holds the address itself, not a part of it */
function fillTemplate(template: string, data: Record<string, unknown>): string {
  return template.trim().replace(/\{([^{}]+)\}/g, (match, key: string, offset: number) => {
    if (!(key in data)) return match
    const value = String(data[key] ?? '')
    return offset === 0 ? value : encodeURIComponent(value)
  })
}

/**
 * Parameters of one drill-replace target: the base values, the values of the drills that show its source
 * (a drill opened from a drilled widget) and the values of the drill that shows it. Two drills open on
 * different charts do not filter each other's targets.
 */
export function drillParamsForTarget(
  base: Record<string, unknown>,
  drillStack: DrillReplaceEntry[],
  widgetId: number,
  seen: Set<number> = new Set(),
): Record<string, unknown> {
  const entry = [...drillStack].reverse().find(e => e.targetWidgetIds.includes(widgetId))
  if (!entry || seen.has(widgetId)) return { ...base }
  seen.add(widgetId)
  return { ...drillParamsForTarget(base, drillStack, entry.sourceWidgetId, seen), ...(entry.paramOverrides || {}) }
}
