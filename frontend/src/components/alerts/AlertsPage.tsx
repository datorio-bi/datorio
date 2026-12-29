import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Bell, BellOff, History, Mail, Pencil, Play, Plus, Search, Trash2, Webhook } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { alertApi } from '@/api/advanced'
import type { AlertCheckResult, DataAlert } from '@/types'
import { usePermissions } from '@/components/auth/usePermissions'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import Switch from '@/components/common/Switch'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { formatDateTime, formatNumber, formatRelative } from '@/components/common/dates'
import AlertDialog from './AlertDialog'
import AlertHistoryDialog from './AlertHistoryDialog'
import { conditionText, intervalText } from './conditions'

type State = 'paused' | 'triggered' | 'ok' | 'new'

const STATE_BADGE: Record<State, string> = {
  paused: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
  triggered: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  ok: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  new: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
}

const stateOf = (a: DataAlert): State => (!a.isActive ? 'paused' : a.consecutiveTriggers > 0 ? 'triggered' : a.lastCheckedAt ? 'ok' : 'new')

export default function AlertsPage() {
  const { t } = useTranslation()
  const canEdit = usePermissions()('REPORT_EDIT')
  // ?report=5 opens the form of a new alert for the report
  const [params, setParams] = useSearchParams()
  const forReport = Number(params.get('report')) || undefined
  const [alerts, setAlerts] = useState<DataAlert[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<{ alert?: DataAlert } | null>(canEdit && forReport ? {} : null)
  const [history, setHistory] = useState<DataAlert | null>(null)
  const [checking, setChecking] = useState<number | null>(null)
  const [results, setResults] = useState<Record<number, AlertCheckResult>>({})

  const load = useCallback(async () => {
    setError(null)
    try {
      setAlerts(await alertApi.listAll())
    } catch (e) {
      setError(apiErrorMessage(e, t('common.failed_to_load')))
    }
  }, [t])
  useEffect(() => { void load() }, [load])

  const closeDialog = () => {
    setDialog(null)
    if (forReport) setParams({}, { replace: true })
  }

  const replace = (alert: DataAlert) => setAlerts(prev => (prev ?? []).map(a => (a.id === alert.id ? alert : a)))

  const check = async (alert: DataAlert) => {
    setChecking(alert.id)
    try {
      const result = await alertApi.check(alert.id)
      setResults(prev => ({ ...prev, [alert.id]: result }))
      replace(await alertApi.getById(alert.id))
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
    } finally {
      setChecking(null)
    }
  }

  const toggle = async (alert: DataAlert) => {
    try {
      replace(await alertApi.update(alert.id, { isActive: !alert.isActive }))
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
    }
  }

  const remove = async (alert: DataAlert) => {
    if (!await confirmDialog({
      title: t('alerts.delete_title', { name: alert.name }), message: t('alerts.delete_message'), confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await alertApi.delete(alert.id)
      setAlerts(prev => (prev ?? []).filter(a => a.id !== alert.id))
      toast.success(t('common.deleted'))
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }

  const checkText = (r: AlertCheckResult): { text: string; tone: string } => {
    const value = r.currentValue === null ? '' : ` (${t('alerts.value', { value: formatNumber(r.currentValue, 6) })})`
    if (r.message.startsWith('Error: ')) return { text: t('alerts.result.error', { error: r.message.slice(7) }), tone: 'text-amber-600 dark:text-amber-400' }
    if (r.triggered) return { text: t('alerts.result.triggered') + value, tone: 'text-red-600 dark:text-red-400' }
    if (r.message === 'OK') return { text: t('alerts.result.ok') + value, tone: 'text-emerald-600 dark:text-emerald-400' }
    return { text: t('alerts.result.no_value') + value, tone: 'text-slate-500 dark:text-slate-400' }
  }

  const needle = search.trim().toLowerCase()
  const shown = (alerts ?? []).filter(a => `${a.name} ${a.reportName ?? ''} ${a.widgetTitle ?? ''}`.toLowerCase().includes(needle))
  const newButton = canEdit && (
    <button type="button" onClick={() => setDialog({})} className="btn-primary"><Plus className="w-4 h-4" /> {t('alerts.new_alert')}</button>
  )

  return (
    <div className="max-w-[1100px] mx-auto">
      <PageHeader title={t('alerts.title')} description={t('alerts.page_desc')} actions={newButton} />

      {error ? <ErrorState message={error} onRetry={load} /> : !alerts ? <LoadingSpinner /> : alerts.length === 0 ? (
        <EmptyState icon={<Bell className="w-12 h-12" />} title={t('alerts.no_alerts')} description={canEdit ? t('alerts.description') : undefined} action={newButton} />
      ) : (
        <>
          {alerts.length > 5 && (
            <div className="relative max-w-sm mb-4">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('common.search')} aria-label={t('common.search')} className="input pl-9" />
            </div>
          )}
          {shown.length === 0 && <EmptyState title={t('common.no_results')} />}
          <div className="space-y-3">
            {shown.map(alert => {
              const state = stateOf(alert)
              const result = results[alert.id]
              const Notification = alert.notificationType === 'EMAIL' ? Mail : alert.notificationType === 'WEBHOOK' ? Webhook : null
              return (
                <div key={alert.id} className={clsx('card p-4 flex flex-wrap items-start gap-x-4 gap-y-3', state === 'triggered' && 'border-red-300! dark:border-red-800!')}>
                  <div className="flex-1 min-w-64">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-800 dark:text-white break-words">{alert.name}</span>
                      <span className={clsx('text-xs px-2 py-0.5 rounded-full font-medium', STATE_BADGE[state])}>{t(`alerts.state.${state}`)}</span>
                    </div>
                    {alert.description && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{alert.description}</p>}
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{conditionText(alert, t)}</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      <Link to={`/reports/${alert.reportId}`} className="text-brand-600 dark:text-brand-400 hover:underline">{alert.reportName ?? `#${alert.reportId}`}</Link>
                      {alert.widgetTitle && `, ${alert.widgetTitle}`}
                    </p>
                    {result && <p className={clsx('mt-2 text-sm break-words', checkText(result).tone)}>{checkText(result).text}</p>}
                  </div>

                  <dl className="w-56 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <dt>{t('alerts.last_check')}</dt>
                    <dd title={formatDateTime(alert.lastCheckedAt)} className="text-slate-700 dark:text-slate-200">{alert.lastCheckedAt ? formatRelative(alert.lastCheckedAt) : t('alerts.never')}</dd>
                    {alert.lastValue !== null && <><dt>{t('alerts.last_value')}</dt><dd className="text-slate-700 dark:text-slate-200">{formatNumber(alert.lastValue, 6)}</dd></>}
                    {alert.lastTriggeredAt && (
                      <><dt>{t('alerts.last_triggered')}</dt><dd title={formatDateTime(alert.lastTriggeredAt)} className="text-slate-700 dark:text-slate-200">{formatRelative(alert.lastTriggeredAt)}</dd></>
                    )}
                    <dt>{t('alerts.interval')}</dt>
                    <dd className="text-slate-700 dark:text-slate-200">{intervalText(alert.checkIntervalMin, t)}</dd>
                    <dt>{t('alerts.notify')}</dt>
                    <dd className="flex items-center gap-1 min-w-0 text-slate-700 dark:text-slate-200" title={(alert.notificationType === 'EMAIL' ? alert.recipients : alert.notificationType === 'WEBHOOK' ? alert.webhookUrl : null) ?? undefined}>
                      {Notification && <Notification className="w-3.5 h-3.5 shrink-0" />} <span className="truncate">{t(`alerts.notification.${alert.notificationType}`)}</span>
                    </dd>
                  </dl>

                  <div className="flex items-center gap-0.5 ms-auto">
                    {canEdit && (
                      <Switch checked={alert.isActive} onChange={() => toggle(alert)} title={t(alert.isActive ? 'alerts.pause' : 'alerts.resume')} />
                    )}
                    {!canEdit && !alert.isActive && <BellOff className="w-4 h-4 text-slate-400" />}
                    {canEdit && (
                      <button type="button" onClick={() => check(alert)} disabled={checking !== null} className="btn-ghost p-2 ml-1" title={t('alerts.check_now')} aria-label={t('alerts.check_now')}>
                        <Play className={clsx('w-4 h-4', checking === alert.id && 'animate-pulse')} />
                      </button>
                    )}
                    <button type="button" onClick={() => setHistory(alert)} className="btn-ghost p-2" title={t('alerts.history')} aria-label={t('alerts.history')}><History className="w-4 h-4" /></button>
                    {canEdit && (
                      <>
                        <button type="button" onClick={() => setDialog({ alert })} className="btn-ghost p-2" title={t('common.edit')} aria-label={t('common.edit')}><Pencil className="w-4 h-4" /></button>
                        <button type="button" onClick={() => remove(alert)} className="btn-ghost p-2 text-red-500! dark:text-red-400!" title={t('common.delete')} aria-label={t('common.delete')}><Trash2 className="w-4 h-4" /></button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {dialog && <AlertDialog alert={dialog.alert} reportId={forReport} onClose={closeDialog} onSaved={load} />}
      {history && <AlertHistoryDialog alert={history} onClose={() => setHistory(null)} />}
    </div>
  )
}
