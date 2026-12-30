import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, SquareFunction, X } from 'lucide-react'
import type { CalculatedField, EvaluatedField } from '@/api/calculatedFields'
import { confirmDialog } from '@/components/common/confirmStore'
import Floating from '@/components/common/Floating'
import FormulaDialog from '@/components/formula/FormulaDialog'
import { calculatedFieldsOf, columnsIn, configWithoutField, fieldsUsedBy, renameField } from '@/components/formula/formulaText'
import { useDesignerStore } from '@/store/useDesignerStore'
import { widgetParameterValues } from '@/utils/designerParameters'
import { rangeNames } from '@/utils/reportParams'
import { toFiniteNumber } from '@/utils/toFiniteNumber'
import type { DesignerParameter, DesignerWidget } from '../model'
import { PREVIEW_LIMIT, type Preview } from '../previewStore'
import { AddButton, Section, iconButton } from '../ui'
import { widgetName } from '../widgetTypes'
import { SERIES_TYPES, fieldsOf, withSeries } from './chartFields'
import { names, str, type Config } from './shared'

type Editing = { field?: CalculatedField; draft?: CalculatedField; needs?: CalculatedField[] }

/** Columns that the widget calculates from the rows of its query */
export default function CalculatedFields({ widget, preview }: { widget: DesignerWidget; preview: Preview | undefined }) {
  const { t } = useTranslation()
  const parameters = useDesignerStore(s => s.parameters)
  const widgets = useDesignerStore(s => s.widgets)
  const [editing, setEditing] = useState<Editing | null>(null)
  const fields = calculatedFieldsOf(widget.chartConfig)
  const base = preview?.base?.data

  const save = (next: CalculatedField, result: EvaluatedField) => {
    const { field, needs = [] } = editing!
    setEditing(null)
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
  }

  const remove = async (field: CalculatedField) => {
    const users = fields.filter(f => f !== field && columnsIn(f.formula).includes(field.name)).map(f => f.name)
    if (users.length > 0 && !await confirmDialog({
      title: t('formula.delete_title', { name: field.name }), message: t('formula.delete_used', { fields: users.join(', ') }), confirmText: t('common.delete'), danger: true,
    })) return
    const current = useDesignerStore.getState().widgets.find(w => w.id === widget.id)
    if (current) useDesignerStore.getState().updateWidget(widget.id, { chartConfig: configWithoutField(current.chartConfig, field.name) })
  }

  const taken = new Set([...base?.columns ?? [], ...fields.map(f => f.name)])
  const elsewhere = widgets.flatMap(w => {
    if (w.id === widget.id) return []
    const all = calculatedFieldsOf(w.chartConfig)
    return all.filter(f => !taken.has(f.name)).map(f => ({ widget: w, field: f, needs: fieldsUsedBy([f.formula], all).filter(n => n.name !== f.name && !taken.has(n.name)) }))
  })
  const filters = filterNames(parameters, widgets)

  return (
    <Section id="calculated-fields" title={t('formula.fields')} defaultOpen={fields.length > 0}>
      {fields.length === 0 && <p className="text-xs text-slate-500 dark:text-slate-400">{t('formula.fields_hint')}</p>}
      {fields.length > 0 && (
        <ul className="space-y-1" data-setting>
          {fields.map(field => (
            <li key={field.name} className="flex items-center rounded-lg border border-surface-200 dark:border-dark-surface-100 bg-white dark:bg-dark-surface-50 hover:border-brand-400 dark:hover:border-brand-500">
              <button type="button" disabled={!base} onClick={() => setEditing({ field })} title={field.formula} className="flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 text-left disabled:opacity-60">
                <SquareFunction className="w-4 h-4 shrink-0 text-violet-600 dark:text-violet-400" />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] text-slate-700 dark:text-slate-200">{field.name}</span>
                  <span dir="ltr" className="block truncate rtl:text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">{field.formula}</span>
                </span>
              </button>
              <button type="button" onClick={() => void remove(field)} title={t('common.delete')} aria-label={`${t('common.delete')}: ${field.name}`} className={iconButton}><X className="w-4 h-4" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <AddButton label={t('formula.add')} disabled={!base} onClick={() => setEditing({})} />
        {base && elsewhere.length > 0 && <CopyMenu items={elsewhere} onChoose={({ field, needs }) => setEditing({ draft: field, needs })} />}
      </div>
      {editing && base && (
        <FormulaDialog
          field={editing.field} draft={editing.draft} fields={[...fields, ...editing.needs ?? []]} data={base} types={preview.types}
          filters={filters} parameters={{ ...Object.fromEntries(filters.map(f => [f.name, null])), ...widgetParameterValues(parameters, widget.paramMapping) }}
          sample={base.rows.length >= PREVIEW_LIMIT} totals={widget.widgetType === 'TABLE'} onSave={save} onClose={() => setEditing(null)}
        />
      )}
    </Section>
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

interface Found { widget: DesignerWidget; field: CalculatedField; needs: CalculatedField[] }

function CopyMenu({ items, onChoose }: { items: Found[]; onChoose: (item: Found) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLSpanElement>(null)
  return (
    <span ref={anchor}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 dark:text-brand-400 hover:text-brand-800 dark:hover:text-brand-300">
        <Copy className="w-3.5 h-3.5" /> {t('formula.copy_from')}
      </button>
      {open && (
        <Floating anchorRef={anchor} align="end" minWidth={280} onClose={() => setOpen(false)}>
          <div role="menu" className="overflow-y-auto p-1">
            {items.map((item, i) => (
              <button
                key={`${item.widget.id}:${item.field.name}`} type="button" role="menuitem" autoFocus={i === 0} title={item.field.formula}
                onClick={() => { setOpen(false); onChoose(item) }}
                className="block w-full px-3 py-1.5 text-left rounded-md outline-hidden hover:bg-surface-100 focus-visible:bg-surface-100 dark:hover:bg-dark-surface-100 dark:focus-visible:bg-dark-surface-100"
              >
                <span className="block truncate text-[13px] text-slate-700 dark:text-slate-200">{item.field.name}</span>
                <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">{widgetName(item.widget, t)}</span>
              </button>
            ))}
          </div>
        </Floating>
      )}
    </span>
  )
}
