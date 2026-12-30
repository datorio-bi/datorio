import { create } from 'zustand'
import { queryApi } from '@/api/queries'
import { calculatedFieldsOf, filtersIn } from '@/components/formula/formulaText'
import { extractSqlParams } from '@/components/sql/sqlText'
import { rangeNames } from '@/utils/reportParams'
import type { ChartLayerItem } from '@/types'
import { hasOwnSql, type DataSource, type DesignerDoc, type DesignerParameter, type DesignerWidget } from './model'

interface QueryTextState {
  texts: Record<number, string>
  load: (id: number, force?: boolean) => Promise<string>
}

const loading = new Map<number, Promise<string>>()

/** SQL texts of the saved queries that the widgets of the report use */
export const useQueryTexts = create<QueryTextState>((set, get) => ({
  texts: {},
  load: (id, force = false) => {
    const known = get().texts[id]
    if (known !== undefined && !force) return Promise.resolve(known)
    const request = loading.get(id) ?? queryApi.get(id)
      .then(q => { set(s => ({ texts: { ...s.texts, [id]: q.sqlText } })); return q.sqlText })
      .finally(() => loading.delete(id))
    loading.set(id, request)
    return request
  },
}))

type Texts = QueryTextState['texts']

export const sqlOf = (w: Pick<DataSource, 'queryId' | 'datasourceId' | 'rawSql'>, texts: Texts): string => hasOwnSql(w) ? w.rawSql : (w.queryId && texts[w.queryId]) || ''

const layerSql = (l: ChartLayerItem, texts: Texts) =>
  sqlOf({ queryId: l.queryId ?? null, datasourceId: l.datasourceId ?? null, rawSql: l.rawSql ?? '' }, texts)

/** Report parameters a widget needs: those in its SQL, in its formulas and in the queries of its series, or those a job button sends */
export function neededParams(w: DesignerWidget, parameters: DesignerParameter[], texts: Texts, layers: ChartLayerItem[] = []): string[] {
  if (w.widgetType === 'BUTTON') {
    if (w.chartConfig.buttonType !== 'RUN_JOB') return []
    const list = (value: unknown) => Array.isArray(value) ? value.map(String) : []
    const sent = list(w.chartConfig.jobParams)
    return [...new Set([...(sent.length > 0 ? sent : parameters.map(p => p.name.trim())), ...list(w.chartConfig.requiredParams)])]
  }
  return [...new Set([
    ...[sqlOf(w, texts), ...layers.map(l => layerSql(l, texts))].flatMap(extractSqlParams),
    ...calculatedFieldsOf(w.chartConfig).flatMap(f => filtersIn(f.formula)),
  ])]
}

/** The filter that gives the value of :name; both ends of a period belong to one filter */
export function filterFor(name: string, parameters: DesignerParameter[]): DesignerParameter | undefined {
  return parameters.find(p => {
    const own = p.name.trim()
    if (!own) return false
    if (own === name) return true
    const ends = rangeNames(own)
    return p.paramType === 'DATE_RANGE' && (ends.from === name || ends.to === name)
  })
}

export function usedFilters(w: DesignerWidget, parameters: DesignerParameter[], texts: Texts, layers?: ChartLayerItem[]): Set<string> {
  const names = neededParams(w, parameters, texts, layers).map(name => filterFor(w.paramMapping[name] || name, parameters)?.name.trim())
  return new Set(names.filter((n): n is string => !!n))
}

/** Does the widget name the filter: such filters are on the filter panel while the widget is on the screen */
export const showsFilter = (w: DesignerWidget, name: string) => name in w.paramMapping || Object.values(w.paramMapping).includes(name)

/** Until some widget names a filter the viewer shows all of them */
export const showsAllFilters = (widgets: DesignerWidget[]) =>
  !widgets.some(w => w.widgetType !== 'FILTER' && Object.keys(w.paramMapping).length > 0)

/** Parameters of FILTER widgets: the viewer hides such a widget while no other one is linked to its parameter */
const pageFilters = (doc: DesignerDoc) =>
  doc.widgets.flatMap(w => w.widgetType === 'FILTER' && typeof w.chartConfig.filterColumn === 'string' ? [w.chartConfig.filterColumn] : [])

const linkTo = (w: DesignerWidget, names: Iterable<string>): DesignerWidget =>
  ({ ...w, paramMapping: { ...w.paramMapping, ...Object.fromEntries([...names].map(name => [name, name])) } })

const linkable = (w: DesignerWidget, doc: DesignerDoc, onPage: string[], texts: Texts) => new Set([
  ...usedFilters(w, doc.parameters, texts, doc.widgetLayers[w.id]),
  ...(onPage.length > 0 ? neededParams(w, doc.parameters, texts, doc.widgetLayers[w.id]).filter(name => onPage.includes(name)) : []),
])

