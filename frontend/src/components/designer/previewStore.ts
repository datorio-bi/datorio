import { useEffect } from 'react'
import { create } from 'zustand'
import axios from 'axios'
import { useShallow } from 'zustand/react/shallow'
import { calculatedFieldApi } from '@/api/calculatedFields'
import { queryApi } from '@/api/queries'
import { scriptApi } from '@/api/scripts'
import { apiErrorMessage } from '@/components/common/apiError'
import { formulaErrorText } from '@/components/formula/formulaMessages'
import { calculatedFieldsOf, evaluationTable, filtersIn } from '@/components/formula/formulaText'
import type { ChartLayerItem, QueryResult, WidgetData } from '@/types'
import { queryParameterValues, widgetParameterValues } from '@/utils/designerParameters'
import i18n from '@/i18n'
import { hasData, hasOwnSql, layerSource, type DataSource, type DesignerParameter, type DesignerWidget } from './model'
import { useQueryTexts } from './usedFilters'

export interface Preview {
  key: string
  loading: boolean
  /** Rows of the query with the calculated fields */
  data?: WidgetData
  /** The rows without them and the key they were read by: a change of a formula does not run the query again */
  base?: { key: string; data: WidgetData }
  fieldsKey?: string
  /** Column types as the database names them */
  types: Record<string, string>
  error?: string
}

interface PreviewState {
  items: Record<string, Preview>
  load: (source: DataSource, parameters: DesignerParameter[], force?: boolean) => void
  /** The result of a query that was run elsewhere */
  put: (source: DataSource, sql: string, parameters: DesignerParameter[], result: QueryResult) => void
  clear: () => void
}

/** Rows of a query that the designer reads */
export const PREVIEW_LIMIT = 1000
const PARALLEL = 3

let running = 0
const queue: Array<() => Promise<void>> = []
const requests = new Map<string, AbortController>()
/** The settings the last load was asked with: they may change while the query runs */
const wanted = new Map<string, { source: DataSource; parameters: DesignerParameter[] }>()

function next() {
  while (running < PARALLEL && queue.length > 0) {
    running++
    void queue.shift()!().finally(() => { running--; next() })
  }
}

const toData = (result: QueryResult): WidgetData => ({
  columns: result.columns.map(c => c.name), rows: result.rows, rowCount: result.rowCount, executionMs: result.executionTimeMs,
})

export const scriptOf = (source: DataSource): number | undefined => Number(source.chartConfig?.transformScriptId) || undefined

export const previewKey = (source: DataSource, sql: string, parameters: DesignerParameter[]) => JSON.stringify([
  hasOwnSql(source) ? source.datasourceId : `q${source.queryId}`, sql, queryParameterValues(sql, parameters, source.paramMapping), scriptOf(source),
])

const formulasOf = (source: DataSource) => calculatedFieldsOf(source.chartConfig).map(f => f.formula)

/** Values of the filters that the formulas name; as in a query, a name without a filter is empty */
function formulaValues(source: DataSource, parameters: DesignerParameter[]): Record<string, unknown> {
  const all = widgetParameterValues(parameters, source.paramMapping)
  return Object.fromEntries(formulasOf(source).flatMap(filtersIn).map(name => [name, all[name] ?? null]))
}

const fieldsKeyOf = (source: DataSource, parameters: DesignerParameter[]) => {
  const fields = calculatedFieldsOf(source.chartConfig)
  return fields.length > 0 ? JSON.stringify([fields, formulaValues(source, parameters)]) : ''
}

/** The rows changed by the script of the widget, as the server does it in the viewer */
async function transformed(result: QueryResult, scriptId: number, parameters: Record<string, unknown>): Promise<QueryResult> {
  const names = result.columns.map(c => c.name)
  const answer = await scriptApi.execute({ scriptId, input: { columns: names, rows: result.rows.map(row => names.map(n => row[n])), parameters } })
  const { columns, rows } = answer
  if (answer.status !== 'SUCCESS' || !columns || !rows) {
    throw new Error(i18n.t('designer.script_failed', { error: answer.error || i18n.t(answer.status === 'TIMEOUT' ? 'scripts.timeout' : 'designer.script_no_rows') }))
  }
  return {
    ...result, rowCount: rows.length, executionTimeMs: result.executionTimeMs + answer.executionMs,
    columns: columns.map(name => result.columns.find(c => c.name === name) ?? { name, type: '', nullable: true }),
    rows: rows.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]]))),
  }
}

