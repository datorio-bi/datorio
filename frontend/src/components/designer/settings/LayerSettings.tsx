import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AreaChart, BarChart3, ChevronDown, Code2, Eye, EyeOff, LineChart, Plus, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import Floating from '@/components/common/Floating'
import { useDesignerStore } from '@/store/useDesignerStore'
import type { ChartLayerItem, QueryResult } from '@/types'
import { hasData, hasOwnSql, layerSource, type DesignerWidget } from '../model'
import { previewKey, usePreview, usePreviews } from '../previewStore'
import { ColorButton, ColumnSelect, Row, Section, Segmented, SortableList, Toggle, control, iconButton } from '../ui'
import { sqlOf, useQueryTexts } from '../usedFilters'
import { seriesColor, newLayer } from './chartFields'
import { Feature, LabelPosition, LabelSettings, MinMaxMarks, ThresholdLines, names, numericColumns, type Config } from './shared'
import SqlSource, { PreviewState } from './SqlSource'

const NO_LAYERS: ChartLayerItem[] = []
const TYPES = [{ value: 'bar', icon: BarChart3 }, { value: 'line', icon: LineChart }, { value: 'area', icon: AreaChart }] as const
const seriesName = (l: ChartLayerItem) => l.label || l.name

/** Series of a combined chart: each has its own look, axis, labels and marks */
export default function LayerSettings({ widget, columns, category }: { widget: DesignerWidget; columns: string[]; category: string }) {
  const { t } = useTranslation()
  const layers = useDesignerStore(s => s.widgetLayers[widget.id]) ?? NO_LAYERS
  const { setLayers, updateLayer } = useDesignerStore.getState()
  const [open, setOpen] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)

  /** Without a column the series gets its own query */
  const add = (column?: string) => {
    const layer = column ? newLayer(widget.serverId ?? 0, column, layers.length)
      : newLayer(widget.serverId ?? 0, t('designer.series_new'), layers.length, { valueField: undefined })
    setLayers(widget.id, [...layers, layer])
    setAdding(false)
    setOpen(layer.id)
  }
  const free = columns.filter(c => c !== category)

  return (
    <Section id="chart-layers" title={t('designer.series')} defaultOpen>
      <Row label={t('designer.series')} hint={t('designer.series_hint')} stacked>
        <SortableList items={layers} keyOf={l => String(l.id)} className="space-y-1.5" onReorder={next => setLayers(widget.id, next)}>
          {(layer, handle) => {
            const isOpen = open === layer.id
            const shown = layer.isVisible !== false
            return (
              <div className={clsx('rounded-lg border bg-white dark:bg-dark-surface-50', isOpen ? 'border-brand-400 dark:border-brand-600' : 'border-surface-200 dark:border-dark-surface-100')}>
                <div className="flex items-center gap-1 pl-0.5 py-0.5">
                  {handle}
                  <ColorButton value={layer.color} fallback="#5470c6" label={`${t('designer.series_color')}: ${seriesName(layer)}`} onChange={color => updateLayer(widget.id, layer.id, { color: color ?? seriesColor(layers.indexOf(layer)) })} />
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : layer.id)} className="flex-1 min-w-0 flex items-center gap-1.5 pl-1 py-1 text-left">
                    <span className={clsx('flex-1 min-w-0 truncate text-[13px]', shown ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400 dark:text-slate-500 line-through')}>{seriesName(layer)}</span>
                    <ChevronDown className={clsx('w-4 h-4 shrink-0 text-slate-400 transition-transform', !isOpen && '-rotate-90')} />
                  </button>
                  <button type="button" aria-pressed={shown} title={t(shown ? 'designer.hide' : 'designer.show')} aria-label={`${t(shown ? 'designer.hide' : 'designer.show')}: ${seriesName(layer)}`} className={iconButton} onClick={() => updateLayer(widget.id, layer.id, { isVisible: !shown })}>
                    {shown ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  </button>
                </div>
                {isOpen && <LayerDetails widget={widget} layer={layer} columns={columns} category={category} onRemoved={() => setOpen(null)} />}
              </div>
            )
          }}
        </SortableList>
        <button ref={addButton} type="button" disabled={!hasData(widget)} aria-expanded={adding} onClick={() => setAdding(!adding)} className="mt-2 btn-secondary w-full text-xs"><Plus className="w-4 h-4" /> {t('designer.series_add')}</button>
        {adding && (
          <Floating anchorRef={addButton} matchAnchor minWidth={220} onClose={() => setAdding(false)}>
            <div className="p-1 max-h-64 overflow-y-auto">
              {free.map(c => <button key={c} type="button" onClick={() => add(c)} className="w-full truncate px-2.5 py-1.5 rounded-md text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-surface-100 dark:hover:bg-dark-surface-100">{c}</button>)}
              <button type="button" onClick={() => add()} className={clsx('w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-left text-sm text-brand-700 dark:text-brand-300 hover:bg-surface-100 dark:hover:bg-dark-surface-100', free.length > 0 && 'mt-1 border-t border-surface-200 dark:border-dark-surface-100')}>
                <Code2 className="w-4 h-4 shrink-0" /> {t('designer.series_add_own')}
              </button>
            </div>
          </Floating>
        )}
      </Row>
    </Section>
  )
}

