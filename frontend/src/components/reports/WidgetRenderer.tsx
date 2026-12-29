import type { RenderedWidget, ChartLayerItem, WidgetData } from '@/types'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { parseJson } from '@/utils/safeJson'
import MultiLayerChart from '@/components/charts/MultiLayerChart'
import TableWidget from '@/components/charts/TableWidget'
import KpiCard from '@/components/charts/KpiCard'
import FilterWidget from '@/components/charts/FilterWidget'
import { AlertTriangle, Loader2 } from 'lucide-react'
import ButtonWidget from '@/components/interactive/ButtonWidget'
import type { ButtonConfig } from '@/api/controls'
import { WebPageWidget, SpacerWidget, DividerWidget, RichTextWidget, ImageWidget } from '@/components/interactive/DashboardObjects'
import type { AnnotationItem, TooltipConfigItem } from '@/api/visualization'
import { formatLocale } from '@/utils/formatLocale'

interface Props {
  widget: RenderedWidget
  // The report is being rendered: a widget without data says so instead of "no data"
  loading?: boolean
  layers?: ChartLayerItem[]
  onChartClick?: (data: Record<string, unknown>) => void
  // The pointer is over an element or a row; null when it left
  onHover?: (data: Record<string, unknown> | null) => void
  highlightField?: string
  highlightValue?: unknown
  onDrillDown?: (data: Record<string, unknown>) => void
  reportId?: number
  onToggleWidgets?: (widgetIds: number[]) => void
  // Values of a FILTER widget or a filter button by parameter name, '' clears one
  onApplyFilter?: (values: Record<string, string>) => void
  onExport?: (format: string) => Promise<void> | void
  annotations?: AnnotationItem[]
  tooltipConfig?: TooltipConfigItem
  onWidgetDisplay?: (widgetId: number, state: { columns: string[]; rows: Record<string, unknown>[] }) => void
  // Applied parameter values of the report, used by RUN_JOB buttons
  reportParams?: Record<string, unknown>
  // Values in use, the defaults included, shown by FILTER widgets
  filterValues?: Record<string, unknown>
  // The parameter of a FILTER widget must have a value
  filterRequired?: boolean
  // Called when the job of a RUN_JOB button is over
  onJobFinished?: () => void
  // Why a button is unavailable now
  buttonBlockedReason?: string
}

// Placeholder syntax: {columnName} or {columnName:format} inside title strings.
// Supported formats: int, fixed1, fixed2, fixed3, percent, percent0, percent1,
// thousands, millions. Values come from widget.data.rows[0].
const TITLE_PLACEHOLDER_RE = /\{([A-Za-zА-Яа-я0-9_\-.,% ]+?)(?::([a-zA-Z0-9]+))?\}/g

function formatTitleValue(value: unknown, format?: string): string {
  if (value == null) return '—'
  const num = Number(value)
  const hasNum = Number.isFinite(num)
  switch (format) {
    case 'int':      return hasNum ? Math.round(num).toLocaleString(formatLocale) : String(value)
    case 'fixed1':   return hasNum ? num.toFixed(1) : String(value)
    case 'fixed2':   return hasNum ? num.toFixed(2) : String(value)
    case 'fixed3':   return hasNum ? num.toFixed(3) : String(value)
    case 'percent':
    case 'percent1': return hasNum ? `${(num * 100).toFixed(1)}%` : String(value)
    case 'percent0': return hasNum ? `${Math.round(num * 100)}%` : String(value)
    case 'thousands':return hasNum ? `${(num / 1000).toFixed(1)}K` : String(value)
    case 'millions': return hasNum ? `${(num / 1_000_000).toFixed(2)}M` : String(value)
    default:         return hasNum ? num.toLocaleString(formatLocale) : String(value)
  }
}

function interpolateTitle(title: string | undefined, data: WidgetData | undefined): string | undefined {
  if (!title || !title.includes('{')) return title
  if (!data || !data.rows || data.rows.length === 0) return title
  const row = data.rows[0]
  return title.replace(TITLE_PLACEHOLDER_RE, (match, col, format) => {
    const trimmed = String(col).trim()
    if (!(trimmed in row)) return match
    return formatTitleValue(row[trimmed], format)
  })
}

