import { create } from 'zustand'
import i18n from 'i18next'
import type { ChartLayerItem } from '@/types'
import {
  COLS, EMPTY_DOC, WIDGET_DEFAULTS, moveToTab, newId, newLayerId, nextRow, placeOf,
  type DesignerContainer, type DesignerDoc, type DesignerParameter, type DesignerWidget, type FilterPanel, type Position, type WidgetType,
} from '@/components/designer/model'
import { linkNewFilters, renameFilter, useQueryTexts } from '@/components/designer/usedFilters'

export type { DesignerWidget } from '@/components/designer/model'

interface ReportMeta {
  reportId: number | null
  reportSlug: string | null
  reportStatus: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'
  reportName: string
  reportDescription: string
  /** Layout settings of the report other than the filter panel, kept as they are */
  layout: Record<string, unknown>
}

/** Ids given by the server while the report was being saved */
export interface SavedIds {
  widgets: Map<string, number>
  containers: Map<string, number>
  layers: Map<number, number>
}

interface DesignerState extends ReportMeta, DesignerDoc {
  selectedWidgetId: string | null
  /** Tab shown on the canvas by container */
  activeTabs: Record<string, number>
  previewMode: boolean
  dirty: boolean

  past: DesignerDoc[]
  future: DesignerDoc[]
  /** The last edit: the next one of the same kind within a second joins its undo step */
  lastStep: { name: string; at: number } | null
  saved: { doc: DesignerDoc; name: string; description: string }

  load: (meta: ReportMeta, doc: DesignerDoc) => void
  /** Forgets the report when the designer is left, or starts a new one */
  reset: (reportName?: string) => void
  /** `sent` is the state that was written, edits made meanwhile stay unsaved; without it only the ids are kept */
  applySaved: (ids: SavedIds, sent?: { doc: DesignerDoc; name: string; description: string }) => void
  setReportMeta: (meta: { reportName?: string; reportDescription?: string }) => void
  setReportStatus: (status: ReportMeta['reportStatus']) => void

  /** Every change of the report goes through here */
  edit: (change: (doc: DesignerDoc) => Partial<DesignerDoc>, step?: string) => void
  undo: () => void
  redo: () => void

  addWidget: (type: WidgetType, place?: { position?: { x: number; y: number }; tab?: { clientId: string; tab: number } | null }) => void
  updateWidget: (id: string, updates: Partial<DesignerWidget>) => void
  /** Changes settings of the widget; undefined removes a setting */
  setConfig: (id: string, patch: Record<string, unknown>) => void
  moveWidget: (id: string, position: Position) => void
  removeWidget: (id: string) => void
  duplicateWidget: (id: string) => void
  placeWidget: (id: string, target: { clientId: string; tab: number } | null) => void

  setLayers: (widgetId: string, layers: ChartLayerItem[]) => void
  updateLayer: (widgetId: string, layerId: number, patch: Partial<ChartLayerItem>) => void

  setContainers: (containers: DesignerContainer[], step?: string) => void
  setParameters: (parameters: DesignerParameter[], step?: string) => void
  /** The queries keep the old name and take the value of the renamed filter */
  renameParameter: (key: string, name: string) => void
  updateParameter: (key: string, patch: Partial<DesignerParameter>) => void
  setFilterPanel: (patch: Partial<FilterPanel>) => void

  selectWidget: (id: string | null) => void
  showTab: (clientId: string, tab: number) => void
  togglePreview: () => void
}

const HISTORY_LIMIT = 100
const JOIN_MS = 1000

const DOC_KEYS = ['widgets', 'widgetLayers', 'containers', 'parameters', 'filterPanel'] as const

export const docOf = (s: DesignerDoc): DesignerDoc => ({
  widgets: s.widgets, widgetLayers: s.widgetLayers, containers: s.containers, parameters: s.parameters, filterPanel: s.filterPanel,
})
const sameDoc = (a: DesignerDoc, b: DesignerDoc) => DOC_KEYS.every(key => a[key] === b[key])
const isDirty = (s: DesignerDoc & Pick<DesignerState, 'reportName' | 'reportDescription' | 'saved'>) =>
  !sameDoc(s, s.saved.doc) || s.reportName !== s.saved.name || s.reportDescription !== s.saved.description

const EMPTY_META: ReportMeta = {
  reportId: null, reportSlug: null, reportStatus: 'DRAFT', reportName: '', reportDescription: '', layout: {},
}

/** Name of an undo step: the widget and the settings that changed */
function stepName(widget: DesignerWidget | undefined, updates: Partial<DesignerWidget>): string {
  const keys = Object.keys(updates).filter(k => k !== 'chartConfig')
  if (updates.chartConfig) {
    const before = widget?.chartConfig ?? {}
    const names = new Set([...Object.keys(before), ...Object.keys(updates.chartConfig)])
    keys.push(...[...names].filter(k => before[k] !== updates.chartConfig![k]).map(k => `config.${k}`))
  }
  return `widget:${widget?.id}:${keys.sort().join(',')}`
}

