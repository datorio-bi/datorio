import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RotateCcw } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import type { QueryVersion, SavedQuery } from '@/types'
import { queryApi } from '@/api/queries'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import SqlCodeEditor from '@/components/common/SqlCodeEditor'
import { toastApiError } from '@/components/common/apiError'
import { formatDateTime } from '@/components/common/dates'

export function QueryNameDialog({ title, name: initialName = '', description: initialDescription = '', onSave, onClose }: {
  title: string
  name?: string
  description?: string
  onSave: (name: string, description: string) => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [name, setName] = useState(initialName)
  const [description, setDescription] = useState(initialDescription)
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    if (!name.trim() || saving) return
    setSaving(true)
    try {
      await onSave(name.trim(), description.trim())
      onClose()
    } catch (err) {
      toastApiError(err, t('queries.save_failed'))
      setSaving(false)
    }
  }

  return (
    <Modal
      title={title} size="sm" onClose={onClose} onSubmit={() => void submit()} dirty={name !== initialName || description !== initialDescription}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-secondary">{t('common.cancel')}</button>
          <button type="submit" disabled={saving || !name.trim()} className="btn-primary">{saving ? t('common.saving') : t('common.save')}</button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('common.name')} required><input type="text" value={name} onChange={e => setName(e.target.value)} className="input" data-autofocus /></Field>
        <Field label={t('common.description')}><textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} className="input" /></Field>
      </div>
    </Modal>
  )
}

export function QueryVersionsDialog({ query, dialect, canRestore, onRestored, onClose }: {
  query: SavedQuery
  dialect?: string
  canRestore: boolean
  onRestored: (query: SavedQuery) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [versions, setVersions] = useState<QueryVersion[] | null>(null)
  const [selected, setSelected] = useState<QueryVersion | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    queryApi.versions(query.id)
      .then(list => { setVersions(list); setSelected(list[0] ?? null) })
      .catch(err => { setVersions([]); toastApiError(err, t('common.failed_to_load')) })
  }, [query.id, t])

  const restore = async () => {
    if (!selected) return
    setBusy(true)
    try {
      onRestored(await queryApi.restoreVersion(query.id, selected.id))
      toast.success(t('queries.version_restored', { number: selected.versionNumber }))
      onClose()
    } catch (err) {
      toastApiError(err, t('queries.update_failed'))
      setBusy(false)
    }
  }

  const isCurrent = selected?.versionNumber === query.currentVersionNumber
  return (
    <Modal
      title={t('queries.versions')} description={query.name} size="xl" onClose={onClose}
      footer={canRestore && selected && (
        <button type="button" onClick={() => void restore()} disabled={busy || isCurrent} className="btn-primary">
          <RotateCcw className="w-4 h-4" /> {isCurrent ? t('queries.version_current') : t('queries.version_restore', { number: selected.versionNumber })}
        </button>
      )}
    >
      <div className="flex gap-4 h-[60vh]">
        <div className="w-60 shrink-0 overflow-y-auto space-y-1">
          {versions === null && <p className="text-sm text-slate-400">{t('common.loading')}</p>}
          {versions?.map(v => (
            <button key={v.id} type="button" onClick={() => setSelected(v)}
              className={clsx('w-full text-left px-3 py-2 rounded-lg text-sm', v.id === selected?.id ? 'bg-brand-50 dark:bg-brand-900/30' : 'hover:bg-surface-100 dark:hover:bg-dark-surface-100')}>
              <span className="flex items-center justify-between gap-2 font-medium text-slate-700 dark:text-slate-200">
                v{v.versionNumber}
                {v.versionNumber === query.currentVersionNumber && <span className="text-xs font-normal text-brand-600 dark:text-brand-400">{t('queries.version_current')}</span>}
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">{formatDateTime(v.createdAt)}</span>
              {v.createdBy && <span className="block text-xs text-slate-400 truncate">{v.createdBy}</span>}
            </button>
          ))}
        </div>
        <div className="flex-1 min-w-0">
          {selected && <SqlCodeEditor key={selected.id} value={selected.sqlText ?? ''} readOnly dialect={dialect} />}
        </div>
      </div>
    </Modal>
  )
}
