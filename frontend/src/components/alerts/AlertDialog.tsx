import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { alertApi } from '@/api/advanced'
import { reportApi } from '@/api/reports'
import type { AlertCreateRequest, DataAlert, Widget, WidgetData } from '@/types'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import SearchSelect from '@/components/common/SearchSelect'
import { useReportOptions } from '@/components/common/allReports'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { formatNumber } from '@/components/common/dates'
import { CONDITION_TYPES, DEFAULT_DEVIATIONS, OPERATORS } from './conditions'

interface Props {
  /** The alert to change; a new one without it */
  alert?: DataAlert
  reportId?: number
  onClose: () => void
  onSaved: () => void
}

const DATA_WIDGETS = ['CHART', 'TABLE', 'KPI', 'TEXT']
const MAX_INTERVAL = 43200
const UNITS = [{ minutes: 1, label: 'alerts.unit.minutes' }, { minutes: 60, label: 'alerts.unit.hours' }, { minutes: 1440, label: 'alerts.unit.days' }]

const toNumber = (text: string): number | undefined => {
  const value = Number(text.replace(',', '.').replace(/\s/g, ''))
  return text.trim() === '' || Number.isNaN(value) ? undefined : value
}

const isNumeric = (value: unknown) => typeof value === 'number' || (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value)))

function initialForm(alert: DataAlert | undefined, reportId: number | undefined) {
  const interval = alert?.checkIntervalMin ?? 60
  const unit = [...UNITS].reverse().find(u => interval % u.minutes === 0)!.minutes
  return {
    name: alert?.name ?? '',
    description: alert?.description ?? '',
    reportId: alert?.reportId ?? reportId ?? null,
    widgetId: alert?.widgetId ?? null,
    conditionType: alert?.conditionType ?? ('THRESHOLD' as DataAlert['conditionType']),
    fieldName: alert?.fieldName ?? '',
    operator: alert?.operator ?? ('GT' as DataAlert['operator']),
    low: alert?.thresholdValue?.toString() ?? '',
    high: alert?.thresholdHigh?.toString() ?? '',
    notificationType: alert?.notificationType ?? ('IN_APP' as DataAlert['notificationType']),
    recipients: alert?.recipients ?? '',
    webhookUrl: alert?.webhookUrl ?? '',
    every: String(interval / unit),
    unit,
  }
}

