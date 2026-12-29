import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Code2, Copy, Play, Table2, X } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { modelingApi, type DataModelDetail, type ExploreResult } from '@/api/modeling'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import SearchSelect from '@/components/common/SearchSelect'
import { apiErrorMessage, apiErrorStatus } from '@/components/common/apiError'
import TableWidget from '@/components/charts/TableWidget'
import { copyText } from '@/utils/clipboard'
import FieldPicker from './FieldPicker'
import FilterRow from './FilterRow'
import { filterRequest, isComplete, operatorsOf, ROLE_COLORS, type FilterState } from './fields'

const MAX_ROWS = 10_000
type Sort = { fieldId: number; direction: 'ASC' | 'DESC' }

export default function ExplorePage() {
  const { t } = useTranslation()
  const modelId = Number(useParams<{ modelId: string }>().modelId)
  const [model, setModel] = useState<DataModelDetail | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [filters, setFilters] = useState<FilterState[]>([])
  const [sorts, setSorts] = useState<Sort[]>([])
  const [limit, setLimit] = useState('1000')
  const [checked, setChecked] = useState(false)
  const [running, setRunning] = useState(false)
  const [answer, setAnswer] = useState<{ request: string; result?: ExploreResult; chartConfig?: string; error?: string } | null>(null)
  const [showSql, setShowSql] = useState(false)
  const nextKey = useRef(0)

  const load = useCallback(() => {
    setLoadError(null)
    modelingApi.getModel(modelId).then(setModel).catch(e => setLoadError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [modelId, t])
  useEffect(load, [load])

  const fields = useMemo(() => new Map((model?.tables ?? []).flatMap(table =>
    table.fields.filter(f => !f.hidden).map(f => [f.id, { ...f, tableName: table.label || table.tableName }] as const))), [model])

  const toggleField = (id: number) => {
    setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
    setSorts(prev => prev.filter(s => s.fieldId !== id))
  }
  const addFilter = (fieldId: number) => {
    const field = fields.get(fieldId)
    if (field) setFilters(prev => [...prev, { key: nextKey.current++, fieldId, operator: operatorsOf(field)[0], values: [] }])
  }
  // No order, ascending, descending, no order again
  const cycleSort = (fieldId: number) => setSorts(prev => {
    const current = prev.find(s => s.fieldId === fieldId)
    if (!current) return [...prev, { fieldId, direction: 'ASC' }]
    return current.direction === 'ASC' ? prev.map(s => (s === current ? { fieldId, direction: 'DESC' } : s)) : prev.filter(s => s !== current)
  })

  const request = {
    modelId, fieldIds: selected, sorts, limit: Math.min(MAX_ROWS, Math.max(1, Math.round(Number(limit)) || 1000)),
    filters: filters.map(f => filterRequest(f, fields.get(f.fieldId)!)),
  }
  const requestKey = JSON.stringify(request)

  const run = async () => {
    setChecked(true)
    if (running || selected.length === 0 || !filters.every(isComplete)) return
    setLimit(String(request.limit))
    setRunning(true)
    try {
      const result = await modelingApi.explore(request)
      // Measures are the last columns of the result
      const measures = selected.filter(id => fields.get(id)?.fieldRole === 'MEASURE').length
      const numbers = Object.fromEntries(result.columns.slice(result.columns.length - measures).map(c => [c, { grouping: true, maxDecimals: 6 }]))
      setAnswer({ request: requestKey, result, chartConfig: JSON.stringify({ columnNumberFormats: numbers }) })
    } catch (e) {
      // An error of the database itself comes without its text
      setAnswer({ request: requestKey, error: apiErrorStatus(e) === 500 ? t('models.run_failed') : apiErrorMessage(e, t('common.operation_failed')) })
    } finally {
      setRunning(false)
    }
  }

  const back = <Link to={`/models/${modelId}`} className="inline-flex items-center gap-1 mb-2 text-sm text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400"><ArrowLeft className="w-4 h-4" /> {t('models.back_to_model')}</Link>
  if (loadError) return <div className="max-w-[1400px] mx-auto">{back}<ErrorState message={loadError} onRetry={load} /></div>
  if (!model) return <LoadingSpinner />

  const result = answer?.result
  const heading = 'text-sm font-medium text-slate-700 dark:text-slate-300'

  return (
    <div className="max-w-[1400px] mx-auto">
      {back}
      <PageHeader title={t('models.explore_title', { name: model.name })} description={t('models.explore_desc')} actions={
        <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); void run() }}>
          <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            {t('models.max_rows')}
            <input type="number" min={1} max={MAX_ROWS} className="input w-24!" value={limit} onChange={e => setLimit(e.target.value)} />
          </label>
          <button type="submit" disabled={running || selected.length === 0} className="btn-primary"><Play className="w-4 h-4" /> {running ? t('scripts.running') : t('models.run_query')}</button>
        </form>
      } />

      <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4 items-start">
        <FieldPicker tables={model.tables} selected={selected} onToggle={toggleField} onFilter={addFilter} />

        <div className="space-y-4 min-w-0">
          <div className="card p-4 space-y-4">
            <div>
              <p className={clsx(heading, 'mb-2')}>{t('models.columns')}</p>
              {selected.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">{t('models.choose_fields')}</p> : (
                <div className="flex flex-wrap gap-1.5">
                  {selected.map(id => {
                    const field = fields.get(id)!
                    const index = sorts.findIndex(s => s.fieldId === id)
                    const SortIcon = index < 0 ? ArrowUpDown : sorts[index].direction === 'ASC' ? ArrowUp : ArrowDown
                    const sortText = t(index < 0 ? 'models.sort_none' : sorts[index].direction === 'ASC' ? 'models.sort_asc' : 'models.sort_desc')
                    return (
                      <span key={id} title={field.tableName} className={clsx('inline-flex items-center gap-1 pl-2 pr-1 py-1 rounded-md text-xs font-medium', ROLE_COLORS[field.fieldRole] ?? ROLE_COLORS.DIMENSION)}>
                        {field.label}
                        {field.fieldRole === 'MEASURE' && <span className="font-normal">({t(`models.aggregation_name.${field.aggregation || 'SUM'}`)})</span>}
                        <button type="button" onClick={() => cycleSort(id)} title={sortText} aria-label={`${field.label}: ${sortText}`} className={clsx('inline-flex items-center p-0.5 hover:opacity-70', index < 0 && 'opacity-50')}>
                          <SortIcon className="w-3.5 h-3.5" />{index >= 0 && sorts.length > 1 && index + 1}
                        </button>
                        <button type="button" onClick={() => toggleField(id)} title={t('common.remove')} aria-label={`${t('common.remove')}: ${field.label}`} className="p-0.5 hover:opacity-70"><X className="w-3.5 h-3.5" /></button>
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
            <div className="space-y-2">
              <p className={heading}>{t('models.filters')}</p>
              {filters.map(f => (
                <FilterRow key={f.key} filter={f} field={fields.get(f.fieldId)!} checked={checked}
                  onChange={patch => setFilters(prev => prev.map(x => (x.key === f.key ? { ...x, ...patch } : x)))}
                  onRemove={() => setFilters(prev => prev.filter(x => x.key !== f.key))} />
              ))}
              <SearchSelect className="max-w-xs" value={null} onChange={addFilter} placeholder={t('models.add_filter')}
                options={[...fields.values()].map(f => ({ value: f.id, label: f.label, group: f.tableName }))} />
            </div>
          </div>

          {answer?.error && <div className="card p-4 text-sm whitespace-pre-wrap break-words text-red-600 dark:text-red-400">{answer.error}</div>}
          {!answer && <EmptyState icon={<Table2 className="w-12 h-12" />} title={t('models.no_result')} description={t('models.no_result_desc')} />}
          {result && (
            <div className="card overflow-hidden">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm border-b border-surface-200 dark:border-dark-surface-100 text-slate-500 dark:text-slate-400">
                {result.rowCount >= (JSON.parse(answer.request) as typeof request).limit && <span className="text-amber-700 dark:text-amber-400">{t('models.result_cut')}</span>}
                {answer.request !== requestKey && <span className="text-amber-700 dark:text-amber-400">{t('models.result_old')}</span>}
                <span className="flex gap-1 ms-auto">
                  <button type="button" aria-expanded={showSql} onClick={() => setShowSql(s => !s)} className="btn-ghost px-2 py-1 text-xs"><Code2 className="w-3.5 h-3.5" /> {t(showSql ? 'models.hide_sql' : 'models.show_sql')}</button>
                  {showSql && <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => { void copyText(result.sql).then(ok => (ok ? toast.success(t('common.copied')) : toast.error(t('common.copy_failed')))) }}><Copy className="w-3.5 h-3.5" /> {t('common.copy')}</button>}
                </span>
              </div>
              {showSql && <pre className="p-4 text-xs font-mono whitespace-pre-wrap break-words border-b border-surface-200 dark:border-dark-surface-100 text-slate-700 dark:text-slate-300">{result.sql}</pre>}
              <div className="h-[480px] p-3">
                <TableWidget title={model.name} data={result} chartConfig={answer.chartConfig} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
