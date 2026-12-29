import api from './client'
import type { EmailDeliveryResponse, EmbedToken } from '@/types'

export interface ReportSnapshot {
  reportName: string
  widgets: Array<{
    widgetId: number
    title?: string
    columns: string[]
    rows: Array<Record<string, unknown>>
  }>
}

/** The name of the file from Content-Disposition: filename*=UTF-8''... or filename="..." */
function fileNameOf(disposition: unknown): string | undefined {
  const header = String(disposition ?? '')
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)?.[1]
  if (encoded) {
    try { return decodeURIComponent(encoded.trim()) } catch { /* the plain name below */ }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header)?.[1]?.trim()
  return plain && !plain.startsWith('=?') ? plain : undefined
}

/** A failed file request carries the error of the server as a blob: read the message out of it */
async function withServerMessage(err: unknown): Promise<never> {
  const response = (err as { response?: { data?: unknown } })?.response
  if (response?.data instanceof Blob) {
    try { response.data = JSON.parse(await response.data.text()) } catch { /* not a JSON answer */ }
  }
  throw err
}

export const exportApi = {
  // Direct download. If `snapshot` is provided, the backend
  // formats that exact data instead of re-rendering the report.
  download: (
    reportId: number,
    format: string,
    parameters?: Record<string, unknown>,
    snapshot?: ReportSnapshot,
  ): Promise<{ blob: Blob; filename?: string }> =>
    api.post<Blob>(
      `/export/reports/${reportId}`,
      { format, parameters, snapshot },
      { responseType: 'blob' },
    ).then(r => ({ blob: r.data, filename: fileNameOf(r.headers['content-disposition']) }), withServerMessage),

  // Email report
  emailReport: (reportId: number, data: {
    recipients: string[]; format?: string; subject?: string; body?: string;
    parameters?: Record<string, unknown>
  }) =>
    api.post<EmailDeliveryResponse>(`/export/reports/${reportId}/email`, {
      reportId, ...data
    }).then(r => r.data),
}

export const embedApi = {
  create: (data: { reportId: number; label?: string; parameters?: Record<string, unknown>; expiresInDays?: number; allowedDomains?: string }) =>
    api.post<EmbedToken>('/embed-tokens', data).then(r => r.data),

  listForReport: (reportId: number) =>
    api.get<EmbedToken[]>(`/embed-tokens/report/${reportId}`).then(r => r.data),

  revoke: (id: number) =>
    api.delete(`/embed-tokens/${id}`),
}
