import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshCw, Search } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { modelingApi, type DataModelDetail } from '@/api/modeling'
import { datasourceApi, type SchemaTable } from '@/api/datasources'
import Modal from '@/components/common/Modal'
import Switch from '@/components/common/Switch'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ErrorState from '@/components/common/ErrorState'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'

interface Props {
  model: DataModelDetail
  onClose: () => void
  onAdded: (model: DataModelDetail) => void
}

const keyOf = (table: { schema?: string | null; name: string }) => JSON.stringify([table.schema ?? '', table.name])

export default function TablePickerDialog({ model, onClose, onAdded }: Props) {
  const { t } = useTranslation()
  const [tables, setTables] = useState<SchemaTable[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [detect, setDetect] = useState(true)
  const [saving, setSaving] = useState(false)

  const load = useCallback((refresh: boolean) => {
    setTables(null)
    setError(null)
    datasourceApi.fullSchema(model.datasourceId, refresh)
      .then(s => setTables(s.tables)).catch(e => setError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [model.datasourceId, t])
  useEffect(() => load(false), [load])

  const groups = useMemo(() => {
    const present = (table: SchemaTable) => model.tables.some(x => x.tableName === table.name && (!x.tableSchema || x.tableSchema === table.schema))
    const needle = search.trim().toLowerCase()
    const result = new Map<string, SchemaTable[]>()
    for (const table of tables ?? []) {
      if (present(table) || !`${table.schema ?? ''}.${table.name}`.toLowerCase().includes(needle)) continue
      const schema = table.schema ?? ''
      result.set(schema, [...(result.get(schema) ?? []), table])
    }
    return [...result].sort(([a], [b]) => a.localeCompare(b))
  }, [tables, search, model.tables])

  const toggle = (keys: string[], on: boolean) => setChosen(prev => {
    const next = new Set(prev)
    keys.forEach(k => (on ? next.add(k) : next.delete(k)))
    return next
  })

  const save = async () => {
    if (chosen.size === 0 || saving) return
    setSaving(true)
    const bySchema = new Map<string, string[]>()
    for (const table of tables ?? []) {
      if (chosen.has(keyOf(table))) bySchema.set(table.schema ?? '', [...(bySchema.get(table.schema ?? '') ?? []), table.name])
    }
    let result: DataModelDetail | null = null
    try {
      // One request per schema; relationships are looked for when all the tables are there
      const entries = [...bySchema]
      for (const [i, [schema, tableNames]] of entries.entries()) {
        result = await modelingApi.autoImport(model.id, { tableNames, tableSchema: schema || undefined, detectRelationships: detect && i === entries.length - 1 })
      }
      toast.success(t('models.tables_added', { count: result!.tables.length - model.tables.length }))
      onAdded(result!)
      onClose()
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
      if (result) onAdded(result)
      setSaving(false)
    }
  }

  return (
    <Modal title={t('models.add_tables')} description={model.datasourceName} size="lg" onClose={onClose} onSubmit={save}
      footer={
        <>
          <div className="me-auto"><Switch checked={detect} onChange={setDetect} label={t('models.detect_relationships')} /></div>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={chosen.size === 0 || saving}>
            {saving ? t('common.saving') : chosen.size ? t('models.add_n_tables', { count: chosen.size }) : t('common.add')}
          </button>
        </>
      }>
      <div className="flex gap-2 mb-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input className="input pl-9" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('models.search_tables')} aria-label={t('models.search_tables')}
            onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} />
        </div>
        <button type="button" className="btn-ghost p-2" disabled={!tables && !error} onClick={() => load(true)} title={t('models.refresh_tables')} aria-label={t('models.refresh_tables')}><RefreshCw className="w-4 h-4" /></button>
      </div>
      <div className="h-80 overflow-y-auto rounded-lg border border-surface-200 dark:border-dark-surface-100">
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : !tables ? <LoadingSpinner /> : groups.length === 0 ? (
          <p className="py-10 text-sm text-center text-slate-500 dark:text-slate-400">{t(search ? 'common.no_results' : 'models.no_more_tables')}</p>
        ) : groups.map(([schema, list]) => {
          const keys = list.map(keyOf)
          const all = keys.every(k => chosen.has(k))
          return (
            <div key={schema}>
              <label className="sticky top-0 flex items-center gap-2 px-3 py-2 text-xs font-semibold bg-surface-100 dark:bg-dark-surface-100 text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={all} onChange={e => toggle(keys, e.target.checked)} /> {schema || t('models.no_schema')} ({list.length})
              </label>
              {list.map(table => {
                const key = keyOf(table)
                return (
                  <label key={key} className={clsx('flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer text-slate-700 dark:text-slate-200', chosen.has(key) ? 'bg-brand-50 dark:bg-brand-900/20' : 'hover:bg-surface-50 dark:hover:bg-dark-surface-100')}>
                    <input type="checkbox" checked={chosen.has(key)} onChange={e => toggle([key], e.target.checked)} />
                    <span className="flex-1 min-w-0 truncate" title={table.name}>{table.name}</span>
                    {table.type.toUpperCase().includes('VIEW') && <span className="text-xs text-slate-500 dark:text-slate-400">{t('models.view')}</span>}
                    <span className="text-xs text-slate-500 dark:text-slate-400">{t('models.columns_count', { count: table.columns.length })}</span>
                  </label>
                )
              })}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
