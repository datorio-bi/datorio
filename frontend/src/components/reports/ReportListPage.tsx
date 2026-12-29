import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Archive, ArchiveRestore, ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, Download, Eye, FileBarChart, Folder, FolderOpen,
  FolderPlus, GripVertical, LayoutGrid, LayoutTemplate, List, Pencil, Plus, Search, Send, Share2, Trash2, Undo2,
} from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { reportApi } from '@/api/reports'
import { workspaceApi, type FolderDto } from '@/api/workspace'
import type { ReportListItem } from '@/types'
import { useAuthStore } from '@/store/authStore'
import { usePermissions } from '@/components/auth/usePermissions'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import ActionMenu from '@/components/common/ActionMenu'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { loadAllReports } from '@/components/common/allReports'
import { confirmDialog } from '@/components/common/confirmStore'
import { formatDate, formatDateTime } from '@/components/common/dates'
import ShareDialog from '@/components/sharing/ShareDialog'
import FavoriteButton from '@/components/workspace/FavoriteButton'
import FolderDialog from '@/components/workspace/FolderDialog'
import MoveToFolderMenu from '@/components/workspace/MoveToFolderMenu'
import { flattenFolders } from '@/components/workspace/folders'
import TagManager from '@/components/tags/TagManager'
import TemplateDialog from '@/components/templates/TemplateDialog'
import { saveReportFile } from '@/components/templates/reportFile'
import { templateApi } from '@/api/templates'

// Synthetic folder id for the "no folder" group (real folder ids are positive).
const UNCATEGORIZED = -1
const COLLAPSED_KEY = 'reports_collapsed_folders'
const SORT_KEY = 'reports_sort'
const VIEW_KEY = 'reports_view_mode'
// A group draws this many reports first: every card also asks the server for its tags
const GROUP_PAGE = 24

const STATUS_BADGE: Record<string, string> = {
  DRAFT: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
  PUBLISHED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
  ARCHIVED: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-400',
}
const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'common.status.draft', PUBLISHED: 'common.status.published', ARCHIVED: 'common.status.archived',
}

type SortField = 'name' | 'updatedAt' | 'createdAt' | 'status'
interface Sort { field: SortField; desc: boolean }
const SORTS: Array<{ key: string; label: string }> = [
  { key: 'updatedAt:desc', label: 'reports.sort.updated' },
  { key: 'createdAt:desc', label: 'reports.sort.created' },
  { key: 'name:asc', label: 'reports.sort.name' },
  { key: 'name:desc', label: 'reports.sort.name_desc' },
]