export default function WidgetRenderer({
  widget, loading = false, layers = [],
  onChartClick, onHover, highlightField, highlightValue,
  onDrillDown,
  reportId, onToggleWidgets, onApplyFilter, onExport,
  annotations, tooltipConfig,
  onWidgetDisplay,
  reportParams,
  filterValues,
  filterRequired,
  onJobFinished,
  buttonBlockedReason,
}: Props) {
  const { t } = useTranslation()

  // Interpolate {columnName:format} placeholders in title using first data row.
  // Pure function of title + data so memoization is free.
  const resolvedTitle = useMemo(
    () => interpolateTitle(widget.title, widget.data),
    [widget.title, widget.data],
  )

  if (widget.error) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-red-500 dark:text-red-400 text-sm">
        <AlertTriangle className="w-6 h-6 mb-2 shrink-0" />
        <p className="max-w-full max-h-full overflow-y-auto px-2 text-center break-words">{widget.error}</p>
      </div>
    )
  }

  if (widget.widgetType === 'BUTTON') {
    const btnConfig = parseJson<ButtonConfig>(widget.chartConfig, {} as ButtonConfig)
    return (
      <ButtonWidget
        config={btnConfig}
        reportId={reportId || 0}
        widgetId={widget.widgetId}
        reportParams={reportParams}
        onJobFinished={onJobFinished}
        blockedReason={buttonBlockedReason}
        onToggleWidgets={onToggleWidgets}
        onApplyFilter={onApplyFilter}
        onExport={onExport}
      />
    )
  }

  if (widget.widgetType === 'WEBPAGE') {
    const config = parseJson<Record<string, any>>(widget.chartConfig, {})
    return <WebPageWidget url={config.url || ''} title={resolvedTitle} />
  }

  if (widget.widgetType === 'SPACER') {
    const config = parseJson<Record<string, any>>(widget.chartConfig, {})
    return <SpacerWidget height={config.height} color={config.color} />
  }

  if (widget.widgetType === 'DIVIDER') {
    const config = parseJson<Record<string, any>>(widget.chartConfig, {})
    return <DividerWidget
      orientation={config.orientation}
      color={config.color}
      thickness={config.thickness}
      style={config.style}
      label={config.label}
    />
  }

  // TEXT widget: rendered whether or not a SQL query is attached. When data
  // is present, {column:format} placeholders in the body are interpolated
  // from row[0]. New convention: HTML body lives in widget.body (dedicated
  // backend column, no length limit), display name in widget.title.
  // Fallback chain handles widgets saved before V28 migration:
  //   widget.body (V28+) > chartConfig.content (interim fix) > widget.title (legacy)
  if (widget.widgetType === 'TEXT') {
    const styleConfig = parseJson<Record<string, any>>(widget.style, {})
    const cfg = parseJson<Record<string, any>>(widget.chartConfig, {})
    const body = widget.body
      ?? (typeof cfg.content === 'string' ? cfg.content : undefined)
      ?? widget.title
      ?? ''
    return <RichTextWidget content={body} style={styleConfig} data={widget.data} />
  }

  if (!widget.data) {
    if (widget.widgetType === 'IMAGE') {
      const config = parseJson<Record<string, any>>(widget.chartConfig, {})
      return <ImageWidget src={config.src || config.url || ''} alt={resolvedTitle} linkUrl={config.linkUrl} fit={config.fit} borderRadius={config.borderRadius} />
    }
    return (
      <div className="h-full flex items-center justify-center gap-2 text-slate-400 text-sm">
        {loading && <Loader2 className="w-4 h-4 animate-spin" />}
        {loading ? t('common.loading') : t('common.no_data')}
      </div>
    )
  }

  switch (widget.widgetType) {
    case 'CHART':
      return (
        <MultiLayerChart
          data={widget.data}
          chartConfig={widget.chartConfig}
          title={resolvedTitle}
          layers={layers}
          layerData={widget.layerData}
          onChartClick={(data) => {
            onChartClick?.(data)
            if (onDrillDown) onDrillDown(data)
          }}
          onHover={onHover}
          highlightField={highlightField}
          highlightValue={highlightValue}
          annotations={annotations}
          tooltipConfig={tooltipConfig}
        />
      )
    case 'TABLE':
      return (
        <TableWidget
          data={widget.data}
          title={resolvedTitle}
          chartConfig={widget.chartConfig}
          clickable={!!onChartClick}
          onRowHover={onHover}
          highlightField={highlightField}
          highlightValue={highlightValue}
          onRowClick={(row) => {
            onChartClick?.(row)
            if (onDrillDown) onDrillDown(row)
          }}
          onDisplayStateChange={onWidgetDisplay ? state => onWidgetDisplay(widget.widgetId, state) : undefined}
        />
      )
    case 'KPI':
      return <KpiCard data={widget.data} title={resolvedTitle} chartConfig={widget.chartConfig} />
    case 'FILTER':
      return (
        <FilterWidget
          data={widget.data}
          title={resolvedTitle}
          chartConfig={widget.chartConfig}
          params={filterValues}
          required={filterRequired}
          onApplyFilter={onApplyFilter}
        />
      )
    default:
      return <TableWidget data={widget.data} title={resolvedTitle} chartConfig={widget.chartConfig} />
  }
}
