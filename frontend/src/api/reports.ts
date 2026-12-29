import api from './client'
import type { Report, ReportListItem, PageResponse, RenderReportResponse, RenderedWidget, Widget } from '@/types'

// Widgets without data, as on the server: one request for all of them
const NON_DATA_WIDGETS = new Set(['IMAGE', 'BUTTON', 'WEBPAGE', 'SPACER', 'DIVIDER'])
const RENDER_CONCURRENCY = 4

export interface RenderOptions {
  /** Past the query cache of the server */
  refresh?: boolean
  signal?: AbortSignal
}

/** Widgets to render with the same parameter values */
export interface RenderGroup {
  parameters: Record<string, unknown>
  widgets: Widget[]
}

export const widgetIdOf = (w: Widget) => (w.id ?? w.widgetId) as number

async function settleWithLimit<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>) {
  const results: PromiseSettledResult<R>[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      try {
        results[i] = { status: 'fulfilled', value: await run(items[i]) }
      } catch (reason) {
        results[i] = { status: 'rejected', reason }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

export const reportApi = {
  list: (params?: { status?: string; page?: number; size?: number }) =>
    api.get<PageResponse<ReportListItem>>('/reports', { params }).then(r => r.data),

  get: (idOrSlug: number | string) =>
    api.get<Report>(`/reports/${idOrSlug}`).then(r => r.data),

  create: (data: Record<string, unknown>) =>
    api.post<Report>('/reports', data).then(r => r.data),

  update: (id: number, data: Record<string, unknown>) =>
    api.put<Report>(`/reports/${id}`, data).then(r => r.data),

  delete: (id: number) =>
    api.delete(`/reports/${id}`),

  publish: (id: number) =>
    api.post<Report>(`/reports/${id}/publish`).then(r => r.data),

  unpublish: (id: number) =>
    api.post<Report>(`/reports/${id}/unpublish`).then(r => r.data),

  archive: (id: number) =>
    api.post<Report>(`/reports/${id}/archive`).then(r => r.data),

  duplicate: (id: number, name?: string) =>
    api.post<Report>(`/reports/${id}/duplicate`, null, { params: { name } }).then(r => r.data),

  render: (id: number, parameters?: Record<string, unknown>, widgetIds?: number[], options: RenderOptions = {}) =>
    api.post<RenderReportResponse>(`/reports/${id}/render`, { parameters, widgetIds, refresh: options.refresh || undefined },
      { retryable: true, signal: options.signal }).then(r => r.data),

  // Each data widget is requested separately, a few at a time: a lost response or a failed request
  // costs one widget. onRendered gets each answer as it comes: the widgets asked for and those the
  // server sent (it leaves out a widget hidden from this user), or the reason of the failure.
  // Resolves to the reason of the first failure when no request succeeded.
  renderByWidget: async (
    id: number,
    groups: RenderGroup[],
    onRendered: (asked: Widget[], answer: { widgets: RenderedWidget[] } | { error: unknown }) => void,
    options: RenderOptions = {},
  ): Promise<{ failed: boolean; reason?: unknown }> => {
    const requests = groups.flatMap(({ parameters, widgets }) => {
      const nonData = widgets.filter(w => NON_DATA_WIDGETS.has(w.widgetType))
      const data = widgets.filter(w => !NON_DATA_WIDGETS.has(w.widgetType)).map(w => [w])
      return [...(nonData.length > 0 ? [nonData] : []), ...data].map(asked => ({ parameters, asked }))
    })
    const results = await settleWithLimit(requests, RENDER_CONCURRENCY, async ({ parameters, asked }) => {
      options.signal?.throwIfAborted()
      try {
        const { widgets } = await reportApi.render(id, parameters, asked.map(widgetIdOf), options)
        onRendered(asked, { widgets })
      } catch (error) {
        if (!options.signal?.aborted) onRendered(asked, { error })
        throw error
      }
    })
    const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    return { failed: failures.length > 0 && failures.length === results.length, reason: failures[0]?.reason }
  },

  // Widgets
  getWidgets: (reportId: number) =>
    api.get(`/reports/${reportId}/widgets`).then(r => r.data),

  addWidget: (reportId: number, data: Record<string, unknown>) =>
    api.post(`/reports/${reportId}/widgets`, data).then(r => r.data),

  setParameters: (reportId: number, params: Array<Record<string, unknown>>) =>
    api.put(`/reports/${reportId}/parameters`, params).then(r => r.data),

  deleteWidget: (widgetId: number) =>
    api.delete(`/reports/widgets/${widgetId}`),

  updateWidget: (widgetId: number, data: Record<string, unknown>) =>
    api.put(`/reports/widgets/${widgetId}`, data).then(r => r.data),

  duplicateWidget: (widgetId: number) =>
    api.post(`/reports/widgets/${widgetId}/duplicate`).then(r => r.data as Record<string, unknown>),

  // Parameters
  getParameters: (reportId: number) =>
    api.get(`/reports/${reportId}/parameters`).then(r => r.data),

  // Snapshots
  getSnapshots: (reportId: number) =>
    api.get(`/reports/${reportId}/snapshots`).then(r => r.data),

  // The answer is a success even when the snapshot could not be made: see status and errorMessage
  createSnapshot: (reportId: number, parameters?: Record<string, unknown>) =>
    api.post<{ id: number; status?: string; errorMessage?: string | null }>(`/reports/${reportId}/snapshot`, { parameters }).then(r => r.data),
}
