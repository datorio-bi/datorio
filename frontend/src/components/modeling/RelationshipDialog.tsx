import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { modelingApi, type DataModelDetail } from '@/api/modeling'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import SearchSelect from '@/components/common/SearchSelect'
import { toastApiError } from '@/components/common/apiError'
import { JOIN_TYPES } from './fields'

interface Props {
  model: DataModelDetail
  onClose: () => void
  onSaved: () => void
}

type Side = 'left' | 'right'

export default function RelationshipDialog({ model, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const [form, setForm] = useState({ leftTableId: 0, leftColumn: '', rightTableId: 0, rightColumn: '', joinType: 'LEFT' })
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }))
  const required = t('common.field_required')
  const complete = !!(form.leftTableId && form.leftColumn && form.rightTableId && form.rightColumn)
  const nameOf = (id: number) => model.tables.find(x => x.id === id)?.label || model.tables.find(x => x.id === id)?.tableName

  const save = async () => {
    setTried(true)
    if (!complete || saving) return
    setSaving(true)
    try {
      await modelingApi.addRelationship(model.id, form)
      onSaved()
      onClose()
    } catch (e) {
      toastApiError(e, t('common.failed_to_create'))
      setSaving(false)
    }
  }

  const side = (name: Side) => {
    const tableId = form[`${name}TableId`]
    const other = form[name === 'left' ? 'rightTableId' : 'leftTableId']
    const table = model.tables.find(x => x.id === tableId)
    const columns = (table?.fields ?? []).filter(f => f.columnName).map(f => ({ value: f.columnName!, label: f.columnName!, hint: f.label === f.columnName ? undefined : f.label }))
    return (
      <div className="space-y-4">
        <Field label={t(name === 'left' ? 'models.left_table' : 'models.right_table')} required error={tried && !tableId ? required : undefined}>
          <SearchSelect value={tableId || null} onChange={id => set({ [`${name}TableId`]: id, [`${name}Column`]: '' })}
            options={model.tables.filter(x => x.id !== other).map(x => ({ value: x.id, label: x.label || x.tableName, hint: x.tableSchema ? `${x.tableSchema}.${x.tableName}` : x.tableName }))} />
        </Field>
        <Field label={t('models.column')} required error={tried && !form[`${name}Column`] ? required : undefined}>
          <SearchSelect value={form[`${name}Column`] || null} disabled={!table} onChange={c => set({ [`${name}Column`]: c })} options={columns} />
        </Field>
      </div>
    )
  }

  return (
    <Modal title={t('models.add_relationship')} description={t('models.relationship_desc')} size="lg" onClose={onClose} onSubmit={save} dirty={!!(form.leftTableId || form.rightTableId)}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t('common.add')}</button>
        </>
      }>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {side('left')}
        {side('right')}
        <Field className="sm:col-span-2" label={t('models.join_type')} hint={!!form.leftTableId && !!form.rightTableId && t(`models.join_hint.${form.joinType}`, { left: nameOf(form.leftTableId), right: nameOf(form.rightTableId) })}>
          <select className="input" value={form.joinType} onChange={e => set({ joinType: e.target.value })}>
            {JOIN_TYPES.map(j => <option key={j} value={j}>{j} JOIN</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  )
}
