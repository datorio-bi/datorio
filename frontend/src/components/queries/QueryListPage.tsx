import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Copy, History, Pencil, Plus, Save, Search, Star, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { create } from 'zustand'
import type { SavedQuery, SavedQueryListItem } from '@/types'
import { queryApi } from '@/api/queries'
import { usePermissions } from '@/components/auth/usePermissions'
import { confirmDialog } from '@/components/common/confirmStore'
import { toastApiError } from '@/components/common/apiError'
import { formatRelative } from '@/components/common/dates'
import { useUnsavedGuard } from '@/components/common/useUnsavedGuard'
import SqlWorkbench from '@/components/sql/SqlWorkbench'
import { useDatasourceStore } from '@/components/sql/schemaStore'
import { QueryNameDialog, QueryVersionsDialog } from './QueryDialogs'

// The text that is not a saved query stays while the user visits other pages
const useScratch = create<{ sql: string; datasourceId: number | null }>(() => ({ sql: '', datasourceId: null }))

export default function QueryListPage() {
  const { t } = useTranslation()
  const can = usePermissions()
  const canSave = can('QUERY_SAVE')
  const [address, setAddress] = useSearchParams()
  const openId = Number(address.get('id')) || null
  const scratch = useScratch()
  const datasources = useDatasourceStore(s => s.items)

  const [queries, setQueries] = useState<SavedQueryListItem[] | null>(null)
  const [search, setSearch] = useState('')
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [current, setCurrent] = useState<SavedQuery | null>(null)
  const [draft, setDraft] = useState('')
  const [dialog, setDialog] = useState<'save' | 'edit' | 'versions' | null>(null)
  const [saving, setSaving] = useState(false)
  const wanted = useRef<number | null>(null)

  const dirty = !!current && draft !== current.sqlText
  const sql = current ? draft : scratch.sql
  const datasourceId = current ? current.datasourceId : scratch.datasourceId ?? datasources[0]?.id ?? null
  useUnsavedGuard(dirty && canSave)

  const reload = useCallback(() => queryApi.listAll().then(setQueries).catch(err => {
    setQueries(q => q ?? [])
    toastApiError(err, t('common.failed_to_load'))
  }), [t])
  useEffect(() => { void reload() }, [reload])

  const show = (query: SavedQuery | null) => {
    setCurrent(query)
    setDraft(query?.sqlText ?? '')
  }

  useEffect(() => {
    wanted.current = openId
    if (!openId) { show(null); return }
    if (current?.id === openId) return
    queryApi.get(openId)
      .then(query => { if (wanted.current === openId) show(query) })
      .catch(err => {
        if (wanted.current !== openId) return
        toastApiError(err, t('common.failed_to_load'))
        setAddress({}, { replace: true })
      })
  }, [openId]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = (id: number | null) => setAddress(id ? { id: String(id) } : {})

  const accept = (query: SavedQuery) => {
    show(query)
    void reload()
  }

  const save = useCallback(async () => {
    if (!canSave || saving) return
    if (!current) { if (sql.trim()) setDialog('save'); return }
    if (!dirty) return
    setSaving(true)
    try {
      const next = await queryApi.update(current.id, { sqlText: draft, queryMode: 'RAW' })
      // Typing may go on while the request runs
      setCurrent(next)
      toast.success(t('queries.updated'))
      void reload()
    } catch (err) {
      toastApiError(err, t('queries.update_failed'))
    } finally { setSaving(false) }
  }, [canSave, saving, current, dirty, draft, sql, reload, t])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); void save() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [save])

  const createQuery = async (name: string, description: string) => {
    if (!datasourceId) return
    const query = await queryApi.create({ name, description: description || undefined, datasourceId, sqlText: sql })
    toast.success(t('queries.saved_success'))
    if (!current) useScratch.setState({ sql: '' })
    accept(query)
    wanted.current = query.id
    // The guard of the previous text is removed on the next render
    window.setTimeout(() => setAddress({ id: String(query.id) }, { replace: true }))
  }

  const rename = async (name: string, description: string) => {
    if (!current) return
    const next = await queryApi.update(current.id, { name, description })
    setCurrent({ ...next })
    toast.success(t('queries.updated'))
    void reload()
  }

  const remove = async (query: SavedQueryListItem) => {
    if (!await confirmDialog({
      title: t('queries.delete_confirm', { name: query.name }), message: t('queries.delete_note'), confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await queryApi.delete(query.id)
      toast.success(t('queries.deleted'))
      setQueries(list => list?.filter(q => q.id !== query.id) ?? null)
      if (current?.id === query.id) { show(null); window.setTimeout(() => setAddress({}, { replace: true })) }
    } catch (err) { toastApiError(err, t('queries.delete_failed')) }
  }

  const toggleFavorite = async (id: number) => {
    try {
      const { isFavorite } = await queryApi.toggleFavorite(id)
      setQueries(list => list?.map(q => (q.id === id ? { ...q, isFavorite } : q)) ?? null)
    } catch (err) { toastApiError(err, t('common.operation_failed')) }
  }

  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    return (queries ?? [])
      .filter(q => (!onlyFavorites || q.isFavorite) && words.every(w => `${q.name} ${q.description ?? ''} ${q.datasourceName}`.toLowerCase().includes(w)))
      .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || a.name.localeCompare(b.name))
  }, [queries, search, onlyFavorites])

  const smallButton = 'btn-ghost px-2.5 py-1.5 text-xs'
  return (
    <div className="flex h-full min-h-[480px] gap-4">
      <aside className="card w-72 shrink-0 flex flex-col min-h-0 overflow-hidden">
        <div className="p-3 space-y-2 border-b border-surface-200 dark:border-dark-surface-100">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-base font-semibold text-slate-800 dark:text-white">{t('queries.title')}</h1>
            <button type="button" onClick={() => open(null)} className="btn-primary px-2.5 py-1.5 text-xs"><Plus className="w-3.5 h-3.5" /> {t('queries.new')}</button>
          </div>
          <div className="flex items-center gap-1">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('common.search')} className="input pl-8 py-1.5" />
            </div>
            <button type="button" onClick={() => setOnlyFavorites(v => !v)} aria-pressed={onlyFavorites} title={t('queries.only_favorites')} className="btn-ghost p-1.5">
              <Star className={clsx('w-4 h-4', onlyFavorites && 'text-amber-500 fill-amber-500')} />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-1.5">
          {queries === null && <p className="p-3 text-sm text-slate-400">{t('common.loading')}</p>}
          {queries?.length === 0 && <p className="p-3 text-sm text-slate-400">{t('queries.save_to_see')}</p>}
          {!!queries?.length && shown.length === 0 && <p className="p-3 text-sm text-slate-400">{t('common.no_results')}</p>}
          {shown.map(q => (
            <div key={q.id} className={clsx('group flex items-start gap-1 rounded-lg pr-1', q.id === current?.id ? 'bg-brand-50 dark:bg-brand-900/30' : 'hover:bg-surface-100 dark:hover:bg-dark-surface-100')}>
              <button type="button" onClick={() => void toggleFavorite(q.id)} title={t('queries.favorite')} className="p-2 pr-0.5 pt-2.5">
                <Star className={clsx('w-3.5 h-3.5', q.isFavorite ? 'text-amber-500 fill-amber-500' : 'text-slate-300 dark:text-slate-600 hover:text-amber-400')} />
              </button>
              <button type="button" onClick={() => open(q.id)} title={q.description || q.name} className="flex-1 min-w-0 py-2 pl-1 text-left">
                <span className="block text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{q.name}</span>
                <span className="block text-xs text-slate-400 truncate">
                  {q.datasourceName}{q.lastExecutedAt && ` - ${formatRelative(q.lastExecutedAt)}`}
                </span>
              </button>
              {canSave && (
                <button type="button" onClick={() => void remove(q)} title={t('common.delete')} className="p-1.5 mt-1.5 rounded-md text-slate-400 hover:text-red-600 opacity-0 group-hover:opacity-100 focus:opacity-100">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </aside>

      <section className="card flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-surface-200 dark:border-dark-surface-100">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-white">
              <span className="truncate">{current?.name ?? t('queries.new_title')}</span>
              {dirty && canSave && <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-normal bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">{t('designer.unsaved_changes')}</span>}
            </h2>
            {current?.description && <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{current.description}</p>}
          </div>
          <div className="ms-auto shrink-0 flex items-center gap-1">
            {current && canSave && <button type="button" onClick={() => setDialog('edit')} className={smallButton}><Pencil className="w-3.5 h-3.5" /> {t('queries.rename')}</button>}
            {current && <button type="button" onClick={() => setDialog('versions')} className={smallButton}><History className="w-3.5 h-3.5" /> {t('queries.versions')}</button>}
            {current && canSave && <button type="button" onClick={() => setDialog('save')} className={smallButton}><Copy className="w-3.5 h-3.5" /> {t('queries.save_as')}</button>}
            {canSave && (
              <button type="button" onClick={() => void save()} disabled={saving || !sql.trim() || !datasourceId || (!!current && !dirty)} title="Ctrl+S" className="btn-primary px-3 py-1.5 text-xs">
                <Save className="w-3.5 h-3.5" /> {saving ? t('common.saving') : t('common.save')}
              </button>
            )}
          </div>
        </div>
        <div className="flex-1 min-h-0">
          <SqlWorkbench
            key={current?.id ?? 'new'} sql={sql} datasourceId={datasourceId} exportName={current?.name} savedQuery={current ?? undefined}
            onSqlChange={text => (current ? setDraft(text) : useScratch.setState({ sql: text }))}
            onDatasourceChange={current ? undefined : id => useScratch.setState({ datasourceId: id })}
          />
        </div>
      </section>

      {dialog === 'save' && (
        <QueryNameDialog
          title={current ? t('queries.save_as') : t('queries.save_query')} onSave={createQuery} onClose={() => setDialog(null)}
          name={current ? `${current.name} ${t('reports.copy_suffix')}` : ''} description={current?.description}
        />
      )}
      {dialog === 'edit' && current && (
        <QueryNameDialog title={t('queries.edit_query')} name={current.name} description={current.description} onSave={rename} onClose={() => setDialog(null)} />
      )}
      {dialog === 'versions' && current && (
        <QueryVersionsDialog
          query={current} canRestore={canSave} dialect={datasources.find(d => d.id === current.datasourceId)?.type}
          onRestored={accept} onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}