/** The same documents with the server ids; a document reached twice stays one object, so "unsaved" is still seen by reference */
function withIds({ widgets, containers, layers }: SavedIds) {
  const once = <T extends object>(change: (value: T) => T) => {
    const seen = new Map<T, T>()
    return (value: T) => {
      if (!seen.has(value)) seen.set(value, change(value))
      return seen.get(value)!
    }
  }
  const ofWidgets = once((list: DesignerWidget[]) => widgets.size === 0 ? list : list.map(w => {
    const serverId = widgets.get(w.id)
    return serverId === undefined || serverId === w.serverId ? w : { ...w, serverId, copyOf: undefined }
  }))
  const ofContainers = once((list: DesignerContainer[]) => containers.size === 0 ? list : list.map(c => {
    const serverId = containers.get(c.clientId)
    return serverId === undefined || serverId === c.serverId ? c : { ...c, serverId }
  }))
  const ofLayers = once((map: Record<string, ChartLayerItem[]>) => layers.size === 0 ? map : Object.fromEntries(
    Object.entries(map).map(([id, list]) => [id, list.map(l => layers.has(l.id) ? { ...l, id: layers.get(l.id)! } : l)])))
  return (doc: DesignerDoc): DesignerDoc => ({
    ...doc, widgets: ofWidgets(doc.widgets), containers: ofContainers(doc.containers), widgetLayers: ofLayers(doc.widgetLayers),
  })
}

