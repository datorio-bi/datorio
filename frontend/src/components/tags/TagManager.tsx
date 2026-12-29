import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { tagApi, type ObjectTagDto, type TagDto } from '@/api/tagsearch'
import { usePermissions } from '@/components/auth/usePermissions'
import Floating from '@/components/common/Floating'
import { toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { DEFAULT_TAG_COLOR, TAG_CHIP, tagChipStyle } from './tagChip'

interface TagManagerProps {
  objectType: string
  objectId: number
  compact?: boolean
}

const COLORS = [DEFAULT_TAG_COLOR, '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899']

export default function TagManager({ objectType, objectId, compact = false }: TagManagerProps) {
  const { t } = useTranslation()
  const canEdit = usePermissions()('REPORT_EDIT')
  const anchorRef = useRef<HTMLSpanElement>(null)
  const [tags, setTags] = useState<ObjectTagDto[]>([])
  const [allTags, setAllTags] = useState<TagDto[]>([])
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<{ id: number; name: string; color: string } | null>(null)

  useEffect(() => {
    let stale = false
    // Tags are secondary here: without them the object is still shown
    tagApi.getObjectTags(objectType, objectId).then(r => { if (!stale) setTags(r) }).catch(() => {})
    return () => { stale = true }
  }, [objectType, objectId])

  const openPicker = async () => {
    try {
      setAllTags(await tagApi.list())
      setQuery('')
      setEditing(null)
      setOpen(true)
    } catch (e) {
      toastApiError(e, t('tags.failed_load'))
    }
  }

  const countUsage = (tagId: number, delta: number) =>
    setAllTags(prev => prev.map(x => (x.id === tagId ? { ...x, usageCount: x.usageCount + delta } : x)))

  const assignTag = async (tagId: number) => {
    try {
      const assigned = await tagApi.assign(tagId, objectType, objectId)
      setTags(prev => (prev.some(x => x.tagId === assigned.tagId) ? prev : [...prev, assigned]))
      countUsage(tagId, 1)
    } catch (e) {
      toastApiError(e, t('tags.failed_assign'))
    }
  }

  const removeTag = async (tagId: number) => {
    try {
      await tagApi.removeTag(objectType, objectId, tagId)
      setTags(prev => prev.filter(x => x.tagId !== tagId))
      countUsage(tagId, -1)
    } catch (e) {
      toastApiError(e, t('tags.failed_remove'))
    }
  }

  const createAndAssign = async () => {
    const name = query.trim()
    if (!name) return
    try {
      const tag = await tagApi.create(name, COLORS[allTags.length % COLORS.length])
      setAllTags(prev => (prev.some(x => x.id === tag.id) ? prev : [...prev, tag]))
      setQuery('')
      await assignTag(tag.id)
    } catch (e) {
      toastApiError(e, t('tags.failed_create'))
    }
  }

  const saveTag = async () => {
    if (!editing?.name.trim()) return
    try {
      const tag = await tagApi.update(editing.id, { name: editing.name.trim(), color: editing.color })
      setAllTags(prev => prev.map(x => (x.id === tag.id ? tag : x)))
      setTags(prev => prev.map(x => (x.tagId === tag.id ? { ...x, tagName: tag.name, tagColor: tag.color } : x)))
      setEditing(null)
    } catch (e) {
      toastApiError(e, t('common.failed_to_update'))
    }
  }

  const deleteTag = async (tag: TagDto) => {
    setOpen(false)
    if (!await confirmDialog({
      title: t('tags.delete_title', { name: tag.name }), message: t('tags.delete_message', { count: tag.usageCount }),
      confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await tagApi.delete(tag.id)
      setTags(prev => prev.filter(x => x.tagId !== tag.id))
      toast.success(t('common.deleted'))
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }

  const needle = query.trim().toLowerCase()
  const found = allTags.filter(x => x.name.toLowerCase().includes(needle))
  const exact = allTags.some(x => x.name.toLowerCase() === needle)
  const assigned = (id: number) => tags.some(x => x.tagId === id)
  const iconSize = { width: compact ? 10 : 12, height: compact ? 10 : 12 }
  const chip = compact ? 'text-[11px] px-1.5 py-0.5' : 'text-xs px-2 py-0.5'

  return (
    <div className="inline-flex items-center gap-1 flex-wrap max-w-full">
      {tags.map(tag => (
        <span key={tag.tagId} style={tagChipStyle(tag.tagColor)}
          className={clsx('inline-flex items-center gap-1 font-medium max-w-full', TAG_CHIP, chip)}>
          <span className="truncate" title={tag.tagName}>{tag.tagName}</span>
          {canEdit && (
            <button type="button" title={t('tags.remove_tag')} aria-label={t('tags.remove_tag')} className="hover:opacity-70"
              onClick={e => { e.preventDefault(); e.stopPropagation(); void removeTag(tag.tagId) }}>
              <X style={iconSize} />
            </button>
          )}
        </span>
      ))}

      {canEdit && (
        <span ref={anchorRef} className="inline-flex">
          <button type="button" title={t('tags.add_tag')} aria-label={t('tags.add_tag')} aria-expanded={open}
            onClick={e => { e.preventDefault(); e.stopPropagation(); if (open) setOpen(false); else void openPicker() }}
            className={clsx('inline-flex items-center gap-0.5 rounded-full border border-dashed transition-colors',
              'border-slate-300 text-slate-500 hover:border-brand-400 hover:text-brand-500',
              'dark:border-slate-600 dark:text-slate-400 dark:hover:border-brand-400 dark:hover:text-brand-400', chip)}>
            <Plus style={iconSize} /> {(tags.length === 0 || !compact) && t('tags.tag_label')}
          </button>
        </span>
      )}

      {open && (
        <Floating anchorRef={anchorRef} minWidth={270} onClose={() => setOpen(false)}>
          <div className="flex gap-1 p-2 border-b border-surface-200 dark:border-dark-surface-100">
            <input autoFocus value={query} onChange={e => setQuery(e.target.value)} className="input flex-1 py-1.5" placeholder={t('tags.find_or_create')}
              onKeyDown={e => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                if (needle && !exact) void createAndAssign()
                else if (found[0] && !assigned(found[0].id)) void assignTag(found[0].id)
              }} />
            {needle && !exact && <button type="button" onClick={createAndAssign} className="btn-primary px-3 py-1">{t('common.create')}</button>}
          </div>
          <div className="overflow-y-auto p-1">
            {found.length === 0 && (
              <p className="px-3 py-2 text-sm text-slate-400">{t(allTags.length === 0 ? 'tags.no_tags' : 'common.no_results')}</p>
            )}
            {found.map(tag => (editing?.id === tag.id ? (
              <div key={tag.id} className="p-2 my-1 space-y-2 rounded-md bg-surface-50 dark:bg-dark-surface-0/50">
                <input autoFocus className="input py-1.5" value={editing.name} aria-label={t('common.name')}
                  onChange={e => setEditing({ ...editing, name: e.target.value })}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void saveTag() } }} />
                <div className="flex flex-wrap gap-1.5">
                  {COLORS.map(c => (
                    <button key={c} type="button" aria-label={c} aria-pressed={editing.color === c} onClick={() => setEditing({ ...editing, color: c })}
                      className={clsx('w-5 h-5 rounded-full', editing.color === c && 'ring-2 ring-offset-1 ring-brand-500 dark:ring-offset-dark-surface-50')}
                      style={{ backgroundColor: c }} />
                  ))}
                </div>
                <div className="flex justify-end gap-1">
                  <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setEditing(null)}>{t('common.cancel')}</button>
                  <button type="button" className="btn-primary px-2 py-1 text-xs" disabled={!editing.name.trim()} onClick={saveTag}>{t('common.save')}</button>
                </div>
              </div>
            ) : (
              <div key={tag.id} className="flex items-center rounded-md hover:bg-surface-100 dark:hover:bg-dark-surface-100">
                <button type="button" onClick={() => (assigned(tag.id) ? removeTag(tag.id) : assignTag(tag.id))}
                  className="flex items-center gap-2 flex-1 min-w-0 px-2 py-1.5 text-left">
                  <input type="checkbox" readOnly tabIndex={-1} checked={assigned(tag.id)} className="pointer-events-none" />
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: tag.color || '#94a3b8' }} />
                  <span className="flex-1 truncate text-sm text-slate-700 dark:text-slate-200" title={tag.name}>{tag.name}</span>
                  <span className="text-xs text-slate-400" title={t('tags.usage')}>{tag.usageCount}</span>
                </button>
                <button type="button" title={t('common.edit')} aria-label={t('common.edit')} className="p-1.5 text-slate-400 hover:text-brand-600"
                  onClick={() => setEditing({ id: tag.id, name: tag.name, color: tag.color || COLORS[0] })}>
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button type="button" title={t('common.delete')} aria-label={t('common.delete')} className="p-1.5 text-slate-400 hover:text-red-500"
                  onClick={() => deleteTag(tag)}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )))}
          </div>
        </Floating>
      )}
    </div>
  )
}
