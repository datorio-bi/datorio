import type { ChartLayerItem, ReportParameter } from '@/types'
import type { ContainerItem } from '@/api/visualization'
import type { ParameterControlConfig } from '@/api/controls'
import { parseJson } from '@/utils/safeJson'

export type WidgetType = 'CHART' | 'TABLE' | 'KPI' | 'TEXT' | 'FILTER' | 'IMAGE' | 'BUTTON' | 'WEBPAGE' | 'SPACER' | 'DIVIDER'

export interface Position { x: number; y: number; w: number; h: number }

export interface DesignerWidget {
  /** Id inside the designer; it stays the same when the widget is saved */
  id: string
  serverId?: number
  /** Saved widget this one was copied from: its annotations, tooltip and visibility rules are copied on the server */
  copyOf?: number
  widgetType: WidgetType
  title: string
  /** HTML of a TEXT widget */
  body: string
  /** A widget reads either a saved query or its own SQL (datasourceId and rawSql) */
  queryId: number | null
  datasourceId: number | null
  rawSql: string
  chartConfig: Record<string, unknown>
  position: Position
  style: Record<string, unknown>
  paramMapping: Record<string, string>
  isVisible: boolean
}

export interface FilterControl {
  controlType: string
  datasourceId: number | null
  optionsQuery: string
  sliderMin: number | null
  sliderMax: number | null
  sliderStep: number | null
  config: Record<string, unknown>
}

export interface DesignerParameter {
  /** Id inside the designer: a renamed filter keeps its control */
  key: string
  name: string
  label: string
  paramType: ReportParameter['paramType']
  defaultValue: string
  isRequired: boolean
  /** Settings as the JSON string that the server keeps, e.g. the group of the filter */
  config: string
  control: FilterControl | null
}

export interface DesignerContainer {
  clientId: string
  serverId?: number
  containerType: string
  name: string
  tabNames: string[]
  /** DesignerWidget.id by tab */
  tabGroups: string[][]
  activeTab: number
  autoDistribute: boolean
  config: Record<string, unknown>
}

export interface FilterPanel {
  position: 'top' | 'bottom' | 'left' | 'right'
  collapsed: boolean
}

/** Everything that undo covers and "Save" writes */
export interface DesignerDoc {
  widgets: DesignerWidget[]
  widgetLayers: Record<string, ChartLayerItem[]>
  containers: DesignerContainer[]
  parameters: DesignerParameter[]
  filterPanel: FilterPanel
}

export const EMPTY_DOC: DesignerDoc = {
  widgets: [], widgetLayers: {}, containers: [], parameters: [], filterPanel: { position: 'top', collapsed: false },
}

export const DATA_WIDGETS: ReadonlySet<WidgetType> = new Set<WidgetType>(['CHART', 'TABLE', 'KPI', 'TEXT', 'FILTER'])

/** Columns of the grid of the page */
export const COLS = 24

/** Size and settings of a new widget */
export const WIDGET_DEFAULTS: Record<WidgetType, { w: number; h: number; chartConfig?: Record<string, unknown> }> = {
  CHART: { w: 12, h: 4, chartConfig: { type: 'bar' } },
  TABLE: { w: 24, h: 4 },
  KPI: { w: 6, h: 2, chartConfig: { format: 'number' } },
  TEXT: { w: 12, h: 2 },
  FILTER: { w: 6, h: 1 },
  IMAGE: { w: 8, h: 3 },
  BUTTON: { w: 4, h: 1, chartConfig: { buttonType: 'SHOW_HIDE', label: '', size: 'small' } },
  WEBPAGE: { w: 24, h: 6 },
  SPACER: { w: 24, h: 1 },
  DIVIDER: { w: 24, h: 1 },
}

let nextId = 1
export const newId = (prefix: string) => `${prefix}_${nextId++}`

/** A layer that is not saved yet has a negative id */
let nextLayerId = -1
export const newLayerId = () => nextLayerId--

/** A widget or a series of a combined chart that has a query */
export type DataSource = Pick<DesignerWidget, 'id' | 'queryId' | 'datasourceId' | 'rawSql' | 'paramMapping'> & Partial<Pick<DesignerWidget, 'chartConfig'>>

type Query = Pick<DataSource, 'queryId' | 'datasourceId' | 'rawSql'>
export const hasOwnSql = (w: Query) => !!w.datasourceId && !!w.rawSql.trim()
export const hasData = (w: Query) => !!w.queryId || hasOwnSql(w)

/** The query of a series; it takes the filters of its chart */
export const layerSource = (widget: DesignerWidget, layer: ChartLayerItem): DataSource => ({
  id: `layer:${layer.id}`, queryId: layer.queryId ?? null, datasourceId: layer.datasourceId ?? null, rawSql: layer.rawSql ?? '',
  paramMapping: widget.paramMapping,
})

// ── From the server ──

type Raw = Record<string, unknown>

