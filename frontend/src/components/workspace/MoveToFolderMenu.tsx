import { useRef, useState } from 'react'
import { Folder, FolderInput, FolderMinus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { workspaceApi, type FolderDto } from '@/api/workspace'
import { useAuthStore } from '@/store/authStore'
import Floating from '@/components/common/Floating'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { flattenFolders } from './folders'

interface Props {
  objectType: string
  objectId: number
  /** The folder the object is shown in: it leaves this one. Without it the object is only added. */
  fromFolderId?: number | null
  className?: string
  size?: number
  /** Called after a successful move so the caller can refresh folder contents. */
  onMoved?: (folderId: number | null) => void
}

/** Folder picker for a report or another object of the workspace; subfolders are shown under their parents */
export default function MoveToFolderMenu({ objectType, objectId, fromFolderId = null, className, size = 14, onMoved }: Props) {
  const { t } = useTranslation()
  const userId = useAuthStore(s => s.user?.id)
  const anchorRef = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const [tree, setTree] = useState<FolderDto[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const toggle = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (open) { setOpen(false); return }
    setOpen(true)
    setTree(null)
    setError(null)
    try {
      setTree(await workspaceApi.getFolderTree())
    } catch (err) {
      setError(apiErrorMessage(err, t('common.failed_to_load')))
    }
  }

  const folders = flattenFolders(tree ?? [])
  // Only the owner of a folder may change what is in it
  const source = folders.find(f => f.id === fromFolderId && f.ownerId === userId)

  const move = async (target: number | null) => {
    setOpen(false)
    try {
      if (target !== null) await workspaceApi.addToFolder(target, objectType, objectId)
      if (source && source.id !== target) await workspaceApi.removeFromFolder(source.id, objectType, objectId)
      toast.success(t(target === null ? 'workspace.removed_from_folder' : 'workspace.moved_to_folder'))
      onMoved?.(target)
    } catch (err) {
      toastApiError(err, t('workspace.failed_move_to_folder'))
    }
  }

  const item = 'flex items-center gap-2 w-full px-3 py-1.5 text-sm text-left rounded-md text-slate-700 dark:text-slate-200 hover:bg-surface-100 dark:hover:bg-dark-surface-100 disabled:opacity-50'
  const own = folders.filter(f => f.ownerId === userId)

  return (
    <span ref={anchorRef} className="inline-flex">
      <button type="button" onClick={toggle} title={t('workspace.move_to_folder')} aria-label={t('workspace.move_to_folder')}
        aria-expanded={open} className={className || 'btn-ghost p-1.5 text-xs'}>
        <FolderInput style={{ width: size, height: size }} />
      </button>
      {open && (
        <Floating anchorRef={anchorRef} align="end" minWidth={260} onClose={() => setOpen(false)}>
          <p className="px-4 pt-2 pb-1 text-xs font-medium text-slate-400">{t('workspace.move_to_folder')}</p>
          <div className="overflow-y-auto p-1 pt-0">
            {error ? <p className="px-3 py-2 text-sm text-red-600 dark:text-red-400">{error}</p>
              : !tree ? <p className="px-3 py-2 text-sm text-slate-400">{t('common.loading')}</p>
                : own.length === 0 ? <p className="px-3 py-2 text-sm text-slate-400">{t('workspace.no_folders')}</p>
                  : own.map(f => (
                    <button key={f.id} type="button" className={item} disabled={f.id === fromFolderId} title={f.path}
                      style={{ paddingLeft: 12 + f.depth * 16 }} onClick={() => move(f.id)}>
                      <Folder className="w-4 h-4 shrink-0 text-brand-500" /> <span className="truncate">{f.name}</span>
                    </button>
                  ))}
            {source && (
              <button type="button" className={`${item} mt-1 border-t border-surface-200 dark:border-dark-surface-100 rounded-t-none`} onClick={() => move(null)}>
                <FolderMinus className="w-4 h-4 shrink-0" /> {t('workspace.remove_from_folder')}
              </button>
            )}
          </div>
        </Floating>
      )}
    </span>
  )
}