export default function AlertDialog({ alert, reportId, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const [initial] = useState(() => initialForm(alert, reportId))
  const [form, setForm] = useState(initial)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const reports = useReportOptions()

  const [widgets, setWidgets] = useState<Widget[] | null>(null)
  const [data, setData] = useState<WidgetData | null>(null)
  const [dataState, setDataState] = useState<{ loading: boolean; error?: string }>({ loading: false })

  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }))

  useEffect(() => {
    if (!form.reportId) return
    let stale = false
    setWidgets(null)
    reportApi.get(form.reportId)
      .then(r => { if (!stale) setWidgets(r.widgets.filter(w => DATA_WIDGETS.includes(w.widgetType) && (w.queryId || w.rawSql))) })
      .catch(e => { if (!stale) { setWidgets([]); toastApiError(e, t('common.failed_to_load')) } })
    return () => { stale = true }
  }, [form.reportId, t])

  // The data of the widget gives the list of its columns and the current values
  useEffect(() => {
    if (!form.reportId) return
    let stale = false
    setData(null)
    setDataState({ loading: true })
    reportApi.render(form.reportId, undefined, form.widgetId ? [form.widgetId] : undefined)
      .then(r => {
        if (stale) return
        const widget = form.widgetId ? r.widgets[0] : r.widgets.find(w => w.data)
        setData(widget?.data ?? null)
        setDataState({ loading: false, error: widget?.data ? undefined : widget?.error ?? t('alerts.no_data_widget') })
      })
      .catch(e => { if (!stale) setDataState({ loading: false, error: apiErrorMessage(e, t('common.failed_to_load')) }) })
    return () => { stale = true }
  }, [form.reportId, form.widgetId, t])

  const byRows = form.conditionType === 'ROW_COUNT'
  const anomaly = form.conditionType === 'ANOMALY'
  const between = form.operator === 'BETWEEN' && !anomaly

  const columns = useMemo(() => {
    const row = data?.rows[anomaly ? data.rows.length - 1 : 0]
    const list = (data?.columns ?? []).map(c => ({ name: c, value: row?.[c], numeric: !row || isNumeric(row[c]) }))
    // Columns with text cannot be compared with a number, so they come last
    list.sort((a, b) => Number(b.numeric) - Number(a.numeric))
    const options = list.map(c => ({
      value: c.name, label: c.name,
      hint: c.value === null || c.value === undefined ? undefined
        : c.numeric ? t('alerts.now', { value: formatNumber(Number(c.value), 6) }) : t('alerts.not_number', { value: String(c.value).slice(0, 60) }),
    }))
    if (form.fieldName && !options.some(o => o.value === form.fieldName)) {
      options.unshift({ value: form.fieldName, label: form.fieldName, hint: data ? t('alerts.column_missing') : undefined })
    }
    return options
  }, [data, anomaly, form.fieldName, t])

  const low = toNumber(form.low)
  const high = toNumber(form.high)
  const interval = Math.round((toNumber(form.every) ?? 0) * form.unit)
  const addresses = form.recipients.split(/[,;\n]/).map(s => s.trim()).filter(Boolean)
  const required = t('common.field_required')
  const errors: Record<string, string | undefined> = {
    name: form.name.trim() ? undefined : required,
    report: form.reportId ? undefined : required,
    field: byRows || form.fieldName ? undefined : required,
    low: low !== undefined || (anomaly && form.low.trim() === '') ? undefined : t('alerts.number_required'),
    high: !between ? undefined : high === undefined ? t('alerts.number_required')
      : low !== undefined && high < low ? t('alerts.high_less') : undefined,
    interval: interval >= 1 && interval <= MAX_INTERVAL ? undefined : t('alerts.interval_limits'),
    recipients: form.notificationType !== 'EMAIL' ? undefined
      : addresses.length === 0 ? required : addresses.find(a => !/^\S+@\S+$/.test(a)) ? t('common.bad_email', { value: addresses.find(a => !/^\S+@\S+$/.test(a)) }) : undefined,
    webhook: form.notificationType !== 'WEBHOOK' || /^https?:\/\/\S+$/i.test(form.webhookUrl.trim()) ? undefined : t('alerts.bad_url'),
  }
  const shown = (key: string) => (tried ? errors[key] : undefined)

  const save = async () => {
    setTried(true)
    if (Object.values(errors).some(Boolean) || saving) return
    const request: AlertCreateRequest = {
      name: form.name.trim(),
      description: form.description.trim(),
      reportId: form.reportId!,
      widgetId: form.widgetId,
      conditionType: form.conditionType,
      fieldName: byRows ? '' : form.fieldName,
      // An anomaly is a deviation above the limit; another operator can come only from the API and is kept
      operator: anomaly && initial.conditionType !== 'ANOMALY' ? 'GT' : form.operator,
      thresholdValue: low ?? DEFAULT_DEVIATIONS,
      thresholdHigh: between ? high : undefined,
      notificationType: form.notificationType,
      recipients: addresses.join(', '),
      webhookUrl: form.webhookUrl.trim(),
      checkIntervalMin: interval,
    }
    setSaving(true)
    try {
      if (alert) await alertApi.update(alert.id, request)
      else await alertApi.create(request)
      toast.success(t(alert ? 'alerts.updated' : 'alerts.created'))
      onSaved()
      onClose()
    } catch (e) {
      toastApiError(e, t(alert ? 'common.failed_to_update' : 'alerts.create_failed'))
      setSaving(false)
    }
  }

  const percent = form.conditionType === 'CHANGE_PERCENT' ? ', %' : ''

  return (
    <Modal
      title={t(alert ? 'alerts.edit_alert' : 'alerts.new_alert')} size="lg" onClose={onClose} onSubmit={save}
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t(alert ? 'common.save' : 'common.create')}</button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t('common.name')} required error={shown('name')}>
          <input className="input" value={form.name} maxLength={200} onChange={e => set({ name: e.target.value })} />
        </Field>
        <Field label={t('common.description')}>
          <input className="input" value={form.description} onChange={e => set({ description: e.target.value })} />
        </Field>

        <Field label={t('alerts.report')} required error={shown('report') ?? reports.error ?? undefined} hint={t('alerts.report_hint')}>
          <SearchSelect value={form.reportId} options={reports.options} loading={reports.loading} emptyText={t('reports.no_reports')}
            onChange={id => set({ reportId: id, widgetId: null, fieldName: '' })} />
        </Field>
        <Field label={t('alerts.widget')} hint={t('alerts.widget_hint')}>
          <select className="input" value={form.widgetId ?? ''} disabled={!form.reportId} onChange={e => set({ widgetId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">{t('alerts.first_widget')}</option>
            {(widgets ?? []).map(w => <option key={w.id} value={w.id}>{w.title || t('alerts.widget_unnamed', { id: w.id })}</option>)}
            {form.widgetId && !widgets?.some(w => w.id === form.widgetId) && <option value={form.widgetId}>#{form.widgetId}</option>}
          </select>
        </Field>

        <Field className="sm:col-span-2" label={t('alerts.condition')} hint={t(`alerts.condition_hint.${form.conditionType}`)}>
          <select className="input" value={form.conditionType} onChange={e => set({ conditionType: e.target.value as DataAlert['conditionType'] })}>
            {CONDITION_TYPES.map(c => <option key={c} value={c}>{t(`alerts.condition_type.${c}`)}</option>)}
          </select>
        </Field>

        {!byRows && (
          <Field className={anomaly ? '' : 'sm:col-span-2'} label={t('alerts.field_name')} required error={shown('field')}
            hint={dataState.error ? <span className="text-amber-600 dark:text-amber-400">{t('alerts.columns_failed', { error: dataState.error })}</span> : undefined}>
            {data || dataState.loading || !form.reportId ? (
              <SearchSelect value={form.fieldName || null} options={columns} loading={dataState.loading} disabled={!form.reportId} onChange={v => set({ fieldName: v })} />
            ) : (
              <input className="input" value={form.fieldName} onChange={e => set({ fieldName: e.target.value })} />
            )}
          </Field>
        )}
        {anomaly ? (
          <Field label={t('alerts.deviations')} error={shown('low')} hint={t('alerts.deviations_hint')}>
            <input className="input" inputMode="decimal" value={form.low} placeholder={String(DEFAULT_DEVIATIONS)} onChange={e => set({ low: e.target.value })} />
          </Field>
        ) : (
          <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label={t('alerts.operator')} hint={byRows && data ? t('alerts.now', { value: formatNumber(data.rowCount) }) : undefined}>
              <select className="input" value={form.operator} onChange={e => set({ operator: e.target.value as DataAlert['operator'] })}>
                {OPERATORS.map(o => <option key={o} value={o}>{t(`alerts.op.${o}`)}</option>)}
              </select>
            </Field>
            <Field label={(between ? t('alerts.threshold_from') : t('alerts.threshold')) + percent} required error={shown('low')}>
              <input className="input" inputMode="decimal" value={form.low} onChange={e => set({ low: e.target.value })} />
            </Field>
            {between && (
              <Field label={t('alerts.threshold_to') + percent} required error={shown('high')}>
                <input className="input" inputMode="decimal" value={form.high} onChange={e => set({ high: e.target.value })} />
              </Field>
            )}
          </div>
        )}

        <Field label={t('alerts.check_every')} required error={shown('interval')}>
          <span className="flex gap-2">
            <input className="input w-24!" inputMode="numeric" value={form.every} onChange={e => set({ every: e.target.value })} />
            <select className="input" value={form.unit} aria-label={t('alerts.check_every')} onChange={e => set({ unit: Number(e.target.value) })}>
              {UNITS.map(u => <option key={u.minutes} value={u.minutes}>{t(u.label)}</option>)}
            </select>
          </span>
        </Field>
        <Field label={t('alerts.notify')} hint={form.notificationType === 'IN_APP' ? t('alerts.in_app_hint') : t('alerts.notify_hint')}>
          <select className="input" value={form.notificationType} onChange={e => set({ notificationType: e.target.value as DataAlert['notificationType'] })}>
            <option value="IN_APP">{t('alerts.notification.IN_APP')}</option>
            <option value="EMAIL">{t('alerts.notification.EMAIL')}</option>
            <option value="WEBHOOK">{t('alerts.notification.WEBHOOK')}</option>
          </select>
        </Field>
        {form.notificationType === 'EMAIL' && (
          <Field className="sm:col-span-2" label={t('common.recipients')} required error={shown('recipients')} hint={t('common.recipients_hint')}>
            <input className="input" value={form.recipients} placeholder="name@example.com" onChange={e => set({ recipients: e.target.value })} />
          </Field>
        )}
        {form.notificationType === 'WEBHOOK' && (
          <Field className="sm:col-span-2" label={t('alerts.webhook_url')} required error={shown('webhook')} hint={t('alerts.webhook_hint')}>
            <input className="input" type="url" value={form.webhookUrl} placeholder="https://example.com/hook" onChange={e => set({ webhookUrl: e.target.value })} />
          </Field>
        )}
      </div>
    </Modal>
  )
}
