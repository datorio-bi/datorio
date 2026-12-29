import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download } from 'lucide-react'
import type { ImportErrorDetail } from '@/api/import'
import { formatNumber } from '@/components/common/dates'
import { fileErrors, rowErrors } from './importForms'

const SHOWN = 20

function download(errors: ImportErrorDetail[], header: string[], name: string) {
  const cell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`
  const lines = [header, ...errors.map(e => [e.rowNumber || '', e.columnName ?? '', e.errorMessage])]
  // The byte order mark lets Excel read the text as UTF-8
  const blob = new Blob(['\uFEFF' + lines.map(l => l.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${name}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

/** Errors of one upload: those of the whole file as text, the others as a table by row */
export default function ImportErrors({ errors, fileName }: { errors: ImportErrorDetail[]; fileName: string }) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  const rows = rowErrors(errors)
  const columns = [t('import.history.row'), t('import.errors.column'), t('import.errors.message')]
  return (
    <div className="space-y-2 text-sm">
      {fileErrors(errors).map((e, i) => <p key={i} className="text-red-700 dark:text-red-300 break-words">{e.errorMessage}</p>)}
      {rows.length > 0 && (
        <>
          <div className="max-h-80 overflow-auto rounded-lg border border-surface-200 dark:border-dark-surface-100 bg-white dark:bg-dark-surface-50">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-surface-50 dark:bg-dark-surface-100 text-left text-slate-500 dark:text-slate-400">
                <tr>{columns.map((c, i) => <th key={c} className={`px-3 py-2 font-medium ${i === 0 ? 'w-20' : i === 1 ? 'w-44' : ''}`}>{c}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-surface-100 dark:divide-dark-surface-100 text-slate-700 dark:text-slate-200">
                {(all ? rows : rows.slice(0, SHOWN)).map((e, i) => (
                  <tr key={i}>
                    <td className="px-3 py-1.5 tabular-nums">{formatNumber(e.rowNumber)}</td>
                    <td className="px-3 py-1.5 break-words">{e.columnName}</td>
                    <td className="px-3 py-1.5 break-words">{e.errorMessage}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span>{t('import.errors.row_hint')}</span>
            {!all && rows.length > SHOWN && (
              <button type="button" onClick={() => setAll(true)} className="text-brand-600 dark:text-brand-400 hover:underline">{t('import.errors.show_all', { count: rows.length })}</button>
            )}
            <button type="button" onClick={() => download(errors, columns, fileName)} className="flex items-center gap-1 text-brand-600 dark:text-brand-400 hover:underline">
              <Download className="w-3.5 h-3.5" /> {t('import.errors.download')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