/** Links every widget to the filters it uses, so that the first link of a report does not hide the filters of the others */
export function linkAllUsed(doc: DesignerDoc, texts: Texts): DesignerWidget[] {
  const onPage = pageFilters(doc)
  return doc.widgets.map(w => {
    const names = w.widgetType === 'FILTER' ? [] : [...linkable(w, doc, onPage, texts)].filter(name => !showsFilter(w, name))
    return names.length > 0 ? linkTo(w, names) : w
  })
}

/**
 * The viewer shows the filters linked to the visible widgets. A filter that a widget began to use with this change
 * is linked here; one that was used but not linked before is hidden on purpose and stays so.
 */
export function linkNewFilters(doc: DesignerDoc, before: DesignerDoc, texts: Texts): DesignerDoc {
  if (doc.widgets === before.widgets && doc.parameters === before.parameters && doc.widgetLayers === before.widgetLayers) return doc
  const onPage = pageFilters(doc)
  const onPageBefore = pageFilters(before)
  const sameFilters = doc.parameters === before.parameters && onPage.join() === onPageBefore.join()
  const sources = new Map(before.widgets.map(w => [w.id, w]))
  let changed = false
  const widgets = doc.widgets.map(w => {
    const source = sources.get(w.id)
    if (!source || (sameFilters && w.rawSql === source.rawSql && w.queryId === source.queryId
      && w.datasourceId === source.datasourceId && w.chartConfig === source.chartConfig
      && doc.widgetLayers[w.id] === before.widgetLayers[w.id])) return w
    const known = linkable(source, before, onPageBefore, texts)
    const added = [...linkable(w, doc, onPage, texts)].filter(name => !known.has(name) && !showsFilter(w, name))
    if (added.length === 0) return w
    changed = true
    return linkTo(w, added)
  })
  if (!changed) return doc
  return { ...doc, widgets: showsAllFilters(doc.widgets) ? linkAllUsed({ ...doc, widgets }, texts) : widgets }
}

/** Gives a filter another name: queries keep the old one and take the value of the renamed filter */
export function renameFilter(doc: DesignerDoc, key: string, name: string, texts: Texts): Partial<DesignerDoc> {
  const filter = doc.parameters.find(p => p.key === key)
  const from = filter?.name.trim()
  const to = name.trim()
  const parameters = doc.parameters.map(p => p.key === key ? { ...p, name } : p)
  if (!filter || !from || !to || from === to) return { parameters }

  const renamed = new Map([[from, to]])
  if (filter.paramType === 'DATE_RANGE') {
    renamed.set(rangeNames(from).from, rangeNames(to).from).set(rangeNames(from).to, rangeNames(to).to)
  }
  const widgets = doc.widgets.map(w => {
    const inQuery = w.widgetType === 'BUTTON' ? [] : neededParams(w, doc.parameters, texts, doc.widgetLayers[w.id])
    const paramMapping: Record<string, string> = {}
    for (const [param, source] of Object.entries(w.paramMapping)) {
      const next = renamed.get(source)
      if (next === undefined) paramMapping[param] = source
      else paramMapping[param === source && !inQuery.includes(param) ? next : param] = next
    }
    for (const param of inQuery) {
      const next = renamed.get(param)
      if (next !== undefined && !(param in w.paramMapping)) paramMapping[param] = next
    }
    const chartConfig = renameInConfig(w.chartConfig, renamed)
    const same = JSON.stringify(paramMapping) === JSON.stringify(w.paramMapping) && chartConfig === w.chartConfig
    return same ? w : { ...w, paramMapping, chartConfig }
  })
  return { parameters, widgets }
}

/** Names of filters in the settings of buttons and of row clicks */
function renameInConfig(config: DesignerWidget['chartConfig'], renamed: Map<string, string>): DesignerWidget['chartConfig'] {
  const next = { ...config }
  let changed = false
  const put = (key: string, value: unknown) => { next[key] = value; changed = true }
  for (const key of ['jobParams', 'requiredParams']) {
    const list = config[key]
    if (Array.isArray(list) && list.some(name => renamed.has(name))) put(key, list.map(name => renamed.get(name) ?? name))
  }
  if (typeof config.filterField === 'string' && renamed.has(config.filterField)) put('filterField', renamed.get(config.filterField))
  if (Array.isArray(config.clickParams) && config.clickParams.some(c => renamed.has(c?.param))) {
    put('clickParams', config.clickParams.map(c => renamed.has(c?.param) ? { ...c, param: renamed.get(c.param) } : c))
  }
  return changed ? next : config
}
