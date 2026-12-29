import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { templateApi, type TemplateItem } from '@/api/templates'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import SearchSelect from '@/components/common/SearchSelect'
import { useReportOptions } from '@/components/common/allReports'
import { toastApiError } from '@/components/common/apiError'

interface Props {
  /** The template to change; without it a report is made a template */
  template?: TemplateItem
  /** The report is already known: no picker */
  report?: { id: number; name: string }
  categories?: string[]
  onClose: () => void
  onSaved: () => void
}

function ReportField({ value, error, onChange }: { value: number | null; error?: string; onChange: (id: number) => void }) {
  const { t } = useTranslation()
  const { options, loading, error: loadError } = useReportOptions()
  return (
    <Field label={t('templates.report')} required error={loadError ?? error} hint={t('templates.report_hint')}>
      <SearchSelect value={value} options={options} loading={loading} onChange={onChange} />
    </Field>
  )
}

export default function TemplateDialog({ template, report, categories = [], onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const [reportId, setReportId] = useState<number | null>(template?.id ?? report?.id ?? null)
  const [initial] = useState({ category: template?.category ?? '', preview: template?.preview ?? '', thumbnailUrl: template?.thumbnailUrl ?? '' })
  const [form, setForm] = useState(initial)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }))

  const save = async () => {
    setTried(true)
    if (!reportId || saving) return
    const meta = { category: form.category.trim(), preview: form.preview.trim(), thumbnailUrl: form.thumbnailUrl.trim() }
    setSaving(true)
    try {
      if (!template) await templateApi.markAsTemplate(reportId, meta.category || undefined, meta.preview || undefined)
      if (template || meta.thumbnailUrl) await templateApi.updateMeta(reportId, meta)
      toast.success(t(template ? 'common.saved' : 'templates.marked'))
      onSaved()
      onClose()
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
      setSaving(false)
    }
  }

  return (
    <Modal title={t(template ? 'templates.edit' : report ? 'templates.mark' : 'templates.add')} description={template?.name ?? report?.name} onClose={onClose} onSubmit={save}
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t(template ? 'common.save' : 'common.add')}</button>
        </>
      }>
      <div className="space-y-4">
        {!template && !report && <ReportField value={reportId} onChange={setReportId} error={tried && !reportId ? t('common.field_required') : undefined} />}
        <Field label={t('templates.category')}>
          <input className="input" maxLength={100} list="template-categories" value={form.category} onChange={e => set({ category: e.target.value })} />
          <datalist id="template-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label={t('templates.about')} hint={t('templates.about_hint')}>
          <textarea className="input" rows={3} value={form.preview} onChange={e => set({ preview: e.target.value })} />
        </Field>
        <Field label={t('templates.image')} hint={t('templates.image_hint')}>
          <input className="input" maxLength={500} placeholder="https://" value={form.thumbnailUrl} onChange={e => set({ thumbnailUrl: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}
