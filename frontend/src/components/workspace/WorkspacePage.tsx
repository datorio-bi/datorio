import { useCallback, useEffect, useState, type DragEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Clock, FileBarChart, Folder, FolderOpen, FolderPlus, Pencil, Plus, Star, Trash2, X } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { workspaceApi, type FolderDto, type FolderItemDto, type WorkspaceOverview } from '@/api/workspace'
import { useAuthStore } from '@/store/authStore'
import { usePermissions } from '@/components/auth/usePermissions'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ErrorState from '@/components/common/ErrorState'
import EmptyState from '@/components/common/EmptyState'
import ActionMenu from '@/components/common/ActionMenu'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { formatDateTime, formatRelative } from '@/components/common/dates'
import FolderDialog from './FolderDialog'
import MoveToFolderMenu from './MoveToFolderMenu'
import { flattenFolders } from './folders'
import { objectType } from './objectTypes'

interface DragItem { objectType: string; objectId: number }

function SectionTitle({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-800 dark:text-white">{icon} {children}</h2>
}

export default function WorkspacePage() {
  const { t } = useTranslation()
  const can = usePermissions()
  const userId = useAuthStore(s => s.user?.id)
  const [data, setData] = useState<WorkspaceOverview | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The open folder is in the address, so Back from a report returns to it
  const [params, setParams] = useSearchParams()
  const openId = Number(params.get('folder')) || null
  const openFolder = (id: number | null) => setParams(id ? { folder: String(id) } : {})
  const [items, setItems] = useState<FolderItemDto[] | null>(null)
  const [itemsError, setItemsError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ folder?: FolderDto; parentId?: number | null } | null>(null)

  const [dragItem, setDragItem] = useState<DragItem | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setData(await workspaceApi.overview())
    } catch (e) {
      setError(apiErrorMessage(e, t('common.failed_to_load')))
    }
  }, [t])
  useEffect(() => { void load() }, [load])

  const loadItems = useCallback(async () => {
    if (!openId) return
    setItemsError(null)
    try {
      setItems(await workspaceApi.getFolderContents(openId))
    } catch (e) {
      setItemsError(apiErrorMessage(e, t('common.failed_to_load')))
    }
  }, [openId, t])
  useEffect(() => { setItems(null); void loadItems() }, [loadItems])

  const refresh = () => { void load(); void loadItems() }

  if (error && !data) return <ErrorState message={error} onRetry={load} />
  if (!data) return <LoadingSpinner />

  const allFolders = flattenFolders(data.folders)
  const current = allFolders.find(f => f.id === openId) ?? null
  const trail: FolderDto[] = []
  for (let f = current; f; f = allFolders.find(x => x.id === f!.parentId) ?? null) trail.unshift(f)
  const shownFolders = current ? current.children ?? [] : data.folders
  const isOwn = (folder: FolderDto | null) => !!folder && folder.ownerId === userId

  const startDrag = (item: DragItem) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      setDragItem(item)
      e.dataTransfer.effectAllowed = 'copy'
      e.dataTransfer.setData('text/plain', `${item.objectType}:${item.objectId}`)
    },
    onDragEnd: () => { setDragItem(null); setDragOver(null) },
  })

  const dropOn = async (folder: FolderDto) => {
    const item = dragItem
    setDragItem(null)
    setDragOver(null)
    if (!item) return
    try {
      await workspaceApi.addToFolder(folder.id, item.objectType, item.objectId)
      toast.success(t('workspace.added_to_folder', { name: folder.name }))
      refresh()
    } catch (e) {
      toastApiError(e, t('workspace.failed_move_to_folder'))
    }
  }

  const removeItem = async (item: FolderItemDto) => {
    try {
      await workspaceApi.removeFromFolder(item.folderId, item.objectType, item.objectId)
      toast.success(t('workspace.removed_from_folder'))
      refresh()
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
    }
  }

  const deleteFolder = async (folder: FolderDto) => {
    if (!await confirmDialog({
      title: t('workspace.delete_folder_title', { name: folder.name }), message: t('workspace.delete_folder_message'),
      confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await workspaceApi.deleteFolder(folder.id)
      toast.success(t('workspace.folder_deleted'))
      if (trail.some(f => f.id === folder.id)) openFolder(folder.parentId)
      void load()
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }

  const folderMenu = (folder: FolderDto) => isOwn(folder) && (
    <ActionMenu actions={[
      { label: t('reports.add_subfolder'), icon: FolderPlus, onClick: () => setDialog({ parentId: folder.id }) },
      { label: t('workspace.edit_folder'), icon: Pencil, onClick: () => setDialog({ folder }) },
      { label: t('common.delete'), icon: Trash2, danger: true, onClick: () => deleteFolder(folder) },
    ]} />
  )

  const nothingYet = data.favorites.length === 0 && data.recentItems.length === 0 && data.folders.length === 0
  const objectLink = 'flex items-center gap-3 flex-1 min-w-0'
  const objectRow = 'flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-surface-100 dark:hover:bg-dark-surface-100 transition-colors'

  return (
    <div className="max-w-[1200px] mx-auto space-y-8">
      {nothingYet && (
        <EmptyState icon={<FileBarChart className="w-12 h-12" />} title={t('workspace.welcome')} description={t('workspace.welcome_desc')}
          action={can('REPORT_VIEW') && <Link to="/reports" className="btn-primary">{t('workspace.open_reports')}</Link>} />
      )}

      {data.favorites.length > 0 && (
        <section>
          <SectionTitle icon={<Star className="w-5 h-5 text-amber-400" fill="currentColor" />}>{t('workspace.favorites')}</SectionTitle>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 mt-4">
            {data.favorites.map(fav => {
              const type = objectType(fav.objectType)
              return (
                <Link key={`${fav.objectType}-${fav.objectId}`} to={type.path(fav.objectId)}
                  {...startDrag({ objectType: fav.objectType, objectId: fav.objectId })}
                  className="card p-3 flex items-center gap-3 hover:shadow-md transition-shadow">
                  <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center shrink-0">
                    <type.icon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate" title={fav.objectName}>{fav.objectName}</p>
                    <p className="text-xs text-slate-400">{t(type.label)}</p>
                  </div>
                </Link>
              )
            })}
          </div>
        </section>
      )}

      {data.recentItems.length > 0 && (
        <section>
          <SectionTitle icon={<Clock className="w-5 h-5 text-slate-400" />}>{t('workspace.recent')}</SectionTitle>
          <div className="mt-3 space-y-0.5">
            {data.recentItems.map(item => {
              const type = objectType(item.objectType)
              const dragged = dragItem?.objectType === item.objectType && dragItem?.objectId === item.objectId
              return (
                <div key={`${item.objectType}-${item.objectId}`} {...startDrag({ objectType: item.objectType, objectId: item.objectId })}
                  className={clsx(objectRow, dragged && 'opacity-50')}>
                  <Link draggable={false} to={type.path(item.objectId)} className={objectLink}>
                    <type.icon className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="flex-1 truncate text-sm text-slate-700 dark:text-slate-200" title={item.objectName}>{item.objectName}</span>
                    {item.isFavorite && <Star className="w-3.5 h-3.5 shrink-0 text-amber-400" fill="currentColor" />}
                    <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap" title={formatDateTime(item.viewedAt)}>{formatRelative(item.viewedAt)}</span>
                  </Link>
                  <MoveToFolderMenu objectType={item.objectType} objectId={item.objectId} onMoved={refresh}
                    className="p-1 rounded-md text-slate-400 hover:text-brand-500" />
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <SectionTitle icon={<FolderOpen className="w-5 h-5 text-brand-500" />}>
            {trail.length === 0 ? t('workspace.folders') : (
              <nav className="flex flex-wrap items-center gap-1 min-w-0">
                <button type="button" className="hover:text-brand-600 dark:hover:text-brand-400" onClick={() => openFolder(null)}>{t('workspace.folders')}</button>
                {trail.map(f => (
                  <span key={f.id} className="flex items-center gap-1 min-w-0">
                    <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" />
                    {f.id === openId ? <span className="break-words">{f.name}</span>
                      : <button type="button" className="hover:text-brand-600 dark:hover:text-brand-400" onClick={() => openFolder(f.id)}>{f.name}</button>}
                  </span>
                ))}
              </nav>
            )}
          </SectionTitle>
          <div className="flex items-center gap-1">
            {(!current || isOwn(current)) && (
              <button type="button" onClick={() => setDialog({ parentId: openId })} className="btn-secondary">
                <Plus className="w-4 h-4" /> {t(current ? 'reports.add_subfolder' : 'workspace.new_folder')}
              </button>
            )}
            {current && folderMenu(current)}
          </div>
        </div>

        {openId && !current ? <EmptyState title={t('workspace.folder_not_found')}
          action={<button type="button" className="btn-secondary" onClick={() => openFolder(null)}>{t('workspace.folders')}</button>} /> : (
          <>
            {shownFolders.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {shownFolders.map(folder => (
                  <div key={folder.id}
                    className={clsx('card flex items-center gap-1 pr-2 hover:shadow-md transition-shadow',
                      dragOver === folder.id && 'ring-2 ring-brand-400 bg-brand-50/60 dark:bg-brand-900/20')}
                    onDragOver={e => { if (dragItem && isOwn(folder)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDragOver(folder.id) } }}
                    onDragLeave={() => setDragOver(prev => (prev === folder.id ? null : prev))}
                    onDrop={e => { e.preventDefault(); void dropOn(folder) }}>
                    <button type="button" onClick={() => openFolder(folder.id)} className="flex items-center gap-3 flex-1 min-w-0 p-3 text-left">
                      <Folder className="w-5 h-5 shrink-0 text-brand-500" style={{ color: folder.color || undefined }} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-700 dark:text-slate-200" title={folder.name}>{folder.name}</span>
                        <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                          {[
                            t('workspace.items', { count: folder.itemCount }),
                            (folder.children ?? []).length > 0 && t('workspace.subfolders', { count: folder.children.length }),
                            !isOwn(folder) ? t('workspace.folder_of_other') : folder.isShared && t('workspace.folder_is_shared'),
                          ].filter(Boolean).join(', ')}
                        </span>
                      </span>
                    </button>
                    {folderMenu(folder)}
                  </div>
                ))}
              </div>
            )}
            {!current && data.folders.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">{t('workspace.no_folders')}</p>}

            {current && (itemsError ? <ErrorState message={itemsError} onRetry={loadItems} /> : !items ? <LoadingSpinner /> : (
              <div className="mt-3 space-y-0.5">
                {items.length === 0 && shownFolders.length === 0 && (
                  <p className="py-4 text-sm text-slate-500 dark:text-slate-400">{t('workspace.empty_folder')}. {isOwn(current) && t('workspace.empty_folder_hint')}</p>
                )}
                {items.map(item => {
                  const type = objectType(item.objectType)
                  return (
                    <div key={item.id} className={objectRow}>
                      <Link to={type.path(item.objectId)} className={objectLink}>
                        <type.icon className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="flex-1 truncate text-sm text-slate-700 dark:text-slate-200" title={item.objectName}>{item.objectName}</span>
                        <span className="text-xs text-slate-400">{t(type.label)}</span>
                      </Link>
                      {isOwn(current) && (
                        <>
                          <MoveToFolderMenu objectType={item.objectType} objectId={item.objectId} fromFolderId={current.id} onMoved={refresh}
                            className="p-1 rounded-md text-slate-400 hover:text-brand-500" />
                          <button type="button" onClick={() => removeItem(item)} title={t('workspace.remove_from_folder')} aria-label={t('workspace.remove_from_folder')}
                            className="p-1 rounded-md text-slate-400 hover:text-red-500">
                            <X className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
          </>
        )}
      </section>

      {dialog && (
        <FolderDialog tree={data.folders} folder={dialog.folder} parentId={dialog.parentId} onClose={() => setDialog(null)} onSaved={load} />
      )}
    </div>
  )
}
