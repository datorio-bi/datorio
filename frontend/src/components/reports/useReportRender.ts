import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { SESSION_EXPIRED } from '@/api/client'
import { reportApi, widgetIdOf } from '@/api/reports'
import type { RenderGroup } from '@/api/reports'
import { apiErrorMessage } from '@/components/common/apiError'
import { drillParamsForTarget } from '@/store/useActionStore'
import type { DrillReplaceEntry } from '@/store/useActionStore'
import type { RenderedWidget, Report, Widget } from '@/types'
import { log } from '@/utils/logger'
import { widgetPosition } from '@/utils/widgetPosition'

export interface RenderRequest {
  /** Open drills: each target widget gets the values of its own drill, the other widgets do not */
  drillStack?: DrillReplaceEntry[]
  /** Only these widgets; the others keep their data */
  only?: number[]
  /** Past the query cache of the server */
  refresh?: boolean
  /** A refresh nobody asked for: no overlay, and a failed one keeps the data on the screen */
  quiet?: boolean
}

/** Answers of the server by widget id; null for a widget the server does not show to this user */
type RenderedMap = Record<number, RenderedWidget | null>

const NONE: ReadonlySet<number> = new Set()

const fromDefinition = (w: Widget): RenderedWidget => ({
  widgetId: widgetIdOf(w), widgetType: w.widgetType, title: w.title, body: w.body,
  chartConfig: w.chartConfig, position: w.position, style: w.style,
})

/** Loads the data of the widgets: each one appears as soon as its answer comes, and a late answer never replaces a newer one */
export function useReportRender() {
  const { t } = useTranslation()
  const [rendered, setRendered] = useState<RenderedMap>({})
  const [loadingIds, setLoadingIds] = useState<ReadonlySet<number>>(NONE)
  const [rendering, setRendering] = useState(false)
  const [renderedAt, setRenderedAt] = useState<number | null>(null)
  const runs = useRef({ last: 0, active: new Map<number, AbortController>(), byWidget: new Map<number, number>() })

  const cancel = useCallback(() => {
    runs.current.active.forEach(c => c.abort())
    runs.current.active.clear()
  }, [])
  useEffect(() => cancel, [cancel])

  const isRendering = useCallback(() => runs.current.active.size > 0, [])

  const render = useCallback(async (report: Report, params: Record<string, unknown>, request: RenderRequest = {}) => {
    const { drillStack = [], only, refresh, quiet = false } = request
    // The run before is obsolete; the targets of a drill are loaded next to it
    if (!only) cancel()
    const run = ++runs.current.last
    const controller = new AbortController()
    runs.current.active.set(run, controller)

    const chosen = only && new Set(only)
    // The top of the page first
    const widgets = report.widgets
      .filter(w => w.isVisible !== false && widgetIdOf(w) !== undefined && (!chosen || chosen.has(widgetIdOf(w))))
      .sort((a, b) => widgetPosition(a.position).y - widgetPosition(b.position).y)
    const ids = widgets.map(widgetIdOf)
    ids.forEach(id => runs.current.byWidget.set(id, run))
    log.render('render', { reportId: report.id, params, widgets: ids.length, only })
    setRendering(true)
    setLoadingIds(prev => quiet ? (only ? prev : NONE) : new Set([...(only ? prev : []), ...ids]))

    // Widgets with the same values: all of them, except the targets of open drills
    const groups = new Map<string, RenderGroup>()
    for (const w of widgets) {
      const parameters = drillParamsForTarget(params, drillStack, widgetIdOf(w))
      const key = JSON.stringify(parameters)
      const group = groups.get(key)
      if (group) group.widgets.push(w)
      else groups.set(key, { parameters, widgets: [w] })
    }

    const result = await reportApi.renderByWidget(report.id, [...groups.values()], (asked, answer) => {
      const current = asked.filter(w => runs.current.byWidget.get(widgetIdOf(w)) === run)
      if (current.length === 0) return
      setRendered(prev => {
        const next = { ...prev }
        for (const w of current) {
          const id = widgetIdOf(w)
          if ('widgets' in answer) next[id] = answer.widgets.find(r => r.widgetId === id) ?? null
          else if (!quiet || !prev[id]?.data) next[id] = { ...fromDefinition(w), error: apiErrorMessage(answer.error, t('reports.widget_failed_to_load')) }
        }
        return next
      })
      setLoadingIds(prev => new Set([...prev].filter(id => !current.some(w => widgetIdOf(w) === id))))
    }, { refresh, signal: controller.signal })

    runs.current.active.delete(run)
    if (runs.current.active.size === 0) {
      setRendering(false)
      setLoadingIds(NONE)
    }
    if (controller.signal.aborted) return
    if (result.failed) {
      if (result.reason !== SESSION_EXPIRED) toast.error(apiErrorMessage(result.reason, t('reports.failed_to_render')), { id: 'report-render' })
    } else {
      setRenderedAt(Date.now())
    }
  }, [cancel, t])

  return { rendered, loadingIds, rendering, renderedAt, render, cancel, isRendering }
}

/** The widgets of the report in their order: rendered ones, and those still waiting for the first answer */
export function mergeRendered(definitions: RenderedWidget[], rendered: RenderedMap): RenderedWidget[] {
  return definitions.flatMap(d => {
    const answer = rendered[d.widgetId]
    return answer === null ? [] : [answer ?? d]
  })
}

export function widgetDefinitions(report: Report): RenderedWidget[] {
  return report.widgets
    .filter(w => w.isVisible !== false && widgetIdOf(w) !== undefined)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || widgetIdOf(a) - widgetIdOf(b))
    .map(fromDefinition)
}
