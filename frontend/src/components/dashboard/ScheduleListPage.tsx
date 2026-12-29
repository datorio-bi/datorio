import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CalendarClock, FileSpreadsheet, Mail, Pencil, Play, Plus, Search, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import type { TFunction } from 'i18next'
import { scheduleAdminApi } from '@/api/advanced'
import type { Schedule } from '@/types'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import Switch from '@/components/common/Switch'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { formatDateTime, formatRelative } from '@/components/common/dates'
import ScheduleDialog from './ScheduleDialog'
import { fromCron, LAST_DAY, weekDayNames } from './cron'
import { parseParameters, parseRecipients } from './scheduleValues'

/** "Every day at 09:00"; an expression the form cannot show stays as it is */
function whenText(cron: string, t: TFunction, language: string): string {
  const s = fromCron(cron)
  const days = weekDayNames(language)
  switch (s.period) {
    case 'HOURLY': return t('schedules.text.hourly', { minute: s.time.slice(3) })
    case 'DAILY': return t('schedules.text.daily', { time: s.time })
    case 'WEEKDAYS': return t('schedules.text.weekdays', { time: s.time })
    case 'WEEKLY': return t('schedules.text.weekly', { days: s.weekDays.map(d => days[d - 1]).join(', '), time: s.time })
    case 'MONTHLY': return s.monthDay === LAST_DAY ? t('schedules.text.last_day', { time: s.time }) : t('schedules.text.monthly', { day: s.monthDay, time: s.time })
    default: return cron
  }
}

