import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, TrendingUp } from 'lucide-react'
import clsx from 'clsx'
import { SERIES_PALETTE } from '@/components/charts/chartFeatures'
import { CHART_TYPE_OPTIONS } from '@/components/charts/chartTypeBuilders'
import { confirmDialog } from '@/components/common/confirmStore'
import { useDesignerStore } from '@/store/useDesignerStore'
import type { ChartLayerItem } from '@/types'
import { ColorButton, ColorStops, ColumnSelect, NumberField, Row, Section, Segmented, Select, SortableList, Toggle, ValueColors, iconButton, type ColorStop } from '../ui'
import { CHART_ICONS } from '../widgetTypes'
import ChartTypeOptions from './ChartTypeOptions'
import LayerSettings from './LayerSettings'
import { ROLES, SERIES_TYPES, SINGLE_VALUE, fieldsForType, fieldsOf, newLayer, seriesColor, withSeries } from './chartFields'
import { AxisMinimum, ColorMode, Feature, LabelNumbers, LabelPosition, LabelSettings, MinMaxMarks, TextInput, ThresholdLines, ValueFormat, distinct, names, num, numericColumns, str, useConfig, type Config, type SettingsProps } from './shared'

const NO_LAYERS: ChartLayerItem[] = []
const LEGEND = ['auto', 'top', 'bottom', 'left', 'right', 'hidden']
const WITH_LEGEND = new Set(['bar', 'line', 'area', 'scatter', 'pie', 'mixed', 'radar', 'funnel', 'waterfall'])
const WITH_CATEGORY_AXIS = new Set(['bar', 'line', 'area', 'scatter', 'mixed', 'heatmap', 'boxplot', 'waterfall', 'candlestick'])
const WITH_VALUE_AXIS = new Set(['bar', 'line', 'area', 'scatter', 'mixed', 'boxplot', 'waterfall', 'candlestick'])

type SetConfig = (patch: Config) => void
interface PartProps { cc: Config; set: SetConfig; columns: string[]; rows: Config[]; type: string }

