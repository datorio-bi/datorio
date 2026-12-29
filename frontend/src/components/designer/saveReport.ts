import { reportApi } from '@/api/reports'
import { controlsApi } from '@/api/controls'
import { interactiveApi } from '@/api/interactive'
import { vizApi } from '@/api/visualization'
import type { SavedIds } from '@/store/useDesignerStore'
import type { ChartLayerItem, Report, ReportParameter } from '@/types'
import { parseJson } from '@/utils/safeJson'
import {
  containerFromServer, filterPanelFromLayout, hasOwnSql, parameterFromServer, widgetFromServer,
  type DesignerContainer, type DesignerDoc, type DesignerParameter, type DesignerWidget,
} from './model'

export const newSavedIds = (): SavedIds => ({ widgets: new Map(), containers: new Map(), layers: new Map() })

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export async function loadReport(idOrSlug: string): Promise<{ report: Report; doc: DesignerDoc; layout: Record<string, unknown> }> {
  const report = await reportApi.get(idOrSlug)
  // Without any of these a save would delete what was not shown, so a failure stops the opening
  const [containers, controls, meta] = await Promise.all([
    vizApi.getContainers(report.id),
    controlsApi.getParameterControls(report.id),
    report.widgets.length > 0 ? interactiveApi.getMeta(report.id, []) : null,
  ])
  const layout = parseJson<Record<string, unknown>>(report.layout, {})
  const widgets = (report.widgets as unknown as Array<Record<string, unknown>>).map(widgetFromServer)
  const layers = meta?.chartLayers ?? {}
  return {
    report,
    layout,
    doc: {
      widgets,
      widgetLayers: Object.fromEntries(widgets.flatMap(w => w.serverId && layers[w.serverId]?.length ? [[w.id, layers[w.serverId]]] : [])),
      containers: containers.map(c => containerFromServer(c, widgets)),
      parameters: report.parameters.map(p => parameterFromServer(p as ReportParameter, controls)),
      filterPanel: filterPanelFromLayout(layout),
    },
  }
}

// ── What is sent ──

function widgetPayload(widget: DesignerWidget, sortOrder: number) {
  const own = hasOwnSql(widget)
  return {
    widgetType: widget.widgetType,
    title: widget.title,
    body: widget.widgetType === 'TEXT' ? widget.body : null,
    // 0 and an empty text clear the field on the server; null would leave the old value
    queryId: own ? 0 : widget.queryId ?? 0,
    datasourceId: widget.datasourceId ?? 0,
    rawSql: own || !widget.queryId ? widget.rawSql : '',
    chartConfig: JSON.stringify(widget.chartConfig),
    position: JSON.stringify(widget.position),
    style: JSON.stringify(widget.style),
    paramMapping: JSON.stringify(widget.paramMapping),
    sortOrder,
    isVisible: widget.isVisible,
  }
}
type WidgetPayload = ReturnType<typeof widgetPayload>

const forNewWidget = (p: WidgetPayload) => ({ ...p, queryId: p.queryId || null, datasourceId: p.datasourceId || null, rawSql: p.rawSql || null })

const parameterPayload = (p: DesignerParameter, sortOrder: number) => ({
  name: p.name.trim(), label: p.label, paramType: p.paramType, defaultValue: p.defaultValue, isRequired: p.isRequired, sortOrder, config: p.config,
})

const controlPayload = (p: DesignerParameter, sortOrder: number) => p.control && ({
  parameterName: p.name.trim(),
  controlType: p.control.controlType,
  datasourceId: p.control.datasourceId,
  optionsQuery: p.control.optionsQuery.trim() ? p.control.optionsQuery : null,
  sliderMin: p.control.sliderMin,
  sliderMax: p.control.sliderMax,
  sliderStep: p.control.sliderStep,
  config: p.control.config,
  sortOrder,
})

const containerPayload = (c: DesignerContainer, sortOrder: number) => ({
  containerType: c.containerType, name: c.name, tabNames: c.tabNames, activeTab: c.activeTab,
  autoDistribute: c.autoDistribute, config: c.config, sortOrder, tabGroups: c.tabGroups,
})

// ── Saving ──

export interface SaveInput {
  reportId: number | null
  name: string
  description: string
  layout: Record<string, unknown>
  doc: DesignerDoc
  saved: DesignerDoc
}

/**
 * Writes the report. `ids` collects the server ids as they are given, so after a failure in the middle
 * the next save goes on from there and creates nothing twice.
 */
export async function saveReport({ reportId, name, description, layout: rest, doc, saved }: SaveInput, ids: SavedIds): Promise<Report | null> {
  const payloads = doc.widgets.map(widgetPayload)
  const parameters = doc.parameters.map(parameterPayload)
  const layout = JSON.stringify({ ...rest, filterPanel: doc.filterPanel })

  let created: Report | null = null
  if (!reportId) {
    created = await reportApi.create({ name, description, layout, widgets: payloads.map(forNewWidget), parameters })
    reportId = created.id
    const inOrder = [...(created.widgets as Array<{ id?: number; sortOrder?: number }>)].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    doc.widgets.forEach((w, i) => { if (inOrder[i]?.id) ids.widgets.set(w.id, inOrder[i].id) })
    for (const w of doc.widgets) await saveLayers(ids.widgets.get(w.id), doc.widgetLayers[w.id], [], ids, true)
  } else {
    await reportApi.update(reportId, { name, description, layout })
    if (!same(parameters, saved.parameters.map(parameterPayload))) await reportApi.setParameters(reportId, parameters)
    await saveWidgets(reportId, doc, saved, payloads, ids)
  }
  await saveContainers(reportId, doc, saved, ids)
  await saveControls(reportId, doc.parameters, created ? [] : saved.parameters)
  return created
}

