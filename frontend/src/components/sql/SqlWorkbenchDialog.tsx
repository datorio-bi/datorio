import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import type { QueryResult } from '@/types'
import { confirmDialog, useConfirmStore } from '@/components/common/confirmStore'
import SqlWorkbench from './SqlWorkbench'
import type { WorkbenchParameter } from './SqlWorkbench'

interface Props {
  title: string
  sql: string
  datasourceId: number | null
  /** The data source can be changed; otherwise it is only shown. */
  canChangeDatasource?: boolean
  parameters?: WorkbenchParameter[]
  runOnOpen?: boolean
  /** Without it the window only runs queries. The result is the last one of exactly this text, if it was run. */
  onApply?: (sql: string, datasourceId: number | null, result?: QueryResult) => void
  onClose: () => void
}

/** The SQL workbench over the whole window. The text stays a draft until it is applied. */
export default function SqlWorkbenchDialog({ title, sql, datasourceId, canChangeDatasource = false, parameters, runOnOpen, onApply, onClose }: Props) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(sql)
  const [source, setSource] = useState(datasourceId)
  const [applied, setApplied] = useState({ sql, source: datasourceId })
  const lastRun = useRef<{ sql: string; result: QueryResult } | null>(null)
  const dirty = !!onApply && (draft !== applied.sql || source !== applied.source)

  // SQL without a data source cannot run
  const canApply = !!source || !draft.trim()

  const apply = () => {
    if (!onApply || !canApply) return
    if (dirty) onApply(draft, source, lastRun.current?.sql === draft ? lastRun.current.result : undefined)
    setApplied({ sql: draft, source })
  }
  const close = async () => {
    if (dirty && !await confirmDialog({
      title: t('common.discard_title'), message: t('common.discard_message'), confirmText: t('common.discard'), danger: true,
    })) return
    onClose()
  }

  const actions = useRef({ apply, close })
  useEffect(() => { actions.current = { apply, close } })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useConfirmStore.getState().request) return
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault()
        e.stopImmediatePropagation()
        actions.current.apply()
      } else if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        void actions.current.close()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return createPortal(
    <div className="fixed inset-0 z-[45] flex p-2 sm:p-4 bg-black/50" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex-1 min-w-0 flex flex-col rounded-xl overflow-hidden shadow-2xl border border-surface-200 dark:border-dark-surface-100 bg-white dark:bg-dark-surface-50">
        <div className="flex items-center gap-3 px-4 py-2.5 border-b border-surface-200 dark:border-dark-surface-100">
          <h2 className="min-w-0 truncate text-base font-semibold text-slate-800 dark:text-white">{title}</h2>
          {dirty && <span className="shrink-0 px-2 py-0.5 rounded-full text-xs bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">{t('sql.not_applied')}</span>}
          <div className="ms-auto flex items-center gap-2 shrink-0">
            {onApply && (
              <button type="button" onClick={() => { apply(); onClose() }} disabled={!dirty || !canApply} title={canApply ? 'Ctrl+S' : t('designer.select_datasource_first')} className="btn-primary px-3 py-1.5">{t('sql.apply')}</button>
            )}
            <button type="button" onClick={() => void close()} title={t('common.close')} aria-label={t('common.close')} className="btn-ghost p-1.5"><X className="w-5 h-5" /></button>
          </div>
        </div>
        <div className="flex-1 min-h-0">
          <SqlWorkbench
            sql={draft} onSqlChange={setDraft} datasourceId={source} onDatasourceChange={canChangeDatasource ? setSource : undefined}
            parameters={parameters} runOnOpen={runOnOpen} autoFocus exportName={title}
            onResult={(result, text) => { lastRun.current = { sql: text, result } }}
          />
        </div>
      </div>
    </div>,
    document.body,
  )
}
