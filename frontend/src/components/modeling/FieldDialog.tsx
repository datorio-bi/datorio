import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { modelingApi, type ModelFieldItem, type ModelTableItem } from '@/api/modeling'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import { toastApiError } from '@/components/common/apiError'
import { AGGREGATIONS, DATA_TYPES, fieldRequest, ROLES } from './fields'

interface Props {
  table: ModelTableItem
  /** The field to change; a new calculated one without it */
  field?: ModelFieldItem
  onClose: () => void
  onSaved: (field: ModelFieldItem) => void
}

export default function FieldDialog({ table, field, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const [initial] = useState(() => ({
    label: field?.label ?? '', description: field?.description ?? '',
    fieldRole: field?.fieldRole ?? 'MEASURE', aggregation: field?.aggregation || 'SUM',
    dataType: field?.dataType ?? 'number', expression: field?.expression ?? '',
  }))
  const [form, setForm] = useState(initial)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }))
  const required = t('common.field_required')
  const noExpression = !field?.columnName && !form.expression.trim()

  const save = async () => {
    setTried(true)
    if (!form.label.trim() || noExpression || saving) return
    const values = { ...form, label: form.label.trim(), description: form.description.trim() || null, expression: form.expression.trim() || null }
    setSaving(true)
    try {
      onSaved(field
        ? await modelingApi.updateField(field.id, fieldRequest(field, values))
        : await modelingApi.addField(table.id, { ...values, aggregation: values.fieldRole === 'MEASURE' ? values.aggregation : null, sortOrder: Math.max(-1, ...table.fields.map(f => f.sortOrder)) + 1 }))
      onClose()
    } catch (e) {
      toastApiError(e, t(field ? 'common.failed_to_update' : 'common.failed_to_create'))
      setSaving(false)
    }
  }

  return (
    <Modal title={t(field ? 'models.field_settings' : 'models.new_field')} description={field?.columnName ? `${table.tableName}.${field.columnName}` : table.tableName}
      size="lg" onClose={onClose} onSubmit={save} dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t(field ? 'common.save' : 'common.add')}</button>
        </>
      }>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Field className="sm:col-span-3" label={t('common.name')} required error={tried && !form.label.trim() ? required : undefined}>
          <input className="input" value={form.label} onChange={e => set({ label: e.target.value })} />
        </Field>
        <Field className="sm:col-span-3" label={t('common.description')}>
          <input className="input" value={form.description} onChange={e => set({ description: e.target.value })} />
        </Field>
        <Field label={t('models.role')}>
          <select className="input" value={form.fieldRole} onChange={e => set({ fieldRole: e.target.value })}>
            {ROLES.map(r => <option key={r} value={r}>{t(`models.role_name.${r}`)}</option>)}
          </select>
        </Field>
        <Field label={t('models.aggregation')}>
          <select className="input" value={form.fieldRole === 'MEASURE' ? form.aggregation : ''} disabled={form.fieldRole !== 'MEASURE'} onChange={e => set({ aggregation: e.target.value })}>
            {form.fieldRole !== 'MEASURE' && <option value="">-</option>}
            {AGGREGATIONS.map(a => <option key={a} value={a}>{t(`models.aggregation_name.${a}`)}</option>)}
          </select>
        </Field>
        <Field label={t('models.field_type')}>
          <select className="input" value={form.dataType} onChange={e => set({ dataType: e.target.value })}>
            {DATA_TYPES.map(d => <option key={d} value={d}>{t(`models.data_type.${d}`)}</option>)}
          </select>
        </Field>
        <Field className="sm:col-span-3" label={t('models.expression')} required={!field?.columnName} error={tried && noExpression ? required : undefined}
          hint={t(field?.columnName ? 'models.expression_hint_column' : 'models.expression_hint', { alias: table.alias })}>
          <textarea className="input font-mono" rows={3} spellCheck={false} value={form.expression} onChange={e => set({ expression: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}
