import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Lightbulb, Search } from 'lucide-react'
import { performanceApi, type ExplainResult } from '@/api/performance'
import { datasourceApi } from '@/api/datasources'
import type { DataSource } from '@/types'
import Field from '@/components/common/Field'
import { apiErrorMessage } from '@/components/common/apiError'
import { formatNumber } from '@/components/common/dates'
import { planNoteKey } from './planNotes'

/** The plan of a query with notes on what may make it slow */
export default function PlanCard() {
  const { t } = useTranslation()
  const [datasources, setDatasources] = useState<DataSource[]>([])
  const [datasourceId, setDatasourceId] = useState(0)
  const [datasourcesError, setDatasourcesError] = useState<string>()
  const [sql, setSql] = useState('')
  const [tried, setTried] = useState(false)
  const [running, setRunning] = useState(false)
  const [answer, setAnswer] = useState<{ result?: ExplainResult; error?: string } | null>(null)
  const required = t('common.field_required')

  useEffect(() => {
    datasourceApi.list().then(list => {
      setDatasources(list)
      if (list.length === 1) setDatasourceId(list[0].id)
    }).catch(e => setDatasourcesError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [t])

  const run = async () => {
    setTried(true)
    if (!datasourceId || !sql.trim() || running) return
    setRunning(true)
    try {
      setAnswer({ result: await performanceApi.explain(datasourceId, sql) })
    } catch (e) {
      setAnswer({ error: apiErrorMessage(e, t('common.operation_failed')) })
    } finally {
      setRunning(false)
    }
  }

  const note = (text: string) => {
    const key = planNoteKey(text)
    return key ? t(key) : text
  }
  const result = answer?.result

  return (
    <section className="card p-5">
      <h2 className="font-semibold text-slate-800 dark:text-white">{t('monitoring.query_plan')}</h2>
      <p className="mt-1 mb-4 text-sm text-slate-500 dark:text-slate-400">{t('monitoring.query_plan_desc')}</p>
      <form noValidate className="space-y-3" onSubmit={e => { e.preventDefault(); void run() }}>
        <Field label={t('monitoring.datasource')} required className="max-w-sm" error={datasourcesError ?? (tried && !datasourceId ? required : undefined)}>
          <select className="input" value={datasourceId} onChange={e => setDatasourceId(Number(e.target.value))}>
            <option value={0} disabled>{t('common.choose')}</option>
            {datasources.map(ds => <option key={ds.id} value={ds.id}>{ds.name}</option>)}
          </select>
        </Field>
        <Field label={t('monitoring.query')} required error={tried && !sql.trim() ? required : undefined}>
          <textarea className="input font-mono" rows={4} spellCheck={false} placeholder="SELECT ..." value={sql} onChange={e => setSql(e.target.value)} />
        </Field>
        <button type="submit" className="btn-primary" disabled={running}><Search className="w-4 h-4" /> {running ? t('scripts.running') : t('monitoring.show_plan')}</button>
      </form>

      {answer?.error && <p className="mt-4 text-sm whitespace-pre-wrap break-words text-red-600 dark:text-red-400">{answer.error}</p>}
      {result && (
        <div className="mt-4 space-y-3 text-sm">
          {result.warnings.map(text => (
            <p key={text} className="flex items-start gap-2 text-amber-800 dark:text-amber-300"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> {note(text)}</p>
          ))}
          {result.suggestions.map(text => (
            <p key={text} className="flex items-start gap-2 text-slate-700 dark:text-slate-300"><Lightbulb className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" /> {note(text)}</p>
          ))}
          {result.estimatedRows !== null && (
            <p className="text-slate-500 dark:text-slate-400">{t('monitoring.estimate', { rows: formatNumber(result.estimatedRows), cost: formatNumber(result.estimatedCost ?? 0) })}</p>
          )}
          <pre className="p-3 rounded-lg font-mono text-xs overflow-x-auto bg-surface-50 dark:bg-dark-surface-100 text-slate-700 dark:text-slate-300">{result.plan.join('\n')}</pre>
        </div>
      )}
    </section>
  )
}
