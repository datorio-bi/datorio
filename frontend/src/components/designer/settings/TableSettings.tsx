import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Eye, EyeOff, Pencil, SquareFunction, X } from 'lucide-react'
import clsx from 'clsx'
import type { CalculatedField } from '@/api/calculatedFields'
import { calculatedFieldsOf } from '@/components/formula/formulaText'
import { useDesignerStore } from '@/store/useDesignerStore'
import type { Preview } from '../previewStore'
import {
  AddButton, ColorButton, ColorStops, ColumnSelect, NumberField, Row, Section, Segmented, Select, SortableList, Toggle, ValueColors, iconButton,
} from '../ui'
import FieldEditor from './FieldEditor'
import { ColorMode, TextInput, digits, distinct, names, num, str, useConfig, type Config, type SettingsProps } from './shared'

type Formatter = Config & { type: string }
interface NumberFormat { decimals?: number; grouping?: boolean; prefix?: string; suffix?: string }

const FORMATTERS: Record<string, Formatter> = {
  heatmap: { type: 'heatmap', colorMode: 'gradient', colorStops: [{ at: 0, color: '#ef4444' }, { at: 1, color: '#22c55e' }] },
  bar: { type: 'bar', max: 'auto', color: '#3b82f6' },
  delta: { type: 'delta', colorMode: 'sign', showArrow: true },
}
const TOTALS = ['SUM', 'AVG', 'MIN', 'MAX', 'COUNT', 'DISTINCT_COUNT', 'NONE'] as const

/** The settings of one column kept under its name, or the whole key taken away with the last of them */
const withColumn = (all: unknown, column: string, value: unknown): Config | undefined => {
  const next = { ...(all as Config | undefined) }
  if (value === undefined) delete next[column]
  else next[column] = value
  return Object.keys(next).length > 0 ? next : undefined
}

