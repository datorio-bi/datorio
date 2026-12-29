import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import axios from 'axios'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import type { ButtonConfig } from '@/api/controls'
import type { AnnotationItem, ContainerItem, TooltipConfigItem } from '@/api/visualization'
import { apiErrorMessage, apiErrorStatus } from '@/components/common/apiError'
import ErrorBoundary from '@/components/common/ErrorBoundary'
import ErrorState from '@/components/common/ErrorState'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import OverlayLayer from '@/components/interactive/OverlayLayer'
import { containerViews, initialTabs, shownInContainers } from '@/components/reports/containerViews'
import ReportContainer from '@/components/reports/ReportContainer'
import ReportGrid from '@/components/reports/ReportGrid'
import WidgetRenderer from '@/components/reports/WidgetRenderer'
import { useThemeStore } from '@/store/themeStore'
import type { InteractiveMeta, RenderedWidget, RenderReportResponse } from '@/types'
import { downloadXlsx, safeFileName, saveBlob, toCsv } from '@/utils/exportRows'
import { exportElementAsPdf } from '@/utils/exportPdf'
import { parseJson } from '@/utils/safeJson'
import { cardClass, isNonData } from '@/utils/widgetData'

/** What the report has besides the widgets: tabs, series of combined charts, pictures and texts over the page */
interface EmbedLayout extends Pick<InteractiveMeta, 'chartLayers' | 'overlays'> {
  containers: ContainerItem[]
  annotations: Record<number, AnnotationItem[]>
  tooltips: Record<number, TooltipConfigItem>
}

/** Origin of the page that holds the frame: the server checks it against the domains allowed for the token */
function frameOrigin(): string | undefined {
  if (window.parent === window) return undefined
  const ancestor = window.location.ancestorOrigins?.[0]
  if (ancestor) return ancestor
  try { return new URL(document.referrer).origin } catch { return undefined }
}

function getByToken<T>(path: string, params?: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const origin = frameOrigin()
  return axios.get<T>(`${import.meta.env.VITE_API_BASE_URL || '/api'}/embed/${path}`, {
    params, signal, headers: origin ? { 'X-Embed-Origin': origin } : undefined,
  }).then(r => r.data)
}

// Buttons that lead into the application, where a visitor without an account sees the login page
function worksWithoutLogin(w: RenderedWidget): boolean {
  if (w.widgetType !== 'BUTTON') return true
  const type = parseJson<Partial<ButtonConfig>>(w.chartConfig, {})?.buttonType
  return type !== 'NAVIGATE' && type !== 'RUN_JOB'
}

/**
 * Public embed viewer - renders a report via embed token.
 * No authentication required. Route: /embed/:token
 */
