import api from '@/api/client'

// ═══════════════════════════════════════════
//  Types
// ═══════════════════════════════════════════

export interface TemplateItem {
  id: number; name: string; description: string | null
  category: string | null; preview: string | null
  thumbnailUrl: string | null; widgetCount: number; createdAt: string
}

export interface ReportExportConfig {
  formatVersion: number; name: string; description: string | null
  reportType: string; layout: string; settings: string; category: string | null
  parameters: ParameterExportConfig[]; widgets: WidgetExportConfig[]
  parameterControls?: ParameterControlExportConfig[]
}

export interface ParameterExportConfig {
  name: string; label: string | null; paramType: string
  defaultValue: string | null; isRequired: boolean; sortOrder: number; config: string
}

export interface ParameterControlExportConfig {
  parameterName: string; controlType: string
  datasourceId: number | null; optionsQuery: string | null
  sliderMin: number | null; sliderMax: number | null; sliderStep: number | null
  config: string; sortOrder: number
}

export interface WidgetExportConfig {
  widgetType: string; title: string | null; rawSql: string | null
  chartConfig: string; position: string; style: string
  paramMapping: string; sortOrder: number; isVisible: boolean
}

export interface ImportResult {
  reportId: number; name: string; widgetCount: number; parameterCount: number
}

// ═══════════════════════════════════════════
//  API
// ═══════════════════════════════════════════

export const templateApi = {
  list: (page = 0, size = 100) =>
    api.get<TemplateItem[]>('/templates', { params: { page, size } }).then(r => r.data),

  markAsTemplate: (reportId: number, category?: string, preview?: string) =>
    api.post<TemplateItem>(`/templates/${reportId}/mark`, null, { params: { category, preview } }).then(r => r.data),

  unmarkAsTemplate: (reportId: number) =>
    api.post(`/templates/${reportId}/unmark`),

  // Fields left out stay as they are, an empty string clears a field
  updateMeta: (id: number, data: { category?: string; preview?: string; thumbnailUrl?: string }) =>
    api.put(`/templates/${id}/meta`, data),

  exportReport: (reportId: number) =>
    api.get<ReportExportConfig>(`/templates/export/${reportId}`).then(r => r.data),

  // targetReportId: replace the content of that report, which keeps its id, link, name and access
  importReport: (data: { config: ReportExportConfig; name?: string; datasourceId?: number; asTemplate?: boolean; folderId?: number; targetReportId?: number }) =>
    api.post<ImportResult>('/templates/import', data).then(r => r.data),

  createFromTemplate: (templateId: number, name: string) =>
    api.post<{ id: number }>(`/reports/from-template/${templateId}`, null, { params: { name } }).then(r => r.data),
}
