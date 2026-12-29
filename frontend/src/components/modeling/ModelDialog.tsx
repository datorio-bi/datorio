import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { modelingApi, type ModelExportConfig } from '@/api/modeling'
import type { DataSource } from '@/types'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import Switch from '@/components/common/Switch'
import { toastApiError } from '@/components/common/apiError'

interface Props {
  /** The model to change; without it a new one is made, from a settings file if there is one */
  model?: { id: number; name: string; description: string | null; isPublished: boolean }
  file?: ModelExportConfig
  datasources?: DataSource[]
  datasourcesError?: string
  onClose: () => void
  onSaved: (id: number) => void
}

export default function ModelDialog({ model, file, datasources = [], datasourcesError, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const [initial] = useState(() => ({
    name: model?.name ?? file?.name ?? '',
    description: model?.description ?? file?.description ?? '',
    // The same data source by name, if the file comes from this or a similar server
    datasourceId: datasources.find(d => d.name === file?.datasourceName)?.id ?? (datasources.length === 1 ? datasources[0].id : 0),
    isPublished: model?.isPublished ?? false,
  }))
  const [form, setForm] = useState(initial)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }))
  const required = t('common.field_required')

  const save = async () => {
    setTried(true)
    if (!form.name.trim() || (!model && !form.datasourceId) || saving) return
    const name = form.name.trim()
    const description = form.description.trim()
    setSaving(true)
    try {
      if (model) {
        await modelingApi.updateModel(model.id, { name, description, isPublished: form.isPublished })
        toast.success(t('common.saved'))
        onSaved(model.id)
      } else if (file) {
        const result = await modelingApi.importModel({ config: { ...file, description }, name, datasourceId: form.datasourceId })
        toast.success(t('models.imported', { tables: result.tableCount, fields: result.fieldCount, relationships: result.relationshipCount }))
        onSaved(result.modelId)
      } else {
        const created = await modelingApi.createModel({ name, description: description || undefined, datasourceId: form.datasourceId })
        toast.success(t('models.model_created'))
        onSaved(created.id)
      }
      onClose()
    } catch (e) {
      toastApiError(e, t(model ? 'common.failed_to_update' : 'common.failed_to_create'))
      setSaving(false)
    }
  }

  return (
    <Modal
      title={t(model ? 'models.model_settings' : file ? 'models.import_title' : 'models.new_data_model')} onClose={onClose} onSubmit={save}
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t(model ? 'common.save' : 'common.create')}</button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('common.name')} required error={tried && !form.name.trim() ? required : undefined}>
          <input className="input" value={form.name} onChange={e => set({ name: e.target.value })} />
        </Field>
        <Field label={t('common.description')}>
          <textarea className="input" rows={2} value={form.description} onChange={e => set({ description: e.target.value })} />
        </Field>
        {model ? (
          <Switch checked={form.isPublished} onChange={isPublished => set({ isPublished })} label={t('models.publish_label')} />
        ) : (
          <Field label={t('models.datasource')} required error={datasourcesError ?? (tried && !form.datasourceId ? required : undefined)}>
            <select className="input" value={form.datasourceId} onChange={e => set({ datasourceId: Number(e.target.value) })}>
              <option value={0} disabled>{t('common.choose')}</option>
              {datasources.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
        )}
      </div>
    </Modal>
  )
}
