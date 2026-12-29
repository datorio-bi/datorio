import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import SearchSelect from '@/components/common/SearchSelect'
import { useReportOptions } from '@/components/common/allReports'
import { toastApiError } from '@/components/common/apiError'
import { saveReportFile } from './reportFile'

export default function SaveReportDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const { options, loading, error } = useReportOptions()
  const [reportId, setReportId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    if (!reportId || saving) return
    setSaving(true)
    try {
      await saveReportFile(reportId)
      onClose()
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
      setSaving(false)
    }
  }

  return (
    <Modal title={t('templates.save_report')} description={t('templates.save_report_desc')} onClose={onClose} onSubmit={save}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving || !reportId}>{saving ? t('common.saving') : t('common.save')}</button>
        </>
      }>
      <Field label={t('templates.report')} required error={error ?? undefined}>
        <SearchSelect value={reportId} options={options} loading={loading} onChange={setReportId} />
      </Field>
    </Modal>
  )
}