function LayerDetails({ widget, layer, columns, category, onRemoved }: { widget: DesignerWidget; layer: ChartLayerItem; columns: string[]; category: string; onRemoved: () => void }) {
  const { t } = useTranslation()
  const [ownQuery, setOwnQuery] = useState(!layer.valueField || hasData(layerSource(widget, layer)))
  const { updateLayer, setLayers, setConfig, edit } = useDesignerStore.getState()
  const series = layer.seriesConfig ?? {}
  const label = (series.label ?? {}) as { show?: boolean; position?: string }
  const trends = names(widget.chartConfig.regressionFields)
  const name = seriesName(layer)
  const patch = (p: Partial<ChartLayerItem>) => updateLayer(widget.id, layer.id, p)
  const setSeries = (p: Config) => patch({ seriesConfig: Object.fromEntries(Object.entries({ ...series, ...p }).filter(([, v]) => v !== undefined)) })
  const lineLike = layer.chartType === 'line' || layer.chartType === 'area'
  const smooth = typeof series.smooth === 'boolean' ? series.smooth : layer.chartType === 'line'

  // Trend lines are found by the name of the series
  const rename = (value: string) => edit(doc => ({
    widgetLayers: { ...doc.widgetLayers, [widget.id]: (doc.widgetLayers[widget.id] ?? []).map(l => l.id === layer.id ? { ...l, label: value } : l) },
    ...(trends.includes(name) ? {
      widgets: doc.widgets.map(w => w.id === widget.id ? { ...w, chartConfig: { ...w.chartConfig, regressionFields: trends.map(x => x === name ? value || layer.name : x) } } : w),
    } : {}),
  }), `layer:${layer.id}:label`)
  const choose = (own: boolean) => {
    setOwnQuery(own)
    if (!own && hasData(layerSource(widget, layer))) {
      const free = columns.filter(c => c !== category)
      patch({ queryId: undefined, datasourceId: undefined, rawSql: undefined, categoryField: undefined, valueField: free.includes(layer.valueField ?? '') ? layer.valueField : free[0] })
    }
  }
  const remove = () => {
    setLayers(widget.id, (useDesignerStore.getState().widgetLayers[widget.id] ?? []).filter(l => l.id !== layer.id))
    onRemoved()
  }

  return (
    <div className="px-2.5 pt-2 pb-3 space-y-2 border-t border-surface-200 dark:border-dark-surface-100">
      <Row label={t('designer.series_name')}><input value={layer.label ?? ''} placeholder={layer.name} aria-label={t('designer.series_name')} onChange={e => rename(e.target.value)} className={control} /></Row>
      <Row label={t('designer.layer_source')} stacked>
        <Segmented
          label={t('designer.layer_source')} value={ownQuery ? 'own' : 'chart'} onChange={value => choose(value === 'own')}
          choices={[{ value: 'chart', label: t('designer.layer_source.chart') }, { value: 'own', label: t('designer.layer_source.own') }]}
        />
      </Row>
      {ownQuery ? <OwnQuery widget={widget} layer={layer} category={category} patch={patch} /> : (
        <Row label={t('designer.layer_value')}><ColumnSelect label={t('designer.layer_value')} value={layer.valueField} columns={columns} onChange={valueField => { if (valueField) patch({ valueField }) }} /></Row>
      )}
      <Row label={t('designer.chart_type')}><Segmented label={t('designer.chart_type')} value={layer.chartType} onChange={chartType => patch({ chartType })} choices={TYPES.map(({ value, icon }) => ({ value: value as string, icon, label: t(`designer.layer_type.${value}`) }))} /></Row>
      <Row label={t('designer.y_axis')}><Segmented label={t('designer.y_axis')} value={layer.axis === 'right' ? 'right' : 'left'} onChange={axis => patch({ axis })} choices={(['left', 'right'] as const).map(value => ({ value, label: t(`designer.filter_panel_position.${value}`) }))} /></Row>
      <Row label={t('designer.opacity')}>
        <div className="flex items-center gap-2">
          <input type="range" min={10} max={100} step={5} value={Math.round((layer.opacity ?? 1) * 100)} aria-label={t('designer.opacity')} onChange={e => patch({ opacity: Number(e.target.value) / 100 })} className="flex-1 min-w-0 accent-brand-600" />
          <span className="w-9 text-right text-xs tabular-nums text-slate-500 dark:text-slate-400">{Math.round((layer.opacity ?? 1) * 100)}%</span>
        </div>
      </Row>
      {lineLike && <Toggle label={t('designer.smooth')} checked={smooth} onChange={on => setSeries({ smooth: on })} />}
      {layer.chartType !== 'line' && <Toggle label={t('designer.chart_stacked')} hint={t('designer.layer_stacked_hint')} checked={!!series.stack} onChange={on => setSeries({ stack: on ? 'total' : undefined })} />}
      <Toggle
        label={t('designer.regression_lines')} checked={trends.includes(name)}
        onChange={on => { const next = on ? [...trends, name] : trends.filter(x => x !== name); setConfig(widget.id, { regressionFields: next.length > 0 ? next : undefined }) }}
      />
      <MinMaxMarks value={series.markMinMax} onChange={markMinMax => setSeries({ markMinMax })} />
      <Feature label={t('designer.show_data_labels')} on={!!label.show} onChange={show => setSeries({ label: { ...label, show } })}>
        <LabelPosition value={label.position ?? 'top'} onChange={position => setSeries({ label: { ...label, position } })} />
        <LabelSettings values={series} set={setSeries} inline={label.position === 'inline'} defaultDecimals={0} />
      </Feature>
      <ThresholdLines lines={series.thresholdLines} onChange={thresholdLines => setSeries({ thresholdLines })} />
      <button type="button" onClick={remove} className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400 hover:underline"><Trash2 className="w-3.5 h-3.5" /> {t('designer.series_remove')}</button>
    </div>
  )
}

