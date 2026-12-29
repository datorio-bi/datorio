import { Code2, Database, FileBarChart, LayoutDashboard, Upload, type LucideIcon } from 'lucide-react'

/** Icon, name and page of an object of the workspace, the search or the sharing list */
export const OBJECT_TYPES: Record<string, { icon: LucideIcon; label: string; path: (id: number) => string }> = {
  REPORT: { icon: FileBarChart, label: 'sharing.object.report', path: id => `/reports/${id}` },
  QUERY: { icon: Code2, label: 'sharing.object.query', path: id => `/queries?id=${id}` },
  DATASOURCE: { icon: Database, label: 'sharing.object.datasource', path: id => `/datasources?id=${id}` },
  DASHBOARD: { icon: LayoutDashboard, label: 'sharing.object.dashboard', path: () => '/' },
  IMPORT_SOURCE: { icon: Upload, label: 'sharing.object.import_source', path: () => '/import' },
}

export const objectType = (type: string) => OBJECT_TYPES[type] ?? OBJECT_TYPES.REPORT
