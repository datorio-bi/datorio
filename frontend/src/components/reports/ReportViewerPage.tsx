import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { SlidersHorizontal } from 'lucide-react'
import clsx from 'clsx'
import { bookmarkApi } from '@/api/advanced'
import type { ButtonConfig } from '@/api/controls'
import { drillApi } from '@/api/drilldown'
import { exportApi } from '@/api/export'
import { interactiveApi } from '@/api/interactive'
import { reportApi, widgetIdOf } from '@/api/reports'
import { vizApi } from '@/api/visualization'
import type { AnnotationItem, ContainerItem, TooltipConfigItem } from '@/api/visualization'
import { workspaceApi } from '@/api/workspace'
import { apiErrorMessage, apiErrorStatus, toastApiError } from '@/components/common/apiError'
import ErrorState from '@/components/common/ErrorState'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import OverlayLayer from '@/components/interactive/OverlayLayer'
import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import { useLiveData } from '@/hooks/useLiveData'
import { useActionStore, drillParamsForTarget } from '@/store/useActionStore'
import type { DrillReplaceEntry } from '@/store/useActionStore'
import { useAuthStore } from '@/store/authStore'
import { useJobRunStore } from '@/store/useJobRunStore'
import { useThemeStore } from '@/store/themeStore'
import type { DrillAction, InteractiveMeta, RenderedWidget, Report } from '@/types'
import { copyText } from '@/utils/clipboard'
import { safeFileName, saveBlob } from '@/utils/exportRows'
import { shownDate } from '@/utils/dateRanges'
import { exportElementAsPdf } from '@/utils/exportPdf'
import { appliedValueOf, changedParams, effectiveParams, missingRequired, patchParams, rangeNames, withRangeEnds } from '@/utils/reportParams'
import { parseJson } from '@/utils/safeJson'
import { visibilityRulesPass } from '@/utils/visibilityRules'
import { applyRowFilters, isNonData } from '@/utils/widgetData'
import ActiveFilterChips from './ActiveFilterChips'
import BookmarkBar from './BookmarkBar'
import DrillDownBreadcrumb from './DrillDownBreadcrumb'
import type { BreadcrumbEntry } from './DrillDownBreadcrumb'
import EnhancedParameterPanel from './EnhancedParameterPanel'
import ExportMenu from './ExportMenu'
import LiveIndicator from './LiveIndicator'
import ReportContainer from './ReportContainer'
import ReportGrid from './ReportGrid'
import ReportToolbar from './ReportToolbar'
import WidgetCard from './WidgetCard'
import type { WidgetHandlers } from './WidgetCard'
import { containerViews, initialTabs, shownInContainers } from './containerViews'
import { mergeRendered, useReportRender, widgetDefinitions } from './useReportRender'

type FilterPanelPosition = 'top' | 'bottom' | 'left' | 'right'
type Params = Record<string, unknown>

const NO_ROLES: string[] = []
const NO_STACK: DrillReplaceEntry[] = []
// Proxies cut longer addresses
const MAX_LINK_LENGTH = 6000

function filterPanelLayout(layout?: string): { position: FilterPanelPosition; collapsed: boolean } {
  const panel = parseJson<{ filterPanel?: { position?: FilterPanelPosition; collapsed?: boolean } }>(layout, {})?.filterPanel
  const position = panel?.position
  return {
    position: position === 'bottom' || position === 'left' || position === 'right' ? position : 'top',
    // On a phone the panel would push the report off the screen
    collapsed: !!panel?.collapsed || window.innerWidth < 768,
  }
}

/** A report with everything that belongs to it: shown all at once */
interface OpenedReport {
  report: Report
  containers: ContainerItem[]
  meta: InteractiveMeta | null
  drillActions: Record<number, DrillAction[]>
  annotations: Record<number, AnnotationItem[]>
  tooltips: Record<number, TooltipConfigItem>
}

