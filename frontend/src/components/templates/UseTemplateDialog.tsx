import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { templateApi, type TemplateItem } from '@/api/templates'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import { toastApiError } from '@/components/common/apiError'

export default function UseTemplateDialog({ template, onClose }: { template: TemplateItem; onClose: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [name, setName] = useState(template.name)
  const [saving, setSaving] = useState(false)

  const create = async () => {
    if (!name.trim() || saving) return
    setSaving(true)
    try {
      const report = await templateApi.createFromTemplate(template.id, name.trim())
      toast.success(t('templates.created_from'))
      navigate(`/reports/${report.id}/edit`)
    } catch (e) {
      toastApiError(e, t('templates.failed_create'))
      setSaving(false)
    }
  }

  return (
    <Modal title={t('templates.new_report')} description={t('templates.new_report_desc', { name: template.name })} size="sm" onClose={onClose} onSubmit={create}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving || !name.trim()}>{saving ? t('common.saving') : t('common.create')}</button>
        </>
      }>
      <Field label={t('common.name')} required>
        <input className="input" value={name} onChange={e => setName(e.target.value)} onFocus={e => e.target.select()} />
      </Field>
    </Modal>
  )
}