export default function ChartSettings({ widget, columns, rows }: SettingsProps) {
  const { t, i18n } = useTranslation()
  const { cc, set } = useConfig(widget)
  const layers = useDesignerStore(s => s.widgetLayers[widget.id]) ?? NO_LAYERS
  // A chart with layers draws them whatever its own type is
  const type = layers.length > 0 ? 'mixed' : str(cc.type, 'bar')
  const combined = type === 'mixed'
  const part: PartProps = { cc, set, columns, rows, type }

  const chooseType = async (next: string) => {
    if (next === type) return
    const { shown, colors } = fieldsOf(cc, columns)
    // Values of a heatmap or a pie have no colours of series
    const ofSeries = !ROLES[type] && !SINGLE_VALUE.has(type)
    const drawn = numericColumns(shown, rows)
    const { edit } = useDesignerStore.getState()
    const change = (chartConfig: Config, nextLayers?: ChartLayerItem[]) => edit(doc => ({
      widgets: doc.widgets.map(w => w.id === widget.id
        ? { ...w, chartConfig: Object.fromEntries(Object.entries({ ...w.chartConfig, ...chartConfig }).filter(([, v]) => v !== undefined)) } : w),
      ...(nextLayers ? { widgetLayers: { ...doc.widgetLayers, [widget.id]: nextLayers } } : {}),
    }))
    if (next === 'mixed') {
      change({ type: next }, drawn.map((c, i) => newLayer(widget.serverId ?? 0, c, i, ofSeries && colors[c] ? { color: colors[c] } : {})))
      return
    }
    if (layers.length > 0) {
      if (!await confirmDialog({ title: t('designer.layers_lost_title'), message: t('designer.layers_lost_message'), confirmText: t('designer.layers_lost_confirm'), danger: true })) return
      const fields = [...new Set(layers.flatMap(l => l.valueField ? [l.valueField] : []))]
      const own = Object.fromEntries(layers.flatMap((l, i) => l.valueField && l.color && l.color !== seriesColor(i) ? [[l.valueField, l.color]] : []))
      change({ type: next, regressionFields: undefined, ...fieldsForType(cc, columns, rows, type, next, { ...fieldsOf(cc, columns), shown: fields, colors: own }) }, [])
      return
    }
    change({ type: next, ...fieldsForType(cc, columns, rows, type, next) })
  }

  return (
    <>
      <Section id="chart" title={t('designer.section_chart')} defaultOpen>
        <Row label={t('charts.select_type')} stacked>
          <div role="radiogroup" aria-label={t('charts.select_type')} className="grid grid-cols-5 gap-1">
            {CHART_TYPE_OPTIONS.map(({ value, i18nKey }) => {
              const Icon = CHART_ICONS[value]
              return (
                <button
                  key={value} type="button" role="radio" aria-checked={value === type} title={t(i18nKey)} onClick={() => void chooseType(value)}
                  className={clsx('min-w-0 flex flex-col items-center gap-1 px-0.5 py-1.5 rounded-lg border text-[10px] leading-3', value === type
                    ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300'
                    : 'border-surface-200 dark:border-dark-surface-100 text-slate-600 dark:text-slate-300 hover:border-brand-300 dark:hover:border-brand-700')}
                >
                  <Icon className="w-5 h-5" /><span lang={i18n.language} className="w-full line-clamp-2 text-center hyphens-auto break-words">{t(i18nKey)}</span>
                </button>
              )
            })}
          </div>
        </Row>
        {type === 'bar' && <Toggle label={t('designer.chart_orientation_horizontal')} checked={cc.orientation === 'horizontal'} onChange={on => set({ orientation: on ? 'horizontal' : undefined })} />}
        {(type === 'bar' || type === 'line' || type === 'area') && <Toggle label={t('designer.chart_stacked')} checked={!!cc.stacked} onChange={on => set({ stacked: on || undefined })} />}
        {(type === 'line' || type === 'area') && <Toggle label={t('designer.smooth')} checked={cc.smooth !== false} onChange={on => set({ smooth: on ? undefined : false })} />}
        <ChartTypeOptions {...part} />
        {WITH_LEGEND.has(type) && (
          <Row label={t('designer.legend_position')}>
            <Select label={t('designer.legend_position')} value={str(cc.legendPosition, 'auto')} onChange={v => set({ legendPosition: v === 'auto' ? undefined : v })} choices={LEGEND.map(v => ({ value: v, label: t(`designer.legend_position.${v}`) }))} />
          </Row>
        )}
        {(SERIES_TYPES.has(type) || combined) && (
          <Row label={t('designer.null_handling')}>
            <Select label={t('designer.null_handling')} value={str(cc.nullHandling, 'zero')} onChange={v => set({ nullHandling: v === 'zero' ? undefined : v })} choices={['zero', 'gap'].map(v => ({ value: v, label: t(`designer.null_handling.${v}`) }))} />
          </Row>
        )}
      </Section>

      <Section id="chart-data" title={t('designer.section_data')} defaultOpen>
        {ROLES[type] ? <RoleColumns {...part} /> : <CategoryAndValues {...part} withSeriesList={!combined} />}
      </Section>
      {combined && <LayerSettings widget={widget} columns={columns} category={fieldsOf(cc, columns).category} />}
      {type === 'pie' && <PieSettings {...part} />}

      {WITH_CATEGORY_AXIS.has(type) ? (
        <Section id="chart-axes" title={t('designer.section_axis')}>
          <Row label={t('designer.x_axis_rotation')}>
            <Segmented label={t('designer.x_axis_rotation')} value={String(num(cc.xAxisRotation) ?? 0)} onChange={v => set({ xAxisRotation: Number(v) || undefined })} choices={['0', '45', '90'].map(v => ({ value: v, label: `${v}°` }))} />
          </Row>
          {combined && <AxisTitle>{t('designer.layer_axis.left')}</AxisTitle>}
          <ValueFormat cc={cc} set={set} label={type === 'heatmap' ? t('designer.number_format') : t('designer.y_axis_format')} />
          {WITH_VALUE_AXIS.has(type) && (SERIES_TYPES.has(type) || combined) && <AxisMinimum cc={cc} set={set} />}
          {layers.some(l => l.axis === 'right') && (
            <>
              <AxisTitle>{t('designer.layer_axis.right')}</AxisTitle>
              <ValueFormat cc={cc} set={set} suffix="Right" label={t('designer.y_axis_format')} />
              <AxisMinimum cc={cc} set={set} suffix="Right" />
            </>
          )}
        </Section>
      ) : (
        <Section id="chart-numbers" title={t('designer.number_format')}><ValueFormat cc={cc} set={set} label={t('designer.show_as')} /></Section>
      )}

      {SERIES_TYPES.has(type) && (
        <>
          <Section id="chart-labels" title={t('designer.section_labels')}>
            <Feature label={t('designer.show_data_labels')} on={!!cc.showDataLabels} onChange={on => set({ showDataLabels: on || undefined })}>
              <LabelPosition value={str(cc.dataLabelPosition)} onChange={dataLabelPosition => set({ dataLabelPosition })} />
              <LabelSettings values={cc} set={set} inline={cc.dataLabelPosition === 'inline'} defaultDecimals={1} />
            </Feature>
          </Section>
          <Markers {...part} />
        </>
      )}
    </>
  )
}