async function loadParts(report: Report): Promise<OpenedReport> {
  const ids = report.widgets.map(widgetIdOf)
  const charts = report.widgets.filter(w => w.widgetType === 'CHART').map(widgetIdOf)
  const [containers, meta, drillActions, annotations, tooltips] = await Promise.all([
    vizApi.getContainers(report.id).catch(() => []),
    interactiveApi.getMeta(report.id, ids).catch(() => null),
    drillApi.forReport(report.id).catch(() => ({})),
    charts.length > 0 ? vizApi.getAnnotationsForWidgets(charts).catch(() => ({})) : {},
    charts.length > 0 ? vizApi.getTooltips(charts).catch(() => ({})) : {},
  ])
  return { report, containers, meta, drillActions, annotations, tooltips }
}

export default function ReportViewerPage() {
  const { id } = useParams<{ id: string }>()
  const { search } = useLocation()
  // Another report or other values in the address start from a clean state
  return id ? <ReportViewer key={id + search} idOrSlug={id} search={search} /> : null
}

function ReportViewer({ idOrSlug, search }: { idOrSlug: string; search: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const isDark = useThemeStore(s => s.isDark)
  const userRoles = useAuthStore(s => s.user?.roles ?? NO_ROLES)

  const [opened, setOpened] = useState<OpenedReport | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  const { rendered, loadingIds, rendering, renderedAt, render, isRendering } = useReportRender()

  // Applied parameter values; a parameter without one takes its default on the server
  const [params, setParams] = useState<Params>({})
  // Changes when the panel must show the applied values again and drop its own changes
  const [syncKey, setSyncKey] = useState(0)
  // Incremented by the Refresh button to force filter dropdowns to refetch options
  const [filterRefreshKey, setFilterRefreshKey] = useState(0)
  const [navStack, setNavStack] = useState<BreadcrumbEntry[]>([])
  const [hiddenWidgetIds, setHiddenWidgetIds] = useState<number[]>([])
  const [activeTabs, setActiveTabs] = useState<Record<number, number>>({})
  const [panel, setPanel] = useState<{ position: FilterPanelPosition; collapsed: boolean }>({ position: 'top', collapsed: false })
  // An opened panel stays mounted when it is hidden: changes that are not applied are kept
  const [panelMounted, setPanelMounted] = useState(false)
  const [panelWidth, setPanelWidth] = useState(320)
  const [autoRefresh, setAutoRefresh] = useState<number | null>(null)
  const [liveEnabled, setLiveEnabled] = useState(false)
  const [snapshotBusy, setSnapshotBusy] = useState(false)
  // The widget whose click opens another report
  const [drillingFrom, setDrillingFrom] = useState<number | null>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef(0)

  const report = opened?.report ?? null
  const reportId = report?.id ?? 0

  /** Shows a loaded report with these values: everything of the previous one is replaced in one step */
  const show = useCallback((next: OpenedReport, values: Params, scrollTop = 0) => {
    const actions = useActionStore.getState()
    actions.reset()
    actions.setActions(next.meta?.actions ?? [], { widgetIds: next.report.widgets.map(widgetIdOf), navigate })
    const incomplete = missingRequired(next.report.parameters, values).length > 0
    const layout = filterPanelLayout(next.report.layout)
    const collapsed = layout.collapsed && !incomplete
    scrollRef.current = scrollTop
    setOpened(next)
    setParams(values)
    setSyncKey(k => k + 1)
    setHiddenWidgetIds([])
    setActiveTabs(initialTabs(next.containers))
    setPanel({ position: layout.position, collapsed })
    setPanelMounted(!collapsed)
    if (!incomplete) void render(next.report, values)
    workspaceApi.trackView('REPORT', next.report.id).catch(() => {})
  }, [navigate, render])

  useEffect(() => {
    let stale = false
    const open = async () => {
      const loaded = await reportApi.get(idOrSlug)
      // Parameters in the address (a drill-down opened in a new tab, a navigation button, a shared link)
      const fromUrl: Params = Object.fromEntries(new URLSearchParams(search))
      const hasUrlParams = Object.keys(fromUrl).length > 0
      const [next, bookmark] = await Promise.all([loadParts(loaded), hasUrlParams ? null : bookmarkApi.getDefault(loaded.id)])
      if (stale) return
      setNavStack([{ reportId: loaded.id, reportName: loaded.name, parameters: {}, label: loaded.name }])
      show(next, withRangeEnds(loaded.parameters, hasUrlParams ? fromUrl : bookmark?.parameters ?? {}))
    }
    setLoadError(null)
    open().catch(err => { if (!stale) setLoadError(err ?? true) })
    return () => { stale = true }
  }, [idOrSlug, search, show, attempt])

  // Another report opens from its top, a return comes to the place it was left at
  useLayoutEffect(() => { pageRef.current?.closest('main')?.scrollTo(0, scrollRef.current) }, [opened])

  // Cross-filters and open drills belong to this page
  useEffect(() => () => useActionStore.getState().reset(), [])

  // -- Rendering with new values ---------------------------------------------
  const drillStack = useActionStore(s => s.drillReplaceStack) ?? NO_STACK

  const renderWith = useCallback((values: Params, options: { refresh?: boolean; quiet?: boolean } = {}) => {
    if (!report || missingRequired(report.parameters, values).length > 0) return
    // An open drill keeps its values for its targets; the other widgets get the new values too
    void render(report, values, { drillStack: useActionStore.getState().drillReplaceStack, ...options })
  }, [report, render])

  const applyParams = useCallback((values: Params) => {
    setParams(values)
    renderWith(values)
  }, [renderWith])

  /** The same for values chosen by the person: a job button of the report counts them */
  const applyChosen = (values: Params) => {
    useJobRunStore.getState().markApplied(reportId)
    applyParams(values)
  }

  const refreshAll = () => {
    setFilterRefreshKey(k => k + 1)
    renderWith(params, { refresh: true })
  }

  // A live event that comes during a render waits for its end: the data it announces may be newer
  const queuedUpdate = useRef<{ refresh: boolean } | null>(null)
  const updateQuietly = (refresh: boolean) => {
    if (isRendering()) queuedUpdate.current = { refresh: refresh || !!queuedUpdate.current?.refresh }
    else renderWith(params, { quiet: true, refresh })
  }
  useEffect(() => {
    if (rendering || !queuedUpdate.current) return
    const { refresh } = queuedUpdate.current
    queuedUpdate.current = null
    renderWith(params, { quiet: true, refresh })
  }, [rendering, renderWith, params])

  useAutoRefresh(() => {
    // A slow report must not be started over before it is ready
    if (!document.hidden && !isRendering()) renderWith(params, { quiet: true })
  }, autoRefresh)

  const live = useLiveData({
    enabled: liveEnabled,
    reportId: reportId || null,
    onUpdate: type => updateQuietly(type === 'manual-refresh'),
  })

  // -- Drill-replace: the source widget gives its place to the targets --------
  const [openingDrills, setOpeningDrills] = useState<ReadonlySet<number>>(new Set())
  const drillKeys = useRef(new Map<number, string>())
  // Before paint: the source stays, under a veil, until the data of the targets come
  useLayoutEffect(() => {
    if (!report) return
    const targets = [...new Set(drillStack.flatMap(e => e.targetWidgetIds))]
    const previous = drillKeys.current
    drillKeys.current = new Map(targets.map(id => [id, JSON.stringify(drillParamsForTarget({}, drillStack, id))]))
    const changed = targets.filter(id => previous.get(id) !== drillKeys.current.get(id))
    if (changed.length === 0) return
    const sources = drillStack.filter(e => e.targetWidgetIds.some(id => changed.includes(id))).map(e => e.sourceWidgetId)
    setOpeningDrills(prev => new Set([...prev, ...sources]))
    render(report, params, { drillStack, only: changed })
      .finally(() => setOpeningDrills(prev => new Set([...prev].filter(id => !sources.includes(id)))))
  }, [drillStack]) // eslint-disable-line react-hooks/exhaustive-deps

  // -- Which widgets are shown -----------------------------------------------
  const values = useMemo(() => report ? effectiveParams(report.parameters, params) : params, [report, params])
  const allActions = useActionStore(s => s.actions)
  const activeFilters = useActionStore(s => s.activeFilters)
  const highlights = useActionStore(s => s.highlights)

  // Target widgets of DRILL_REPLACE actions are hidden by default until activated
  const drillTargets = useMemo(() => new Set(allActions
    .filter(a => a.actionType === 'DRILL_REPLACE' && a.isActive)
    .flatMap(a => (a.targetWidgetIds || '').split(',').map(Number).filter(Boolean))), [allActions])
  const hoverSources = useMemo(() => new Set(allActions
    .filter(a => a.isActive && a.triggerType === 'HOVER').map(a => a.sourceWidgetId)), [allActions])

  const isWidgetHidden = useCallback((id: number) => {
    const shown = drillStack.filter(e => !openingDrills.has(e.sourceWidgetId))
    if (shown.some(e => e.sourceWidgetId === id)) return true
    if (shown.some(e => e.targetWidgetIds.includes(id))) return false
    if (drillTargets.has(id) || hiddenWidgetIds.includes(id)) return true
    return !visibilityRulesPass(opened?.meta?.visibilityRules?.[id], values, userRoles)
  }, [drillStack, openingDrills, drillTargets, hiddenWidgetIds, opened, values, userRoles])

  const definitions = useMemo(() => report ? widgetDefinitions(report) : [], [report])
  const widgets = useMemo(() => mergeRendered(definitions, rendered), [definitions, rendered])
  const widgetById = useMemo(() => new Map(widgets.map(w => [w.widgetId, w])), [widgets])
  const sourceById = useMemo(() => new Map((report?.widgets ?? []).map(w => [widgetIdOf(w), w])), [report])

  const containers = useMemo(() => containerViews(opened?.containers ?? [], widgets, isWidgetHidden, activeTabs, t),
    [opened, widgets, isWidgetHidden, activeTabs, t])

  const inContainers = useMemo(() => new Set((opened?.containers ?? []).flatMap(c => c.childWidgetIds.flat())), [opened])
  const freeWidgets = useMemo(() => widgets.filter(w => !inContainers.has(w.widgetId) && !isWidgetHidden(w.widgetId)), [widgets, inContainers, isWidgetHidden])

  // Widgets on the screen now: the hidden tabs are left out
  const visibleWidgetIds = useMemo(() => new Set([...shownInContainers(containers), ...freeWidgets].map(w => w.widgetId)), [containers, freeWidgets])

  // Parameters named by the visible widgets; null when no widget names any: then all are shown
  const usedParamNames = useMemo(() => {
    const names = new Set<string>()
    let anyMapping = false
    for (const [id, w] of sourceById) {
      if (w.widgetType === 'FILTER' || !visibleWidgetIds.has(id)) continue
      const mapping = parseJson<Record<string, string>>(w.paramMapping, {}) || {}
      for (const [queryParam, reportParam] of Object.entries(mapping)) {
        anyMapping = true
        names.add(queryParam)
        names.add(reportParam)
      }
    }
    return anyMapping ? names : null
  }, [sourceById, visibleWidgetIds])

  const visibleParameters = useMemo(() =>
    (report?.parameters ?? []).filter(p => !usedParamNames || usedParamNames.has(p.name)), [report, usedParamNames])

  // A FILTER widget outside the containers is hidden while no visible widget uses its parameter
  const gridWidgets = useMemo(() => freeWidgets.filter(w => {
    if (w.widgetType !== 'FILTER' || !usedParamNames) return true
    const column = parseJson<{ filterColumn?: string }>(w.chartConfig, {})?.filterColumn
    return !column || [column, ...Object.values(rangeNames(column))].some(name => usedParamNames.has(name))
  }), [freeWidgets, usedParamNames])

  // -- What the widgets ask for ------------------------------------------------
  const dashboardRef = useRef<HTMLDivElement | null>(null)
  // Sort order and page of the tables, read only at the moment of an export
  const tableStates = useRef(new Map<number, { columns: string[]; rows: Record<string, unknown>[] }>())

  /** The data as they are on the screen: visible widgets, cross-filters, the sort order and the page of tables */
  const screenSnapshot = () => {
    const tables = [...visibleWidgetIds]
      .flatMap(id => widgetById.get(id) ?? [])
      .filter(w => !isNonData(w.widgetType) && w.widgetType !== 'FILTER')
      .map(w => applyRowFilters(w, activeFilters[w.widgetId]))
      .flatMap(w => {
        const table = tableStates.current.get(w.widgetId) ?? w.data
        return table && table.columns.length > 0 ? [{ widgetId: w.widgetId, title: w.title, columns: table.columns, rows: table.rows }] : []
      })
    return tables.length > 0 && report ? { reportName: report.name, widgets: tables } : undefined
  }

  const exportReport = async (format: string) => {
    if (!report) return
    toast.loading(t('export.exporting_as', { format }), { id: 'export' })
    try {
      let filename = `${safeFileName(report.name, 'report')}.${/^(excel|xlsx)$/i.test(format) ? 'xlsx' : format.toLowerCase()}`
      if (format.toUpperCase() === 'PDF') {
        if (!dashboardRef.current) throw new Error('Nothing to export')
        await exportElementAsPdf(dashboardRef.current, isDark ? '#0f172a' : '#ffffff', filename)
      } else {
        const file = await exportApi.download(report.id, format, params, screenSnapshot())
        filename = file.filename || filename
        saveBlob(file.blob, filename)
      }
      toast.success(t('export.downloaded', { filename }), { id: 'export' })
    } catch (err) {
      console.error('Export failed:', err)
      toast.error(apiErrorMessage(err, t('export.export_failed')), { id: 'export', duration: 6000 })
    }
  }

  // Table setting chartConfig.clickParams = [{ column, param }]: a row click puts the row values
  // into report parameters and renders the report again with them.
  const applyClickParams = (chartConfig: string | undefined, row: Record<string, unknown>) => {
    const mappings = parseJson<{ clickParams?: Array<{ column?: string; param?: string }> }>(chartConfig, {})?.clickParams
    const overrides: Params = {}
    for (const m of Array.isArray(mappings) ? mappings : []) {
      if (!m?.column || !m?.param) continue
      const value = row[m.column]
      if (value !== undefined && value !== null && value !== '') overrides[m.param] = String(value)
    }
    if (Object.keys(overrides).length > 0) applyChosen({ ...params, ...overrides })
  }

  const openDrillDown = async (widgetId: number, clickedData: Record<string, unknown>) => {
    const action = opened?.drillActions[widgetId]?.find(a => a.isActive !== false)
    if (!action || drillingFrom !== null) return
    // Opened by the click itself: a window opened after the answer would be blocked as a popup
    const tab = action.openMode === 'NEW_TAB' ? window.open('', '_blank') : null
    setDrillingFrom(widgetId)
    try {
      const target = await drillApi.navigate({ actionId: action.id, clickedData, currentParameters: values })
      const targetParams = Object.fromEntries(Object.entries(target.resolvedParameters).filter(([, v]) => v !== null && v !== undefined))
      if (target.openMode === 'NEW_TAB') {
        const query = new URLSearchParams(Object.entries(targetParams).map(([k, v]) => [k, String(v)])).toString()
        const url = `/reports/${target.targetReportId}${query ? `?${query}` : ''}`
        if (tab) tab.location.replace(url)
        else window.open(url, '_blank')
        return
      }
      tab?.close()
      const next = await loadParts(await reportApi.get(target.targetReportId))
      const scrollTop = pageRef.current?.closest('main')?.scrollTop
      setNavStack(prev => [
        // The way back returns to the values of this moment
        ...prev.map((entry, i) => i === prev.length - 1 ? { ...entry, parameters: params, scrollTop } : entry),
        { reportId: next.report.id, reportName: target.targetReportName, parameters: targetParams, label: target.breadcrumbLabel },
      ])
      show(next, withRangeEnds(next.report.parameters, targetParams))
    } catch (err) {
      tab?.close()
      toastApiError(err, t('reports.drill_failed'))
    } finally {
      setDrillingFrom(null)
    }
  }

  const goBackTo = async (index: number) => {
    const entry = navStack[index]
    if (!entry) return
    try {
      const next = await loadParts(await reportApi.get(entry.reportId))
      setNavStack(prev => prev.slice(0, index + 1))
      show(next, entry.parameters, entry.scrollTop)
    } catch (err) {
      toastApiError(err, t('reports.failed_to_navigate'))
    }
  }

  const latest = useRef<WidgetHandlers | null>(null)
  useLayoutEffect(() => {
    latest.current = {
      onElementClick: (widget, data) => {
        applyClickParams(widget.chartConfig, data)
        useActionStore.getState().triggerAction(widget.widgetId, 'CLICK', data)
      },
      onHover: (widgetId, data) => {
        const store = useActionStore.getState()
        if (data) store.triggerAction(widgetId, 'HOVER', data)
        else store.clearHover(widgetId)
      },
      onDrillDown: (widgetId, data) => { void openDrillDown(widgetId, data) },
      onDrillBack: sourceId => useActionStore.getState().undoDrillReplace(sourceId),
      onToggleWidgets: ids => setHiddenWidgetIds(prev => {
        const next = new Set(prev)
        ids.forEach(id => { next.has(id) ? next.delete(id) : next.add(id) })
        return [...next]
      }),
      onApplyFilter: patch => applyChosen(patchParams(report?.parameters ?? [], params, patch)),
      onExport: exportReport,
      onTableState: (id, state) => { tableStates.current.set(id, state) },
      // Like "Refresh": the job may have added values that the panel lists offer (a new campaign, say)
      onJobFinished: refreshAll,
    }
  })
  const handlers = useMemo<WidgetHandlers>(() => ({
    onElementClick: (...args) => latest.current?.onElementClick(...args),
    onHover: (...args) => latest.current?.onHover(...args),
    onDrillDown: (...args) => latest.current?.onDrillDown(...args),
    onDrillBack: (...args) => latest.current?.onDrillBack(...args),
    onToggleWidgets: (...args) => latest.current?.onToggleWidgets(...args),
    onApplyFilter: (...args) => latest.current?.onApplyFilter(...args),
    onExport: async (...args) => latest.current?.onExport(...args),
    onTableState: (...args) => latest.current?.onTableState(...args),
    onJobFinished: () => latest.current?.onJobFinished(),
  }), [])

  const panelDirty = useJobRunStore(s => s.dirty[reportId] ?? false)

  if (loadError && !opened) {
    const message = apiErrorStatus(loadError) === 404
      ? t('reports.report_not_found') : apiErrorMessage(loadError, t('common.failed_to_load'))
    return <ErrorState message={message} onRetry={() => setAttempt(a => a + 1)} />
  }
  if (!opened || !report) return <LoadingSpinner />

  // A button with requiredParams or requireRowsIn is unavailable until those parameters have applied
  // values (a missing one takes its report default, as the job does) and the named widget shows rows.
  const blockedReason = (w: RenderedWidget): string | undefined => {
    if (w.widgetType !== 'BUTTON') return undefined
    // While the report is being rendered the values a job would take are not on the page yet
    if (rendering) return t('common.loading')
    const cfg = parseJson<Partial<ButtonConfig>>(w.chartConfig, {}) || {}
    const missing = (cfg.requiredParams || []).filter(name => String(values[name] ?? '').trim() === '')
    if (missing.length > 0) {
      const labels = missing.map(name => report.parameters.find(p => p.name === name)?.label || name)
      return t('interactive.button.fill_required', { fields: labels.join(', ') })
    }
    const source = cfg.requireRowsIn?.trim()
    if (source) {
      const target = widgets.find(x => x.title === source)
      if (!target || target.error || !target.data?.rows?.length) return t('interactive.button.no_rows', { widget: source })
    }
    return undefined
  }

  const card = (w: RenderedWidget) => {
    const id = w.widgetId
    const source = sourceById.get(id)
    const drill = opened.drillActions[id]?.find(a => a.isActive !== false)
    const drillEntry = [...drillStack].reverse().find(e => e.targetWidgetIds.includes(id) && !openingDrills.has(e.sourceWidgetId))
    const filterColumn = w.widgetType === 'FILTER' ? parseJson<{ filterColumn?: string }>(w.chartConfig, {})?.filterColumn : undefined
    return (
      <WidgetCard
        widget={w}
        handlers={handlers}
        reportId={reportId}
        loading={loadingIds.has(id)}
        busy={drillingFrom === id || openingDrills.has(id)}
        rawSql={source?.rawSql}
        datasourceId={source?.datasourceId}
        filters={activeFilters[id]}
        highlight={highlights[id]}
        hoverable={hoverSources.has(id)}
        drillTarget={drill ? drill.targetReportName : undefined}
        drillBackTo={drillEntry?.sourceWidgetId}
        drillLabel={drillEntry && [drillEntry.label, drillEntry.seriesName].filter(Boolean).join(' / ')}
        layers={opened.meta?.chartLayers?.[id]}
        annotations={opened.annotations[id]}
        tooltipConfig={opened.tooltips[id]}
        appliedParams={w.widgetType === 'BUTTON' ? params : undefined}
        params={values}
        filterRequired={!!filterColumn && !!report.parameters.find(p => p.name === filterColumn)?.isRequired}
        blockedReason={blockedReason(w)}
      />
    )
  }

  const missing = missingRequired(report.parameters, params)
  const overlays = opened.meta?.overlays ?? []

  const board = missing.length > 0 ? (
    <div className="card p-8 text-center text-sm text-slate-600 dark:text-slate-300">
      {t('reports.fill_required', { fields: missing.map(p => p.label || p.name).join(', ') })}
    </div>
  ) : definitions.length === 0 ? (
    <div className="card p-8 text-center text-sm text-slate-500 dark:text-slate-400">{t('reports.no_widgets')}</div>
  ) : (
    <div ref={dashboardRef} className="relative space-y-4">
      {containers.map(view => (
        <ReportContainer key={view.container.id} view={view} onTabChange={index => setActiveTabs(prev => ({ ...prev, [view.container.id]: index }))}>{card}</ReportContainer>
      ))}
      {gridWidgets.length > 0 && <ReportGrid widgets={gridWidgets}>{card}</ReportGrid>}
      {overlays.length > 0 && <OverlayLayer overlays={overlays} />}
    </div>
  )

  // -- The filter panel ----------------------------------------------------------
  const onSide = panel.position === 'left' || panel.position === 'right'
  // The panel above or below the report shows all parameters, the one at the side those of the current tab
  const panelParameters = onSide ? visibleParameters : report.parameters
  const hasPanel = visibleParameters.length > 0

  const handlePanelApply = (chosen: Params) => {
    // The panel sends only its own parameters: the values applied elsewhere stay (another tab, a FILTER widget, the address)
    const own = new Set(panelParameters.flatMap(p => p.paramType === 'DATE_RANGE' ? [p.name, ...Object.values(rangeNames(p.name))] : [p.name]))
    applyParams({ ...Object.fromEntries(Object.entries(params).filter(([name]) => !own.has(name))), ...chosen })
  }
  const setCollapsed = (collapsed: boolean) => {
    setPanel(prev => ({ ...prev, collapsed }))
    if (!collapsed) setPanelMounted(true)
  }

  const filterPanel = hasPanel && panelMounted && (
    <EnhancedParameterPanel
      key={reportId}
      reportId={reportId}
      parameters={panelParameters}
      onApply={handlePanelApply}
      compact={onSide}
      currentParameters={params}
      refreshKey={filterRefreshKey}
      syncKey={syncKey}
      onCollapse={() => setCollapsed(true)}
    />
  )

  const summary = panelParameters
    .map(p => ({ label: p.label || p.name, value: appliedValueOf(p, params).split(',').filter(Boolean).map(v => /^DATE/i.test(p.paramType) ? shownDate(v) : v).join(', ') }))
    .filter(p => p.value !== '')
    .map(p => `${p.label}: ${p.value}`).join('; ')

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    const startX = e.clientX
    // Dragging away from the panel makes it wider; in a right-to-left interface the sides change places
    const sign = (panel.position === 'left') === (document.documentElement.dir !== 'rtl') ? 1 : -1
    const onMove = (me: PointerEvent) => setPanelWidth(Math.max(220, Math.min(600, panelWidth + sign * (me.clientX - startX))))
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', onMove), { once: true })
  }

  const bar = (
    <div className="flex flex-wrap items-center gap-2 mb-3">
      {hasPanel && panel.collapsed && (
        <button type="button" onClick={() => setCollapsed(false)} title={panelDirty ? t('filters.not_applied') : summary || t('reports.show_filters')}
          className="btn-secondary h-8 px-3 text-xs gap-1.5 max-w-full md:max-w-lg">
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
          <span className="shrink-0">{t('reports.filters_short')}</span>
          {panelDirty && <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />}
          {summary && <span className="truncate font-normal text-slate-500 dark:text-slate-400">{summary}</span>}
        </button>
      )}
      <BookmarkBar reportId={reportId} currentParameters={params} parameters={report.parameters}
        onApplyBookmark={bookmarked => {
          applyChosen(withRangeEnds(report.parameters, bookmarked))
          setSyncKey(k => k + 1)
        }} />
    </div>
  )

  const takeSnapshot = async () => {
    setSnapshotBusy(true)
    try {
      const snapshot = await reportApi.createSnapshot(reportId, params)
      if (snapshot.status === 'ERROR') toast.error(snapshot.errorMessage || t('reports.snapshot_failed'), { duration: 6000 })
      else toast.success(t('reports.snapshot_created'))
    } catch (err) {
      toastApiError(err, t('reports.snapshot_failed'))
    } finally {
      setSnapshotBusy(false)
    }
  }

  const copyLink = async () => {
    const base = `${window.location.origin}/reports/${report.slug}`
    const query = new URLSearchParams(changedParams(report.parameters, params)).toString()
    const full = query ? `${base}?${query}` : base
    const tooLong = full.length > MAX_LINK_LENGTH
    if (!await copyText(tooLong ? base : full)) toast.error(t('common.copy_failed'))
    else toast.success(tooLong ? t('reports.link_without_filters') : t('common.link_copied'), tooLong ? { duration: 6000 } : undefined)
  }

  return (
    <div ref={pageRef} className="-m-6 p-3 md:p-4">
      <ReportToolbar
        report={report}
        rendering={rendering}
        renderedAt={renderedAt}
        autoRefresh={autoRefresh}
        onAutoRefresh={setAutoRefresh}
        onRefresh={refreshAll}
        onSnapshot={takeSnapshot}
        snapshotBusy={snapshotBusy}
        onCopyLink={copyLink}
        live={<LiveIndicator status={live.status} lastUpdate={live.lastUpdate} enabled={liveEnabled} onToggle={setLiveEnabled} onReconnect={live.reconnect} />}
        exportMenu={<ExportMenu reportId={reportId} parameters={params} onExport={exportReport} />}
      />

      <DrillDownBreadcrumb stack={navStack} onNavigate={goBackTo} />

      <div className={clsx('flex flex-col', onSide && 'md:flex-row md:gap-2', panel.position === 'right' && 'md:flex-row-reverse')}>
        {filterPanel && (
          <div className={clsx(
            'shrink-0',
            panel.collapsed ? 'hidden' : onSide ? 'flex mb-3 md:mb-0 md:w-(--panel-width)' : 'block',
            panel.position === 'right' && 'md:flex-row-reverse',
            panel.position === 'bottom' ? 'order-last mt-4' : !onSide && 'mb-3',
          )} style={{ '--panel-width': `${panelWidth}px` } as CSSProperties}>
            <div className="flex-1 min-w-0">
              <div className={clsx(onSide && 'md:sticky md:top-3')}>{filterPanel}</div>
            </div>
            {/* Drag handle for resizing filter panel */}
            {onSide && (
              <div onPointerDown={startResize}
                className="hidden md:block w-1.5 mx-0.5 rounded-full shrink-0 cursor-col-resize touch-none hover:bg-brand-300 dark:hover:bg-brand-700 active:bg-brand-400 transition-colors" />
            )}
          </div>
        )}
        <div className="flex-1 min-w-0">
          {bar}
          <ActiveFilterChips widgetTitle={id => widgetById.get(id)?.title} />
          {board}
        </div>
      </div>
    </div>
  )
}
