import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Code2, Loader2, RefreshCw } from 'lucide-react'
import clsx from 'clsx'
import { useDatasourceStore } from '@/components/sql/schemaStore'
import SqlWorkbenchDialog from '@/components/sql/SqlWorkbenchDialog'
import { useDesignerStore } from '@/store/useDesignerStore'
import type { QueryResult } from '@/types'
import type { DataSource } from '../model'
import { usePreviews, type Preview } from '../previewStore'
import { iconButton } from '../ui'
import { useSuggestedDatasource } from './suggestedDatasource'

interface Props {
  title: string
  sql: string
  datasourceId: number | null | undefined
  /** What a click on the text does */
  action: string
  onApply: (sql: string, datasourceId: number | null, result?: QueryResult) => void
}

/** The text of a query; a click opens it in the SQL workbench */
export default function SqlSource({ title, sql, datasourceId, action, onApply }: Props) {
  const { t } = useTranslation()
  const parameters = useDesignerStore(s => s.parameters)
  const datasource = useDatasourceStore(s => s.items.find(d => d.id === datasourceId))
  const suggested = useSuggestedDatasource()
  const [editing, setEditing] = useState(false)
  useEffect(() => { void useDatasourceStore.getState().load() }, [])

  return (
    <>
      <button
        type="button" onClick={() => setEditing(true)}
        className="w-full text-left rounded-lg border border-surface-300 dark:border-dark-surface-200 bg-surface-50 dark:bg-dark-surface-0/40 hover:border-brand-400 dark:hover:border-brand-500"
      >
        {sql.trim()
          ? <pre className="p-2 max-h-32 overflow-hidden text-xs leading-4 whitespace-pre-wrap break-words text-slate-700 dark:text-slate-300">{sql}</pre>
          : <span className="flex items-center gap-2 p-3 text-xs text-slate-500 dark:text-slate-400"><Code2 className="w-4 h-4 shrink-0" /> {t('designer.sql_empty')}</span>}
        <span className="flex items-center gap-2 px-2 py-1.5 border-t border-surface-200 dark:border-dark-surface-100 text-xs text-slate-500 dark:text-slate-400">
          <span className="flex-1 truncate">{datasource?.name}</span>
          <span className="shrink-0 font-medium text-brand-600 dark:text-brand-400">{action}</span>
        </span>
      </button>
      {editing && (
        <SqlWorkbenchDialog
          title={title} sql={sql} datasourceId={datasourceId ?? suggested} canChangeDatasource
          parameters={parameters.map(p => ({ name: p.name, label: p.label, paramType: p.paramType, value: p.defaultValue }))}
          onApply={onApply} onClose={() => setEditing(false)}
        />
      )}
    </>
  )
}

/** How the last run of the query ended, with a button that runs it again */
export function PreviewState({ source, preview }: { source: DataSource; preview: Preview | undefined }) {
  const { t } = useTranslation()
  const reload = () => usePreviews.getState().load(source, useDesignerStore.getState().parameters, true)
  const loading = !preview || preview.loading
  const text = loading ? t('common.loading')
    : preview.error ?? t('designer.preview_state', { rows: preview.data?.rows.length ?? 0, columns: preview.data?.columns.length ?? 0 })
  const failed = !loading && !!preview.error
  return (
    <div className="flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400">
      {loading && <Loader2 className="w-3.5 h-3.5 mt-1.5 shrink-0 animate-spin" />}
      {failed && <AlertTriangle className="w-3.5 h-3.5 mt-1.5 shrink-0 text-red-500" />}
      <span className={clsx('flex-1 min-w-0 py-1 break-words', failed && 'text-red-600 dark:text-red-400')}>{text}</span>
      <button type="button" onClick={reload} title={t('common.refresh')} aria-label={t('common.refresh')} className={iconButton}><RefreshCw className="w-3.5 h-3.5" /></button>
    </div>
  )
}
