import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Clock, Copy, Database, Download, FileSpreadsheet, FolderOpen, KeyRound, Pencil, Plus, Share2, Trash2, Upload } from 'lucide-react'
import toast from 'react-hot-toast'
import { importApi, type ImportSource, type ImportSourceForm } from '@/api/import'
import { datasourceApi } from '@/api/datasources'
import type { DataSource } from '@/types'
import { usePermissions } from '@/components/auth/usePermissions'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import Tabs, { type TabItem } from '@/components/common/Tabs'
import ActionMenu from '@/components/common/ActionMenu'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import ShareDialog from '@/components/sharing/ShareDialog'
import ApiKeysTab from './ApiKeysTab'
import HistoryTab from './HistoryTab'
import SourceFormDialog from './SourceFormDialog'
import UploadCard from './UploadCard'
import { emptyForm, sourceToForm } from './importForms'

type Tab = 'sources' | 'upload' | 'history' | 'apikeys'

function exportSource(src: ImportSource) {
  const { sheetName, fileEncoding, ...rest } = src
  const blob = new Blob([JSON.stringify(src.sourceFormat === 'api' ? rest : { ...rest, sheetName, fileEncoding }, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `import-source-${src.name.replace(/[\\/:*?"<>|\s]+/g, '_')}.json`
  link.click()
  URL.revokeObjectURL(url)
}

export default function ImportPage() {
  const { t } = useTranslation()
  const can = usePermissions()
  const canManage = can('IMPORT_MANAGE')

  const tabs: TabItem<Tab>[] = [
    ...(canManage ? [{ id: 'sources' as const, label: t('import.sources_tab'), icon: Database }] : []),
    { id: 'upload', label: t('import.upload_tab'), icon: Upload },
    { id: 'history', label: t('import.history_tab'), icon: Clock },
    ...(canManage ? [{ id: 'apikeys' as const, label: t('import.apikeys_tab'), icon: KeyRound }] : []),
  ]
  const [params, setParams] = useSearchParams()
  const tab = tabs.find(x => x.id === params.get('tab'))?.id ?? tabs[0].id

  const [sources, setSources] = useState<ImportSource[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [datasources, setDatasources] = useState<DataSource[]>([])
  const [datasourcesError, setDatasourcesError] = useState<string>()
  const [form, setForm] = useState<{ id: number | null; initial: ImportSourceForm } | null>(null)
  const [sharing, setSharing] = useState<ImportSource | null>(null)
  const settingsRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    setError(null)
    importApi.listSources().then(setSources).catch(e => setError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [t])
  useEffect(load, [load])
  useEffect(() => {
    if (!canManage) return
    datasourceApi.list().then(setDatasources).catch(e => setDatasourcesError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [canManage, t])

  const remove = async (src: ImportSource) => {
    if (!await confirmDialog({
      title: t('import.delete_title', { name: src.name }), message: t('import.delete_message'), confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await importApi.deleteSource(src.id)
      setSources(prev => (prev ?? []).filter(s => s.id !== src.id))
      toast.success(t('common.deleted'))
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }

  const openSettingsFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const data = JSON.parse(await file.text()) as ImportSource
      if (!data.name || !Array.isArray(data.mappings)) throw new Error('Not an import source')
      // Fields missing in the file keep the values of a new source; the data source of another server may not exist here
      const loaded = { ...emptyForm(), ...JSON.parse(JSON.stringify(sourceToForm(data))) as ImportSourceForm }
      setForm({ id: null, initial: { ...loaded, datasourceId: datasources.some(d => d.id === loaded.datasourceId) ? loaded.datasourceId : 0 } })
    } catch {
      toast.error(t('import.import_file_invalid'))
    }
  }

  const newButton = canManage && (
    <button type="button" onClick={() => setForm({ id: null, initial: emptyForm() })} className="btn-primary"><Plus className="w-4 h-4" /> {t('import.new_source')}</button>
  )

  return (
    <div className="max-w-[1200px] mx-auto">
      <PageHeader title={t('import.title')} description={t('import.page_desc')} actions={tab === 'sources' && (
        <>
          <input ref={settingsRef} type="file" accept=".json" className="hidden" onChange={openSettingsFile} />
          <button type="button" onClick={() => settingsRef.current?.click()} className="btn-secondary"><FolderOpen className="w-4 h-4" /> {t('import.import_from_file')}</button>
          {newButton}
        </>
      )} />
      <Tabs tabs={tabs} value={tab} onChange={id => setParams({ tab: id }, { replace: true })} />

      {(tab === 'sources' || tab === 'upload') && (
        error ? <ErrorState message={error} onRetry={load} /> : !sources ? <LoadingSpinner /> : sources.length === 0 ? (
          <EmptyState icon={<Database className="w-12 h-12" />} title={t('import.no_sources')}
            description={t(canManage ? 'import.no_sources_manager' : 'import.no_sources_uploader')} action={newButton} />
        ) : (
          <div className="space-y-3">
            {tab === 'upload' ? sources.map(src => <UploadCard key={src.id} source={src} />) : sources.map(src => (
              <div key={src.id} className="card p-4 flex items-center gap-4">
                <div className="w-10 h-10 rounded-lg bg-brand-50 dark:bg-brand-900/30 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5 text-brand-600 dark:text-brand-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-slate-800 dark:text-white break-words">
                    {src.name} <span className="ml-1 text-xs font-mono font-normal text-slate-500 dark:text-slate-400" title={t('import.source_id')}>#{src.id}</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                    {src.datasourceName}: {src.targetSchema}.{src.targetTable}, {src.sourceFormat.toUpperCase()}, {t(`import.load_mode.${src.loadMode}`)}
                  </p>
                  {src.description && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{src.description}</p>}
                </div>
                <button type="button" onClick={() => setForm({ id: src.id, initial: sourceToForm(src) })} className="btn-ghost p-2" title={t('common.edit')} aria-label={t('common.edit')}><Pencil className="w-4 h-4" /></button>
                <ActionMenu actions={[
                  can('REPORT_SHARE') && { label: t('common.share'), icon: Share2, onClick: () => setSharing(src) },
                  { label: t('import.copy_source'), icon: Copy, onClick: () => setForm({ id: null, initial: { ...sourceToForm(src), name: src.name + t('import.copy_suffix') } }) },
                  { label: t('import.export'), icon: Download, onClick: () => exportSource(src) },
                  { label: t('common.delete'), icon: Trash2, danger: true, onClick: () => { void remove(src) } },
                ]} />
              </div>
            ))}
          </div>
        )
      )}
      {tab === 'history' && <HistoryTab canManage={canManage} />}
      {tab === 'apikeys' && <ApiKeysTab />}

      {form && <SourceFormDialog datasources={datasources} datasourcesError={datasourcesError} initial={form.initial} editingId={form.id} onClose={() => setForm(null)} onSaved={load} />}
      {sharing && <ShareDialog objectType="IMPORT_SOURCE" objectId={sharing.id} objectName={sharing.name} onClose={() => setSharing(null)} />}
    </div>
  )
}
