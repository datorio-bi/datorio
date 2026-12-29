import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { workspaceApi, type FolderDto } from '@/api/workspace'
import { useAuthStore } from '@/store/authStore'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import Switch from '@/components/common/Switch'
import { toastApiError } from '@/components/common/apiError'
import { flattenFolders, folderIdsWithin } from './folders'

interface Props {
  tree: FolderDto[]
  /** The folder to change; a new one without it */
  folder?: FolderDto
  parentId?: number | null
  onClose: () => void
  onSaved: () => void
}

/** Creates a folder, or renames, moves and shares an existing one */
export default function FolderDialog({ tree, folder, parentId = null, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const userId = useAuthStore(s => s.user?.id)
  const initialParent = folder ? folder.parentId : parentId
  const [name, setName] = useState(folder?.name ?? '')
  const [parent, setParent] = useState<number | null>(initialParent)
  const [shared, setShared] = useState(folder?.isShared ?? false)
  const [saving, setSaving] = useState(false)

  const inside = folder ? folderIdsWithin(folder) : new Set<number>()
  const parents = flattenFolders(tree).filter(f => f.ownerId === userId && !inside.has(f.id))
  const dirty = name !== (folder?.name ?? '') || parent !== initialParent || shared !== (folder?.isShared ?? false)

  const save = async () => {
    if (!name.trim() || saving) return
    setSaving(true)
    try {
      if (folder) {
        await workspaceApi.updateFolder(folder.id, {
          name: name.trim(), isShared: shared,
          ...(parent === initialParent ? {} : parent === null ? { moveToRoot: true } : { parentId: parent }),
        })
        toast.success(t('workspace.folder_updated'))
      } else {
        const created = await workspaceApi.createFolder({ name: name.trim(), parentId: parent ?? undefined })
        if (shared) await workspaceApi.updateFolder(created.id, { isShared: true })
        toast.success(t('workspace.folder_created'))
      }
      onSaved()
      onClose()
    } catch (e) {
      toastApiError(e, t(folder ? 'common.failed_to_update' : 'workspace.failed_create_folder'))
      setSaving(false)
    }
  }

  return (
    <Modal
      title={t(folder ? 'workspace.edit_folder' : 'workspace.new_folder')} size="sm" dirty={dirty} onClose={onClose} onSubmit={save}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={!name.trim() || saving}>{t(folder ? 'common.save' : 'common.create')}</button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('common.name')} required>
          <input className="input" value={name} maxLength={200} onChange={e => setName(e.target.value)} placeholder={t('workspace.folder_name_placeholder')} />
        </Field>
        <Field label={t('workspace.parent_folder')}>
          <select className="input" value={parent ?? ''} onChange={e => setParent(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{t('workspace.top_level')}</option>
            {parents.map(f => <option key={f.id} value={f.id}>{f.path}</option>)}
          </select>
        </Field>
        <div>
          <Switch checked={shared} onChange={setShared} label={t('workspace.folder_shared')} />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('workspace.folder_shared_hint')}</p>
        </div>
      </div>
    </Modal>
  )
}
