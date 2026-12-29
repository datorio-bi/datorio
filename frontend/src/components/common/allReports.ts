import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { reportApi } from '@/api/reports'
import type { ReportListItem } from '@/types'
import { apiErrorMessage } from './apiError'

const REQUEST_SIZE = 200

/** All reports the user may open: the server gives them by pages and without an order */
export async function loadAllReports(): Promise<ReportListItem[]> {
  const first = await reportApi.list({ page: 0, size: REQUEST_SIZE })
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, i) => reportApi.list({ page: i + 1, size: REQUEST_SIZE })),
  )
  const byId = new Map([first, ...rest].flatMap(p => p.content).map(r => [r.id, r]))
  return [...byId.values()]
}

/** Reports for a picker, by name; archived ones are left out */
export function useReportOptions() {
  const { t } = useTranslation()
  const [reports, setReports] = useState<ReportListItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    setError(null)
    loadAllReports()
      .then(all => setReports(all.sort((a, b) => a.name.localeCompare(b.name))))
      .catch(e => setError(apiErrorMessage(e, t('reports.failed_to_load'))))
  }, [t])
  useEffect(load, [load])
  const options = (reports ?? []).filter(r => r.status !== 'ARCHIVED').map(r => ({ value: r.id, label: r.name, hint: `#${r.id}` }))
  return { options, loading: !reports && !error, error, reload: load }
}
