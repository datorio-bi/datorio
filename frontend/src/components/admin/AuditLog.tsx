import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import clsx from 'clsx'
import { auditLogApi, type AuditLogEntry, type PageResponse } from '@/api/admin'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ErrorState from '@/components/common/ErrorState'
import Pagination from '@/components/common/Pagination'
import { apiErrorMessage } from '@/components/common/apiError'
import { formatDateTime } from '@/components/common/dates'
import { ACCESS_LABELS } from '@/components/sharing/accessLevels'
import { OBJECT_TYPES } from '@/components/workspace/objectTypes'

const PAGE_SIZE = 50
const ACTIONS = [
  'USER_CREATE', 'USER_UPDATE', 'USER_DELETE', 'USER_ACTIVATE', 'USER_DEACTIVATE', 'USER_PASSWORD_RESET', 'PASSWORD_CHANGE', 'LANGUAGE_CHANGE',
  'ROLE_CREATE', 'ROLE_UPDATE', 'ROLE_DELETE', 'SHARE_GRANT', 'SHARE_REVOKE', 'JOB_RUN',
]
const TYPES = ['USER', 'ROLE', 'REPORT', 'QUERY', 'DATASOURCE', 'IMPORT_SOURCE', 'DASHBOARD']
const RED = /DELETE|DEACTIVATE|REVOKE/
const GREEN = /CREATE|ACTIVATE|GRANT/

const badgeColor = (action: string) => (RED.test(action)
  ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
  : GREEN.test(action)
    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400'
    : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400')

export default function AuditLog() {
  const { t } = useTranslation()
  const [data, setData] = useState<PageResponse<AuditLogEntry> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [request, setRequest] = useState({ page: 0, action: '', objectType: '', user: null as { id: number; name: string } | null, attempt: 0 })
  const filter = (patch: Partial<typeof request>) => setRequest(prev => ({ ...prev, page: 0, ...patch }))

  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    auditLogApi.list(request.page, PAGE_SIZE, { action: request.action || undefined, objectType: request.objectType || undefined, userId: request.user?.id })
      .then(r => { if (!stale) setData(r) })
      .catch(e => { if (!stale) setError(apiErrorMessage(e, t('common.failed_to_load'))) })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
  }, [request, t])

  const typeName = (type: string) => (OBJECT_TYPES[type] ? t(OBJECT_TYPES[type].label) : t(`admin.audit.type_name.${type}`, { defaultValue: type }))

  const valueText = (key: string, value: unknown): string => {
    if (typeof value === 'boolean') return t(value ? 'common.yes' : 'common.no')
    if (Array.isArray(value)) return value.length ? value.join(', ') : '-'
    if (key === 'accessLevel' && ACCESS_LABELS[String(value)]) return t(ACCESS_LABELS[String(value)])
    return typeof value === 'object' ? JSON.stringify(value) : String(value)
  }
  const detailsText = (details: AuditLogEntry['details'] | null) => Object.entries(details ?? {})
    .filter(([, value]) => value !== null && value !== '')
    .map(([key, value]) => `${t(`admin.audit.detail.${key}`, { defaultValue: key })}: ${valueText(key, value)}`)
    .join('; ')

  const cell = 'px-3 py-2'

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <select className="input w-auto!" aria-label={t('admin.audit.action')} value={request.action} onChange={e => filter({ action: e.target.value })}>
          <option value="">{t('admin.audit.all_actions')}</option>
          {ACTIONS.map(a => <option key={a} value={a}>{t(`admin.audit.action_name.${a}`)}</option>)}
        </select>
        <select className="input w-auto!" aria-label={t('admin.audit.object_type')} value={request.objectType} onChange={e => filter({ objectType: e.target.value })}>
          <option value="">{t('admin.audit.all_types')}</option>
          {TYPES.map(x => <option key={x} value={x}>{typeName(x)}</option>)}
        </select>
        {request.user && (
          <button type="button" className="btn-secondary" title={t('common.reset_filters')} onClick={() => filter({ user: null })}>{t('admin.audit.user')}: {request.user.name} <X className="w-4 h-4" /></button>
        )}
      </div>

      {error && <ErrorState message={error} onRetry={() => setRequest(prev => ({ ...prev, attempt: prev.attempt + 1 }))} />}
      {!data ? !error && <LoadingSpinner /> : !error && (
        <div className={clsx(loading && 'opacity-60 transition-opacity')}>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm text-slate-600 dark:text-slate-300">
              <thead className="text-left text-xs text-slate-500 dark:text-slate-400 bg-surface-50 dark:bg-dark-surface-100">
                <tr>
                  {['timestamp', 'user', 'action', 'object', 'details'].map(c => <th key={c} className={`${cell} font-medium`}>{t(`admin.audit.${c}`)}</th>)}
                  <th className={`${cell} font-medium`}>IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100 dark:divide-dark-surface-100">
                {data.content.map(entry => {
                  const type = entry.objectType && OBJECT_TYPES[entry.objectType]
                  const object = entry.objectType && `${typeName(entry.objectType)}${entry.objectId === null ? '' : ` #${entry.objectId}`}`
                  const details = detailsText(entry.details)
                  return (
                    <tr key={entry.id}>
                      <td className={`${cell} whitespace-nowrap`}>{formatDateTime(entry.createdAt)}</td>
                      <td className={cell}>
                        {entry.userId === null ? entry.username ?? '-' : (
                          <button type="button" className="text-left break-all hover:text-brand-600 dark:hover:text-brand-400 hover:underline" title={t('admin.audit.only_user')}
                            onClick={() => filter({ user: { id: entry.userId!, name: entry.username ?? `#${entry.userId}` } })}>{entry.username ?? `#${entry.userId}`}</button>
                        )}
                      </td>
                      <td className={cell}><span className={clsx('inline-block px-2 py-0.5 rounded-full text-xs font-medium', badgeColor(entry.action))}>{t(`admin.audit.action_name.${entry.action}`, { defaultValue: entry.action })}</span></td>
                      <td className={`${cell} whitespace-nowrap`}>
                        {type && entry.objectId !== null ? <Link className="hover:text-brand-600 dark:hover:text-brand-400 hover:underline" to={type.path(entry.objectId)}>{object}</Link> : object || '-'}
                      </td>
                      <td className={`${cell} max-w-96`}><span className="line-clamp-2 break-words" title={details}>{details || '-'}</span></td>
                      <td className={`${cell} whitespace-nowrap`}>{entry.ipAddress ?? '-'}</td>
                    </tr>
                  )
                })}
                {data.content.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">{t('admin.audit.no_entries')}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{t('admin.audit.total', { count: data.totalElements })}</span>
            <Pagination page={request.page} pages={data.totalPages} disabled={loading} onChange={page => setRequest(prev => ({ ...prev, page }))} />
          </div>
        </div>
      )}
    </div>
  )
}
