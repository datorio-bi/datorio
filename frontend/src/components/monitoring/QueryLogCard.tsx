import { Fragment, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Copy, RefreshCw } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { performanceApi, type ExecutionStatus, type QueryExecution } from '@/api/performance'
import { datasourceApi } from '@/api/datasources'
import type { DataSource, PageResponse } from '@/types'
import ErrorState from '@/components/common/ErrorState'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import Pagination from '@/components/common/Pagination'
import { apiErrorMessage } from '@/components/common/apiError'
import { formatDateTime, formatNumber } from '@/components/common/dates'
import { copyText } from '@/utils/clipboard'

const PAGE_SIZE = 20
const HOURS = [1, 24, 24 * 7, 24 * 30, 0]
const SECONDS = [0, 1, 5, 30]
const STATUSES: ExecutionStatus[] = ['SUCCESS', 'ERROR', 'TIMEOUT', 'CANCELLED']
const STATUS_COLOR: Record<ExecutionStatus, string> = {
  SUCCESS: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
  ERROR: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  TIMEOUT: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
  CANCELLED: 'bg-surface-200 text-slate-700 dark:bg-dark-surface-100 dark:text-slate-300',
}

/** Queries that the reports and the users ran: which are slow and which fail */
export default function QueryLogCard() {
  const { t } = useTranslation()
  const [datasources, setDatasources] = useState<DataSource[]>([])
  const [request, setRequest] = useState({ page: 0, hours: 24, seconds: 0, status: '' as ExecutionStatus | '', datasourceId: 0, slowestFirst: false, attempt: 0 })
  const [data, setData] = useState<PageResponse<QueryExecution> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState<number | null>(null)
  const filter = (patch: Partial<typeof request>) => setRequest(prev => ({ ...prev, page: 0, ...patch }))
  const reload = () => setRequest(prev => ({ ...prev, attempt: prev.attempt + 1 }))

  // Without the list the log is shown for all the sources
  useEffect(() => { datasourceApi.list().then(setDatasources, () => undefined) }, [])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    setOpen(null)
    performanceApi.queryLog({
      page: request.page, size: PAGE_SIZE, status: request.status || undefined, datasourceId: request.datasourceId || undefined,
      from: request.hours ? new Date(Date.now() - request.hours * 3_600_000).toISOString() : undefined,
      minMs: request.seconds ? request.seconds * 1000 : undefined, slowestFirst: request.slowestFirst || undefined,
    }, controller.signal)
      .then(setData)
      .catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e, t('common.failed_to_load'))) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [request, t])

  const period = (hours: number) => t(hours === 0 ? 'monitoring.log.all_time' : hours < 24 ? 'monitoring.log.last_hour' : hours === 24 ? 'monitoring.log.last_day' : 'monitoring.log.last_days', { count: hours / 24 })
  const cell = 'px-3 py-2 align-top'
  return (
    <section className="card p-5 mb-6">
      <h2 className="font-semibold text-slate-800 dark:text-white">{t('monitoring.log.title')}</h2>
      <p className="mt-1 mb-4 text-sm text-slate-500 dark:text-slate-400">{t('monitoring.log.desc')}</p>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <select className="input w-auto!" aria-label={t('monitoring.log.period')} value={request.hours} onChange={e => filter({ hours: Number(e.target.value) })}>
          {HOURS.map(h => <option key={h} value={h}>{period(h)}</option>)}
        </select>
        <select className="input w-auto! max-w-60" aria-label={t('monitoring.datasource')} value={request.datasourceId} onChange={e => filter({ datasourceId: Number(e.target.value) })}>
          <option value={0}>{t('monitoring.log.all_sources')}</option>
          {datasources.map(ds => <option key={ds.id} value={ds.id}>{ds.name}</option>)}
        </select>
        <select className="input w-auto!" aria-label={t('monitoring.log.status')} value={request.status} onChange={e => filter({ status: e.target.value as ExecutionStatus | '' })}>
          <option value="">{t('monitoring.log.any_status')}</option>
          {STATUSES.map(s => <option key={s} value={s}>{t(`monitoring.log.status_name.${s}`)}</option>)}
        </select>
        <select className="input w-auto!" aria-label={t('monitoring.log.duration')} value={request.seconds} onChange={e => filter({ seconds: Number(e.target.value) })}>
          {SECONDS.map(s => <option key={s} value={s}>{s ? t('monitoring.log.longer_than', { seconds: s }) : t('monitoring.log.any_duration')}</option>)}
        </select>
        <select className="input w-auto!" aria-label={t('monitoring.log.order')} value={String(request.slowestFirst)} onChange={e => filter({ slowestFirst: e.target.value === 'true' })}>
          <option value="false">{t('monitoring.log.newest_first')}</option>
          <option value="true">{t('monitoring.log.slowest_first')}</option>
        </select>
        <button type="button" className="btn-ghost p-2" title={t('common.refresh')} aria-label={t('common.refresh')} onClick={reload}><RefreshCw className={clsx('w-4 h-4', loading && 'animate-spin')} /></button>
      </div>

      {error && <ErrorState message={error} onRetry={reload} />}
      {!data ? !error && <LoadingSpinner /> : !error && (
        <div className={clsx('transition-opacity', loading && 'opacity-60')}>
          <div className="overflow-x-auto rounded-lg border border-surface-200 dark:border-dark-surface-100">
            <table className="w-full min-w-[860px] text-sm text-slate-600 dark:text-slate-300">
              <thead className="text-left text-xs text-slate-500 dark:text-slate-400 bg-surface-50 dark:bg-dark-surface-100">
                <tr>
                  <th className={`${cell} font-medium`}>{t('monitoring.log.started')}</th>
                  <th className={`${cell} font-medium`}>{t('monitoring.log.user')}</th>
                  <th className={`${cell} font-medium`}>{t('monitoring.query')}</th>
                  <th className={`${cell} font-medium text-right`}>{t('monitoring.log.rows')}</th>
                  <th className={`${cell} font-medium text-right`}>{t('monitoring.log.seconds')}</th>
                  <th className={`${cell} font-medium`}>{t('monitoring.log.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100 dark:divide-dark-surface-100">
                {data.content.map(q => {
                  const isOpen = open === q.id
                  return (
                    <Fragment key={q.id}>
                      <tr className="cursor-pointer hover:bg-surface-50 dark:hover:bg-dark-surface-100/50" onClick={() => setOpen(isOpen ? null : q.id)}>
                        <td className={`${cell} whitespace-nowrap`}>{formatDateTime(q.createdAt)}</td>
                        <td className={`${cell} break-all`}>{q.username ?? '-'}</td>
                        <td className={`${cell} w-1/2`}>
                          <button type="button" aria-expanded={isOpen} className="flex items-start gap-1 text-left">
                            <ChevronRight className={clsx('w-4 h-4 mt-0.5 shrink-0 text-slate-400 transition-transform', isOpen && 'rotate-90')} />
                            <span className="min-w-0">
                              <span className="block line-clamp-2 font-mono text-xs leading-5 break-all">{q.sqlSnippet}</span>
                              <span className="block text-xs text-slate-500 dark:text-slate-400">{[q.datasourceName, q.savedQueryName].filter(Boolean).join(' / ')}</span>
                            </span>
                          </button>
                        </td>
                        <td className={`${cell} text-right tabular-nums`}>{q.rowCount == null ? '-' : formatNumber(q.rowCount)}</td>
                        <td className={`${cell} text-right tabular-nums`}>{q.executionMs == null ? '-' : formatNumber(q.executionMs / 1000, q.executionMs < 1000 ? 3 : 1)}</td>
                        <td className={cell}><span className={clsx('inline-block px-2 py-0.5 rounded-full text-xs font-medium', STATUS_COLOR[q.status])}>{t(`monitoring.log.status_name.${q.status}`)}</span></td>
                      </tr>
                      {isOpen && <tr><td colSpan={6} className="px-3 pb-3"><QueryDetails query={q} /></td></tr>}
                    </Fragment>
                  )
                })}
                {data.content.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">{t('monitoring.log.empty')}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{t('monitoring.log.total', { count: data.totalElements })}</span>
            <Pagination page={request.page} pages={data.totalPages} disabled={loading} onChange={page => setRequest(prev => ({ ...prev, page }))} />
          </div>
        </div>
      )}
    </section>
  )
}

function QueryDetails({ query }: { query: QueryExecution }) {
  const { t } = useTranslation()
  const [sql, setSql] = useState(query.sqlSnippet)
  useEffect(() => {
    let current = true
    performanceApi.executedSql(query.id).then(text => { if (current) setSql(text) }, () => undefined)
    return () => { current = false }
  }, [query.id])
  return (
    <div className="space-y-2">
      {query.errorMessage && <p className="text-sm whitespace-pre-wrap break-words text-red-600 dark:text-red-400">{query.errorMessage}</p>}
      <div className="relative">
        <pre className="p-3 pr-12 max-h-80 overflow-auto rounded-lg font-mono text-xs whitespace-pre-wrap break-words bg-surface-50 dark:bg-dark-surface-100 text-slate-700 dark:text-slate-300">{sql}</pre>
        <button type="button" className="absolute top-2 right-2 btn-ghost p-1.5" title={t('common.copy')} aria-label={t('common.copy')} onClick={() => { void copyText(sql).then(ok => (ok ? toast.success(t('common.copied')) : toast.error(t('common.copy_failed')))) }}><Copy className="w-4 h-4" /></button>
      </div>
    </div>
  )
}
