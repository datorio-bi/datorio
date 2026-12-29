import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Boxes, Globe, Lock, Pencil, Play, Plus, Settings2, Trash2, Upload } from 'lucide-react'
import toast from 'react-hot-toast'
import { modelingApi, type DataModelItem, type ModelExportConfig } from '@/api/modeling'
import { datasourceApi } from '@/api/datasources'
import type { DataSource } from '@/types'
import { usePermissions } from '@/components/auth/usePermissions'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import ActionMenu from '@/components/common/ActionMenu'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import ModelDialog from './ModelDialog'

export default function ModelListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const can = usePermissions()
  const canEdit = can('REPORT_EDIT')
  const [models, setModels] = useState<DataModelItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [datasources, setDatasources] = useState<DataSource[]>([])
  const [datasourcesError, setDatasourcesError] = useState<string>()
  const [dialog, setDialog] = useState<{ model?: DataModelItem; file?: ModelExportConfig } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    setError(null)
    modelingApi.listModels().then(setModels).catch(e => setError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [t])
  useEffect(load, [load])
  // Data sources are needed for a new model only, so their failure does not hide the list
  useEffect(() => {
    if (!canEdit) return
    datasourceApi.list().then(setDatasources).catch(e => setDatasourcesError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [canEdit, t])

  const remove = async (m: DataModelItem) => {
    if (!await confirmDialog({
      title: t('models.delete_title', { name: m.name }), message: t('models.delete_message'), confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await modelingApi.deleteModel(m.id)
      setModels(prev => (prev ?? []).filter(x => x.id !== m.id))
      toast.success(t('common.deleted'))
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }

  const togglePublished = async (m: DataModelItem) => {
    try {
      const updated = await modelingApi.updateModel(m.id, { isPublished: !m.isPublished })
      setModels(prev => (prev ?? []).map(x => (x.id === m.id ? updated : x)))
      toast.success(t(updated.isPublished ? 'models.now_published' : 'models.now_private'))
    } catch (e) {
      toastApiError(e, t('common.failed_to_update'))
    }
  }

  const openFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const config = JSON.parse(await file.text()) as ModelExportConfig
      if (!Array.isArray(config.tables) || !Array.isArray(config.relationships)) throw new Error('Not a data model')
      setDialog({ file: config })
    } catch {
      toast.error(t('models.bad_file'))
    }
  }

  const newButton = canEdit && (
    <button type="button" onClick={() => setDialog({})} className="btn-primary"><Plus className="w-4 h-4" /> {t('models.new_model')}</button>
  )

  return (
    <div className="max-w-[1000px] mx-auto">
      <PageHeader title={t('models.title')} description={t('models.page_desc')} actions={canEdit && (
        <>
          <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={openFile} />
          <button type="button" onClick={() => fileRef.current?.click()} className="btn-secondary"><Upload className="w-4 h-4" /> {t('models.import_from_file')}</button>
          {newButton}
        </>
      )} />

      {error ? <ErrorState message={error} onRetry={load} /> : !models ? <LoadingSpinner /> : models.length === 0 ? (
        <EmptyState icon={<Boxes className="w-12 h-12" />} title={t('models.no_models')} description={t(canEdit ? 'models.create_first' : 'models.none_published')} action={newButton} />
      ) : (
        <div className="space-y-3">
          {models.map(m => (
            <div key={m.id} className="card p-4 flex flex-wrap items-center gap-x-4 gap-y-3">
              <div className="w-10 h-10 rounded-lg bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center shrink-0">
                <Boxes className="w-5 h-5 text-violet-600 dark:text-violet-400" />
              </div>
              <div className="flex-1 min-w-48">
                <p className="flex flex-wrap items-center gap-x-2">
                  <Link to={`/models/${m.id}`} className="font-medium text-slate-800 dark:text-white hover:text-brand-600 dark:hover:text-brand-400 break-words">{m.name}</Link>
                  {canEdit && (
                    <span className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      {m.isPublished ? <Globe className="w-3.5 h-3.5 text-emerald-500" /> : <Lock className="w-3.5 h-3.5" />} {t(m.isPublished ? 'models.published' : 'models.unpublished')}
                    </span>
                  )}
                </p>
                {m.description && <p className="text-xs text-slate-500 dark:text-slate-400">{m.description}</p>}
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('models.summary', { source: m.datasourceName ?? '-', tables: m.tableCount, fields: m.fieldCount, relationships: m.relationshipCount })}
                </p>
              </div>
              {can('QUERY_EXECUTE') && (
                <button type="button" onClick={() => navigate(`/explore/${m.id}`)} className="btn-secondary" disabled={m.fieldCount === 0}><Play className="w-4 h-4" /> {t('models.explore')}</button>
              )}
              <ActionMenu actions={[
                canEdit && { label: t('common.edit'), icon: Pencil, onClick: () => navigate(`/models/${m.id}`) },
                canEdit && { label: t('models.model_settings'), icon: Settings2, onClick: () => setDialog({ model: m }) },
                canEdit && { label: t(m.isPublished ? 'common.unpublish' : 'common.publish'), icon: m.isPublished ? Lock : Globe, onClick: () => { void togglePublished(m) } },
                canEdit && { label: t('common.delete'), icon: Trash2, danger: true, onClick: () => { void remove(m) } },
              ]} />
            </div>
          ))}
        </div>
      )}

      {dialog && (
        <ModelDialog model={dialog.model} file={dialog.file} datasources={datasources} datasourcesError={datasourcesError}
          onClose={() => setDialog(null)} onSaved={id => { if (dialog.model) load(); else navigate(`/models/${id}`) }} />
      )}
    </div>
  )
}