function parseSort(raw: string | null): Sort {
  const [field, dir] = (raw ?? '').split(':')
  return ['name', 'updatedAt', 'createdAt', 'status'].includes(field)
    ? { field: field as SortField, desc: dir === 'desc' } : { field: 'updatedAt', desc: true }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function compareReports(a: ReportListItem, b: ReportListItem, sort: Sort): number {
  const order = sort.field === 'updatedAt' || sort.field === 'createdAt'
    ? Date.parse(a[sort.field]) - Date.parse(b[sort.field])
    : collator.compare(a[sort.field], b[sort.field])
  return (sort.desc ? -order : order) || collator.compare(a.name, b.name) || a.id - b.id
}

export default function ReportListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const can = usePermissions()
  const userId = useAuthStore(s => s.user?.id)
  const canEdit = can('REPORT_EDIT')

  const [reports, setReports] = useState<ReportListItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The filters are in the address, so Back from a report returns to the same list
  const [params, setParams] = useSearchParams()
  const search = params.get('q') ?? ''
  const status = params.get('status') ?? ''
  const setFilter = (key: string, value: string) => setParams(prev => {
    const next = new URLSearchParams(prev)
    if (value) next.set(key, value)
    else next.delete(key)
    return next
  }, { replace: true })

  const [sort, setSort] = useState<Sort>(() => parseSort(localStorage.getItem(SORT_KEY)))
  const changeSort = (next: Sort) => {
    setSort(next)
    localStorage.setItem(SORT_KEY, `${next.field}:${next.desc ? 'desc' : 'asc'}`)
  }
  const [viewMode, setViewMode] = useState<'grid' | 'table'>(() => (localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'grid'))
  const setView = (mode: 'grid' | 'table') => {
    setViewMode(mode)
    localStorage.setItem(VIEW_KEY, mode)
  }

  const [folders, setFolders] = useState<FolderDto[]>([])
  // folderId -> set of reportIds it contains (from dl_folder_item, so it matches
  // the move-to-folder actions). A report may be in several folders.
  const [folderReportIds, setFolderReportIds] = useState<Record<number, Set<number>>>({})
  // Folders are expanded by default; we persist only the COLLAPSED ones, so a
  // fresh visit shows everything (the empty set means all-expanded).
  const [collapsed, setCollapsed] = useState<Set<number>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]')) } catch { return new Set() }
  })
  const [limits, setLimits] = useState<Record<number, number>>({})
  const [shareReport, setShareReport] = useState<ReportListItem | null>(null)
  const [templateReport, setTemplateReport] = useState<ReportListItem | null>(null)
  const [folderDialog, setFolderDialog] = useState<{ folder?: FolderDto; parentId?: number | null } | null>(null)
  // Drag-and-drop move: the dragged report and the folder it was dragged FROM
  // (null = the "no folder" group). Dropping on another folder moves it there.
  const [drag, setDrag] = useState<{ reportId: number; from: number | null } | null>(null)
  const [dragOverFolder, setDragOverFolder] = useState<number | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setReports(await loadAllReports())
    } catch (e) {
      setError(apiErrorMessage(e, t('reports.failed_to_load')))
    }
  }, [t])
  useEffect(() => { void load() }, [load])

  const loadFolders = useCallback(async () => {
    try {
      const tree = await workspaceApi.getFolderTree()
      const contents = await Promise.all(flattenFolders(tree).map(async f => {
        const items = await workspaceApi.getFolderContents(f.id).catch(() => [])
        return [f.id, new Set(items.filter(it => it.objectType === 'REPORT').map(it => it.objectId))] as const
      }))
      setFolders(tree)
      setFolderReportIds(Object.fromEntries(contents))
    } catch {
      // folder data is optional - the list still works without it
    }
  }, [])
  useEffect(() => { void loadFolders() }, [loadFolders])

  const filtered = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    return (reports ?? [])
      .filter(r => !status || r.status === status)
      .filter(r => {
        const text = `${r.name} ${r.description ?? ''} #${r.id}`.toLowerCase()
        return words.every(w => text.includes(w))
      })
      .sort((a, b) => compareReports(a, b, sort))
  }, [reports, search, status, sort])

  const filtering = search.trim() !== '' || status !== ''
  const reportsOfFolder = (fid: number) => filtered.filter(r => folderReportIds[fid]?.has(r.id))
  const uncategorized = filtered.filter(r => !Object.values(folderReportIds).some(set => set.has(r.id)))
  // A folder is worth showing if it (or any descendant) holds a matching report.
  // Without a filter every folder is shown so empty folders stay visible.
  const folderHasMatches = (folder: FolderDto): boolean =>
    reportsOfFolder(folder.id).length > 0 || (folder.children || []).some(folderHasMatches)

  const saveCollapsed = (next: Set<number>) => {
    setCollapsed(next)
    try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next])) } catch { /* ignore */ }
  }
  const toggleFolder = (id: number) => {
    const next = new Set(collapsed)
    next.has(id) ? next.delete(id) : next.add(id)
    saveCollapsed(next)
  }
  // While filtering every group is forced open so matches are never hidden.
  const isExpanded = (id: number) => filtering || !collapsed.has(id)

  // ── Actions ──
  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action()
      toast.success(done)
      await load()
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
    }
  }

  const duplicate = (r: ReportListItem) => {
    const suffix = t('reports.copy_suffix')
    const names = new Set((reports ?? []).map(x => x.name))
    let name = `${r.name} (${suffix})`
    for (let i = 2; names.has(name); i++) name = `${r.name} (${suffix} ${i})`
    void run(() => reportApi.duplicate(r.id, name), t('reports.duplicated'))
  }

  const remove = async (r: ReportListItem) => {
    if (!await confirmDialog({
      title: t('reports.delete_title', { name: r.name }), message: t('reports.delete_message'),
      confirmText: t('common.delete'), danger: true,
    })) return
    void run(() => reportApi.delete(r.id), t('common.deleted'))
  }

  const ownFolder = (id: number) => flattenFolders(folders).find(f => f.id === id)?.ownerId === userId
  const dropOn = async (target: number) => {
    const moved = drag
    setDrag(null)
    setDragOverFolder(null)
    if (!moved || moved.from === target || (target === UNCATEGORIZED && moved.from === null)) return
    try {
      if (target !== UNCATEGORIZED) await workspaceApi.addToFolder(target, 'REPORT', moved.reportId)
      if (moved.from !== null && ownFolder(moved.from)) await workspaceApi.removeFromFolder(moved.from, 'REPORT', moved.reportId)
      toast.success(t(target === UNCATEGORIZED ? 'reports.removed_from_folder' : 'reports.moved_to_folder'))
    } catch (e) {
      toastApiError(e, t('workspace.failed_move_to_folder'))
    }
    void loadFolders()
  }
  const canDropOn = (target: number) => !!drag && (target === UNCATEGORIZED ? drag.from !== null && ownFolder(drag.from) : ownFolder(target))

  const deleteFolder = async (folder: FolderDto) => {
    if (!await confirmDialog({
      title: t('workspace.delete_folder_title', { name: folder.name }), message: t('workspace.delete_folder_message'),
      confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await workspaceApi.deleteFolder(folder.id)
      toast.success(t('workspace.folder_deleted'))
      void loadFolders()
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }

  const rowActions = (r: ReportListItem, folderId: number | null) => (
    <div className="flex items-center gap-0.5">
      <FavoriteButton objectType="REPORT" objectId={r.id} size={16} className="p-1.5" />
      {canEdit && (
        <Link to={`/reports/${r.slug}/edit`} className="btn-ghost p-1.5" title={t('common.edit')} aria-label={t('common.edit')}><Pencil className="w-4 h-4" /></Link>
      )}
      <MoveToFolderMenu objectType="REPORT" objectId={r.id} fromFolderId={folderId} size={16} className="btn-ghost p-1.5" onMoved={loadFolders} />
      {(can('REPORT_SHARE') || canEdit) && (
        <button type="button" onClick={() => setShareReport(r)} className="btn-ghost p-1.5" title={t('common.share')} aria-label={t('common.share')}>
          <Share2 className="w-4 h-4" />
        </button>
      )}
      <ActionMenu actions={[
        { label: t('common.view'), icon: Eye, onClick: () => navigate(`/reports/${r.slug}`) },
        canEdit && { label: t('common.duplicate'), icon: Copy, onClick: () => duplicate(r) },
        can('REPORT_PUBLISH') && r.status === 'DRAFT'
          && { label: t('common.publish'), icon: Send, onClick: () => run(() => reportApi.publish(r.id), t('reports.published')) },
        can('REPORT_PUBLISH') && r.status === 'PUBLISHED'
          && { label: t('common.unpublish'), icon: Undo2, onClick: () => run(() => reportApi.unpublish(r.id), t('reports.unpublished')) },
        canEdit && r.status !== 'ARCHIVED'
          && { label: t('common.archive'), icon: Archive, onClick: () => run(() => reportApi.archive(r.id), t('reports.archived')) },
        canEdit && r.status === 'ARCHIVED'
          && { label: t('reports.restore'), icon: ArchiveRestore, onClick: () => run(() => reportApi.update(r.id, { status: 'DRAFT' }), t('reports.restored')) },
        canEdit && !r.isTemplate && { label: t('templates.mark'), icon: LayoutTemplate, onClick: () => setTemplateReport(r) },
        canEdit && r.isTemplate && { label: t('templates.unmark'), icon: LayoutTemplate, onClick: () => run(() => templateApi.unmarkAsTemplate(r.id), t('templates.unmarked')) },
        canEdit && { label: t('templates.save_to_file'), icon: Download, onClick: () => { saveReportFile(r.id).catch(e => toastApiError(e, t('common.operation_failed'))) } },
        can('REPORT_DELETE') && { label: t('common.delete'), icon: Trash2, danger: true, onClick: () => remove(r) },
      ]} />
    </div>
  )

  const statusBadge = (r: ReportListItem) => (
    <span className={clsx('inline-block text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap', STATUS_BADGE[r.status] ?? STATUS_BADGE.DRAFT)}>
      {t(STATUS_LABEL[r.status] ?? STATUS_LABEL.DRAFT)}
    </span>
  )

  // ── Folder header row (shared by both view modes). Doubles as a drop target. ──
  const folderHeader = (id: number, name: string, count: number, depth: number, folder?: FolderDto) => {
    const open = isExpanded(id)
    const own = folder?.ownerId === userId
    return (
      <div
        onDragOver={e => { if (canDropOn(id)) { e.preventDefault(); setDragOverFolder(id) } }}
        onDragLeave={() => setDragOverFolder(prev => (prev === id ? null : prev))}
        onDrop={e => { e.preventDefault(); void dropOn(id) }}
        className={clsx(
          'flex items-center gap-1 pr-2 border-b border-surface-200 dark:border-dark-surface-100',
          dragOverFolder === id
            ? 'bg-brand-50 dark:bg-brand-900/20 ring-2 ring-inset ring-brand-400'
            : 'hover:bg-surface-100/60 dark:hover:bg-dark-surface-50',
        )}
      >
        <button type="button" onClick={() => toggleFolder(id)} aria-expanded={open} style={{ paddingLeft: 12 + depth * 18 }}
          className="flex items-center gap-2 flex-1 min-w-0 py-2 text-left">
          {open ? <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />}
          {open ? <FolderOpen className="w-4 h-4 text-brand-500 shrink-0" /> : <Folder className="w-4 h-4 text-brand-500 shrink-0" />}
          <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{name}</span>
          <span className="text-xs text-slate-400">({count})</span>
          {folder && !own && <span className="text-xs text-slate-400 truncate">{t('workspace.folder_of_other')}</span>}
        </button>
        {folder && own && (
          <ActionMenu actions={[
            { label: t('reports.add_subfolder'), icon: FolderPlus, onClick: () => setFolderDialog({ parentId: id }) },
            { label: t('workspace.edit_folder'), icon: Pencil, onClick: () => setFolderDialog({ folder }) },
            { label: t('common.delete'), icon: Trash2, danger: true, onClick: () => deleteFolder(folder) },
          ]} />
        )}
      </div>
    )
  }

  const dragProps = (r: ReportListItem, folderId: number | null) => ({
    draggable: true,
    onDragStart: () => setDrag({ reportId: r.id, from: folderId }),
    onDragEnd: () => { setDrag(null); setDragOverFolder(null) },
  })

  const rowGrid = 'grid grid-cols-[minmax(0,1fr)_7rem_12rem] lg:grid-cols-[minmax(0,1fr)_7rem_5.5rem_5.5rem_8rem_12rem] items-center gap-2 pr-2'

  const reportRow = (r: ReportListItem, depth: number, folderId: number | null) => (
    <div key={r.id} {...dragProps(r, folderId)}
      className={clsx(rowGrid, 'py-1.5 border-b border-surface-100 dark:border-dark-surface-100 hover:bg-surface-50 dark:hover:bg-dark-surface-100/40 group',
        drag?.reportId === r.id && 'opacity-50')}>
      <div className="min-w-0 flex items-center gap-2" style={{ paddingLeft: 12 + depth * 18 }}>
        <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0 opacity-0 group-hover:opacity-100 cursor-grab" />
        <span className="text-xs text-slate-400 dark:text-slate-500 font-mono shrink-0">#{r.id}</span>
        <div className="min-w-0">
          <Link dir="auto" draggable={false} to={`/reports/${r.slug}`} title={r.name}
            className="font-medium text-slate-800 dark:text-white hover:text-brand-600 dark:hover:text-brand-400 truncate block">
            {r.name}
          </Link>
          {r.description && <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400 truncate" title={r.description}>{r.description}</p>}
        </div>
      </div>
      <div>{statusBadge(r)}</div>
      <div className="hidden lg:block text-right text-slate-500 dark:text-slate-400 text-sm">{r.widgetCount ?? 0}</div>
      <div className="hidden lg:block text-right text-slate-500 dark:text-slate-400 text-sm">{r.parameterCount ?? 0}</div>
      <div className="hidden lg:block pl-4 text-slate-500 dark:text-slate-400 text-xs" title={formatDateTime(r.updatedAt)}>{formatDate(r.updatedAt)}</div>
      <div className="flex justify-end">{rowActions(r, folderId)}</div>
    </div>
  )

  const reportCard = (r: ReportListItem, folderId: number | null) => (
    <div key={r.id} {...dragProps(r, folderId)}
      className={clsx('card p-4 flex flex-col hover:shadow-md transition-shadow cursor-grab', drag?.reportId === r.id && 'opacity-50')}>
      <div className="flex items-start gap-2 mb-2">
        <div className="flex-1 min-w-0">
          {/* dir="auto": a name or description in another script is cut at its own end */}
          <Link dir="auto" draggable={false} to={`/reports/${r.slug}`} title={r.name}
            className="text-base font-semibold text-slate-800 dark:text-white hover:text-brand-600 dark:hover:text-brand-400 truncate block">
            {r.name}
          </Link>
          <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate" title={r.description}>{r.description || t('reports.no_description')}</p>
        </div>
        {statusBadge(r)}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 mb-3">
        <span className="font-mono">#{r.id}</span>
        <span>{t('reports.widgets_count', { count: r.widgetCount ?? 0 })}</span>
        <span>{t('reports.params_count', { count: r.parameterCount ?? 0 })}</span>
        <span title={formatDateTime(r.updatedAt)}>{formatDate(r.updatedAt)}</span>
      </div>
      <div className="mb-2"><TagManager objectType="REPORT" objectId={r.id} compact /></div>
      <div className="mt-auto -mx-1.5 -mb-1.5">{rowActions(r, folderId)}</div>
    </div>
  )

  const shownIn = (group: number, items: ReportListItem[]) => items.slice(0, limits[group] ?? GROUP_PAGE)
  const moreButton = (group: number, items: ReportListItem[]) => {
    const rest = items.length - (limits[group] ?? GROUP_PAGE)
    return rest > 0 && (
      <div className="py-2 text-center">
        <button type="button" className="btn-ghost" onClick={() => setLimits(prev => ({ ...prev, [group]: (prev[group] ?? GROUP_PAGE) + GROUP_PAGE * 4 }))}>
          {t('reports.show_more', { count: rest })}
        </button>
      </div>
    )
  }
  const cards = (group: number, items: ReportListItem[], folderId: number | null) => items.length > 0 && (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">{shownIn(group, items).map(r => reportCard(r, folderId))}</div>
      {moreButton(group, items)}
    </>
  )

  // ── Recursive folder renderer (both view modes) ──
  const renderFolder = (folder: FolderDto, depth: number) => {
    if (filtering && !folderHasMatches(folder)) return null
    const items = reportsOfFolder(folder.id)
    const children = (folder.children || []).map(c => renderFolder(c, depth + 1))
    const header = folderHeader(folder.id, folder.name, items.length, depth, folder)
    if (viewMode === 'table') {
      return (
        <Fragment key={folder.id}>
          {header}
          {isExpanded(folder.id) && <>{children}{shownIn(folder.id, items).map(r => reportRow(r, depth + 1, folder.id))}{moreButton(folder.id, items)}</>}
        </Fragment>
      )
    }
    return (
      <div key={folder.id}>
        {header}
        {isExpanded(folder.id) && (items.length > 0 || children.length > 0) && (
          <div className="py-3 space-y-3">{children}{cards(folder.id, items, folder.id)}</div>
        )}
      </div>
    )
  }

  const columnHeader = (field: SortField, label: string, className?: string) => {
    const active = sort.field === field
    const Arrow = sort.desc ? ArrowDown : ArrowUp
    return (
      <button type="button" onClick={() => changeSort({ field, desc: active ? !sort.desc : field === 'updatedAt' })}
        className={clsx('inline-flex items-center gap-1 text-left hover:text-slate-800 dark:hover:text-white', active && 'text-slate-800 dark:text-white', className)}>
        {label} {active && <Arrow className="w-3 h-3" />}
      </button>
    )
  }

  const body = () => {
    if (error) return <ErrorState message={error} onRetry={load} />
    if (!reports) return <LoadingSpinner />
    if (reports.length === 0 && folders.length === 0) {
      return (
        <EmptyState
          icon={<FileBarChart className="w-12 h-12" />}
          title={t('reports.no_reports')}
          description={t(canEdit ? 'reports.create_first' : 'reports.none_shared')}
          action={canEdit && <Link to="/reports/new" className="btn-primary"><Plus className="w-4 h-4" /> {t('reports.create_report')}</Link>}
        />
      )
    }
    if (filtering && filtered.length === 0) {
      return (
        <EmptyState icon={<Search className="w-12 h-12" />} title={t('common.no_results')}
          action={<button type="button" className="btn-secondary" onClick={() => setParams({}, { replace: true })}>{t('common.reset_filters')}</button>} />
      )
    }
    // Without folders the only group needs no header
    const showUncategorizedHeader = folders.length > 0
    const uncategorizedHeader = showUncategorizedHeader && folderHeader(UNCATEGORIZED, t('reports.no_folder'), uncategorized.length, 0)
    const uncategorizedOpen = !showUncategorizedHeader || isExpanded(UNCATEGORIZED)
    if (viewMode === 'table') {
      return (
        <div className="card overflow-hidden">
          <div className={clsx(rowGrid, 'py-2 bg-surface-50 dark:bg-dark-surface-100/40 border-b border-surface-200 dark:border-dark-surface-100 text-xs font-medium text-slate-600 dark:text-slate-400')}>
            {columnHeader('name', t('common.name'), 'pl-3')}
            {columnHeader('status', t('common.status'))}
            <span className="hidden lg:block text-right">{t('reports.col_widgets')}</span>
            <span className="hidden lg:block text-right">{t('reports.col_params')}</span>
            {columnHeader('updatedAt', t('reports.col_updated'), 'hidden! lg:inline-flex! pl-4')}
            <span />
          </div>
          {folders.map(f => renderFolder(f, 0))}
          {(uncategorized.length > 0 || drag) && (
            <>
              {uncategorizedHeader}
              {uncategorizedOpen && shownIn(UNCATEGORIZED, uncategorized).map(r => reportRow(r, showUncategorizedHeader ? 1 : 0, null))}
              {uncategorizedOpen && moreButton(UNCATEGORIZED, uncategorized)}
            </>
          )}
        </div>
      )
    }
    return (
      <div className="space-y-2">
        {folders.map(f => renderFolder(f, 0))}
        {(uncategorized.length > 0 || drag) && (
          <div>
            {uncategorizedHeader}
            {uncategorizedOpen && <div className={showUncategorizedHeader ? 'py-3' : undefined}>{cards(UNCATEGORIZED, uncategorized, null)}</div>}
          </div>
        )}
      </div>
    )
  }

  const viewButton = (mode: 'grid' | 'table', label: string, Icon: typeof List) => (
    <button type="button" onClick={() => setView(mode)} title={label} aria-label={label} aria-pressed={viewMode === mode}
      className={clsx('p-2 transition-colors', viewMode === mode
        ? 'bg-brand-600 text-white'
        : 'bg-white dark:bg-dark-surface-50 text-slate-500 dark:text-slate-400 hover:bg-surface-100 dark:hover:bg-dark-surface-100')}>
      <Icon className="w-4 h-4" />
    </button>
  )

  const sortKey = `${sort.field}:${sort.desc ? 'desc' : 'asc'}`

  return (
    <div className="w-full">
      <PageHeader
        title={t('reports.title')}
        actions={
          <>
            <button type="button" onClick={() => setFolderDialog({ parentId: null })} className="btn-secondary">
              <FolderPlus className="w-4 h-4" /> {t('reports.new_folder')}
            </button>
            {canEdit && <Link to="/reports/new" className="btn-primary"><Plus className="w-4 h-4" /> {t('reports.new_report')}</Link>}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="relative flex-1 min-w-48 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input value={search} onChange={e => setFilter('q', e.target.value)} placeholder={t('reports.search_placeholder')}
            aria-label={t('reports.search_placeholder')} className="input pl-9" />
        </div>
        <select value={status} onChange={e => setFilter('status', e.target.value)} className="input w-auto!" aria-label={t('common.status')}>
          <option value="">{t('reports.all_statuses')}</option>
          {Object.keys(STATUS_LABEL).map(s => <option key={s} value={s}>{t(STATUS_LABEL[s])}</option>)}
        </select>
        <select value={sortKey} onChange={e => changeSort(parseSort(e.target.value))} className="input w-auto!" aria-label={t('reports.sort.label')} title={t('reports.sort.label')}>
          {SORTS.map(s => <option key={s.key} value={s.key}>{t(s.label)}</option>)}
          {!SORTS.some(s => s.key === sortKey) && <option value={sortKey}>{t('reports.sort.by_column')}</option>}
        </select>
        <div className="flex items-center rounded-lg border border-surface-300 dark:border-dark-surface-200 overflow-hidden">
          {viewButton('grid', t('reports.view_grid'), LayoutGrid)}
          {viewButton('table', t('reports.view_table'), List)}
        </div>
        {reports && reports.length > 0 && (
          <span className="text-sm text-slate-500 dark:text-slate-400">
            {filtering ? t('reports.found', { count: filtered.length, total: reports.length }) : t('reports.total', { count: reports.length })}
          </span>
        )}
      </div>

      {body()}

      {shareReport && (
        <ShareDialog objectType="REPORT" objectId={shareReport.id} objectName={shareReport.name} onClose={() => setShareReport(null)} />
      )}
      {templateReport && <TemplateDialog report={templateReport} onClose={() => setTemplateReport(null)} onSaved={load} />}
      {folderDialog && (
        <FolderDialog tree={folders} folder={folderDialog.folder} parentId={folderDialog.parentId}
          onClose={() => setFolderDialog(null)} onSaved={loadFolders} />
      )}
    </div>
  )
}