async function saveWidgets(reportId: number, doc: DesignerDoc, saved: DesignerDoc, payloads: WidgetPayload[], ids: SavedIds) {
  const existing = new Set((await reportApi.getWidgets(reportId) as Array<{ id: number }>).map(w => w.id))
  const before = new Map(saved.widgets.map((w, i) => [w.id, widgetPayload(w, i)]))

  for (const [i, w] of doc.widgets.entries()) {
    const payload = payloads[i]
    if (w.serverId && existing.has(w.serverId)) {
      if (!same(payload, before.get(w.id))) await reportApi.updateWidget(w.serverId, payload)
      await saveLayers(w.serverId, doc.widgetLayers[w.id], saved.widgetLayers[w.id], ids)
      continue
    }
    if (w.copyOf && existing.has(w.copyOf)) {
      const copy = await reportApi.duplicateWidget(w.copyOf)
      const id = Number(copy.widgetId ?? copy.id)
      ids.widgets.set(w.id, id)
      await reportApi.updateWidget(id, payload)
      // The server copied the saved layers of the source; the designer has its own, maybe changed ones
      for (const layer of await interactiveApi.getLayersForWidget(id)) await interactiveApi.deleteLayer(layer.id)
    } else {
      const added = await reportApi.addWidget(reportId, forNewWidget(payload)) as { id: number }
      ids.widgets.set(w.id, added.id)
    }
    await saveLayers(ids.widgets.get(w.id), doc.widgetLayers[w.id], [], ids, true)
  }

  // Only widgets removed here: one added meanwhile by somebody else stays
  const kept = new Set(doc.widgets.map(w => ids.widgets.get(w.id) ?? w.serverId))
  for (const w of saved.widgets) {
    if (w.serverId && existing.has(w.serverId) && !kept.has(w.serverId)) await reportApi.deleteWidget(w.serverId)
  }
}

async function saveLayers(widgetId: number | undefined, layers: ChartLayerItem[] = [], saved: ChartLayerItem[] = [], ids: SavedIds, newWidget = false) {
  if (!widgetId || layers === saved) return
  const before = new Map(saved.map(l => [l.id, l]))
  for (const [i, layer] of layers.entries()) {
    const { id, createdAt: _createdAt, ...fields } = { ...layer, widgetId, sortOrder: i }
    const old = before.get(id)
    if (id < 0 || newWidget) ids.layers.set(id, (await interactiveApi.createLayer(fields)).id)
    else if (!old || !same(layer, old) || old.sortOrder !== i) await interactiveApi.updateLayer(id, fields)
  }
  const kept = new Set(layers.map(l => l.id))
  for (const l of saved) if (!kept.has(l.id)) await interactiveApi.deleteLayer(l.id)
}

async function saveContainers(reportId: number, doc: DesignerDoc, saved: DesignerDoc, ids: SavedIds) {
  if (doc.containers.length === 0 && saved.containers.length === 0) return
  const existing = new Set((await vizApi.getContainers(reportId)).map(c => c.id))
  const serverIds = new Map(doc.widgets.map(w => [w.id, ids.widgets.get(w.id) ?? w.serverId]))
  const before = new Map(saved.containers.map((c, i) => [c.clientId, containerPayload(c, i)]))
  for (const [i, c] of doc.containers.entries()) {
    const payload = containerPayload(c, i)
    const { tabGroups, ...fields } = payload
    const request = { reportId, ...fields, childWidgetIds: tabGroups.map(group => group.flatMap(id => serverIds.get(id) ?? [])) }
    if (c.serverId && existing.has(c.serverId)) {
      const recreated = tabGroups.flat().some(id => ids.widgets.has(id))
      if (recreated || !same(payload, before.get(c.clientId))) await vizApi.updateContainer(c.serverId, request)
    } else {
      ids.containers.set(c.clientId, (await vizApi.createContainer(request)).id)
    }
  }
  const kept = new Set(doc.containers.map(c => c.serverId))
  for (const c of saved.containers) {
    if (c.serverId && existing.has(c.serverId) && !kept.has(c.serverId)) await vizApi.deleteContainer(c.serverId)
  }
}

async function saveControls(reportId: number, parameters: DesignerParameter[], saved: DesignerParameter[]) {
  const before = new Map(saved.map((p, i) => [p.key, controlPayload(p, i)]))
  const names = new Set<string>()
  for (const [i, p] of parameters.entries()) {
    const control = controlPayload(p, i)
    if (!control) continue
    names.add(control.parameterName)
    if (!same(control, before.get(p.key))) await controlsApi.saveParameterControl({ reportId, ...control })
  }
  // A renamed or removed filter leaves the control of its old name
  for (const p of saved) {
    if (p.control && !names.has(p.name.trim())) await controlsApi.deleteParameterControl(reportId, p.name.trim())
  }
}