export const useDesignerStore = create<DesignerState>((set, get) => ({
  ...EMPTY_META,
  ...EMPTY_DOC,
  selectedWidgetId: null,
  activeTabs: {},
  previewMode: false,
  dirty: false,
  past: [],
  future: [],
  lastStep: null,
  saved: { doc: EMPTY_DOC, name: '', description: '' },

  load: (meta, doc) => set({
    ...meta, ...doc,
    selectedWidgetId: null, activeTabs: {}, previewMode: false, dirty: false, past: [], future: [], lastStep: null,
    saved: { doc, name: meta.reportName, description: meta.reportDescription },
  }),

  reset: (reportName = '') => get().load({ ...EMPTY_META, reportName }, EMPTY_DOC),

  applySaved: (ids, sent) => set(s => {
    const patch = withIds(ids)
    const next = {
      ...patch(docOf(s)),
      past: s.past.map(patch),
      future: s.future.map(patch),
      saved: sent ? { ...sent, doc: patch(sent.doc) } : { ...s.saved, doc: patch(s.saved.doc) },
    }
    return { ...next, dirty: isDirty({ ...s, ...next }) }
  }),

  setReportMeta: meta => set(s => ({ ...meta, dirty: isDirty({ ...s, ...meta }) })),
  setReportStatus: reportStatus => set({ reportStatus }),

  edit: (change, step) => set(s => {
    const before = docOf(s)
    const doc = linkNewFilters({ ...before, ...change(before) }, before, useQueryTexts.getState().texts)
    if (sameDoc(doc, before)) return {}
    const now = Date.now()
    const join = step !== undefined && s.lastStep?.name === step && now - s.lastStep.at < JOIN_MS && s.past.length > 0
    return {
      ...doc,
      past: join ? s.past : [...s.past.slice(1 - HISTORY_LIMIT), before],
      future: [],
      lastStep: step === undefined ? null : { name: step, at: now },
      dirty: isDirty({ ...s, ...doc }),
    }
  }),

  undo: () => set(s => {
    const doc = s.past[s.past.length - 1]
    if (!doc) return {}
    return {
      ...doc, past: s.past.slice(0, -1), future: [docOf(s), ...s.future], lastStep: null, dirty: isDirty({ ...s, ...doc }),
      selectedWidgetId: doc.widgets.some(w => w.id === s.selectedWidgetId) ? s.selectedWidgetId : null,
    }
  }),

  redo: () => set(s => {
    const doc = s.future[0]
    if (!doc) return {}
    return {
      ...doc, past: [...s.past, docOf(s)], future: s.future.slice(1), lastStep: null, dirty: isDirty({ ...s, ...doc }),
      selectedWidgetId: doc.widgets.some(w => w.id === s.selectedWidgetId) ? s.selectedWidgetId : null,
    }
  }),

  addWidget: (type, { position, tab } = {}) => {
    const { w, h, chartConfig = {} } = WIDGET_DEFAULTS[type]
    const id = newId('w')
    get().edit(doc => {
      const inside = new Set(doc.containers.flatMap(c => c.tabGroups.flat()))
      const group = tab ? doc.containers.find(c => c.clientId === tab.clientId)?.tabGroups[tab.tab] ?? [] : null
      const neighbours = doc.widgets.filter(x => group ? group.includes(x.id) : !inside.has(x.id))
      // Lists of widgets show their titles, so the second chart is "Chart 2"
      const base = i18n.t(`widgets.type.${type.toLowerCase()}`)
      const taken = new Set(doc.widgets.map(x => x.title))
      let title = base
      for (let n = 2; taken.has(title); n++) title = `${base} ${n}`
      const widget: DesignerWidget = {
        id, widgetType: type, title, body: '',
        queryId: null, datasourceId: null, rawSql: '', chartConfig: { ...chartConfig },
        position: position ? { x: Math.max(0, Math.min(COLS - w, position.x)), y: Math.max(0, position.y), w, h } : { x: 0, y: nextRow(neighbours), w, h },
        style: {}, paramMapping: {}, isVisible: true,
      }
      return { widgets: [...doc.widgets, widget], ...(tab ? { containers: moveToTab(doc.containers, id, tab) } : {}) }
    })
    set({ selectedWidgetId: id })
  },

  updateWidget: (id, updates) => {
    const widget = get().widgets.find(w => w.id === id)
    if (!widget) return
    get().edit(doc => ({ widgets: doc.widgets.map(w => w.id === id ? { ...w, ...updates } : w) }), stepName(widget, updates))
  },

  setConfig: (id, patch) => {
    const widget = get().widgets.find(w => w.id === id)
    if (!widget) return
    const chartConfig = Object.fromEntries(Object.entries({ ...widget.chartConfig, ...patch }).filter(([, v]) => v !== undefined))
    get().updateWidget(id, { chartConfig })
  },

  moveWidget: (id, position) => {
    // A click ends a drag by zero cells: it is not a change
    const current = get().widgets.find(w => w.id === id)?.position
    if (!current || (['x', 'y', 'w', 'h'] as const).every(k => current[k] === position[k])) return
    get().updateWidget(id, { position })
  },

  removeWidget: id => {
    get().edit(doc => ({
      widgets: doc.widgets.filter(w => w.id !== id),
      containers: placeOf(doc.containers, id) ? moveToTab(doc.containers, id, null) : doc.containers,
    }))
    set(s => s.selectedWidgetId === id ? { selectedWidgetId: null } : {})
  },

  duplicateWidget: id => {
    const copyId = newId('w')
    get().edit(doc => {
      const source = doc.widgets.find(w => w.id === id)
      if (!source) return {}
      const copy: DesignerWidget = {
        ...source, id: copyId, serverId: undefined, copyOf: source.serverId ?? source.copyOf,
        title: source.title ? i18n.t('designer.copy_of', { name: source.title }) : '',
        position: { ...source.position, y: source.position.y + source.position.h },
      }
      const layers = doc.widgetLayers[id]
      const place = placeOf(doc.containers, id)
      return {
        widgets: [...doc.widgets, copy],
        ...(layers ? { widgetLayers: { ...doc.widgetLayers, [copyId]: layers.map(l => ({ ...l, id: newLayerId() })) } } : {}),
        ...(place ? { containers: moveToTab(doc.containers, copyId, { clientId: place.container.clientId, tab: place.tab }) } : {}),
      }
    })
    set({ selectedWidgetId: copyId })
  },

  placeWidget: (id, target) => {
    get().edit(doc => {
      const group = target ? doc.containers.find(c => c.clientId === target.clientId)?.tabGroups[target.tab] ?? [] : null
      const inside = new Set(doc.containers.flatMap(c => c.tabGroups.flat()))
      const neighbours = doc.widgets.filter(w => w.id !== id && (group ? group.includes(w.id) : !inside.has(w.id)))
      return {
        containers: moveToTab(doc.containers, id, target),
        // Under the widgets that are already there, not over them
        widgets: doc.widgets.map(w => w.id === id ? { ...w, position: { ...w.position, y: nextRow(neighbours) } } : w),
      }
    })
    if (target) get().showTab(target.clientId, target.tab)
  },

  setLayers: (widgetId, layers) => get().edit(doc => ({ widgetLayers: { ...doc.widgetLayers, [widgetId]: layers } })),

  updateLayer: (widgetId, layerId, patch) => get().edit(
    doc => ({
      widgetLayers: {
        ...doc.widgetLayers,
        [widgetId]: (doc.widgetLayers[widgetId] ?? []).map(l => l.id === layerId ? { ...l, ...patch } : l),
      },
    }),
    `layer:${layerId}:${Object.keys(patch).sort().join(',')}`,
  ),

  setContainers: (containers, step) => get().edit(() => ({ containers }), step),
  setParameters: (parameters, step) => get().edit(() => ({ parameters }), step),
  renameParameter: (key, name) => get().edit(doc => renameFilter(doc, key, name, useQueryTexts.getState().texts)),
  updateParameter: (key, patch) => get().edit(
    doc => ({ parameters: doc.parameters.map(p => p.key === key ? { ...p, ...patch } : p) }),
    `parameter:${key}:${Object.keys(patch).sort().join(',')}`,
  ),
  setFilterPanel: patch => get().edit(doc => ({ filterPanel: { ...doc.filterPanel, ...patch } })),

  selectWidget: id => {
    const place = id ? placeOf(get().containers, id) : null
    set(s => ({
      selectedWidgetId: id,
      ...(place ? { activeTabs: { ...s.activeTabs, [place.container.clientId]: place.tab } } : {}),
    }))
  },
  showTab: (clientId, tab) => set(s => ({ activeTabs: { ...s.activeTabs, [clientId]: tab } })),
  togglePreview: () => set(s => ({ previewMode: !s.previewMode, selectedWidgetId: null })),
}))