const AxisTitle = ({ children }: { children: string }) => <p className="pt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{children}</p>

// ── Columns ──

function RoleColumns({ cc, set, columns, type }: PartProps) {
  const { t } = useTranslation()
  const roles = ROLES[type]
  const { category, shown } = fieldsOf(cc, columns)
  const prices = type === 'candlestick' ? [cc.openCol, cc.closeCol, cc.lowCol, cc.highCol].map(v => str(v)) : []
  const current = roles.map((_, i) => i === 0 ? category : prices[i - 1] || shown[i - 1] || '')
  const choose = (index: number, column: string | undefined) => {
    if (!column) return
    const next = [...current]
    // The column taken from another role is exchanged with it
    const other = next.indexOf(column)
    if (other >= 0) next[other] = next[index]
    next[index] = column
    set({
      categoryField: next[0], valueFields: next.slice(1).filter(Boolean),
      ...(type === 'candlestick' ? { openCol: undefined, closeCol: undefined, lowCol: undefined, highCol: undefined } : {}),
    })
  }
  return roles.map((role, i) => (
    <Row key={role} label={t(`designer.role.${role}`)}>
      <ColumnSelect label={t(`designer.role.${role}`)} value={current[i] || undefined} columns={columns} emptyLabel={t('designer.choose_column')} onChange={v => choose(i, v)} />
    </Row>
  ))
}