/** Old chart types that are now options of the base type */
function modernChart(chart: Raw): Raw {
  switch (chart.type) {
    case 'horizontal_bar': return { orientation: 'horizontal', ...chart, type: 'bar' }
    case 'stacked_bar': return { stacked: true, ...chart, type: 'bar' }
    case 'stacked_area': return { stacked: true, ...chart, type: 'area' }
    default: return chart
  }
}

/** The HTML of a text widget was kept in the title at first, then in chartConfig.content with the name in widgetName */
function textOf(raw: Raw, chart: Raw): { title: string; body: string } {
  const title = typeof raw.title === 'string' ? raw.title : ''
  if (typeof raw.body === 'string' && raw.body) return { title, body: raw.body }
  if (typeof chart.content === 'string' && chart.content) {
    return { title: typeof chart.widgetName === 'string' && chart.widgetName ? chart.widgetName : title, body: chart.content }
  }
  if (raw.widgetType === 'TEXT' && /<[^>]+>/.test(title)) return { title: '', body: title }
  return { title, body: '' }
}

export function widgetFromServer(raw: Raw, index: number): DesignerWidget {
  const pos = parseJson<Raw>(raw.position, {})
  const chart = modernChart(parseJson<Raw>(raw.chartConfig, {}))
  return {
    id: newId('w'),
    serverId: (raw.widgetId ?? raw.id) as number | undefined,
    widgetType: raw.widgetType as WidgetType,
    ...textOf(raw, chart),
    queryId: (raw.queryId as number | null | undefined) ?? null,
    datasourceId: (raw.datasourceId as number | null | undefined) ?? null,
    rawSql: (raw.rawSql as string | null | undefined) ?? '',
    chartConfig: chart,
    position: { x: Number(pos.x ?? 0), y: Number(pos.y ?? index * 4), w: Number(pos.w ?? 12), h: Number(pos.h ?? 4) },
    style: parseJson<Raw>(raw.style, {}),
    paramMapping: parseJson<Record<string, string>>(raw.paramMapping, {}),
    isVisible: raw.isVisible !== false,
  }
}

export function parameterFromServer(p: ReportParameter, controls: ParameterControlConfig[]): DesignerParameter {
  const control = controls.find(c => c.parameterName === p.name)
  return {
    key: newId('p'),
    name: p.name,
    label: p.label ?? '',
    paramType: p.paramType,
    defaultValue: p.defaultValue ?? '',
    isRequired: p.isRequired !== false,
    config: typeof p.config === 'string' ? p.config : JSON.stringify(p.config ?? {}),
    control: control ? {
      controlType: control.controlType,
      datasourceId: control.datasourceId,
      optionsQuery: control.optionsQuery ?? '',
      sliderMin: control.sliderMin,
      sliderMax: control.sliderMax,
      sliderStep: control.sliderStep,
      config: control.config ?? {},
    } : null,
  }
}

export function containerFromServer(c: ContainerItem, widgets: DesignerWidget[]): DesignerContainer {
  const ids = new Map(widgets.map(w => [w.serverId, w.id]))
  const tabs = Array.from({ length: Math.max(1, c.tabNames.length, c.childWidgetIds.length) }, (_, i) => i)
  return {
    clientId: newId('c'),
    serverId: c.id,
    containerType: c.containerType,
    name: c.name ?? '',
    tabNames: tabs.map(i => c.tabNames[i] ?? ''),
    tabGroups: tabs.map(i => (c.childWidgetIds[i] ?? []).flatMap(id => ids.get(id) ?? [])),
    activeTab: c.activeTab,
    autoDistribute: c.autoDistribute,
    config: c.config ?? {},
  }
}

export function filterPanelFromLayout(layout: Raw): FilterPanel {
  const panel = parseJson<Partial<FilterPanel>>(layout.filterPanel, {})
  const known = panel.position === 'bottom' || panel.position === 'left' || panel.position === 'right'
  return { position: known ? panel.position! : 'top', collapsed: !!panel.collapsed }
}

// ── Containers ──

/** Where a widget is shown: a tab of a container, or the page itself */
export function placeOf(containers: DesignerContainer[], widgetId: string): { container: DesignerContainer; tab: number } | null {
  for (const container of containers) {
    const tab = container.tabGroups.findIndex(g => g.includes(widgetId))
    if (tab >= 0) return { container, tab }
  }
  return null
}

/** Moves a widget to a tab, or to the page when no tab is given; a widget is shown in one place only */
export function moveToTab(containers: DesignerContainer[], widgetId: string, target: { clientId: string; tab: number } | null): DesignerContainer[] {
  return containers.map(c => {
    const here = target?.clientId === c.clientId
    if (!here && !c.tabGroups.some(g => g.includes(widgetId))) return c
    const tabGroups = c.tabNames.map((_, i) => (c.tabGroups[i] ?? []).filter(id => id !== widgetId))
    if (here) tabGroups[target.tab] = [...(tabGroups[target.tab] ?? []), widgetId]
    return { ...c, tabGroups }
  })
}

/** First free row under the widgets */
export const nextRow = (widgets: DesignerWidget[]) => Math.max(0, ...widgets.map(w => w.position.y + w.position.h))