export default function EmbedViewerPage() {
  const { t } = useTranslation()
  const { token } = useParams<{ token: string }>()
  const [searchParams] = useSearchParams()
  const isDark = useThemeStore(s => s.isDark)
  const [result, setResult] = useState<RenderReportResponse | null>(null)
  const [layout, setLayout] = useState<EmbedLayout | null>(null)
  const [activeTabs, setActiveTabs] = useState<Record<number, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [params, setParams] = useState<Record<string, string>>({})
  const [hiddenWidgetIds, setHiddenWidgetIds] = useState<number[]>([])
  const pageRef = useRef<HTMLDivElement>(null)
  const requestRef = useRef<AbortController | null>(null)
  const loaded = useRef(false)

  const load = useCallback(async (values: Record<string, string>) => {
    // A newer choice makes the request before obsolete
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    setParams(values)
    setLoading(true)
    setError(null)
    try {
      const [data, parts] = await Promise.all([
        getByToken<RenderReportResponse>(token!, values, controller.signal),
        loaded.current ? null : getByToken<EmbedLayout>(`${token}/layout`),
      ])
      if (controller.signal.aborted) return
      if (parts) {
        setLayout(parts)
        setActiveTabs(initialTabs(parts.containers))
      }
      loaded.current = true
      setResult(data)
    } catch (err) {
      if (controller.signal.aborted) return
      const message = apiErrorStatus(err) === 404 ? t('embed.invalid_token') : apiErrorMessage(err, t('embed.error'))
      if (loaded.current) toast.error(message, { id: 'embed-error' })
      else setError(message)
    }
    if (!controller.signal.aborted) setLoading(false)
  }, [token, t])

  useEffect(() => {
    void load(Object.fromEntries(searchParams))
    return () => requestRef.current?.abort()
  }, [load, searchParams])

  const handleToggleWidgets = useCallback((ids: number[]) => setHiddenWidgetIds(prev => {
    const next = new Set(prev)
    ids.forEach(id => { next.has(id) ? next.delete(id) : next.add(id) })
    return [...next]
  }), [])

  const handleApplyFilter = (values: Record<string, string>) =>
    void load(Object.fromEntries(Object.entries({ ...params, ...values }).filter(([, value]) => value !== '')))

  // The server answers with the values it used: a value fixed by the token cannot be changed here
  const values = useMemo(() => loading ? { ...result?.parameters, ...params } : { ...params, ...result?.parameters }, [loading, params, result])

  const widgets = (result?.widgets ?? []).filter(w => !hiddenWidgetIds.includes(w.widgetId) && worksWithoutLogin(w))
  const stored = layout?.containers ?? []
  const inContainers = new Set(stored.flatMap(c => c.childWidgetIds.flat()))
  const containers = containerViews(stored, widgets, () => false, activeTabs, t)
  const freeWidgets = widgets.filter(w => !inContainers.has(w.widgetId))

  // The export of the server needs an account: the file is made of the data on the page
  const handleExport = async (format: string) => {
    const name = safeFileName(result?.reportName, 'report')
    const tables = [...shownInContainers(containers), ...freeWidgets].flatMap(w => w.data && !isNonData(w.widgetType) && w.widgetType !== 'FILTER' ? [{ ...w.data, title: w.title }] : [])
    try {
      switch (format.toUpperCase()) {
        case 'PDF':
          if (pageRef.current) await exportElementAsPdf(pageRef.current, isDark ? '#0f172a' : '#ffffff', `${name}.pdf`)
          break
        case 'CSV':
          saveBlob(new Blob(['\ufeff', tables.map(table =>
            tables.length > 1 && table.title ? `${toCsv({ columns: [table.title], rows: [] })}\r\n${toCsv(table)}` : toCsv(table)).join('\r\n\r\n')],
          { type: 'text/csv;charset=utf-8' }), `${name}.csv`)
          break
        default:
          downloadXlsx(tables, name)
      }
    } catch (err) {
      console.error('Export failed:', err)
      toast.error(t('export.export_failed'))
    }
  }

  const page = 'min-h-screen bg-surface-50 dark:bg-dark-surface-0'
  if (error) return <div className={clsx(page, 'flex items-center justify-center')}><ErrorState message={error} onRetry={() => load(params)} /></div>
  if (!result) return <LoadingSpinner className={page} />

  const card = (w: RenderedWidget) => (
    <div className={clsx('h-full overflow-hidden', cardClass(w.widgetType))}>
      <ErrorBoundary compact resetKey={w.data}>
        <WidgetRenderer
          widget={w}
          layers={layout?.chartLayers[w.widgetId]}
          annotations={layout?.annotations[w.widgetId]}
          tooltipConfig={layout?.tooltips[w.widgetId]}
          filterValues={values}
          onToggleWidgets={handleToggleWidgets}
          onApplyFilter={handleApplyFilter}
          onExport={handleExport}
        />
      </ErrorBoundary>
    </div>
  )

  return (
    <div className={clsx(page, 'p-4')}>
      <div ref={pageRef} className={clsx('relative max-w-[1400px] mx-auto space-y-4 transition-opacity', loading && 'opacity-50 delay-300')} aria-busy={loading}>
        {widgets.length === 0 && <p className="py-12 text-center text-sm text-slate-400">{t('reports.no_widgets')}</p>}
        {containers.map(view => (
          <ReportContainer key={view.container.id} view={view} onTabChange={index => setActiveTabs(prev => ({ ...prev, [view.container.id]: index }))}>{card}</ReportContainer>
        ))}
        {freeWidgets.length > 0 && <ReportGrid widgets={freeWidgets}>{card}</ReportGrid>}
        {layout && layout.overlays.length > 0 && <OverlayLayer overlays={layout.overlays} />}
      </div>
    </div>
  )
}