/** Data of the widgets on the canvas: a sample of rows for the default values of the filters */
export const usePreviews = create<PreviewState>((set, get) => {
  const patch = (id: string, change: Partial<Preview>) => set(s => {
    const before: Preview = s.items[id] ?? { key: '', loading: false, types: {} }
    return { items: { ...s.items, [id]: { ...before, ...change } } }
  })

  /** Adds the calculated fields to the rows of the query */
  const calculate = async (id: string) => {
    const base = get().items[id]?.base
    const { source, parameters } = wanted.get(id) ?? {}
    if (!base || !source || !parameters) return
    const fieldsKey = fieldsKeyOf(source, parameters)
    const fields = calculatedFieldsOf(source.chartConfig)
    if (fields.length === 0) { patch(id, { fieldsKey, loading: false, error: undefined, data: base.data }); return }
    patch(id, { fieldsKey, loading: true })
    // Only the answer for the current rows and formulas is shown
    const current = () => get().items[id]?.base === base && get().items[id].fieldsKey === fieldsKey
    try {
      const results = await calculatedFieldApi.evaluate({
        ...evaluationTable(base.data, get().items[id].types, fields.map(f => f.formula)), fields, parameters: formulaValues(source, parameters),
      })
      if (!current()) return
      const good = results.filter(r => r.values)
      // The cause comes before the fields that use the broken one
      const failed = results.find(r => r.error && r.error.code !== 'broken_field') ?? results.find(r => r.error)
      patch(id, {
        loading: false,
        error: failed ? i18n.t('formula.field_error', { name: failed.name, error: formulaErrorText(failed.error!) }) : undefined,
        data: {
          ...base.data, columns: [...base.data.columns, ...good.map(r => r.name)],
          rows: base.data.rows.map((row, i) => ({ ...row, ...Object.fromEntries(good.map(r => [r.name, r.values![i]])) })),
          fieldTotals: Object.fromEntries(good.map(r => [r.name, r.total ?? null])),
        },
      })
    } catch (err) {
      if (current()) patch(id, { loading: false, data: base.data, error: apiErrorMessage(err, i18n.t('designer.preview_failed')) })
    }
  }

  const show = (id: string, key: string, result: QueryResult) => {
    patch(id, { key, error: undefined, base: { key, data: toData(result) }, types: Object.fromEntries(result.columns.map(c => [c.name, c.type])) })
    void calculate(id)
  }

  return {
    items: {},
    put: (source, sql, parameters, result) => {
      requests.get(source.id)?.abort()
      requests.delete(source.id)
      wanted.set(source.id, { source, parameters })
      show(source.id, previewKey(source, sql, parameters), result)
    },
    clear: () => {
      requests.forEach(r => r.abort())
      requests.clear()
      wanted.clear()
      queue.length = 0
      set({ items: {} })
    },
    load: (source, parameters, force = false) => {
      if (!hasData(source)) return
      const { id, queryId, datasourceId } = source
      const own = hasOwnSql(source)
      const scriptId = scriptOf(source)
      const controller = new AbortController()
      wanted.set(id, { source, parameters })

      const run = async (sql: string) => {
        const key = previewKey(source, sql, parameters)
        const current = get().items[id]
        if (!force && current?.key === key && (current.loading || current.data || current.error)) {
          if (current.base?.key === key && current.fieldsKey !== fieldsKeyOf(source, parameters)) void calculate(id)
          return
        }
        requests.get(id)?.abort()
        requests.set(id, controller)
        patch(id, { key, loading: true, error: undefined })
        const values = queryParameterValues(sql, parameters, source.paramMapping)
        queue.push(async () => {
          if (controller.signal.aborted) return
          try {
            const result = own
              ? await queryApi.executeAdHoc({ datasourceId: datasourceId!, sql, parameters: values, limit: PREVIEW_LIMIT }, controller.signal)
              : await queryApi.execute(queryId!, values, PREVIEW_LIMIT, controller.signal)
            const shown = scriptId && !controller.signal.aborted
              ? await transformed(result, scriptId, { ...widgetParameterValues(parameters, source.paramMapping), ...values }) : result
            if (requests.get(id) === controller) show(id, key, shown)
          } catch (err) {
            if (requests.get(id) === controller && !axios.isCancel(err)) {
              const text = err instanceof Error && !axios.isAxiosError(err) ? err.message : i18n.t('designer.preview_failed')
              patch(id, { loading: false, data: undefined, base: undefined, error: apiErrorMessage(err, text) })
            }
          }
        })
        next()
      }

      if (own) void run(source.rawSql)
      else useQueryTexts.getState().load(queryId!).then(run, err => patch(id, { key: '', loading: false, data: undefined, base: undefined, error: apiErrorMessage(err, i18n.t('designer.preview_failed')) }))
    },
  }
})

const RELOAD_DELAY_MS = 400

const textOf = (source: DataSource, texts: Record<number, string>) =>
  hasOwnSql(source) ? source.rawSql : (source.queryId && texts[source.queryId]) || ''

/** Loads the data when it is shown and again when a query, a formula or the filters they use change */
function useLoading(sources: DataSource[], parameters: DesignerParameter[]) {
  const texts = useQueryTexts(s => s.texts)
  const keys = sources.map(source => [previewKey(source, textOf(source, texts), parameters), fieldsKeyOf(source, parameters)])
  useEffect(() => {
    if (sources.length === 0) return
    const start = () => sources.forEach(source => usePreviews.getState().load(source, parameters))
    // The first load is at once; later ones wait for the end of typing
    if (sources.some(source => !usePreviews.getState().items[source.id])) { start(); return }
    const timer = window.setTimeout(start, RELOAD_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [JSON.stringify(keys)]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Data of a widget or of a series of a combined chart */
export function usePreview(source: DataSource | undefined, parameters: DesignerParameter[], shown = true): Preview | undefined {
  const active = !!source && shown && hasData(source)
  const preview = usePreviews(s => source ? s.items[source.id] : undefined)
  useLoading(active ? [source] : [], parameters)
  return active ? preview : undefined
}

/** The series that have their own query, and their data by the id of the series */
export function useLayerPreviews(widget: DesignerWidget, layers: ChartLayerItem[], parameters: DesignerParameter[], shown: boolean) {
  const own = shown ? layers.flatMap(layer => {
    const source = layerSource(widget, layer)
    return layer.isVisible !== false && hasData(source) ? [{ layer, source }] : []
  }) : []
  const previews = usePreviews(useShallow(s => own.map(o => s.items[o.source.id])))
  const data = usePreviews(useShallow(s => Object.fromEntries(own.flatMap(o => {
    const rows = s.items[o.source.id]?.data
    return rows ? [[o.layer.id, rows]] : []
  })) as Record<number, WidgetData>))
  useLoading(own.map(o => o.source), parameters)
  return { data, items: own.map((o, i) => ({ ...o, preview: previews[i] })) }
}
