import { useRef, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, Eye, FileSpreadsheet, Upload, X, XCircle } from 'lucide-react'
import clsx from 'clsx'
import { importApi, type ImportPreviewResponse, type ImportSource, type ImportUploadResult } from '@/api/import'
import { usePermissions } from '@/components/auth/usePermissions'
import { toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { formatNumber } from '@/components/common/dates'
import { FILE_TYPES } from './importForms'
import ImportErrors from './ImportErrors'

export default function UploadCard({ source }: { source: ImportSource }) {
  const { t } = useTranslation()
  const canUpload = usePermissions()('IMPORT_UPLOAD')
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null)
  const [result, setResult] = useState<ImportUploadResult | null>(null)
  const [busy, setBusy] = useState<'preview' | 'import' | null>(null)
  const [dragged, setDragged] = useState(false)
  const byApi = source.sourceFormat === 'api'

  const choose = (next: File | null) => {
    setFile(next)
    setPreview(null)
    setResult(null)
  }

  const showPreview = async () => {
    if (!file) return
    setBusy('preview')
    try {
      setPreview(await importApi.preview(source.id, file))
    } catch (e) {
      setPreview(null)
      toastApiError(e, t('common.failed_to_load'))
    } finally {
      setBusy(null)
    }
  }

  const upload = async () => {
    if (!file) return
    if (source.loadMode === 'replace' && !await confirmDialog({
      title: t('import.replace_title', { table: `${source.targetSchema}.${source.targetTable}` }),
      message: t('import.replace_message', { file: file.name }), confirmText: t('import.import'), danger: true,
    })) return
    setBusy('import')
    setResult(null)
    try {
      const done = await importApi.upload(source.id, file)
      setResult(done)
      setPreview(null)
      // The same file is not sent twice by mistake; a file with errors stays for another attempt
      if (done.status === 'success') setFile(null)
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
    } finally {
      setBusy(null)
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragged(false)
    const dropped = e.dataTransfer.files[0]
    if (dropped && !busy) choose(dropped)
  }

  const ok = result?.status === 'success'
  return (
    <div
      className={clsx('card p-4', dragged && 'ring-2 ring-brand-500')}
      onDragOver={byApi ? undefined : e => { e.preventDefault(); setDragged(true) }}
      onDragLeave={() => setDragged(false)}
      onDrop={byApi ? undefined : onDrop}
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-brand-50 dark:bg-brand-900/30 flex items-center justify-center shrink-0">
          <FileSpreadsheet className="w-5 h-5 text-brand-600 dark:text-brand-400" />
        </div>
        <div className="flex-1 min-w-48">
          <p className="font-medium text-slate-800 dark:text-white break-words">{source.name}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
            {source.targetSchema}.{source.targetTable}, {source.sourceFormat.toUpperCase()}, {t(`import.load_mode.${source.loadMode}`)}
          </p>
          {source.description && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{source.description}</p>}
        </div>
        {byApi ? <p className="text-xs text-slate-500 dark:text-slate-400">{t('import.api_only')}</p> : (
          <>
            <input
              ref={inputRef} type="file" accept={FILE_TYPES[source.sourceFormat]} className="hidden" aria-label={t('import.upload_file')}
              onChange={e => {
                const chosen = e.target.files?.[0]
                // Without a reset the same file cannot be chosen again after it has been corrected
                e.target.value = ''
                if (chosen) choose(chosen)
              }}
            />
            <button type="button" onClick={() => inputRef.current?.click()} disabled={busy !== null} className={file ? 'btn-secondary' : 'btn-primary'}>
              <Upload className="w-4 h-4" /> {t(file ? 'import.other_file' : 'import.upload_file')}
            </button>
          </>
        )}
      </div>

      {file && (
        <div className="mt-3 pt-3 flex flex-wrap items-center gap-2 border-t border-surface-200 dark:border-dark-surface-100">
          <span className="flex-1 min-w-48 text-sm text-slate-700 dark:text-slate-300 break-all">
            {file.name} <span className="text-xs text-slate-500 dark:text-slate-400">({t('import.size_kb', { size: formatNumber(Math.max(file.size / 1024, 0.1), 1) })})</span>
          </span>
          <button type="button" onClick={showPreview} disabled={busy !== null} className="btn-secondary">
            <Eye className="w-4 h-4" /> {busy === 'preview' ? t('import.previewing') : t('import.preview')}
          </button>
          {canUpload && (
            <button type="button" onClick={upload} disabled={busy !== null} className="btn-primary">
              <Upload className="w-4 h-4" /> {busy === 'import' ? t('import.importing') : t('import.import')}
            </button>
          )}
          <button type="button" onClick={() => choose(null)} disabled={busy !== null} className="btn-ghost p-2" title={t('import.drop_file')} aria-label={t('import.drop_file')}><X className="w-4 h-4" /></button>
        </div>
      )}

      {preview && (
        <div className="mt-3 pt-3 border-t border-surface-200 dark:border-dark-surface-100">
          <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-400">{t('import.preview_title')}</p>
          {preview.rows.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">{t('import.preview_empty')}</p> : (
            <div className="overflow-x-auto rounded-lg border border-surface-200 dark:border-dark-surface-100">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-surface-50 dark:bg-dark-surface-100 text-left text-slate-600 dark:text-slate-300">
                    {preview.columns.map(c => <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">{c}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100 dark:divide-dark-surface-100 text-slate-700 dark:text-slate-300">
                  {preview.rows.map((row, i) => (
                    <tr key={i}>{row.map((cell, j) => <td key={j} className="px-3 py-1.5 max-w-64 truncate" title={String(cell ?? '')}>{String(cell ?? '')}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {result && (
        <div className={clsx('mt-3 p-3 rounded-lg', ok ? 'bg-emerald-50 dark:bg-emerald-900/20' : 'bg-red-50 dark:bg-red-900/20')} role="status">
          <p className={clsx('flex items-center gap-2 text-sm font-medium', ok ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-800 dark:text-red-300')}>
            {ok ? <CheckCircle className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
            {ok ? t('import.upload_success') : result.rowsImported > 0 ? t('import.upload_partly') : t('import.upload_rejected')}
          </p>
          <p className="mt-1 mb-2 text-xs text-slate-600 dark:text-slate-300">
            {t('import.counts', { total: formatNumber(result.rowsTotal), imported: formatNumber(result.rowsImported), failed: formatNumber(result.rowsFailed) })}
          </p>
          {!ok && <ImportErrors errors={result.errors} fileName={`import-errors-${result.logId}`} />}
        </div>
      )}
    </div>
  )
}