/** Settings of a table: its columns with their formats, the rows, the totals and the clicks */
export default function TableSettings({ widget, columns, rows, preview }: SettingsProps & { preview: Preview | undefined }) {
  const { t } = useTranslation()
  const { cc, set } = useConfig(widget)
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<CalculatedField | null>(null)

  const chosen = Array.isArray(cc.visibleColumns) ? names(cc.visibleColumns) : null
  const visible = chosen ?? columns
  const ordered = [...visible, ...columns.filter(c => !visible.includes(c))]
  // All columns in the order of the query are the default: a column added to the query later is then shown too
  const show = (next: string[]) => set({ visibleColumns: next.length === columns.length && next.every((c, i) => c === columns[i]) ? undefined : next })
  const missing = visible.filter(c => columns.length > 0 && !columns.includes(c))
  const colorBy = str(cc.rowColorBy) || undefined
  const calculated = new Map(calculatedFieldsOf(cc).map(f => [f.name, f]))

  return (
    <>
      <Section
        id="table-columns" title={t('designer.columns')} defaultOpen
        inside={['number_format', 'data_label_decimals', 'prefix_suffix', 'data_label_thousands_sep', 'cell_look', 'table_formatter.heatmap', 'table_formatter.bar', 'table_formatter.delta'].map(k => t(`designer.${k}`))}
        extra={columns.length > 0 && (
          <span className="flex gap-2 text-xs">
            <button type="button" onClick={() => set({ visibleColumns: undefined })} className="text-brand-600 dark:text-brand-400 hover:underline">{t('designer.select_all')}</button>
            <button type="button" onClick={() => set({ visibleColumns: [] })} className="text-brand-600 dark:text-brand-400 hover:underline">{t('designer.deselect_all')}</button>
          </span>
        )}
      >
        <Row label={t('designer.visible_columns')} hint={t('designer.table_columns_drag_hint')} stacked>
          {ordered.length === 0 && <p className="text-xs text-slate-400">{t('designer.no_columns')}</p>}
          <SortableList
            items={ordered} keyOf={c => c} className="space-y-1"
            onReorder={next => show(next.filter(c => visible.includes(c)))}
          >
            {(column, handle) => {
              const shown = visible.includes(column)
              const formatted = !!(cc.columnFormatters as Config | undefined)?.[column] || !!(cc.columnNumberFormats as Config | undefined)?.[column]
              return (
                <div className={clsx('rounded-lg border bg-white dark:bg-dark-surface-50', open === column ? 'border-brand-400 dark:border-brand-600' : 'border-surface-200 dark:border-dark-surface-100')}>
                  <div className="flex items-center pl-0.5">
                    {handle}
                    <button type="button" onClick={() => setOpen(open === column ? null : column)} aria-expanded={open === column} className="flex-1 min-w-0 flex items-center gap-1.5 py-1.5 pl-1 text-left">
                      <span title={missing.includes(column) ? t('designer.column_missing') : column} className={clsx('flex-1 min-w-0 truncate text-[13px]',
                        missing.includes(column) ? 'text-red-600 dark:text-red-400' : shown ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400 dark:text-slate-500 line-through')}>{column}</span>
                      {calculated.has(column) && <span title={t('formula.field')} className="shrink-0"><SquareFunction className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" /></span>}
                      {formatted && <span className="shrink-0 w-1.5 h-1.5 rounded-full bg-brand-500" title={t('designer.column_formatted')} />}
                      <ChevronDown className={clsx('w-4 h-4 shrink-0 text-slate-400 transition-transform', open !== column && '-rotate-90')} />
                    </button>
                    <button
                      type="button" aria-pressed={shown} title={t(shown ? 'designer.hide' : 'designer.show')} aria-label={`${t(shown ? 'designer.hide' : 'designer.show')}: ${column}`} className={iconButton}
                      onClick={() => show(shown ? visible.filter(c => c !== column) : [...visible, column])}
                    >
                      {shown ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>
                  </div>
                  {open === column && <ColumnSettings column={column} field={calculated.get(column)} cc={cc} set={set} onEdit={preview?.base ? setEditing : undefined} />}
                </div>
              )
            }}
          </SortableList>
          {missing.length > 0 && <div className="mt-1.5"><AddButtonLike label={t('designer.remove_missing', { count: missing.length })} onClick={() => show(visible.filter(c => columns.includes(c)))} /></div>}
        </Row>
      </Section>
      {/* A renamed column stays open */}
      {editing && <FieldEditor widget={widget} preview={preview} editing={{ field: editing }} onClose={saved => { setEditing(null); if (saved) setOpen(saved) }} />}

      <Section id="table-look" title={t('designer.section_table')} defaultOpen>
        <Row label={t('designer.table_density')} stacked>
          <Segmented
            label={t('designer.table_density')} value={str(cc.tableDensity, 'default')} onChange={v => set({ tableDensity: v })}
            choices={['compact', 'default', 'large'].map(v => ({ value: v, label: t(`designer.table_density.${v}`) }))}
          />
        </Row>
        <Row label={t('designer.table_page_size')} hint={t('designer.table_page_size_hint')}>
          <NumberField value={num(cc.tablePageSize) || undefined} placeholder={t('designer.kpi_decimals_placeholder')} onChange={v => set({ tablePageSize: v && v > 0 ? Math.round(v) : undefined })} />
        </Row>
        <Row label={t('designer.table_null_text')} hint={t('designer.table_null_text_hint')}>
          <TextInput label={t('designer.table_null_text')} value={typeof cc.nullText === 'string' ? cc.nullText : 'null'} onChange={nullText => set({ nullText })} />
        </Row>
        <Toggle label={t('designer.show_totals')} checked={!!cc.showTotals} onChange={on => set({ showTotals: on || undefined, totalsAggregation: on ? cc.totalsAggregation ?? 'SUM' : undefined })} />
        {!!cc.showTotals && (
          <Row label={t('designer.totals_function')} hint={t('designer.totals_function_hint')}>
            <Select
              label={t('designer.totals_function')} value={str(cc.totalsAggregation, 'SUM')} onChange={totalsAggregation => set({ totalsAggregation })}
              choices={TOTALS.filter(v => v !== 'NONE').map(v => ({ value: v as string, label: t(`designer.totals.${v.toLowerCase()}`) }))}
            />
          </Row>
        )}
      </Section>

      <Section id="table-row-colors" title={t('designer.row_color_by')}>
        <Row label={t('designer.color_by_column')} hint={t('designer.row_color_by_hint')}>
          <ColumnSelect label={t('designer.color_by_column')} value={colorBy} columns={columns} onChange={v => set({ rowColorBy: v, ...(v ? {} : { rowColors: undefined, rowColorMode: undefined }) })} />
        </Row>
        {colorBy && (
          <>
            <Row label={t('designer.row_color_apply_to')}>
              <Segmented
                label={t('designer.row_color_apply_to')} value={cc.rowColorMode === 'cell' ? 'cell' : 'row'} onChange={rowColorMode => set({ rowColorMode })}
                choices={[{ value: 'row', label: t('designer.row_color_mode_row') }, { value: 'cell', label: t('designer.row_color_mode_cell') }]}
              />
            </Row>
            <ValueColors values={distinct(rows, colorBy)} colors={cc.rowColors as Record<string, string> | undefined} onChange={rowColors => set({ rowColors })} />
          </>
        )}
      </Section>

      <ClickParams cc={cc} set={set} columns={columns} />
    </>
  )
}

const AddButtonLike = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline">{label}</button>
)

/** Look of the cells of one column, the format of its numbers and its total */
function ColumnSettings({ column, field, cc, set, onEdit }: {
  column: string; field: CalculatedField | undefined; cc: Config; set: (patch: Config) => void; onEdit: ((field: CalculatedField) => void) | undefined
}) {
  const { t } = useTranslation()
  const formatter = (cc.columnFormatters as Record<string, Formatter> | undefined)?.[column]
  const format = (cc.columnNumberFormats as Record<string, NumberFormat> | undefined)?.[column]
  const setFormatter = (value: Formatter | undefined) => set({ columnFormatters: withColumn(cc.columnFormatters, column, value) })
  const patch = (p: Config) => formatter && setFormatter({ ...formatter, ...p })
  const setFormat = (p: NumberFormat) => {
    const next = Object.fromEntries(Object.entries({ ...format, ...p }).filter(([, v]) => v !== undefined))
    set({ columnNumberFormats: withColumn(cc.columnNumberFormats, column, Object.keys(next).length > 0 ? next : undefined) })
  }
  const stops = formatter?.colorStops as Array<{ at: number; color: string }> | undefined
  const mode = formatter?.colorMode === 'step' ? 'step' : 'gradient'

  return (
    <div className="px-2.5 pt-2 pb-3 space-y-2 border-t border-surface-200 dark:border-dark-surface-100">
      {field && (
        <Row label={t('formula.formula')} stacked>
          <button
            type="button" disabled={!onEdit} onClick={() => onEdit?.(field)} title={`${t('common.edit')}\n${field.formula}`} aria-label={`${t('common.edit')}: ${t('formula.formula')}, ${column}`}
            className="group w-full flex items-start gap-2 px-2 py-1.5 text-left rounded-lg border border-surface-300 dark:border-dark-surface-200 hover:border-brand-400 dark:hover:border-brand-500 disabled:opacity-60"
          >
            <span dir="ltr" className="flex-1 min-w-0 line-clamp-3 break-words rtl:text-right font-mono text-[11px] leading-4 text-slate-700 dark:text-slate-200">{field.formula}</span>
            <Pencil className="w-3.5 h-3.5 mt-px shrink-0 text-slate-400 group-hover:text-brand-600 dark:group-hover:text-brand-400" />
          </button>
        </Row>
      )}
      <Row label={t('designer.data_label_decimals')}>
        <NumberField value={num(format?.decimals)} placeholder={t('designer.kpi_decimals_placeholder')} onChange={v => setFormat({ decimals: digits(v) })} />
      </Row>
      <Row label={t('designer.prefix_suffix')}>
        <div className="flex gap-1.5">
          <TextInput label={t('designer.prefix')} placeholder={t('designer.prefix')} value={format?.prefix} onChange={v => setFormat({ prefix: v || undefined })} />
          <TextInput label={t('designer.suffix')} placeholder={t('designer.suffix')} value={format?.suffix} onChange={v => setFormat({ suffix: v || undefined })} />
        </div>
      </Row>
      {/* Without a format the cell shows the value as it came */}
      <Toggle
        label={t('designer.data_label_thousands_sep')} checked={!!format && format.grouping !== false}
        onChange={on => setFormat({ grouping: on || (Object.keys(format ?? {}).some(k => k !== 'grouping') ? false : undefined) })}
      />

      <Row label={t('designer.cell_look')}>
        <Select
          label={t('designer.cell_look')} value={formatter?.type ?? 'none'} onChange={v => setFormatter(v === 'none' ? undefined : FORMATTERS[v])}
          choices={[{ value: 'none', label: t('designer.cell_look_plain') }, ...['heatmap', 'bar', 'delta'].map(v => ({ value: v, label: t(`designer.table_formatter.${v}`) }))]}
        />
      </Row>
      {formatter?.type === 'heatmap' && (
        <>
          <ColorStops stops={stops} gradient={mode === 'gradient'} onChange={colorStops => patch({ colorStops: colorStops ?? [] })} />
          <ColorMode value={mode} onChange={colorMode => patch({ colorMode })} />
          <Toggle label={t('designer.table_formatter_background')} checked={!!formatter.background} onChange={on => patch({ background: on || undefined })} />
        </>
      )}
      {formatter?.type === 'bar' && (
        <>
          <Row label={t('designer.table_formatter_max')} hint={t('designer.table_formatter_max_hint')}>
            <NumberField value={typeof formatter.max === 'number' ? formatter.max : undefined} placeholder={t('designer.kpi_decimals_placeholder')} onChange={v => patch({ max: v ?? 'auto' })} />
          </Row>
          <Row label={t('designer.table_formatter_color')}><ColorButton value={str(formatter.color) || undefined} fallback="#3b82f6" onChange={color => patch({ color })} /></Row>
        </>
      )}
      {formatter?.type === 'delta' && (
        <>
          <Toggle label={t('designer.table_formatter_delta_color_mode.sign')} checked={formatter.colorMode !== 'none'} onChange={on => patch({ colorMode: on ? 'sign' : 'none' })} />
          <Toggle label={t('designer.table_formatter_show_arrow')} checked={formatter.showArrow !== false} onChange={showArrow => patch({ showArrow })} />
        </>
      )}

      {!!cc.showTotals && (
        <Row label={t('designer.total')}>
          <Select
            label={t('designer.total')} value={str((cc.totalsPerColumn as Config | undefined)?.[column], '')}
            onChange={v => set({ totalsPerColumn: withColumn(cc.totalsPerColumn, column, v || undefined) })}
            choices={[{ value: '', label: t('designer.totals.same') }, ...(field ? ['FORMULA' as const, ...TOTALS] : TOTALS).map(v => ({ value: v as string, label: t(`designer.totals.${v.toLowerCase()}`) }))]}
          />
        </Row>
      )}
    </div>
  )
}

interface ClickParam { column?: string; param?: string }

/** A click on a row gives its values to the filters of the report */
function ClickParams({ cc, set, columns }: { cc: Config; set: (patch: Config) => void; columns: string[] }) {
  const { t } = useTranslation()
  const parameters = useDesignerStore(s => s.parameters)
  const list = Array.isArray(cc.clickParams) ? cc.clickParams as ClickParam[] : []
  const filters = parameters.map(p => p.name.trim()).filter(Boolean)
  const change = (next: ClickParam[]) => set({ clickParams: next.length > 0 ? next : undefined })
  const patch = (i: number, p: ClickParam) => change(list.map((c, j) => j === i ? { ...c, ...p } : c))
  return (
    <Section id="table-click" title={t('designer.section_row_click')}>
      <Row label={t('designer.table_click_param')} hint={t('designer.table_click_param_hint')} stacked>
        <div className="space-y-1.5">
          {list.map((click, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <ColumnSelect label={t('designer.table_click_param_column')} value={click.column || undefined} columns={columns} emptyLabel={t('designer.table_click_param_column')} onChange={column => patch(i, { column: column ?? '' })} />
              <FilterSelect value={click.param ?? ''} names={filters} onChange={param => patch(i, { param })} />
              <button type="button" onClick={() => change(list.filter((_, j) => j !== i))} title={t('common.delete')} aria-label={t('common.delete')} className={iconButton}><X className="w-4 h-4" /></button>
            </div>
          ))}
          <AddButton label={t('designer.add')} onClick={() => change([...list, { column: '', param: '' }])} />
        </div>
      </Row>
    </Section>
  )
}

/** A filter of the report by its name; a name without a filter stays in the list */
export function FilterSelect({ value, names: filters, onChange, emptyLabel }: { value: string; names: string[]; onChange: (name: string) => void; emptyLabel?: string }) {
  const { t } = useTranslation()
  const parameters = useDesignerStore(s => s.parameters)
  const labelOf = (name: string) => {
    const label = parameters.find(p => p.name.trim() === name)?.label.trim()
    return label && label !== name ? `${label} (${name})` : name
  }
  return (
    <Select
      label={t('designer.filter')} value={value} onChange={onChange}
      choices={[{ value: '', label: emptyLabel ?? t('designer.choose_filter') }, ...[...new Set([...filters, value])].filter(Boolean).map(v => ({ value: v, label: labelOf(v) }))]}
    />
  )
}
