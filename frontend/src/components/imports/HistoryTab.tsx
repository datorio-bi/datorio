import { Fragment, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronRight, ChevronsUpDown, ChevronUp, Clock } from 'lucide-react'
import clsx from 'clsx'
import { importApi, type ImportErrorDetail, type ImportLog, type ImportLogSortKey, type PageResponse } from '@/api/import'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import Pagination from '@/components/common/Pagination'
import { apiErrorMessage } from '@/components/common/apiError'
import { formatDateTime, formatNumber } from '@/components/common/dates'
import ImportStatusBadge from './ImportStatusBadge'
import ImportErrors from './ImportErrors'

const PAGE_SIZES = [25, 50, 100, 200]
const STATUSES: ImportLog['status'][] = ['success', 'error', 'importing', 'validating', 'valid']
const NO_FILTERS = { sourceName: '', filename: '', uploadedBy: '', status: '' }
type FilterKey = keyof typeof NO_FILTERS

export default function HistoryTab({ canManage }: { canManage: boolean }) {
  const { t } = useTranslation()
  const [data, setData] = useState<PageResponse<ImportLog> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [request, setRequest] = useState({ page: 0, size: 50, sort: 'uploadedAt' as ImportLogSortKey, sortDir: 'desc' as 'asc' | 'desc', attempt: 0 })
  const [filters, setFilters] = useState(NO_FILTERS)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [details, setDetails] = useState<Record<number, ImportErrorDetail[] | string>>({})

  useEffect(() => {
    let stale = false
    const timer = setTimeout(() => {
      setLoading(true)
      setError(null)
      importApi.listLogs({
        page: request.page, size: request.size, sort: request.sort, sortDir: request.sortDir,
        sourceName: filters.sourceName || undefined, filename: filters.filename || undefined,
        uploadedBy: filters.uploadedBy || undefined, status: filters.status || undefined,
      })
        .then(r => { if (!stale) setData(r) })
        .catch(e => { if (!stale) setError(apiErrorMessage(e, t('common.failed_to_load'))) })
        .finally(() => { if (!stale) setLoading(false) })
    }, 250)
    return () => { stale = true; clearTimeout(timer) }
  }, [request, filters, t])

  const toggle = (log: ImportLog) => {
    if (log.status !== 'error') return
    setExpanded(expanded === log.id ? null : log.id)
    if (Array.isArray(details[log.id])) return
    importApi.getLogErrors(log.id)
      .then(errors => setDetails(prev => ({ ...prev, [log.id]: errors })))
      .catch(e => setDetails(prev => ({ ...prev, [log.id]: apiErrorMessage(e, t('common.failed_to_load')) })))
  }

  const setFilter = (key: FilterKey, value: string) => {
    setFilters(prev => ({ ...prev, [key]: value }))
    setRequest(prev => ({ ...prev, page: 0 }))
  }
  const sortBy = (key: ImportLogSortKey) => setRequest(prev => (
    { ...prev, page: 0, sort: key, sortDir: prev.sort === key && prev.sortDir === 'asc' ? 'desc' : 'asc' }
  ))
  const retry = () => setRequest(prev => ({ ...prev, attempt: prev.attempt + 1 }))

  const logs = data?.content ?? []
  const total = data?.totalElements ?? 0
  const pages = Math.max(data?.totalPages ?? 1, 1)
  const filtered = Object.values(filters).some(Boolean)

  if (!data) return error ? <ErrorState message={error} onRetry={retry} /> : <LoadingSpinner />
  if (!loading && !error && total === 0 && !filtered) return <EmptyState icon={<Clock className="w-12 h-12" />} title={t('import.no_history')} />

  const columns: Array<{ key: ImportLogSortKey; label: string; width: string; number?: boolean; filter?: FilterKey }> = [
    { key: 'sourceName', label: t('import.history.source'), width: '20%', filter: 'sourceName' },
    { key: 'filename', label: t('import.history.file'), width: '20%', filter: 'filename' },
    ...(canManage ? [{ key: 'uploadedBy' as const, label: t('import.history.user'), width: '12%', filter: 'uploadedBy' as const }] : []),
    { key: 'uploadedAt', label: t('import.history.date'), width: '15%' },
    { key: 'rowsTotal', label: t('import.rows_total_short'), width: '9%', number: true },
    { key: 'rowsImported', label: t('import.rows_imported_short'), width: '10%', number: true },
    { key: 'rowsFailed', label: t('import.rows_failed_short'), width: '10%', number: true },
    { key: 'status', label: t('common.status'), width: '12%', filter: 'status' },
  ]
  const filterClass = 'input py-1! px-2! text-xs! font-normal'

  return (
    <div className={clsx(loading && 'opacity-60 transition-opacity')}>
      {error && <ErrorState message={error} onRetry={retry} />}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm table-fixed">
          <thead className="text-left text-xs text-slate-500 dark:text-slate-400 bg-surface-50 dark:bg-dark-surface-100">
            <tr>
              <th className="w-9" />
              {columns.map(c => {
                const active = request.sort === c.key
                const Icon = !active ? ChevronsUpDown : request.sortDir === 'asc' ? ChevronUp : ChevronDown
                return (
                  <th key={c.key} style={{ width: c.width }} className="px-2 py-2 font-medium align-top" aria-sort={active ? (request.sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    <button type="button" onClick={() => sortBy(c.key)} className={clsx('flex items-center gap-1 w-full hover:text-slate-800 dark:hover:text-white', c.number && 'justify-end')}>
                      <span className="truncate" title={c.label}>{c.label}</span><Icon className={clsx('w-3 h-3 shrink-0', !active && 'opacity-40')} />
                    </button>
                    {c.filter === 'status' ? (
                      <select className={`${filterClass} mt-1.5`} aria-label={c.label} value={filters.status} onChange={e => setFilter('status', e.target.value)}>
                        <option value="">{t('common.all')}</option>
                        {STATUSES.map(s => <option key={s} value={s}>{t(`import.status.${s}`)}</option>)}
                      </select>
                    ) : c.filter && (
                      <input className={`${filterClass} mt-1.5`} aria-label={c.label} placeholder={t('common.search')} value={filters[c.filter]} onChange={e => setFilter(c.filter!, e.target.value)} />
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-100 dark:divide-dark-surface-100 text-slate-600 dark:text-slate-300">
            {logs.map(log => {
              const failed = log.status === 'error'
              const open = expanded === log.id
              const found = details[log.id]
              return (
                <Fragment key={log.id}>
                  <tr className={failed ? 'cursor-pointer hover:bg-surface-50 dark:hover:bg-dark-surface-100' : undefined} onClick={() => toggle(log)}>
                    <td className="pl-2">
                      {failed && (
                        <button type="button" aria-expanded={open} title={t('import.history.show_errors')} aria-label={t('import.history.show_errors')} onClick={e => { e.stopPropagation(); toggle(log) }} className="btn-ghost p-1">
                          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </button>
                      )}
                    </td>
                    <td className="px-2 py-2 truncate font-medium text-slate-800 dark:text-white" title={log.sourceName}>{log.sourceName}</td>
                    <td className="px-2 py-2 truncate" title={log.filename}>{log.filename}</td>
                    {canManage && <td className="px-2 py-2 truncate" title={log.uploadedBy ?? undefined}>{log.uploadedBy ?? '-'}</td>}
                    <td className="px-2 py-2 truncate">{formatDateTime(log.uploadedAt)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatNumber(log.rowsTotal) || '-'}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatNumber(log.rowsImported) || '-'}</td>
                    <td className={clsx('px-2 py-2 text-right tabular-nums', !!log.rowsFailed && 'text-red-600 dark:text-red-400')}>{formatNumber(log.rowsFailed) || '-'}</td>
                    <td className="px-2 py-2"><ImportStatusBadge status={log.status} /></td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={columns.length + 1} className="px-4 py-3 bg-red-50 dark:bg-red-900/10">
                        {log.errorDetail && <p className="mb-2 text-sm text-red-700 dark:text-red-300 break-words">{log.errorDetail}</p>}
                        {found === undefined ? <LoadingSpinner /> : typeof found === 'string'
                          ? <p className="text-sm text-red-600 dark:text-red-400">{found}</p>
                          : <ImportErrors errors={found} fileName={`import-errors-${log.id}`} />}
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
            {logs.length === 0 && !loading && (
              <tr><td colSpan={columns.length + 1} className="py-8 text-center text-slate-500 dark:text-slate-400">{t('import.history.no_results')}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>{t('import.history.total', { count: total })}</span>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2">
            {t('import.history.page_size')}
            <select className={`${filterClass} w-auto!`} value={request.size} onChange={e => setRequest(prev => ({ ...prev, page: 0, size: Number(e.target.value) }))}>
              {PAGE_SIZES.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <Pagination page={request.page} pages={pages} disabled={loading} onChange={page => setRequest(prev => ({ ...prev, page }))} />
        </div>
      </div>
    </div>
  )
}
