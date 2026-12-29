import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, AlertTriangle, AlignLeft, Copy, Download, History, Loader2, PanelLeft, Play, Square } from 'lucide-react'
import clsx from 'clsx'
import axios from 'axios'
import toast from 'react-hot-toast'
import type { QueryResult } from '@/types'
import type { SchemaTable } from '@/api/datasources'
import { datasourceApi } from '@/api/datasources'
import { queryApi } from '@/api/queries'
import SqlCodeEditor from '@/components/common/SqlCodeEditor'
import type { SqlEditorHandle } from '@/components/common/SqlCodeEditor'
import SearchSelect from '@/components/common/SearchSelect'
import { apiErrorMessage } from '@/components/common/apiError'
import { formatNumber, formatRelative } from '@/components/common/dates'
import { copyText } from '@/utils/clipboard'
import { copyRows, downloadCsv, downloadXlsx } from '@/utils/exportRows'
import ResultGrid from './ResultGrid'
import SchemaTree from './SchemaTree'
import { useQueryHistory } from './historyStore'
import { useDatasourceStore, useSchemaStore } from './schemaStore'
import { extractSqlParams, formatSql, locateSqlError } from './sqlText'
import { useSplit } from './useSplit'

export interface WorkbenchParameter {
  name: string
  label?: string
  paramType?: string
  value?: string
}

interface Props {
  sql: string
  onSqlChange: (sql: string) => void
  datasourceId: number | null
  /** Without it the data source cannot be changed. */
  onDatasourceChange?: (id: number) => void
  /** Filters of the report: their values fill the parameters of the query. */
  parameters?: WorkbenchParameter[]
  /** The saved query the text belongs to: running it unchanged counts as its execution. */
  savedQuery?: { id: number; sqlText: string }
  /** Runs the query once when the window opens. */
  runOnOpen?: boolean
  autoFocus?: boolean
  onResult?: (result: QueryResult, sql: string) => void
  actions?: ReactNode
  exportName?: string
}

const LIMITS = [100, 1000, 10000]
const NO_TABLES: SchemaTable[] = []

type Outcome =
  | { kind: 'rows'; result: QueryResult; source?: string }
  | { kind: 'error'; message: string; range: { from: number; to: number } | null }

