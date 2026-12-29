import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { templateApi, type ReportExportConfig } from '@/api/templates'
import { datasourceApi } from '@/api/datasources'
import type { DataSource } from '@/types'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import SearchSelect from '@/components/common/SearchSelect'
import { useReportOptions } from '@/components/common/allReports'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'

type Target = 'report' | 'template' | 'replace'
const TARGETS: Target[] = ['report', 'template', 'replace']

interface Props {
  config: ReportExportConfig
  onClose: () => void
  onTemplateAdded: () => void
}

export default function LoadReportDialog({ config, onClose, onTemplateAdded }: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const reports = useReportOptions()
  const [datasources, setDatasources] = useState<DataSource[]>([])
  const [datasourcesError, setDatasourcesError] = useState<string>()
  const [name, setName] = useState(config.name)
  const [target, setTarget] = useState<Target>('report')
  // 0 is a report without a data source, null is not chosen yet
  const [datasourceId, setDatasourceId] = useState<number | null>(null)
  const [reportId, setReportId] = useState<number | null>(null)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const required = t('common.field_required')

  useEffect(() => {
    datasourceApi.list().then(list => {
      setDatasources(list)
      if (list.length === 1) setDatasourceId(prev => prev ?? list[0].id)
    }).catch(e => setDatasourcesError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [t])

  const errors = {
    name: target !== 'replace' && !name.trim(),
    datasource: datasourceId === null,
    report: target === 'replace' && !reportId,
  }

  const load = async () => {
    setTried(true)
    if (saving || Object.values(errors).some(Boolean)) return
    const replaced = reports.options.find(r => r.value === reportId)
    if (target === 'replace' && !await confirmDialog({
      title: t('templates.replace_title', { name: replaced?.label }), message: t('templates.replace_message'), confirmText: t('templates.replace'), danger: true,
    })) return
    setSaving(true)
    try {
      const result = await templateApi.importReport({
        config, datasourceId: datasourceId || undefined, asTemplate: target === 'template',
        ...(target === 'replace' ? { targetReportId: reportId! } : { name: name.trim() }),
      })
      toast.success(t('templates.imported', { widgets: result.widgetCount, params: result.parameterCount }))
      onClose()
      if (target === 'template') onTemplateAdded()
      else navigate(`/reports/${result.reportId}/edit`)
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
      setSaving(false)
    }
  }

  return (
    <Modal title={t('templates.load_title')} onClose={onClose} onSubmit={load}
      description={t('templates.file_content', { name: config.name, widgets: config.widgets.length, params: config.parameters.length })}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className={target === 'replace' ? 'btn-danger' : 'btn-primary'} disabled={saving}>
            {saving ? t('common.saving') : t(target === 'replace' ? 'templates.replace' : 'common.create')}
          </button>
        </>
      }>
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">{t('templates.target')}</legend>
          {TARGETS.map(value => (
            <label key={value} className="flex items-center gap-2 py-1 text-sm cursor-pointer text-slate-700 dark:text-slate-300">
              <input type="radio" name="target" checked={target === value} onChange={() => setTarget(value)} /> {t(`templates.target_name.${value}`)}
            </label>
          ))}
        </fieldset>
        {target === 'replace' ? (
          <Field label={t('templates.replaced_report')} required error={reports.error ?? (tried && errors.report ? required : undefined)} hint={t('templates.import_replace_hint')}>
            <SearchSelect value={reportId} options={reports.options} loading={reports.loading} onChange={setReportId} />
          </Field>
        ) : (
          <Field label={t('common.name')} required error={tried && errors.name ? required : undefined}>
            <input className="input" value={name} onChange={e => setName(e.target.value)} />
          </Field>
        )}
        <Field label={t('templates.datasource')} required error={datasourcesError ?? (tried && errors.datasource ? required : undefined)} hint={t('templates.datasource_hint')}>
          <select className="input" value={datasourceId ?? ''} onChange={e => setDatasourceId(Number(e.target.value))}>
            <option value="" disabled>{t('common.choose')}</option>
            {datasources.map(ds => <option key={ds.id} value={ds.id}>{ds.name}</option>)}
            <option value={0}>{t('templates.import_no_datasource')}</option>
          </select>
        </Field>
      </div>
    </Modal>
  )
}
