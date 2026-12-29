import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { scheduleAdminApi } from '@/api/advanced'
import { reportApi } from '@/api/reports'
import type { ReportParameter, Schedule } from '@/types'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import Switch from '@/components/common/Switch'
import SearchSelect from '@/components/common/SearchSelect'
import ReportParameterFields from '@/components/common/ReportParameterFields'
import { useReportOptions } from '@/components/common/allReports'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { formatDateTime } from '@/components/common/dates'
import { fromCron, LAST_DAY, PERIODS, toCron, weekDayNames, type Period, type SimpleSchedule } from './cron'
import { FORMATS, parseParameters, parseRecipients } from './scheduleValues'

interface Props {
  /** The schedule to change; a new one without it */
  schedule?: Schedule
  reportId?: number
  onClose: () => void
  onSaved: () => void
}

const NEW: SimpleSchedule = { period: 'DAILY', time: '09:00', weekDays: [1], monthDay: '1', cron: '0 9 * * *' }

export default function ScheduleDialog({ schedule, reportId, onClose, onSaved }: Props) {
  const { t, i18n } = useTranslation()
  const [initial] = useState(() => ({
    reportId: schedule?.reportId ?? reportId ?? null,
    when: schedule ? fromCron(schedule.cronExpression) : NEW,
    format: schedule?.outputFormat ?? 'EXCEL',
    recipients: parseRecipients(schedule?.recipients).join(', '),
    parameters: parseParameters(schedule?.parameters),
    isActive: schedule?.isActive ?? true,
  }))
  const [form, setForm] = useState(initial)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const reports = useReportOptions()
  const [parameters, setParameters] = useState<ReportParameter[]>([])
  const [preview, setPreview] = useState<{ cron: string; timeZone?: string; nextRuns?: string[]; error?: string } | null>(null)

  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }))
  const setWhen = (patch: Partial<SimpleSchedule>) => setForm(prev => ({ ...prev, when: { ...prev.when, ...patch } }))

  useEffect(() => {
    if (!form.reportId) return
    let stale = false
    setParameters([])
    reportApi.get(form.reportId)
      .then(r => { if (!stale) setParameters(r.parameters) })
      .catch(e => { if (!stale) toastApiError(e, t('common.failed_to_load')) })
    return () => { stale = true }
  }, [form.reportId, t])

  const { when } = form
  const noDays = when.period === 'WEEKLY' && when.weekDays.length === 0
  const cron = noDays || !when.time ? '' : toCron(when)

  useEffect(() => {
    if (!cron) return
    let stale = false
    const timer = setTimeout(() => {
      scheduleAdminApi.preview(cron)
        .then(r => { if (!stale) setPreview({ cron, ...r }) })
        .catch(e => { if (!stale) setPreview({ cron, error: apiErrorMessage(e, t('schedules.bad_cron')) }) })
    }, 300)
    return () => { stale = true; clearTimeout(timer) }
  }, [cron, t])

  const addresses = form.recipients.split(/[,;\n]/).map(s => s.trim()).filter(Boolean)
  const badAddress = addresses.find(a => !/^\S+@\S+$/.test(a))
  const missing = parameters.filter(p => p.isRequired && !p.defaultValue && !form.parameters[p.name])
  const errors = {
    report: form.reportId ? undefined : t('common.field_required'),
    when: noDays ? t('schedules.choose_day') : !cron ? t('common.field_required') : preview?.cron === cron ? preview.error : undefined,
    recipients: badAddress ? t('common.bad_email', { value: badAddress }) : undefined,
    parameters: missing.length ? t('schedules.fill_parameters', { names: missing.map(p => p.label || p.name).join(', ') }) : undefined,
  }

  const setPeriod = (period: Period) => setWhen({ period, cron: period === 'CRON' && cron ? cron : when.cron })

  const save = async () => {
    setTried(true)
    if (Object.values(errors).some(Boolean) || saving) return
    const request = {
      cronExpression: cron, outputFormat: form.format,
      parameters: JSON.stringify(form.parameters), recipients: JSON.stringify(addresses),
    }
    setSaving(true)
    try {
      if (schedule) await scheduleAdminApi.update(schedule.id, { ...request, isActive: form.isActive })
      else {
        const created = await scheduleAdminApi.create({ ...request, reportId: form.reportId! })
        if (!form.isActive) await scheduleAdminApi.update(created.id, { isActive: false })
      }
      toast.success(t(schedule ? 'schedules.updated' : 'schedules.created'))
      onSaved()
      onClose()
    } catch (e) {
      toastApiError(e, t('schedules.save_failed'))
      setSaving(false)
    }
  }

  return (
    <Modal
      title={t(schedule ? 'schedules.edit' : 'schedules.new')} size="lg" onClose={onClose} onSubmit={save}
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      footer={
        <>
          <div className="me-auto"><Switch checked={form.isActive} onChange={isActive => set({ isActive })} label={t('schedules.enabled')} /></div>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t(schedule ? 'common.save' : 'common.create')}</button>
        </>
      }
    >
      <div className="space-y-4">
        {schedule ? (
          <Field label={t('schedules.report')} hint={t('schedules.report_fixed')}>
            <input className="input" value={schedule.reportName ?? `#${schedule.reportId}`} disabled />
          </Field>
        ) : (
          <Field label={t('schedules.report')} required error={tried ? errors.report : reports.error ?? undefined}>
            <SearchSelect value={form.reportId} options={reports.options} loading={reports.loading} emptyText={t('reports.no_reports')}
              onChange={id => set({ reportId: id, parameters: {} })} />
          </Field>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label={t('schedules.when')}>
            <select className="input" value={when.period} onChange={e => setPeriod(e.target.value as Period)}>
              {PERIODS.map(p => <option key={p} value={p}>{t(`schedules.period.${p}`)}</option>)}
            </select>
          </Field>
          {when.period === 'CRON' ? (
            <Field label={t('schedules.cron')} hint={t('schedules.cron_hint')}>
              <input className="input font-mono" value={when.cron} spellCheck={false} onChange={e => setWhen({ cron: e.target.value })} />
            </Field>
          ) : when.period === 'HOURLY' ? (
            <Field label={t('schedules.at_minute')}>
              <select className="input" value={when.time.slice(3)} onChange={e => setWhen({ time: `${when.time.slice(0, 2)}:${e.target.value}` })}>
                {Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')).map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
          ) : (
            <div className="flex gap-4">
              {when.period === 'MONTHLY' && (
                <Field className="flex-1" label={t('schedules.month_day')}>
                  <select className="input" value={when.monthDay} onChange={e => setWhen({ monthDay: e.target.value })}>
                    {Array.from({ length: 31 }, (_, i) => String(i + 1)).map(d => <option key={d} value={d}>{d}</option>)}
                    <option value={LAST_DAY}>{t('schedules.last_day')}</option>
                  </select>
                </Field>
              )}
              <Field className="flex-1" label={t('schedules.at_time')}>
                <input type="time" className="input dark:[color-scheme:dark]" value={when.time} onChange={e => setWhen({ time: e.target.value })} />
              </Field>
            </div>
          )}
          {when.period === 'WEEKLY' && (
            <div className="sm:col-span-2 flex flex-wrap gap-1.5" role="group" aria-label={t('schedules.week_days')}>
              {weekDayNames(i18n.language).map((name, i) => {
                const on = when.weekDays.includes(i + 1)
                return (
                  <button key={name} type="button" aria-pressed={on}
                    onClick={() => setWhen({ weekDays: on ? when.weekDays.filter(d => d !== i + 1) : [...when.weekDays, i + 1].sort() })}
                    className={clsx('px-3 py-1.5 text-sm rounded-lg border transition-colors', on
                      ? 'bg-brand-600 border-brand-600 text-white'
                      : 'border-surface-300 dark:border-dark-surface-200 text-slate-600 dark:text-slate-300 hover:bg-surface-100 dark:hover:bg-dark-surface-100')}
                  >{name}</button>
                )
              })}
            </div>
          )}
          <div className="sm:col-span-2 text-sm">
            {errors.when ? <p className="text-red-600 dark:text-red-400">{errors.when}</p>
              : (
                <p className="text-slate-500 dark:text-slate-400">
                  {t('schedules.next_runs')}{' '}
                  {preview?.nextRuns ? (
                    <span className="text-slate-700 dark:text-slate-200">{preview.nextRuns.map(r => formatDateTime(r, preview.timeZone)).join('; ')}</span>
                  ) : '...'}
                  {preview?.timeZone && <span> ({t('schedules.time_zone', { zone: preview.timeZone })})</span>}
                </p>
              )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_2fr] gap-4">
          <Field label={t('schedules.file')}>
            <select className="input" value={form.format} onChange={e => set({ format: e.target.value })}>
              {FORMATS.map(f => <option key={f} value={f}>{t(`schedules.format_name.${f}`)}</option>)}
              {!FORMATS.includes(form.format) && <option value={form.format}>{form.format}</option>}
            </select>
          </Field>
          <Field label={t('common.recipients')} hint={t(addresses.length ? 'common.recipients_hint' : 'schedules.no_recipients_hint')} error={tried ? errors.recipients : undefined}>
            <input className="input" value={form.recipients} placeholder="name@example.com" onChange={e => set({ recipients: e.target.value })} />
          </Field>
        </div>

        {form.reportId && parameters.length > 0 && (
          <fieldset className="pt-3 border-t border-surface-200 dark:border-dark-surface-100">
            <legend className="float-left mb-3 text-sm font-medium text-slate-700 dark:text-slate-200">{t('schedules.parameters')}</legend>
            <div className="clear-both">
              <ReportParameterFields reportId={form.reportId} parameters={parameters} values={form.parameters} onChange={v => set({ parameters: v })} />
              {tried && errors.parameters && <p data-field-error className="mt-2 text-sm text-red-600 dark:text-red-400">{errors.parameters}</p>}
            </div>
          </fieldset>
        )}
      </div>
    </Modal>
  )
}
