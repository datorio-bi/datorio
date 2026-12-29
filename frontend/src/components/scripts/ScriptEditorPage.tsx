import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BookOpen, Code2, Copy, Play, Plus, Save, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { scriptApi } from '@/api/scripts'
import type { ScriptExecuteResponse, ScriptExecution, ScriptSummary } from '@/types'
import { usePermissions } from '@/components/auth/usePermissions'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import Tabs from '@/components/common/Tabs'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { formatDateTime, formatNumber } from '@/components/common/dates'
import { useUnsavedGuard } from '@/components/common/useUnsavedGuard'
import JsCodeEditor from './JsCodeEditor'
import ScriptResult from './ScriptResult'
import { parseInput, SAMPLE_INPUT, sampleCode, SCRIPT_TYPES, type ScriptType } from './samples'

interface Draft {
  /** null: not saved yet */
  id: number | null
  name: string
  description: string
  code: string
  scriptType: ScriptType
  /** Library scripts whose functions the code uses */
  libraries: number[]
  /** Other settings of the script, kept as they are */
  config: Record<string, unknown>
}

const PAGE_SIZE = 200
const same = (a: Draft | null, b: Draft | null) => JSON.stringify(a) === JSON.stringify(b)

export default function ScriptEditorPage() {
  const { t } = useTranslation()
  const can = usePermissions()

  const [scripts, setScripts] = useState<ScriptSummary[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState('')

  const [draft, setDraft] = useState<Draft | null>(null)
  const [saved, setSaved] = useState<Draft | null>(null)
  // A new editor for every opened script, so that Undo does not bring back the text of another one
  const [editorKey, setEditorKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const dirty = !same(draft, saved)
  useUnsavedGuard(dirty)

  const [input, setInput] = useState(SAMPLE_INPUT)
  const [inputError, setInputError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<ScriptExecuteResponse | null>(null)
  const [tab, setTab] = useState<'output' | 'history'>('output')
  const [history, setHistory] = useState<ScriptExecution[] | string | null>(null)

  const loadList = useCallback(async () => {
    setListError(null)
    try {
      setScripts((await scriptApi.list({ search: search.trim() || undefined, type: filterType || undefined, size: PAGE_SIZE })).content)
    } catch (e) {
      setListError(apiErrorMessage(e, t('common.failed_to_load')))
    }
  }, [search, filterType, t])
  useEffect(() => {
    const timer = setTimeout(loadList, 250)
    return () => clearTimeout(timer)
  }, [loadList])

  const scriptId = draft?.id ?? null
  useEffect(() => {
    if (tab !== 'history' || !scriptId) return
    let stale = false
    setHistory(null)
    scriptApi.executions(scriptId)
      .then(h => { if (!stale) setHistory(h) })
      .catch(e => { if (!stale) setHistory(apiErrorMessage(e, t('common.failed_to_load'))) })
    return () => { stale = true }
  }, [tab, scriptId, result, t])

  const set = (patch: Partial<Draft>) => setDraft(prev => prev && { ...prev, ...patch })

  const mayLeave = async () => !dirty || confirmDialog({
    title: t('common.discard_title'), message: t('common.discard_message'), confirmText: t('common.discard'), danger: true,
  })

  const show = (next: Draft | null, stored: Draft | null) => {
    setDraft(next)
    setSaved(stored)
    setEditorKey(k => k + 1)
    setResult(null)
    setTab('output')
  }

  const open = async (id: number) => {
    if (id === draft?.id || !await mayLeave()) return
    try {
      const s = await scriptApi.getById(id)
      const next: Draft = {
        id, name: s.name, description: s.description ?? '', code: s.code, scriptType: s.scriptType,
        libraries: Array.isArray(s.config?.libraries) ? s.config.libraries.map(Number) : [], config: s.config ?? {},
      }
      show(next, next)
    } catch (e) {
      toastApiError(e, t('common.failed_to_load'))
    }
  }

  const create = async () => {
    if (!await mayLeave()) return
    const next: Draft = { id: null, name: '', description: '', code: sampleCode('TRANSFORM', t), scriptType: 'TRANSFORM', libraries: [], config: {} }
    // The untouched example is not worth a question when it is left
    show(next, next)
  }

  const duplicate = async () => {
    if (!draft || !await mayLeave()) return
    show({ ...draft, id: null, name: t('scripts.copy_name', { name: draft.name }) }, null)
  }

  const changeType = (scriptType: ScriptType) => {
    if (!draft) return
    const untouched = !draft.code.trim() || draft.code === sampleCode(draft.scriptType, t)
    set({ scriptType, ...(untouched && draft.id === null ? { code: sampleCode(scriptType, t) } : {}) })
  }

  const save = async () => {
    if (!draft || saving) return
    if (!draft.name.trim()) { toast.error(t('scripts.name_required')); return }
    if (!draft.code.trim()) { toast.error(t('scripts.code_required')); return }
    const isLibrary = draft.scriptType === 'LIBRARY'
    const data = {
      name: draft.name.trim(), description: draft.description.trim(), code: draft.code, scriptType: draft.scriptType, isLibrary,
      config: { ...draft.config, libraries: isLibrary ? [] : draft.libraries },
    }
    setSaving(true)
    try {
      const { id } = draft.id ? await scriptApi.update(draft.id, data) : await scriptApi.create(data)
      // The text typed while the request was running stays unsaved
      setSaved({ ...draft, id })
      set({ id })
      toast.success(t('scripts.saved'))
      void loadList()
    } catch (e) {
      toastApiError(e, t('scripts.failed_save'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!draft?.id || !await confirmDialog({
      title: t('scripts.delete_title', { name: draft.name }), message: t('scripts.delete_message'), confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await scriptApi.delete(draft.id)
      show(null, null)
      toast.success(t('common.deleted'))
      void loadList()
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }

  const run = async () => {
    if (!draft || running || !draft.code.trim() || !can('SCRIPT_EXECUTE')) return
    let data
    try {
      data = parseInput(input, t('scripts.input_shape')) ?? undefined
      setInputError(null)
    } catch (e) {
      setInputError(t('scripts.input_invalid', { error: e instanceof Error ? e.message : '' }))
      return
    }
    setRunning(true)
    setResult(null)
    setTab('output')
    try {
      // With an id the server runs the saved text, so an edited script is sent as code
      setResult(await scriptApi.execute({ ...(draft.id && !dirty ? { scriptId: draft.id } : { code: draft.code }), input: data, libraries: draft.libraries }))
    } catch (e) {
      toastApiError(e, t('scripts.execution_failed'))
    } finally {
      setRunning(false)
    }
  }

  const libraryOptions = (scripts ?? []).filter(s => s.isLibrary && s.id !== scriptId)
  const typeName = (type: string) => t(`scripts.type_name.${type}`)
  const label = 'mb-1 text-xs font-medium text-slate-500 dark:text-slate-400'

  return (
    <div className="h-full flex flex-col min-h-[560px]" onKeyDown={e => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); void save() }
    }}>
      <PageHeader title={t('scripts.title')} description={t('scripts.page_desc')}
        actions={<button type="button" onClick={create} className="btn-primary"><Plus className="w-4 h-4" /> {t('scripts.new_script')}</button>} />

      <div className="flex-1 flex flex-col lg:flex-row gap-4 min-h-0">
        <aside className="card p-3 flex flex-col w-full max-h-64 lg:max-h-none lg:w-64 shrink-0">
          <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('common.search')} aria-label={t('scripts.search')} className="input mb-2" />
          <select value={filterType} onChange={e => setFilterType(e.target.value)} aria-label={t('common.type')} className="input mb-2">
            <option value="">{t('sharing.all_types')}</option>
            {SCRIPT_TYPES.map(type => <option key={type} value={type}>{typeName(type)}</option>)}
          </select>
          <div className="flex-1 overflow-y-auto space-y-1">
            {listError ? <ErrorState message={listError} onRetry={loadList} /> : !scripts ? <LoadingSpinner /> : scripts.length === 0 ? (
              <p className="py-6 text-sm text-center text-slate-500 dark:text-slate-400">{t(search || filterType ? 'common.no_results' : 'scripts.no_scripts')}</p>
            ) : scripts.map(s => {
              const Icon = s.isLibrary ? BookOpen : Code2
              return (
                <button key={s.id} type="button" onClick={() => open(s.id)} title={s.description ?? undefined}
                  className={clsx('w-full text-left px-2 py-1.5 rounded-lg border transition-colors', scriptId === s.id
                    ? 'bg-brand-50 dark:bg-brand-900/30 border-brand-200 dark:border-brand-800'
                    : 'border-transparent hover:bg-surface-100 dark:hover:bg-dark-surface-100')}>
                  <span className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                    <Icon className={clsx('w-3.5 h-3.5 shrink-0', s.isLibrary ? 'text-purple-500' : 'text-brand-500')} /> <span className="truncate">{s.name}</span>
                  </span>
                  <span className="block pl-[22px] text-xs text-slate-500 dark:text-slate-400">{typeName(s.scriptType)}</span>
                </button>
              )
            })}
          </div>
        </aside>

        {!draft ? (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState icon={<Code2 className="w-12 h-12" />} title={t(scripts?.length ? 'scripts.choose' : 'scripts.create_first')} />
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <input value={draft.name} onChange={e => set({ name: e.target.value })} placeholder={t('scripts.script_name')} aria-label={t('scripts.script_name')} className="input flex-1 min-w-48" />
              <select value={draft.scriptType} onChange={e => changeType(e.target.value as ScriptType)} aria-label={t('common.type')} title={t(`scripts.type_desc.${draft.scriptType}`)} className="input w-56!">
                {SCRIPT_TYPES.map(type => <option key={type} value={type}>{typeName(type)}</option>)}
              </select>
              {can('SCRIPT_EXECUTE') && (
                <button type="button" onClick={run} disabled={running || !draft.code.trim()} className="btn-secondary" title="Ctrl+Enter"><Play className="w-4 h-4" /> {running ? t('scripts.running') : t('scripts.run')}</button>
              )}
              <button type="button" onClick={save} disabled={saving || (!dirty && draft.id !== null)} className="btn-primary" title="Ctrl+S"><Save className="w-4 h-4" /> {saving ? t('common.saving') : t('scripts.save')}</button>
              {draft.id && (
                <>
                  <button type="button" onClick={duplicate} className="btn-ghost p-2" title={t('common.duplicate')} aria-label={t('common.duplicate')}><Copy className="w-4 h-4" /></button>
                  <button type="button" onClick={remove} className="btn-ghost p-2 text-red-500! dark:text-red-400!" title={t('common.delete')} aria-label={t('common.delete')}><Trash2 className="w-4 h-4" /></button>
                </>
              )}
            </div>
            <input value={draft.description} onChange={e => set({ description: e.target.value })} placeholder={t('common.description')} aria-label={t('common.description')} className="input mb-3" />

            <div className="flex-1 grid grid-cols-1 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4 min-h-0">
              <div className="flex flex-col min-h-64">
                <p className={clsx(label, 'flex justify-between gap-2')}>
                  <span>{t('scripts.code')}</span>
                  {dirty && <span className="text-amber-600 dark:text-amber-400">{t('scripts.unsaved')}</span>}
                </p>
                <div className="flex-1 min-h-0">
                  <JsCodeEditor key={editorKey} value={draft.code} onChange={code => set({ code })} onRun={run} label={t('scripts.code')} />
                </div>
              </div>

              <div className="flex flex-col gap-3 min-h-96 xl:min-h-0">
                <label className="flex-1 flex flex-col min-h-32">
                  <span className={label}>{t('scripts.test_input')}</span>
                  <textarea value={input} spellCheck={false} onChange={e => { setInput(e.target.value); setInputError(null) }}
                    className={clsx('input flex-1 font-mono text-xs! resize-none', inputError && 'border-red-500!')} />
                  {inputError && <span className="mt-1 text-xs text-red-600 dark:text-red-400">{inputError}</span>}
                </label>
                {libraryOptions.length > 0 && draft.scriptType !== 'LIBRARY' && (
                  <fieldset className="text-sm text-slate-700 dark:text-slate-300">
                    <legend className={label}>{t('scripts.use_libraries')}</legend>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 max-h-20 overflow-y-auto">
                      {libraryOptions.map(l => (
                        <label key={l.id} className="flex items-center gap-1.5">
                          <input type="checkbox" checked={draft.libraries.includes(l.id)} onChange={e => set({ libraries: e.target.checked ? [...draft.libraries, l.id] : draft.libraries.filter(x => x !== l.id) })} /> {l.name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
                <div className="flex-1 flex flex-col min-h-40">
                  <Tabs className="mb-2" value={tab} onChange={setTab} tabs={[
                    { id: 'output', label: t('scripts.output') },
                    ...(draft.id ? [{ id: 'history' as const, label: t('scripts.history') }] : []),
                  ]} />
                  <div className="flex-1 overflow-auto p-2 rounded-lg border border-surface-200 dark:border-dark-surface-200 bg-white dark:bg-dark-surface-0">
                    {tab === 'output' ? (
                      running ? <LoadingSpinner /> : result ? <ScriptResult result={result} />
                        : <p className="p-2 text-xs text-slate-500 dark:text-slate-400">{t('scripts.run_to_see_output')}</p>
                    ) : history === null ? <LoadingSpinner /> : typeof history === 'string' ? <p className="p-2 text-xs text-red-600 dark:text-red-400">{history}</p>
                      : history.length === 0 ? <p className="p-2 text-xs text-slate-500 dark:text-slate-400">{t('scripts.no_history')}</p> : (
                        <ul className="divide-y divide-surface-100 dark:divide-dark-surface-100 text-xs text-slate-600 dark:text-slate-300">
                          {history.map(h => (
                            <li key={h.id} className="py-1.5">
                              <span className="flex flex-wrap justify-between gap-x-3">
                                <span className={h.status === 'SUCCESS' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                                  {h.status === 'SUCCESS' ? t('scripts.execution_time', { ms: formatNumber(h.executionMs) }) : t(h.status === 'TIMEOUT' ? 'scripts.timeout' : 'scripts.execution_failed')}
                                </span>
                                <span className="text-slate-500 dark:text-slate-400">{h.executedBy}, {formatDateTime(h.createdAt)}</span>
                              </span>
                              {h.errorMessage && <span className="block break-words text-slate-500 dark:text-slate-400">{h.errorMessage}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
