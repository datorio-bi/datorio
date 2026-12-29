import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bookmark, MoreVertical, Plus, RefreshCw, Star, StarOff, Trash2, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { bookmarkApi } from '@/api/advanced'
import { usePermissions } from '@/components/auth/usePermissions'
import { toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import Modal from '@/components/common/Modal'
import { useAuthStore } from '@/store/authStore'
import type { BookmarkItem, ReportParameter } from '@/types'
import { effectiveParams } from '@/utils/reportParams'
import Popover from './Popover'

interface Props {
  reportId: number
  currentParameters: Record<string, unknown>
  parameters: ReportParameter[]
  onApplyBookmark: (params: Record<string, unknown>) => void
}

/** Earlier versions kept a hash of the user name as the owner of a bookmark instead of the user id */
function legacyOwnerId(username: string): number {
  let hash = 0
  for (let i = 0; i < username.length; i++) hash = (Math.imul(31, hash) + username.charCodeAt(i)) | 0
  return hash
}

export default function BookmarkBar({ reportId, currentParameters, parameters, onApplyBookmark }: Props) {
  const { t } = useTranslation()
  const user = useAuthStore(s => s.user)
  const can = usePermissions()
  const canEditReports = can(['REPORT_EDIT', 'SYSTEM_ADMIN'])
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([])
  const [menu, setMenu] = useState<{ bookmark: BookmarkItem; anchor: HTMLElement } | null>(null)
  const [showSave, setShowSave] = useState(false)

  const load = useCallback(() => {
    bookmarkApi.listForReport(reportId).then(setBookmarks).catch(() => {})
  }, [reportId])
  useEffect(load, [load])

  const isOwn = (b: BookmarkItem) => !!user && (b.createdBy === user.id || b.createdBy === legacyOwnerId(user.username))
  const canChange = (b: BookmarkItem) => isOwn(b) || (b.isShared && canEditReports)

  // The bookmark whose values are on the page now
  const asKey = (values: Record<string, unknown>) =>
    JSON.stringify(Object.entries(effectiveParams(parameters, values)).map(([k, v]) => [k, String(v ?? '')]).filter(([, v]) => v !== '').sort())
  const current = asKey(currentParameters)

  const change = async (request: Promise<unknown>, done: string, failed: string) => {
    setMenu(null)
    try {
      await request
      toast.success(done)
      load()
    } catch (err) {
      toastApiError(err, failed)
    }
  }
  const remove = async (b: BookmarkItem) => {
    setMenu(null)
    if (!await confirmDialog({ title: t('bookmarks.delete_confirm'), message: b.name, confirmText: t('common.delete'), danger: true })) return
    await change(bookmarkApi.delete(b.id), t('bookmarks.deleted'), t('bookmarks.failed_delete'))
  }

  const item = (Icon: LucideIcon, label: string, action: () => void, danger = false) => (
    <button type="button" onClick={action} className={clsx(
      'w-full flex items-center gap-2.5 px-3 py-2 text-sm text-start hover:bg-surface-50 dark:hover:bg-dark-surface-100',
      danger ? 'text-red-600 dark:text-red-400' : 'text-slate-700 dark:text-slate-200',
    )}>
      <Icon className="w-4 h-4 shrink-0" /> {label}
    </button>
  )

  return (
    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
      {bookmarks.map(b => {
        const active = asKey(b.parameters) === current
        return (
          <span key={b.id} className={clsx(
            'inline-flex items-center h-8 rounded-lg border text-xs max-w-64',
            active
              ? 'bg-brand-50 border-brand-300 text-brand-700 dark:bg-brand-900 dark:border-brand-700 dark:text-brand-200'
              : 'bg-white border-surface-200 text-slate-600 dark:bg-dark-surface-50 dark:border-dark-surface-100 dark:text-slate-300',
          )}>
            <button type="button" onClick={() => onApplyBookmark(b.parameters)} title={b.isShared ? `${b.name} (${t('bookmarks.shared')})` : b.name}
              className={clsx('min-w-0 h-full flex items-center gap-1.5 ps-2.5 hover:text-brand-600 dark:hover:text-brand-300', canChange(b) ? 'pe-1' : 'pe-2.5')}>
              {b.isDefault
                ? <Star className="w-3.5 h-3.5 shrink-0 text-amber-500 fill-amber-500" />
                : <Bookmark className="w-3.5 h-3.5 shrink-0 text-slate-400" />}
              <span className="truncate">{b.name}</span>
              {b.isShared && <Users className="w-3.5 h-3.5 shrink-0 text-slate-400" />}
            </button>
            {canChange(b) && (
              <button type="button" aria-haspopup="menu" title={t('common.actions')} aria-label={t('common.actions')}
                onClick={e => setMenu(m => m?.bookmark.id === b.id ? null : { bookmark: b, anchor: e.currentTarget })}
                className="h-full pe-1.5 ps-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-100">
                <MoreVertical className="w-3.5 h-3.5" />
              </button>
            )}
          </span>
        )
      })}

      <button type="button" onClick={() => setShowSave(true)} title={t('bookmarks.save')}
        className="h-8 text-xs px-2.5 rounded-lg border border-dashed border-surface-300 dark:border-dark-surface-200 text-slate-500 dark:text-slate-400 hover:text-brand-600 hover:border-brand-300 dark:hover:text-brand-300 transition-colors flex items-center gap-1">
        <Plus className="w-3.5 h-3.5" /> {t('bookmarks.save')}
      </button>

      {menu && (
        <Popover key={menu.bookmark.id} anchor={menu.anchor} onClose={() => setMenu(null)} minWidth={250} className="py-1">
          {(!menu.bookmark.isShared || canEditReports) && (menu.bookmark.isDefault
            ? item(StarOff, t('bookmarks.unset_default'), () => change(bookmarkApi.update(menu.bookmark.id, { isDefault: false }), t('common.saved'), t('bookmarks.failed_update')))
            : item(Star, t('bookmarks.set_default'), () => change(bookmarkApi.update(menu.bookmark.id, { isDefault: true }), t('common.saved'), t('bookmarks.failed_update'))))}
          {item(RefreshCw, t('bookmarks.overwrite'), () => change(bookmarkApi.update(menu.bookmark.id, { parameters: currentParameters }), t('bookmarks.saved'), t('bookmarks.failed_update')))}
          {item(Trash2, t('common.delete'), () => remove(menu.bookmark), true)}
        </Popover>
      )}

      {showSave && (
        <SaveDialog reportId={reportId} currentParameters={currentParameters} canEditReports={canEditReports}
          onClose={() => setShowSave(false)} onSaved={() => { setShowSave(false); load() }} />
      )}
    </div>
  )
}

function SaveDialog({ reportId, currentParameters, canEditReports, onClose, onSaved }: {
  reportId: number; currentParameters: Record<string, unknown>; canEditReports: boolean; onClose: () => void; onSaved: () => void
}) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [isShared, setShared] = useState(false)
  const [isDefault, setDefault] = useState(false)
  const [saving, setSaving] = useState(false)
  // A default for everybody is set by those who edit reports
  const defaultAllowed = !isShared || canEditReports

  const save = async () => {
    if (!name.trim()) { toast.error(t('bookmarks.enter_name')); return }
    setSaving(true)
    try {
      const created = await bookmarkApi.create({ reportId, name: name.trim(), parameters: currentParameters, isShared })
      if (isDefault && defaultAllowed) await bookmarkApi.update(created.id, { isDefault: true })
      toast.success(t('bookmarks.saved'))
      onSaved()
    } catch (err) {
      toastApiError(err, t('bookmarks.failed_save'))
    } finally {
      setSaving(false)
    }
  }

  const checkbox = 'flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300'
  return (
    <Modal title={t('bookmarks.save')} description={t('bookmarks.save_hint')} size="sm" onClose={onClose} onSubmit={save}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-secondary">{t('common.cancel')}</button>
          <button type="submit" disabled={saving} className="btn-primary"><Bookmark className="w-4 h-4" /> {t('common.save')}</button>
        </>
      }>
      <div className="space-y-3">
        <input value={name} onChange={e => setName(e.target.value)} maxLength={200} className="input"
          placeholder={t('bookmarks.bookmark_name')} aria-label={t('bookmarks.bookmark_name')} />
        <label className={checkbox}>
          <input type="checkbox" className="accent-brand-600" checked={isShared} onChange={e => setShared(e.target.checked)} />
          {t('bookmarks.share_all')}
        </label>
        <label className={clsx(checkbox, !defaultAllowed && 'opacity-50')}>
          <input type="checkbox" className="accent-brand-600" checked={isDefault && defaultAllowed} disabled={!defaultAllowed} onChange={e => setDefault(e.target.checked)} />
          {t('bookmarks.open_by_default')}
        </label>
      </div>
    </Modal>
  )
}
