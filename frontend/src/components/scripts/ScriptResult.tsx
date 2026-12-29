import { useTranslation } from 'react-i18next'
import { CheckCircle2, XCircle } from 'lucide-react'
import clsx from 'clsx'
import type { ScriptExecuteResponse } from '@/types'
import { formatNumber } from '@/components/common/dates'

const SHOWN = 50
const cellText = (cell: unknown) => (cell !== null && typeof cell === 'object' ? JSON.stringify(cell) : String(cell))

export default function ScriptResult({ result }: { result: ScriptExecuteResponse }) {
  const { t } = useTranslation()
  const ok = result.status === 'SUCCESS'
  const Icon = ok ? CheckCircle2 : XCircle
  return (
    <div className="text-xs">
      <p className={clsx('flex items-start gap-1.5 mb-2 font-medium', ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>
        <Icon className="w-3.5 h-3.5 mt-px shrink-0" />
        <span className="min-w-0 break-words">
          {ok ? t('scripts.execution_time', { ms: formatNumber(result.executionMs) }) : result.error || t(result.status === 'TIMEOUT' ? 'scripts.timeout' : 'scripts.execution_failed')}
        </span>
      </p>
      {result.logs.length > 0 && (
        <pre className="mb-2 p-2 rounded-sm font-mono whitespace-pre-wrap break-words bg-surface-100 dark:bg-dark-surface-100 text-slate-600 dark:text-slate-300">{result.logs.join('\n')}</pre>
      )}
      {result.columns && result.rows ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-slate-500 dark:text-slate-400">
                <tr className="border-b border-surface-200 dark:border-dark-surface-200">{result.columns.map((c, i) => <th key={i} className="p-1 font-medium whitespace-nowrap">{c}</th>)}</tr>
              </thead>
              <tbody className="font-mono text-slate-700 dark:text-slate-300">
                {result.rows.slice(0, SHOWN).map((row, i) => (
                  <tr key={i} className="border-b border-surface-100 dark:border-dark-surface-100">
                    {row.map((cell, j) => <td key={j} className="p-1">{cell === null ? <span className="text-slate-400 dark:text-slate-500">null</span> : cellText(cell)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.rows.length > SHOWN && <p className="mt-1 text-slate-500 dark:text-slate-400">{t('scripts.rows_shown', { shown: SHOWN, total: formatNumber(result.rows.length) })}</p>}
        </>
      ) : result.output !== null && result.output !== undefined && (
        <pre className="font-mono whitespace-pre-wrap break-words text-slate-700 dark:text-slate-300">{typeof result.output === 'string' ? result.output : JSON.stringify(result.output, null, 2)}</pre>
      )}
    </div>
  )
}
