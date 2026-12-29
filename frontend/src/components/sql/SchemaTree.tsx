import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronRight, Eye, KeyRound, Plus, RefreshCw, Search, Table2, View } from 'lucide-react'
import clsx from 'clsx'
import type { SchemaTable } from '@/api/datasources'
import { formatNumber } from '@/components/common/dates'
import { useSchemaStore } from './schemaStore'

interface Props {
  datasourceId: number
  dialect?: string
  onInsert: (text: string) => void
  onPreview?: (table: SchemaTable) => void
}

const SHOWN = 200
const PLAIN = /^[a-z_][a-z0-9_]*$/
const PLAIN_CLICKHOUSE = /^[a-zA-Z_][a-zA-Z0-9_]*$/

/** Tables and columns of a data source; a click puts the name into the query. */
export default function SchemaTree({ datasourceId, dialect, onInsert, onPreview }: Props) {
  const { t } = useTranslation()
  const entry = useSchemaStore(s => s.entries[datasourceId])
  const load = useSchemaStore(s => s.load)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [shown, setShown] = useState<Record<string, number>>({})

  useEffect(() => { void load(datasourceId) }, [datasourceId, load])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const search = words.length > 0
  const defaultSchema = entry?.defaultSchema ?? ''
  const schemas = useMemo(() => {
    const parts = query.toLowerCase().split(/\s+/).filter(Boolean)
    const groups = new Map<string, Array<{ table: SchemaTable; byColumn: boolean }>>()
    for (const table of entry?.tables ?? []) {
      const name = `${table.schema ?? ''}.${table.name}`.toLowerCase()
      const byName = parts.every(w => name.includes(w))
      const byColumn = !byName && parts.every(w => name.includes(w) || table.columns.some(c => c.name.toLowerCase().includes(w)))
      if (!byName && !byColumn) continue
      const schema = table.schema ?? ''
      if (!groups.has(schema)) groups.set(schema, [])
      groups.get(schema)!.push({ table, byColumn })
    }
    return [...groups].sort(([a], [b]) => (a === defaultSchema ? -1 : b === defaultSchema ? 1 : a.localeCompare(b)))
  }, [entry?.tables, query, defaultSchema])

  const quote = (name: string) => ((dialect === 'CLICKHOUSE' ? PLAIN_CLICKHOUSE : PLAIN).test(name) ? name : `"${name.replace(/"/g, '""')}"`)
  const tableName = (table: SchemaTable) =>
    !table.schema || table.schema === defaultSchema ? quote(table.name) : `${quote(table.schema)}.${quote(table.name)}`
  const isOpen = (key: string, byDefault: boolean) => open[key] ?? byDefault
  const toggle = (key: string, byDefault: boolean) => setOpen(o => ({ ...o, [key]: !(o[key] ?? byDefault) }))

  return (
    <div className="flex flex-col h-full min-h-0 text-xs">
      <div className="flex items-center gap-1 p-2 border-b border-surface-200 dark:border-dark-surface-100">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
          <input
            type="text" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('sql.search_tables')}
            className="input text-xs pl-7 py-1.5"
          />
        </div>
        <button type="button" onClick={() => void load(datasourceId, true)} disabled={entry?.loading} title={t('common.refresh')} className="btn-ghost p-1.5 shrink-0">
          <RefreshCw className={clsx('w-3.5 h-3.5', entry?.loading && 'animate-spin')} />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto py-1" dir="ltr">
        {entry?.error && <p className="px-3 py-2 text-red-600 dark:text-red-400 break-words">{entry.error}</p>}
        {!entry?.error && entry?.loading && entry.tables.length === 0 && <p className="px-3 py-2 text-slate-400">{t('common.loading')}</p>}
        {entry && !entry.loading && !entry.error && schemas.length === 0 && (
          <p className="px-3 py-2 text-slate-400">{search ? t('common.no_results') : t('sql.no_tables')}</p>
        )}
        {schemas.map(([schema, tables]) => {
          const schemaKey = `s:${schema}:${search}`
          const schemaOpen = isOpen(schemaKey, search || schema === defaultSchema || schemas.length === 1)
          const limit = shown[schema] ?? SHOWN
          return (
            <div key={schema}>
              <button type="button" onClick={() => toggle(schemaKey, schemaOpen)}
                className="w-full flex items-center gap-1 px-2 py-1 text-left font-semibold text-slate-600 dark:text-slate-300 hover:bg-surface-100 dark:hover:bg-dark-surface-100">
                {schemaOpen ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                <span className="truncate">{schema || t('sql.tables')}</span>
                <span className="ms-auto font-normal text-slate-400">{tables.length}</span>
              </button>
              {schemaOpen && tables.slice(0, limit).map(({ table, byColumn }) => {
                const key = `t:${schema}.${table.name}:${byColumn}`
                const tableOpen = isOpen(key, byColumn)
                const Icon = table.type.toUpperCase().includes('VIEW') ? View : Table2
                return (
                  <div key={table.name}>
                    <div className="group flex items-center gap-1 pl-4 pr-2 hover:bg-surface-100 dark:hover:bg-dark-surface-100">
                      <button type="button" onClick={() => toggle(key, tableOpen)} title={table.name} className="flex-1 min-w-0 flex items-center gap-1 py-1 text-left text-slate-700 dark:text-slate-200">
                        {tableOpen ? <ChevronDown className="w-3 h-3 shrink-0 text-slate-400" /> : <ChevronRight className="w-3 h-3 shrink-0 text-slate-400" />}
                        <Icon className="w-3.5 h-3.5 shrink-0 text-brand-500" />
                        <span className="truncate">{table.name}</span>
                      </button>
                      {typeof table.rowCountEstimate === 'number' && table.rowCountEstimate > 0 && (
                        <span className="shrink-0 text-[10px] text-slate-400 group-hover:hidden" title={t('sql.rows_estimate')}>{formatNumber(table.rowCountEstimate, 0)}</span>
                      )}
                      <span className="hidden group-hover:flex shrink-0">
                        {onPreview && (
                          <button type="button" onClick={() => onPreview(table)} title={t('sql.preview_table')} className="p-1 text-slate-400 hover:text-brand-600"><Eye className="w-3.5 h-3.5" /></button>
                        )}
                        <button type="button" onClick={() => onInsert(tableName(table))} title={t('sql.insert_name')} className="p-1 text-slate-400 hover:text-brand-600"><Plus className="w-3.5 h-3.5" /></button>
                      </span>
                    </div>
                    {tableOpen && table.columns.map(column => (
                      <button
                        key={column.name} type="button" onClick={() => onInsert(quote(column.name))}
                        title={[column.name, column.type, column.comment].filter(Boolean).join('\n')}
                        className={clsx('w-full flex items-center gap-2 pl-10 pr-2 py-0.5 text-left hover:bg-surface-100 dark:hover:bg-dark-surface-100',
                          search && words.some(w => column.name.toLowerCase().includes(w)) ? 'text-brand-600 dark:text-brand-400' : 'text-slate-600 dark:text-slate-300')}
                      >
                        <span className="truncate">{column.name}</span>
                        {column.isPrimaryKey && <KeyRound className="w-3 h-3 shrink-0 text-amber-500" />}
                        <span className="ms-auto shrink-0 max-w-[45%] truncate text-[10px] text-slate-400">{column.type}</span>
                      </button>
                    ))}
                  </div>
                )
              })}
              {schemaOpen && tables.length > limit && (
                <button type="button" onClick={() => setShown(s => ({ ...s, [schema]: limit + SHOWN }))} className="pl-6 py-1 text-brand-600 dark:text-brand-400 hover:underline">
                  {t('sql.show_more', { count: tables.length - limit })}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
