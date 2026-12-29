import { templateApi, type ReportExportConfig } from '@/api/templates'
import { safeFileName, saveBlob } from '@/utils/exportRows'

/** Saves the report with its parameters, widgets and settings to a file that can be loaded on the Templates page */
export async function saveReportFile(reportId: number) {
  const config = await templateApi.exportReport(reportId)
  saveBlob(new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' }), `${safeFileName(config.name, 'report')}.datorio.json`)
}

/** The content of a saved report, or null for any other file */
export async function readReportFile(file: File): Promise<ReportExportConfig | null> {
  try {
    const config = JSON.parse(await file.text()) as ReportExportConfig
    return config.formatVersion && config.name && Array.isArray(config.widgets) && Array.isArray(config.parameters) ? config : null
  } catch {
    return null
  }
}
