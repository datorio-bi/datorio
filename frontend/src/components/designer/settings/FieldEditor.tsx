import type { CalculatedField, EvaluatedField } from '@/api/calculatedFields'
import FormulaDialog from '@/components/formula/FormulaDialog'
import { calculatedFieldsOf, renameField } from '@/components/formula/formulaText'
import { useDesignerStore } from '@/store/useDesignerStore'
import { widgetParameterValues } from '@/utils/designerParameters'
import { rangeNames } from '@/utils/reportParams'
import { toFiniteNumber } from '@/utils/toFiniteNumber'
import type { DesignerParameter, DesignerWidget } from '../model'
import { PREVIEW_LIMIT, type Preview } from '../previewStore'
import { SERIES_TYPES, fieldsOf, withSeries } from './chartFields'
import { names, str, type Config } from './shared'

/** The field that is changed, or a new one that starts with `draft` and brings the fields it needs */
export interface Editing { field?: CalculatedField; draft?: CalculatedField; needs?: CalculatedField[] }

interface Props {
  widget: DesignerWidget
  preview: Preview | undefined
  editing: Editing
  /** With the name of the field when it was saved */
  onClose: (saved?: string) => void
}

/** The formula editor for a field of a widget: a saved field goes to the settings of the widget */
export default function FieldEditor({ widget, preview, editing: { field, draft, needs = [] }, onClose }: Props) {
  const parameters = useDesignerStore(s => s.parameters)
  const widgets = useDesignerStore(s => s.widgets)
  const base = preview?.base?.data
  const filters = filterNames(parameters, widgets)

  const save = (next: CalculatedField, result: EvaluatedField) => {
    useDesignerStore.getState().edit(doc => {
      const current = doc.widgets.find(w => w.id === widget.id)
      if (!current) return {}
      const renamed = field && field.name !== next.name ? renameField(current, doc.widgetLayers[widget.id], field.name, next.name) : { widget: current, layers: undefined }
      const before = calculatedFieldsOf(renamed.widget.chartConfig)
      const calculatedFields = field ? before.map(f => f.name === next.name ? next : f) : [...before, ...needs, next]
      const columns = [...base?.columns ?? [], ...before.map(f => f.name)]
      const chartConfig = {
        ...renamed.widget.chartConfig, calculatedFields,
        ...(field ? {} : shownWith(renamed.widget, columns, [...needs.map(f => f.name), next.name], isNumeric(result))),
      }
      if (widget.widgetType === 'TABLE') Object.assign(chartConfig, tableLook(chartConfig, next.name, result))
      return {
        widgets: doc.widgets.map(w => w.id === widget.id ? { ...renamed.widget, chartConfig: defined(chartConfig) } : w),
        ...(renamed.layers ? { widgetLayers: { ...doc.widgetLayers, [widget.id]: renamed.layers } } : {}),
      }
    })
    onClose(next.name)
  }

  if (!base) return null
  return (
    <FormulaDialog
      field={field} draft={draft} fields={[...calculatedFieldsOf(widget.chartConfig), ...needs]} data={base} types={preview.types}
      filters={filters} parameters={{ ...Object.fromEntries(filters.map(f => [f.name, null])), ...widgetParameterValues(parameters, widget.paramMapping) }}
      sample={base.rows.length >= PREVIEW_LIMIT} totals={widget.widgetType === 'TABLE'} onSave={save} onClose={() => onClose()}
    />
  )
}

const defined = (config: Config): Config => Object.fromEntries(Object.entries(config).filter(([, v]) => v !== undefined))

/** Names of the filters a formula may use: those of the report and those on the page */
function filterNames(parameters: DesignerParameter[], widgets: DesignerWidget[]) {
  const found = new Map<string, string>()
  const add = (name: string, label: string, range: boolean) => {
    if (!name) return
    if (!range) { found.set(name, label); return }
    const ends = rangeNames(name)
    found.set(ends.from, label).set(ends.to, label)
  }
  for (const w of widgets) if (w.widgetType === 'FILTER') add(str(w.chartConfig.filterColumn).trim(), w.title, str(w.chartConfig.filterType).endsWith('_range'))
  for (const p of parameters) add(p.name.trim(), p.label.trim(), p.paramType === 'DATE_RANGE')
  return [...found].map(([name, label]) => ({ name, label: label || name }))
}

const isNumeric = (result: EvaluatedField) => {
  const known = result.values?.filter(v => v !== null) ?? []
  return known.length > 0 && known.every(v => toFiniteNumber(v) !== null)
}

/** A new field is shown at once where the widget has a list of its columns */
function shownWith(widget: DesignerWidget, columns: string[], added: string[], numeric: boolean): Config {
  const cc = widget.chartConfig
  if (widget.widgetType === 'TABLE') return Array.isArray(cc.visibleColumns) ? { visibleColumns: [...names(cc.visibleColumns), added[added.length - 1]] } : {}
  if (widget.widgetType !== 'CHART' || cc.type === 'mixed' || columns.length === 0) return {}
  const { shown, colors } = fieldsOf(cc, columns)
  // A text is not a series, and a pie or a gauge takes one column: there the field waits to be chosen
  const series = numeric && SERIES_TYPES.has(str(cc.type, 'bar')) ? [...shown, added[added.length - 1]] : shown
  return withSeries(cc, [...columns, ...added], series, colors)
}

/** Total and number format of the column, unless they are already set */
function tableLook(cc: Config, name: string, result: EvaluatedField): Config {
  const totals = { ...cc.totalsPerColumn as Config | undefined }
  if (!result.additive && totals[name] === undefined) totals[name] = 'FORMULA'
  if (result.additive && totals[name] === 'FORMULA') delete totals[name]
  const formats = cc.columnNumberFormats as Config | undefined
  const long = isNumeric(result) && result.values!.some(v => v !== null && /\.\d{3,}/.test(v))
  return {
    totalsPerColumn: Object.keys(totals).length > 0 ? totals : undefined,
    ...(long && !formats?.[name] ? { columnNumberFormats: { ...formats, [name]: { maxDecimals: 2 } } } : {}),
  }
}