function CategoryAndValues({ cc, set, columns, type, withSeriesList }: PartProps & { withSeriesList: boolean }) {
  const { t } = useTranslation()
  const { category, shown, hidden, colors } = fieldsOf(cc, columns)
  const regression = names(cc.regressionFields)
  const setSeries = (next: string[], nextColors = colors) => set(withSeries(cc, columns, next, nextColors))
  const setCategory = (column: string | undefined) => {
    const next = column ?? columns[0] ?? ''
    const kept = Array.isArray(cc.valueFields) ? shown.filter(c => c !== next) : columns.filter(c => c !== next)
    set({ categoryField: column, ...withSeries(cc, columns, kept, colors, next) })
  }
  const trends = SERIES_TYPES.has(type)
  const colored = trends || type === 'radar'

  if (type === 'gauge') return <Row label={t('designer.role.value')}><ColumnSelect label={t('designer.role.value')} value={names(cc.valueFields)[0]} columns={columns} emptyLabel={t('designer.auto_first_column')} onChange={v => set({ valueFields: v ? [v] : undefined })} /></Row>
  return (
    <>
      <Row label={t('designer.category')}>
        <ColumnSelect label={t('designer.category')} value={str(cc.categoryField) || undefined} columns={columns} emptyLabel={columns[0] ? t('designer.auto_column', { name: columns[0] }) : t('designer.auto_first_column')} onChange={setCategory} />
      </Row>
      {SINGLE_VALUE.has(type) && (
        <Row label={t('designer.role.value')}>
          <ColumnSelect label={t('designer.role.value')} value={shown[0]} columns={columns.filter(c => c !== category)} emptyLabel={t('designer.choose_column')} onChange={v => { if (v) setSeries([v]) }} />
        </Row>
      )}
      {withSeriesList && !SINGLE_VALUE.has(type) && (
        <Row label={t('designer.series')} hint={t('designer.series_hint')} stacked>
          {columns.length === 0 && shown.length === 0 && <p className="text-xs text-slate-400">{t('designer.no_columns')}</p>}
          <SortableList items={[...shown, ...hidden]} keyOf={c => c} className="space-y-1" onReorder={next => setSeries(next.filter(c => shown.includes(c)))}>
            {(column, handle) => {
              const on = shown.includes(column)
              const missing = columns.length > 0 && !columns.includes(column)
              const trend = regression.includes(column)
              return (
                <div className="flex items-center gap-1 pl-0.5 pr-0.5 py-0.5 rounded-lg border border-surface-200 dark:border-dark-surface-100 bg-white dark:bg-dark-surface-50">
                  {handle}
                  {colored && on && !missing && (
                    <ColorButton value={colors[column]} fallback={SERIES_PALETTE[shown.indexOf(column) % SERIES_PALETTE.length]} label={`${t('designer.series_color')}: ${column}`}
                      onChange={color => { const { [column]: _old, ...rest } = colors; setSeries(shown, color ? { ...rest, [column]: color } : rest) }} />
                  )}
                  <span title={missing ? t('designer.column_missing') : column} className={clsx('flex-1 min-w-0 truncate pl-1 text-[13px]', missing ? 'text-red-600 dark:text-red-400' : on ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400 dark:text-slate-500 line-through')}>{column}</span>
                  {trends && on && (
                    <button
                      type="button" aria-pressed={trend} title={t('designer.regression_lines')} aria-label={`${t('designer.regression_lines')}: ${column}`} className={clsx(iconButton, trend && 'text-brand-600! dark:text-brand-400! bg-brand-50 dark:bg-brand-900/30')}
                      onClick={() => { const next = trend ? regression.filter(c => c !== column) : [...regression, column]; set({ regressionFields: next.length > 0 ? next : undefined }) }}
                    >
                      <TrendingUp className="w-4 h-4" />
                    </button>
                  )}
                  <button type="button" aria-pressed={on} title={t(on ? 'designer.hide' : 'designer.show')} aria-label={`${t(on ? 'designer.hide' : 'designer.show')}: ${column}`} className={iconButton} onClick={() => setSeries(on ? shown.filter(c => c !== column) : [...shown, column])}>
                    {on ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  </button>
                </div>
              )
            }}
          </SortableList>
        </Row>
      )}
    </>
  )
}

// ── Marks and colours by value ──

interface BarColor { threshold: number; colorAbove: string; colorBelow: string; field?: string; series?: string }
interface LastPoint { size?: number; colorMode?: 'step' | 'gradient'; colorStops?: ColorStop[] }
interface Delta { valueField?: string; position?: string }
const CORNERS = ['top-right', 'top-left', 'bottom-right', 'bottom-left']

function Markers({ cc, set, columns, rows, type }: PartProps) {
  const { t } = useTranslation()
  const { shown } = fieldsOf(cc, columns)
  const colorBy = str(cc.colorBy) || undefined
  const bars = cc.barConditionalColor as BarColor | undefined
  const last = cc.highlightLastPoint as LastPoint | undefined
  const delta = cc.deltaAnnotation as Delta | undefined
  const setBars = (patch: Partial<BarColor>) => set({ barConditionalColor: { ...bars, ...patch } })
  const setLast = (patch: Partial<LastPoint>) => set({ highlightLastPoint: { ...last, ...patch } })
  const mode = last?.colorMode === 'gradient' ? 'gradient' : 'step'
  return (
    <Section id="chart-markers" title={t('designer.section_markers')}>
      <ThresholdLines lines={cc.thresholdLines} onChange={thresholdLines => set({ thresholdLines })} />
      {(type === 'line' || type === 'bar') && <MinMaxMarks value={cc.markMinMax} onChange={markMinMax => set({ markMinMax })} />}

      {type === 'line' && (
        <>
          <Feature label={t('designer.chart_highlight_last_point')} on={!!last} onChange={on => set({ highlightLastPoint: on ? {} : undefined })}>
            <Row label={t('designer.chart_highlight_size')}><NumberField value={num(last?.size)} placeholder="12" unit="px" onChange={size => setLast({ size })} /></Row>
            <Row label={t('designer.kpi_color_stops')} hint={t('designer.kpi_color_stops_hint')} stacked><ColorStops stops={last?.colorStops} gradient={mode === 'gradient'} onChange={colorStops => setLast({ colorStops })} /></Row>
            {!!last?.colorStops?.length && <ColorMode value={mode} onChange={colorMode => setLast({ colorMode })} />}
          </Feature>
          <Feature label={t('designer.chart_delta_annotation')} hint={t('designer.chart_delta_hint')} on={!!delta} onChange={on => set({ deltaAnnotation: on ? {} : undefined })}>
            <Row label={t('designer.chart_delta_field')}><ColumnSelect label={t('designer.chart_delta_field')} value={delta?.valueField} columns={shown} emptyLabel={t('designer.chart_delta_field_first')} onChange={valueField => set({ deltaAnnotation: { ...delta, valueField } })} /></Row>
            <Row label={t('designer.chart_delta_position')}><Select label={t('designer.chart_delta_position')} value={delta?.position ?? 'top-right'} onChange={position => set({ deltaAnnotation: { ...delta, position } })} choices={CORNERS.map(v => ({ value: v, label: t(`designer.chart_delta_pos.${v.replace('-', '_')}`) }))} /></Row>
          </Feature>
        </>
      )}

      {type === 'bar' && (
        <Feature label={t('designer.chart_bar_conditional')} on={!!bars} onChange={on => set({ barConditionalColor: on ? { threshold: 0, colorAbove: '#22c55e', colorBelow: '#ef4444' } : undefined })}>
          <Row label={t('designer.chart_bar_threshold')}><NumberField value={num(bars?.threshold)} placeholder="0" onChange={v => setBars({ threshold: v ?? 0 })} /></Row>
          <Row label={t('designer.chart_bar_above')}><ColorButton value={bars?.colorAbove} fallback="#22c55e" onChange={c => setBars({ colorAbove: c ?? '#22c55e' })} /></Row>
          <Row label={t('designer.chart_bar_below')}><ColorButton value={bars?.colorBelow} fallback="#ef4444" onChange={c => setBars({ colorBelow: c ?? '#ef4444' })} /></Row>
          {shown.length > 1 && <Row label={t('designer.chart_delta_field')}><ColumnSelect label={t('designer.chart_delta_field')} value={bars?.series} columns={shown} emptyLabel={t('designer.chart_delta_field_first')} onChange={series => setBars({ series })} /></Row>}
          <Row label={t('designer.chart_bar_field')}><ColumnSelect label={t('designer.chart_bar_field')} value={bars?.field} columns={columns} emptyLabel={t('designer.chart_bar_field_self')} onChange={field => setBars({ field })} /></Row>
        </Feature>
      )}

      {(type === 'bar' || type === 'scatter' || colorBy) && (
        <>
          <Row label={t('designer.color_by_column')} hint={t('designer.color_by_hint')}><ColumnSelect label={t('designer.color_by_column')} value={colorBy} columns={columns} onChange={v => set({ colorBy: v, ...(v ? {} : { colors: undefined }) })} /></Row>
          {colorBy && <ValueColors values={distinct(rows, colorBy)} colors={cc.colors as Record<string, string> | undefined} onChange={colors => set({ colors })} />}
        </>
      )}
    </Section>
  )
}

// ── Pie ──

interface CenterLabel { text?: string; valueField?: string; subtext?: string; fontSize?: number; color?: string }

function PieSettings({ cc, set, columns, rows }: PartProps) {
  const { t } = useTranslation()
  const { category, shown } = fieldsOf(cc, columns)
  const content = str(cc.pieLabelContent) || (cc.showPercentages ? 'name-percent' : 'name')
  const center = (cc.centerLabel ?? {}) as CenterLabel
  const setCenter = (patch: Partial<CenterLabel>) => {
    const next = Object.fromEntries(Object.entries({ ...center, ...patch }).filter(([, v]) => v !== undefined && v !== ''))
    set({ centerLabel: Object.keys(next).length > 0 ? next : undefined })
  }
  return (
    <>
      <Section id="chart-pie" title={t('designer.section_pie')} defaultOpen>
        <Feature label={t('designer.chart_pie_donut')} on={!!cc.donut} onChange={on => set({ donut: on || undefined })}>
          <Row label={t('designer.pie_center_value')} hint={t('designer.pie_center_value_hint')}><ColumnSelect label={t('designer.pie_center_value')} value={center.valueField} columns={columns} emptyLabel={t('designer.pie_center_text')} onChange={valueField => setCenter({ valueField })} /></Row>
          {!center.valueField && <Row label={t('designer.pie_center_text')}><TextInput label={t('designer.pie_center_text')} value={center.text} onChange={text => setCenter({ text })} /></Row>}
          <Row label={t('designer.chart_pie_center_subtext')}><TextInput label={t('designer.chart_pie_center_subtext')} value={center.subtext} onChange={subtext => setCenter({ subtext })} /></Row>
          <Row label={t('designer.font_size')}><NumberField value={num(center.fontSize)} placeholder="20" unit="px" onChange={fontSize => setCenter({ fontSize })} /></Row>
          <Row label={t('designer.text_color')}><ColorButton value={center.color} fallback="#1e293b" onChange={color => setCenter({ color })} /></Row>
        </Feature>
        <Row label={t('designer.chart_pie_segment_colors')} hint={t('designer.chart_pie_segment_colors_hint')} stacked>
          <ValueColors values={shown.length > 0 ? distinct(rows, category) : []} palette={SERIES_PALETTE} colors={cc.colors as Record<string, string> | undefined} onChange={colors => set({ colors: Object.keys(colors).length > 0 ? colors : undefined })} />
        </Row>
      </Section>
      <Section id="chart-labels" title={t('designer.section_labels')}>
        <Feature label={t('designer.show_data_labels')} on={!!cc.showDataLabels} onChange={on => set({ showDataLabels: on || undefined })}>
          <Row label={t('designer.chart_pie_label_content')}>
            <Select
              label={t('designer.chart_pie_label_content')} value={content} onChange={v => set({ pieLabelContent: v === 'name' ? undefined : v, showPercentages: undefined })}
              choices={['name', 'value', 'percent', 'name-value', 'name-percent'].map(v => ({ value: v, label: t(`designer.chart_pie_label_content_${v.replace('-', '_')}`) }))}
            />
          </Row>
          <LabelNumbers values={cc} set={set} defaultDecimals={1} />
        </Feature>
      </Section>
    </>
  )
}