/** The query of a series; its rows are matched with those of the chart by the category */
function OwnQuery({ widget, layer, category, patch }: { widget: DesignerWidget; layer: ChartLayerItem; category: string; patch: (p: Partial<ChartLayerItem>) => void }) {
  const { t } = useTranslation()
  const parameters = useDesignerStore(s => s.parameters)
  const texts = useQueryTexts(s => s.texts)
  const source = layerSource(widget, layer)
  const preview = usePreview(source, parameters)
  const columns = preview?.data?.columns ?? []

  const apply = (rawSql: string, datasourceId: number | null, result?: QueryResult) => {
    const names = result?.columns.map(c => c.name) ?? []
    const kept = (name: string | undefined) => name && (names.length === 0 || names.includes(name)) ? name : undefined
    const categoryField = kept(layer.categoryField) ?? kept(category) ?? names[0]
    const others = names.filter(c => c !== categoryField)
    const next = {
      rawSql, datasourceId: datasourceId ?? undefined, queryId: undefined, categoryField,
      valueField: kept(layer.valueField) ?? numericColumns(others, result?.rows ?? [])[0] ?? others[0],
    }
    patch(next)
    const query = layerSource(widget, { ...layer, ...next })
    if (result && hasOwnSql(query)) usePreviews.getState().put(query.id, previewKey(query, rawSql, parameters), result)
  }

  return (
    <>
      <SqlSource
        title={seriesName(layer)} sql={sqlOf(source, texts)} datasourceId={source.datasourceId ?? widget.datasourceId}
        action={t(layer.queryId ? 'designer.edit_as_own_sql' : 'designer.open_sql_editor')} onApply={apply}
      />
      <p className="text-xs text-slate-500 dark:text-slate-400">{t('designer.layer_own_hint')}</p>
      {hasData(source) && (
        <>
          <PreviewState source={source} preview={preview} />
          <Row label={t('designer.category')}><ColumnSelect label={t('designer.category')} value={layer.categoryField || columns[0]} columns={columns} onChange={categoryField => { if (categoryField) patch({ categoryField }) }} /></Row>
          <Row label={t('designer.layer_value')}><ColumnSelect label={t('designer.layer_value')} value={layer.valueField} columns={columns} onChange={valueField => { if (valueField) patch({ valueField }) }} /></Row>
        </>
      )}
    </>
  )
}