export default function SqlWorkbench({
  sql, onSqlChange, datasourceId, onDatasourceChange, parameters, savedQuery, runOnOpen, autoFocus, onResult, actions, exportName = 'query',
}: Props) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const editor = useRef<SqlEditorHandle>(null)
  const request = useRef<AbortController | null>(null)
  const datasources = useDatasourceStore(s => s.items)
  const loadDatasources = useDatasourceStore(s => s.load)
  const entry = useSchemaStore(s => (datasourceId ? s.entries[datasourceId] : undefined))
  const loadSchema = useSchemaStore(s => s.load)
  const history = useQueryHistory(s => s.runs)
  const remember = useQueryHistory(s => s.add)

  const [limit, setLimit] = useState(1000)
  const [running, setRunning] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [hasSelection, setHasSelection] = useState(false)
  const [showTables, setShowTables] = useState(() => localStorage.getItem('sql_tables') !== 'false')
  const [showHistory, setShowHistory] = useState(false)
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [treeWidth, dragTree] = useSplit('sql_tree_width', 260, { axis: 'x', min: 180, max: () => 520 })
  const [resultHeight, dragResult] = useSplit('sql_result_height', 320, {
    axis: 'y', min: 120, max: () => Math.max(160, (root.current?.clientHeight ?? 700) - 220), sign: -1,
  })

  useEffect(() => { void loadDatasources() }, [loadDatasources])
  useEffect(() => { if (datasourceId) void loadSchema(datasourceId) }, [datasourceId, loadSchema])
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (!running) return
    const started = Date.now()
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500)
    return () => window.clearInterval(timer)
  }, [running])

  const datasource = datasources.find(d => d.id === datasourceId)
  const names = useMemo(() => extractSqlParams(sql), [sql])
  const known = useMemo(() => parameters?.map(p => p.name), [parameters])
  const parameterOf = (name: string) => parameters?.find(p => p.name === name)
  const valueOf = (name: string) => typed[name] ?? parameterOf(name)?.value ?? ''

  const requestValues = (text: string) => Object.fromEntries(extractSqlParams(text).map(name => {
    const value = valueOf(name)
    if (value.trim() === '') return [name, null]
    const type = parameterOf(name)?.paramType
    if (type === 'NUMBER' && Number.isFinite(Number(value))) return [name, Number(value)]
    if (type === 'BOOLEAN') return [name, value === 'true']
    return [name, value]
  }))

  const start = async (work: (signal: AbortSignal) => Promise<Outcome>) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setSeconds(0)
    setRunning(true)
    try {
      const next = await work(controller.signal)
      if (request.current === controller) setOutcome(next)
    } catch (err) {
      if (request.current === controller && !axios.isCancel(err)) setOutcome({ kind: 'error', message: apiErrorMessage(err, t('sql.failed')), range: null })
    } finally {
      if (request.current === controller) { request.current = null; setRunning(false) }
    }
  }

  const run = () => {
    if (!datasourceId) { toast.error(t('sql.choose_datasource')); return }
    const selected = editor.current?.selection()
    const part = selected?.text.trim() ? selected : { text: sql, from: 0 }
    if (!part.text.trim()) return
    setShowHistory(false)
    void start(async signal => {
      try {
        const values = requestValues(part.text)
        const result = savedQuery && savedQuery.sqlText === part.text
          ? await queryApi.execute(savedQuery.id, values, limit, signal)
          : await queryApi.executeAdHoc({ datasourceId, sql: part.text, parameters: values, limit }, signal)
        remember({ sql: part.text, datasourceId, at: Date.now(), rows: result.rowCount, ms: result.executionTimeMs })
        onResult?.(result, part.text)
        return { kind: 'rows', result }
      } catch (err) {
        if (axios.isCancel(err)) throw err
        const message = apiErrorMessage(err, t('sql.failed'))
        const range = locateSqlError(part.text, message)
        remember({ sql: part.text, datasourceId, at: Date.now(), failed: true })
        return { kind: 'error', message, range: range && { from: range.from + part.from, to: range.to + part.from } }
      }
    })
  }

  const runRef = useRef(run)
  useEffect(() => { runRef.current = run })
  useEffect(() => { if (runOnOpen) runRef.current() }, [runOnOpen])

  const cancel = () => {
    request.current?.abort()
    request.current = null
    setRunning(false)
  }

  const preview = (table: SchemaTable) => {
    if (!datasourceId) return
    const name = [table.schema, table.name].filter(Boolean).join('.')
    void start(async signal => ({ kind: 'rows', source: name, result: await datasourceApi.previewTable(datasourceId, table.schema, table.name, 100, signal) }))
  }

  const format = () => {
    const next = formatSql(sql)
    if (next !== sql) editor.current?.replaceAll(next)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run() }
    else if (e.shiftKey && e.altKey && e.code === 'KeyF') { e.preventDefault(); format() }
  }

  const toggleTables = () => setShowTables(v => { localStorage.setItem('sql_tables', String(!v)); return !v })
  const rows = outcome?.kind === 'rows' ? outcome.result : null
  const errorRange = outcome?.kind === 'error' ? outcome.range : null
  const errorLine = errorRange ? sql.slice(0, errorRange.from).split('\n').length : null
  const recent = history.filter(r => r.datasourceId === datasourceId)
  const toolButton = 'btn-ghost px-2.5 py-1.5 text-xs'

  return (
    <div ref={root} onKeyDown={onKeyDown} className="flex flex-col h-full min-h-0 bg-white dark:bg-dark-surface-0">
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-surface-200 dark:border-dark-surface-100 bg-surface-50 dark:bg-dark-surface-50">
        <button type="button" onClick={toggleTables} aria-pressed={showTables} title={t('sql.toggle_tables')} className={clsx('btn-ghost p-1.5', showTables && 'text-brand-600 dark:text-brand-400')}>
          <PanelLeft className="w-4 h-4" />
        </button>
        <div className="w-56">
          <SearchSelect
            value={datasourceId} disabled={!onDatasourceChange} ariaLabel={t('designer.data_source')} placeholder={t('sql.choose_datasource')} className="py-1.5"
            options={datasources.map(d => ({ value: d.id, label: d.name, hint: d.type === 'CLICKHOUSE' ? 'ClickHouse' : 'PostgreSQL' }))}
            onChange={id => onDatasourceChange?.(id)}
          />
        </div>
        {running ? (
          <button type="button" onClick={cancel} className="btn-danger px-3 py-1.5 text-xs"><Square className="w-3.5 h-3.5" /> {t('sql.stop')} {seconds > 0 && t('sql.seconds', { count: seconds })}</button>
        ) : (
          <button type="button" onClick={run} disabled={!datasourceId || !sql.trim()} title="Ctrl+Enter" className="btn-primary px-3 py-1.5 text-xs">
            <Play className="w-3.5 h-3.5" /> {hasSelection ? t('sql.run_selection') : t('queries.run')}
          </button>
        )}
        <button type="button" onClick={format} title="Shift+Alt+F" className={toolButton}><AlignLeft className="w-3.5 h-3.5" /> {t('sql.format')}</button>
        <button type="button" className={toolButton} onClick={async () => { if (await copyText(sql)) toast.success(t('common.copied'), { id: 'copied' }) }}>
          <Copy className="w-3.5 h-3.5" /> {t('common.copy')}
        </button>
        <div className="relative">
          <button type="button" onClick={() => setShowHistory(v => !v)} disabled={recent.length === 0} aria-expanded={showHistory} className={toolButton}>
            <History className="w-3.5 h-3.5" /> {t('sql.history')}
          </button>
          {showHistory && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setShowHistory(false)} />
              <div className="absolute left-0 top-full mt-1 z-30 w-[480px] max-w-[80vw] max-h-96 overflow-auto rounded-lg border border-surface-200 dark:border-dark-surface-200 bg-white dark:bg-dark-surface-50 shadow-xl p-1">
                {recent.map(r => (
                  <button key={r.at} type="button" onClick={() => { editor.current?.replaceAll(r.sql); setShowHistory(false) }}
                    className="block w-full text-left px-3 py-2 rounded-md hover:bg-surface-100 dark:hover:bg-dark-surface-100">
                    <span className="block truncate font-mono text-xs text-slate-700 dark:text-slate-200">{r.sql.replace(/\s+/g, ' ')}</span>
                    <span className={clsx('block text-xs mt-0.5', r.failed ? 'text-red-500' : 'text-slate-400')}>
                      {formatRelative(r.at)} - {r.failed ? t('sql.failed') : t('sql.rows_ms', { count: r.rows, rows: formatNumber(r.rows, 0), ms: formatNumber(r.ms, 0) })}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          {t('sql.limit')}
          <select value={limit} onChange={e => setLimit(Number(e.target.value))} className="input w-auto py-1 text-xs">
            {LIMITS.map(n => <option key={n} value={n}>{formatNumber(n, 0)}</option>)}
          </select>
        </label>
        {actions && <div className="ms-auto flex items-center gap-1.5">{actions}</div>}
      </div>

      <div className="flex-1 min-h-0 flex">
        {showTables && (
          <>
            <div style={{ width: treeWidth }} className="shrink-0 min-h-0">
              {datasourceId
                ? <SchemaTree key={datasourceId} datasourceId={datasourceId} dialect={datasource?.type} onInsert={text => editor.current?.insert(text)} onPreview={preview} />
                : <p className="p-3 text-xs text-slate-400">{t('sql.choose_datasource')}</p>}
            </div>
            <div onPointerDown={dragTree} className="w-1 shrink-0 cursor-col-resize bg-surface-200 dark:bg-dark-surface-100 hover:bg-brand-500 transition-colors" />
          </>
        )}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          <div className="flex-1 min-h-[96px]">
            <SqlCodeEditor
              ref={editor} value={sql} onChange={onSqlChange} onExecute={run} onSelectionChange={setHasSelection} autoFocus={autoFocus}
              dialect={datasource?.type} tables={entry?.tables ?? NO_TABLES} defaultSchema={entry?.defaultSchema} parameters={known} errorRange={errorRange}
              className="rounded-none! border-0!"
            />
          </div>
          {names.length > 0 && (
            <div className="flex flex-wrap items-end gap-x-3 gap-y-2 px-3 py-2 max-h-32 overflow-auto border-t border-surface-200 dark:border-dark-surface-100 bg-surface-50 dark:bg-dark-surface-50">
              {names.map(name => {
                const parameter = parameterOf(name)
                const unknown = !!parameters && !parameter
                return (
                  <label key={name} className="block text-xs" title={parameter?.label}>
                    <span className={clsx('flex items-center gap-1 mb-0.5 font-mono', unknown ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400')}>
                      :{name}
                      {unknown && <span title={t('sql.unknown_parameter')}><AlertTriangle className="w-3 h-3" /></span>}
                    </span>
                    {parameter?.paramType === 'BOOLEAN' ? (
                      <select value={valueOf(name)} onChange={e => setTyped(v => ({ ...v, [name]: e.target.value }))} className="input w-28 py-1 text-xs">
                        <option value="" /><option value="true">true</option><option value="false">false</option>
                      </select>
                    ) : (
                      <input
                        type={parameter?.paramType === 'DATE' && /^(\d{4}-\d\d-\d\d)?$/.test(valueOf(name)) ? 'date' : 'text'}
                        value={valueOf(name)} placeholder={t('sql.blank_value')}
                        onChange={e => setTyped(v => ({ ...v, [name]: e.target.value }))} className="input w-36 py-1 text-xs"
                      />
                    )}
                  </label>
                )
              })}
            </div>
          )}
          <div onPointerDown={dragResult} className="h-1 shrink-0 cursor-row-resize bg-surface-200 dark:bg-dark-surface-100 hover:bg-brand-500 transition-colors" />
          <div style={{ height: resultHeight }} className="shrink-0 min-h-0 flex flex-col">
            {outcome?.kind === 'error' ? (
              <div className="flex-1 min-h-0 overflow-auto p-3">
                <div role="alert" className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertCircle className="w-4 h-4 shrink-0" /> {t('sql.failed')}
                    {errorRange && (
                      <button type="button" className="font-medium underline" onClick={() => editor.current?.select(errorRange.from, errorRange.to)}>{t('sql.go_to_line', { line: errorLine })}</button>
                    )}
                  </div>
                  <pre className="mt-2 font-mono whitespace-pre-wrap break-words">{outcome.message}</pre>
                </div>
              </div>
            ) : rows ? (
              <>
                <div className="flex items-center gap-3 px-3 py-1 text-xs text-slate-500 dark:text-slate-400 border-b border-surface-200 dark:border-dark-surface-100">
                  {outcome?.kind === 'rows' && outcome.source && <span className="font-mono text-slate-700 dark:text-slate-200">{outcome.source}</span>}
                  <span>{t('sql.rows_ms', { count: rows.rowCount, rows: formatNumber(rows.rowCount, 0), ms: formatNumber(rows.executionTimeMs, 0) })}</span>
                  {rows.truncated && <span className="text-amber-600 dark:text-amber-400">{t('sql.truncated', { rows: formatNumber(rows.rowCount, 0) })}</span>}
                  {running && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {rows.rowCount > 0 && (
                    <span className="ms-auto flex gap-1">
                      <button type="button" className="btn-ghost px-2 py-1 text-xs"
                        onClick={async () => { if (await copyRows({ columns: rows.columns.map(c => c.name), rows: rows.rows })) toast.success(t('common.copied'), { id: 'copied' }) }}>
                        <Copy className="w-3.5 h-3.5" /> {t('sql.copy_rows')}
                      </button>
                      <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => downloadCsv({ columns: rows.columns.map(c => c.name), rows: rows.rows }, exportName)}>
                        <Download className="w-3.5 h-3.5" /> CSV
                      </button>
                      <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => downloadXlsx([{ columns: rows.columns.map(c => c.name), rows: rows.rows }], exportName)}>
                        <Download className="w-3.5 h-3.5" /> Excel
                      </button>
                    </span>
                  )}
                </div>
                <div className={clsx('flex-1 min-h-0', running && 'opacity-50')}>
                  <ResultGrid key={`${rows.executionTimeMs}:${rows.rowCount}:${rows.columns.length}:${history[0]?.at}`} columns={rows.columns} rows={rows.rows} />
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-4 text-sm text-slate-400">
                {running ? <Loader2 className="w-5 h-5 animate-spin" /> : t('sql.run_hint')}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