export default function ScheduleListPage() {
  const { t, i18n } = useTranslation()
  // ?report=5 opens the form of a new schedule for the report
  const [params, setParams] = useSearchParams()
  const forReport = Number(params.get('report')) || undefined
  const [schedules, setSchedules] = useState<Schedule[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<{ schedule?: Schedule } | null>(forReport ? {} : null)
  const [running, setRunning] = useState<number | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const list = await scheduleAdminApi.listAll()
      setSchedules(list)
      return list
    } catch (e) {
      setError(apiErrorMessage(e, t('common.failed_to_load')))
      return []
    }
  }, [t])
  useEffect(() => { void load() }, [load])

  const closeDialog = () => {
    setDialog(null)
    if (forReport) setParams({}, { replace: true })
  }

  const toggle = async (s: Schedule) => {
    try {
      const updated = await scheduleAdminApi.update(s.id, { isActive: !s.isActive })
      setSchedules(prev => (prev ?? []).map(x => (x.id === s.id ? updated : x)))
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
    }
  }

  const run = async (s: Schedule) => {
    setRunning(s.id)
    try {
      await scheduleAdminApi.execute(s.id)
      // The request succeeds even if a widget failed or the mail was not sent
      const after = (await load()).find(x => x.id === s.id)
      if (after?.lastStatus === 'ERROR') toast.error(after.lastError || t('schedules.run_failed'))
      else toast.success(t(parseRecipients(s.recipients).length ? 'schedules.run_sent' : 'schedules.run_done'))
    } catch (e) {
      toastApiError(e, t('schedules.run_failed'))
      void load()
    } finally {
      setRunning(null)
    }
  }

  const remove = async (s: Schedule) => {
    if (!await confirmDialog({
      title: t('schedules.delete_confirm'), message: t('schedules.delete_message', { name: s.reportName ?? `#${s.reportId}` }), confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await scheduleAdminApi.delete(s.id)
      setSchedules(prev => (prev ?? []).filter(x => x.id !== s.id))
      toast.success(t('schedules.deleted'))
    } catch (e) {
      toastApiError(e, t('schedules.failed_delete'))
    }
  }

  const needle = search.trim().toLowerCase()
  const shown = (schedules ?? []).filter(s => `${s.reportName ?? ''} ${s.recipients}`.toLowerCase().includes(needle))
  const newButton = <button type="button" onClick={() => setDialog({})} className="btn-primary"><Plus className="w-4 h-4" /> {t('schedules.new')}</button>

  return (
    <div className="max-w-[1100px] mx-auto">
      <PageHeader title={t('schedules.title')} description={t('schedules.page_desc')} actions={newButton} />

      {error ? <ErrorState message={error} onRetry={load} /> : !schedules ? <LoadingSpinner /> : schedules.length === 0 ? (
        <EmptyState icon={<CalendarClock className="w-12 h-12" />} title={t('schedules.no_schedules')} description={t('schedules.empty_desc')} action={newButton} />
      ) : (
        <>
          {schedules.length > 5 && (
            <div className="relative max-w-sm mb-4">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('common.search')} aria-label={t('common.search')} className="input pl-9" />
            </div>
          )}
          {shown.length === 0 && <EmptyState title={t('common.no_results')} />}
          <div className="space-y-3">
            {shown.map(s => {
              const recipients = parseRecipients(s.recipients)
              const fixed = Object.entries(parseParameters(s.parameters))
              return (
                <div key={s.id} className="card p-4 flex flex-wrap items-start gap-x-4 gap-y-3">
                  <div className="flex-1 min-w-64">
                    <Link to={`/reports/${s.reportId}`} className="font-medium text-slate-800 dark:text-white hover:text-brand-600 dark:hover:text-brand-400 break-words">
                      {s.reportName ?? `#${s.reportId}`}
                    </Link>
                    <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{whenText(s.cronExpression, t, i18n.language)}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> {s.outputFormat === 'EXCEL' ? 'Excel' : s.outputFormat}</span>
                      <span className="flex items-center gap-1 min-w-0" title={recipients.join(', ')}>
                        <Mail className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate max-w-80">{recipients.length ? recipients.join(', ') : t('schedules.no_recipients')}</span>
                      </span>
                      {fixed.length > 0 && <span className="truncate max-w-96" title={fixed.map(([k, v]) => `${k} = ${v}`).join('\n')}>{fixed.map(([k, v]) => `${k} = ${v}`).join(', ')}</span>}
                    </div>
                    {s.lastStatus === 'ERROR' && s.lastError && <p className="mt-2 text-sm text-red-600 dark:text-red-400 break-words">{s.lastError}</p>}
                  </div>

                  <dl className="w-64 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <dt>{t('schedules.next')}</dt>
                    <dd className="text-slate-700 dark:text-slate-200" title={t('schedules.time_zone', { zone: s.timeZone })}>
                      {!s.isActive ? t('schedules.paused') : s.nextRunAt ? formatDateTime(s.nextRunAt, s.timeZone) : '-'}
                    </dd>
                    <dt>{t('schedules.last')}</dt>
                    <dd className="text-slate-700 dark:text-slate-200" title={s.lastRunAt && formatDateTime(s.lastRunAt, s.timeZone)}>
                      {s.lastRunAt ? formatRelative(s.lastRunAt) : t('schedules.never')}
                      {s.lastRunAt && s.lastStatus && (
                        <span className={clsx('ml-1.5 font-medium', s.lastStatus === 'SUCCESS' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>
                          {t(s.lastStatus === 'SUCCESS' ? 'schedules.status_ok' : 'schedules.status_error')}
                        </span>
                      )}
                    </dd>
                  </dl>

                  <div className="flex items-center gap-0.5 ms-auto">
                    <Switch checked={s.isActive} onChange={() => toggle(s)} title={t(s.isActive ? 'schedules.pause' : 'schedules.resume')} />
                    <button type="button" onClick={() => run(s)} disabled={running !== null} className="btn-ghost p-2 ml-1" title={t('schedules.run_now')} aria-label={t('schedules.run_now')}>
                      <Play className={clsx('w-4 h-4', running === s.id && 'animate-pulse')} />
                    </button>
                    <button type="button" onClick={() => setDialog({ schedule: s })} className="btn-ghost p-2" title={t('common.edit')} aria-label={t('common.edit')}><Pencil className="w-4 h-4" /></button>
                    <button type="button" onClick={() => remove(s)} className="btn-ghost p-2 text-red-500! dark:text-red-400!" title={t('common.delete')} aria-label={t('common.delete')}><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {dialog && <ScheduleDialog schedule={dialog.schedule} reportId={forReport} onClose={closeDialog} onSaved={load} />}
    </div>
  )
}
