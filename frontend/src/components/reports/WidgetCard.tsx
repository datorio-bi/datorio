import { memo, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Loader2 } from 'lucide-react'
import clsx from 'clsx'
import type { AnnotationItem, TooltipConfigItem } from '@/api/visualization'
import type { ActionFilter } from '@/store/useActionStore'
import type { ChartLayerItem, RenderedWidget } from '@/types'
import { applyRowFilters, cardClass, isNonData } from '@/utils/widgetData'
import ErrorBoundary from '@/components/common/ErrorBoundary'
import WidgetContextMenu from './WidgetContextMenu'
import WidgetRenderer from './WidgetRenderer'

/** What a widget can ask from the page. The object stays the same between renders of the page. */
export interface WidgetHandlers {
  onElementClick: (widget: RenderedWidget, data: Record<string, unknown>) => void
  onHover: (widgetId: number, data: Record<string, unknown> | null) => void
  onDrillDown: (widgetId: number, data: Record<string, unknown>) => void
  onDrillBack: (sourceWidgetId: number) => void
  onToggleWidgets: (widgetIds: number[]) => void
  onApplyFilter: (values: Record<string, string>) => void
  onExport: (format: string) => Promise<void>
  onTableState: (widgetId: number, state: { columns: string[]; rows: Record<string, unknown>[] }) => void
  onJobFinished: () => void
}

interface Props {
  widget: RenderedWidget
  handlers: WidgetHandlers
  reportId: number
  /** New data is on its way: the old one stays under a veil */
  loading: boolean
  /** The click on this widget is being answered: a drill opens */
  busy: boolean
  rawSql?: string
  datasourceId?: number
  filters?: ActionFilter[]
  highlight?: ActionFilter
  hoverable: boolean
  /** Name of the report opened by a click */
  drillTarget?: string | null
  /** This widget replaced another one: the "Back" button returns it */
  drillBackTo?: number
  drillLabel?: string
  layers?: ChartLayerItem[]
  annotations?: AnnotationItem[]
  tooltipConfig?: TooltipConfigItem
  /** Applied values, for buttons */
  appliedParams?: Record<string, unknown>
  /** Values in use, the defaults included */
  params: Record<string, unknown>
  filterRequired?: boolean
  blockedReason?: string
}

function WidgetCard({
  widget, handlers, reportId, loading, busy, rawSql, datasourceId, filters, highlight, hoverable, drillTarget, drillBackTo, drillLabel,
  layers, annotations, tooltipConfig, appliedParams, params, filterRequired, blockedReason,
}: Props) {
  const { t } = useTranslation()
  const id = widget.widgetId
  const shown = useMemo(() => applyRowFilters(widget, filters), [widget, filters])
  const isFilter = widget.widgetType === 'FILTER'
  const nonData = isNonData(widget.widgetType)
  const veiled = busy || (loading && !nonData && !isFilter && (!!widget.data || !!widget.error))

  return (
    <div className={clsx(
      'relative h-full overflow-hidden',
      cardClass(widget.widgetType),
      drillTarget !== undefined && 'ring-1 ring-brand-200 dark:ring-brand-800',
      drillBackTo !== undefined && 'pt-10',
    )}>
      {veiled && (
        // Appears after a moment, so a quick answer does not blink
        <div data-export-hidden className="absolute inset-0 z-20 flex items-center justify-center bg-white/60 dark:bg-dark-surface-50/60 opacity-100 transition-opacity delay-300 duration-200 starting:opacity-0">
          <Loader2 className="w-6 h-6 text-brand-500 animate-spin" />
        </div>
      )}
      {/* Logical sides: in a right-to-left interface the title starts on the right */}
      {!nonData && !isFilter && (
        <div data-export-hidden className="absolute top-2 end-2 z-10">
          <WidgetContextMenu rawSql={rawSql} datasourceId={datasourceId} data={shown.data} title={widget.title} parameters={params} />
        </div>
      )}
      {drillBackTo !== undefined && (
        <div className="absolute top-2 start-2 end-10 z-10 flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => handlers.onDrillBack(drillBackTo)}
            className="shrink-0 flex items-center gap-1 text-xs px-2 py-1 rounded-sm bg-brand-50 dark:bg-brand-900 text-brand-600 dark:text-brand-200 hover:bg-brand-100 dark:hover:bg-brand-800 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {t('widget_menu.drill_back')}
          </button>
          {drillLabel && <span className="text-xs text-slate-400 truncate" title={drillLabel}>{drillLabel}</span>}
        </div>
      )}
      <div className="h-full flex flex-col">
        {drillTarget !== undefined && (
          <p className="shrink-0 mb-1 pe-7 text-[11px] leading-4 truncate text-brand-600 dark:text-brand-400">
            {t('reports.drill_to', { name: drillTarget || '' })}
          </p>
        )}
        <div className="flex-1 min-h-0">
          <ErrorBoundary compact resetKey={shown.data}>
            <WidgetRenderer
              widget={shown}
              layers={layers}
              annotations={annotations}
              tooltipConfig={tooltipConfig}
              reportId={reportId}
              loading={loading}
              highlightField={highlight?.field}
              highlightValue={highlight?.value}
              onDrillDown={drillTarget !== undefined ? data => handlers.onDrillDown(id, data) : undefined}
              onChartClick={data => handlers.onElementClick(widget, data)}
              onHover={hoverable ? data => handlers.onHover(id, data) : undefined}
              onToggleWidgets={handlers.onToggleWidgets}
              onApplyFilter={handlers.onApplyFilter}
              onExport={handlers.onExport}
              onWidgetDisplay={handlers.onTableState}
              reportParams={appliedParams}
              filterValues={params}
              filterRequired={filterRequired}
              onJobFinished={handlers.onJobFinished}
              buttonBlockedReason={blockedReason}
            />
          </ErrorBoundary>
        </div>
      </div>
    </div>
  )
}

export default memo(WidgetCard)
