import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, Download, Eye, EyeOff, Globe, Lock, Pencil, Play, Plus, Settings2, Table2, Trash2, Unlink } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { modelingApi, type DataModelDetail, type ModelFieldItem, type ModelFieldRequest, type ModelRelationshipItem, type ModelTableItem } from '@/api/modeling'
import { usePermissions } from '@/components/auth/usePermissions'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import ActionMenu from '@/components/common/ActionMenu'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { safeFileName, saveBlob } from '@/utils/exportRows'
import ModelDialog from './ModelDialog'
import FieldDialog from './FieldDialog'
import RelationshipDialog from './RelationshipDialog'
import TablePickerDialog from './TablePickerDialog'
import { AGGREGATIONS, fieldRequest, ROLE_COLORS, ROLE_ICONS, ROLES } from './fields'

type Dialog = { type: 'settings' | 'tables' | 'relationship' } | { type: 'field'; table: ModelTableItem; field?: ModelFieldItem }

const smallSelect = 'input w-auto! px-2! py-1! text-xs!'

export default function ModelEditorPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const modelId = Number(useParams<{ id: string }>().id)
  const can = usePermissions()
  const canEdit = can('REPORT_EDIT')
  const [model, setModel] = useState<DataModelDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const [dialog, setDialog] = useState<Dialog | null>(null)

  const load = useCallback(() => {
    setError(null)
    modelingApi.getModel(modelId).then(setModel).catch(e => setError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [modelId, t])
  useEffect(load, [load])

  // The page keeps its place: a changed field is put into the loaded model
  const updateFields = (tableId: number, change: (fields: ModelFieldItem[]) => ModelFieldItem[]) =>
    setModel(prev => prev && { ...prev, tables: prev.tables.map(x => (x.id === tableId ? { ...x, fields: change(x.fields) } : x)) })
  const putField = (saved: ModelFieldItem) => updateFields(saved.modelTableId, fields =>
    fields.some(f => f.id === saved.id) ? fields.map(f => (f.id === saved.id ? saved : f)) : [...fields, saved])

  const patchField = async (field: ModelFieldItem, patch: Partial<ModelFieldRequest>) => {
    try {
      putField(await modelingApi.updateField(field.id, fieldRequest(field, patch)))
    } catch (e) {
      toastApiError(e, t('common.failed_to_update'))
    }
  }

  const nameOf = (tableId: number, alias: string | null) => {
    const table = model?.tables.find(x => x.id === tableId)
    return table?.label || table?.tableName || alias
  }

  const remove = async (title: string, message: string, request: () => Promise<unknown>, done: () => void) => {
    if (!await confirmDialog({ title, message, confirmText: t('common.delete'), danger: true })) return
    try {
      await request()
      toast.success(t('common.deleted'))
      done()
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }
  const removeTable = (table: ModelTableItem) =>
    remove(t('models.remove_table_title', { name: table.label || table.tableName }), t('models.remove_table_message'), () => modelingApi.removeTable(table.id), load)
  const removeField = (field: ModelFieldItem) =>
    remove(t('models.remove_field_title', { name: field.label }), t('models.remove_field_message'), () => modelingApi.removeField(field.id),
      () => updateFields(field.modelTableId, fields => fields.filter(f => f.id !== field.id)))
  const removeRelationship = (rel: ModelRelationshipItem) =>
    remove(t('models.remove_relationship_title'), t('models.remove_relationship_message', { left: nameOf(rel.leftTableId, rel.leftTableAlias), right: nameOf(rel.rightTableId, rel.rightTableAlias) }),
      () => modelingApi.removeRelationship(rel.id), load)

  const exportFile = async () => {
    try {
      const config = await modelingApi.exportModel(modelId)
      saveBlob(new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' }), `${safeFileName(model?.name, 'model')}.json`)
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
    }
  }

  const toggle = (tableId: number) => setCollapsed(prev => {
    const next = new Set(prev)
    if (!next.delete(tableId)) next.add(tableId)
    return next
  })

  const back = <Link to="/models" className="inline-flex items-center gap-1 mb-2 text-sm text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400"><ArrowLeft className="w-4 h-4" /> {t('models.title')}</Link>
  if (error) return <div className="max-w-[1100px] mx-auto">{back}<ErrorState message={error} onRetry={load} /></div>
  if (!model) return <LoadingSpinner />

  const addTables = canEdit && can('DATASOURCE_VIEW') && (
    <button type="button" onClick={() => setDialog({ type: 'tables' })} className="btn-secondary"><Plus className="w-4 h-4" /> {t('models.add_tables')}</button>
  )
  return (
    <div className="max-w-[1100px] mx-auto">
      {back}
      <PageHeader
        title={model.name}
        description={
          <>
            {model.description && <span className="block">{model.description}</span>}
            <span className="flex flex-wrap items-center gap-x-3">
              <span>{model.datasourceName}</span>
              <span className="inline-flex items-center gap-1">
                {model.isPublished ? <Globe className="w-3.5 h-3.5 text-emerald-500" /> : <Lock className="w-3.5 h-3.5" />} {t(model.isPublished ? 'models.published' : 'models.unpublished')}
              </span>
            </span>
          </>
        }
        actions={
          <>
            <ActionMenu actions={[
              canEdit && { label: t('models.model_settings'), icon: Settings2, onClick: () => setDialog({ type: 'settings' }) },
              { label: t('models.export_to_file'), icon: Download, onClick: () => { void exportFile() } },
            ]} />
            {addTables}
            {can('QUERY_EXECUTE') && (
              <button type="button" onClick={() => navigate(`/explore/${modelId}`)} className="btn-primary" disabled={model.tables.length === 0}><Play className="w-4 h-4" /> {t('models.explore')}</button>
            )}
          </>
        } />

      {model.tables.length === 0 ? (
        <EmptyState icon={<Table2 className="w-12 h-12" />} title={t('models.no_tables')} description={t('models.no_tables_desc')} action={addTables} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 space-y-3 min-w-0">
            <h2 className="font-semibold text-slate-800 dark:text-white">{t('models.tables')}</h2>
            {model.tables.map(table => {
              const open = !collapsed.has(table.id)
              return (
                <div key={table.id} className="card overflow-hidden">
                  <div className="flex items-center gap-2 pr-3 bg-surface-50 dark:bg-dark-surface-100">
                    <button type="button" aria-expanded={open} onClick={() => toggle(table.id)} className="flex flex-1 min-w-0 items-center gap-2 pl-3 py-3 text-left">
                      {open ? <ChevronDown className="w-4 h-4 shrink-0 text-slate-400" /> : <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" />}
                      <span className="font-medium text-slate-800 dark:text-white truncate">{table.label || table.tableName}</span>
                      <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {[table.tableSchema && `${table.tableSchema}.${table.tableName}`, t('models.fields_count', { count: table.fields.length })].filter(Boolean).join(', ')}
                      </span>
                    </button>
                    {canEdit && (
                      <ActionMenu actions={[
                        { label: t('models.new_field'), icon: Plus, onClick: () => setDialog({ type: 'field', table }) },
                        { label: t('models.remove_table'), icon: Trash2, danger: true, onClick: () => { void removeTable(table) } },
                      ]} />
                    )}
                  </div>
                  {open && (
                    <div className="divide-y divide-surface-100 dark:divide-dark-surface-100">
                      {table.fields.map(field => {
                        const Icon = ROLE_ICONS[field.fieldRole] ?? ROLE_ICONS.DIMENSION
                        return (
                          <div key={field.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                            <span title={t(`models.role_name.${field.fieldRole}`)} className={clsx('w-6 h-6 rounded-sm flex items-center justify-center shrink-0', ROLE_COLORS[field.fieldRole] ?? ROLE_COLORS.DIMENSION, field.hidden && 'opacity-50')}>
                              <Icon className="w-3.5 h-3.5" />
                            </span>
                            <span className={clsx('flex-1 min-w-32', field.hidden && 'opacity-50')} title={field.description ?? undefined}>
                              <span className="block text-slate-800 dark:text-white break-words">{field.label}</span>
                              <span className="block text-xs text-slate-500 dark:text-slate-400 break-all">
                                {field.expression || (field.columnName !== field.label && field.columnName)}
                              </span>
                            </span>
                            {canEdit ? (
                              <>
                                {field.fieldRole === 'MEASURE' && (
                                  <select value={field.aggregation || 'SUM'} onChange={e => { void patchField(field, { aggregation: e.target.value }) }} className={smallSelect} aria-label={t('models.aggregation')}>
                                    {AGGREGATIONS.map(a => <option key={a} value={a}>{t(`models.aggregation_name.${a}`)}</option>)}
                                  </select>
                                )}
                                <select value={field.fieldRole} onChange={e => { void patchField(field, { fieldRole: e.target.value }) }} className={smallSelect} aria-label={t('models.role')}>
                                  {ROLES.map(r => <option key={r} value={r}>{t(`models.role_name.${r}`)}</option>)}
                                </select>
                                <button type="button" onClick={() => { void patchField(field, { hidden: !field.hidden }) }} className="btn-ghost p-1.5"
                                  title={t(field.hidden ? 'models.show_field' : 'models.hide_field')} aria-label={t(field.hidden ? 'models.show_field' : 'models.hide_field')}>
                                  {field.hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                                <ActionMenu actions={[
                                  { label: t('common.edit'), icon: Pencil, onClick: () => setDialog({ type: 'field', table, field }) },
                                  { label: t('common.delete'), icon: Trash2, danger: true, onClick: () => { void removeField(field) } },
                                ]} />
                              </>
                            ) : (
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                {t(field.fieldRole === 'MEASURE' ? `models.aggregation_name.${field.aggregation || 'SUM'}` : `models.role_name.${field.fieldRole}`)}
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </section>

          <section className="space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2 min-h-6">
              <h2 className="font-semibold text-slate-800 dark:text-white">{t('models.relationships')}</h2>
              {canEdit && model.tables.length > 1 && (
                <button type="button" onClick={() => setDialog({ type: 'relationship' })} className="btn-ghost px-2 py-1 text-xs"><Plus className="w-3.5 h-3.5" /> {t('models.add_relationship')}</button>
              )}
            </div>
            {model.relationships.length === 0 ? (
              <div className="card p-4 text-center text-sm text-slate-500 dark:text-slate-400">
                <Unlink className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                {t(model.tables.length > 1 ? 'models.no_relationships' : 'models.one_table')}
              </div>
            ) : model.relationships.map(rel => (
              <div key={rel.id} className="card p-3 text-sm">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium px-1.5 py-0.5 rounded-sm bg-surface-100 dark:bg-dark-surface-100 text-slate-600 dark:text-slate-300">{rel.joinType} JOIN</span>
                  {canEdit && (
                    <button type="button" onClick={() => { void removeRelationship(rel) }} className="btn-ghost p-1 text-red-600 dark:text-red-400" title={t('common.delete')} aria-label={t('common.delete')}><Trash2 className="w-3.5 h-3.5" /></button>
                  )}
                </div>
                <p className="break-words text-slate-500 dark:text-slate-400"><span className="font-medium text-slate-800 dark:text-white">{nameOf(rel.leftTableId, rel.leftTableAlias)}</span>.{rel.leftColumn}</p>
                <p className="flex items-start gap-1.5 text-slate-500 dark:text-slate-400">
                  <ArrowRight className="w-3.5 h-3.5 mt-0.5 text-violet-400 shrink-0" />
                  <span className="min-w-0 break-words"><span className="font-medium text-slate-800 dark:text-white">{nameOf(rel.rightTableId, rel.rightTableAlias)}</span>.{rel.rightColumn}</span>
                </p>
              </div>
            ))}
          </section>
        </div>
      )}

      {dialog?.type === 'settings' && <ModelDialog model={model} onClose={() => setDialog(null)} onSaved={load} />}
      {dialog?.type === 'tables' && <TablePickerDialog model={model} onClose={() => setDialog(null)} onAdded={setModel} />}
      {dialog?.type === 'relationship' && <RelationshipDialog model={model} onClose={() => setDialog(null)} onSaved={load} />}
      {dialog?.type === 'field' && <FieldDialog table={dialog.table} field={dialog.field} onClose={() => setDialog(null)} onSaved={putField} />}
    </div>
  )
}
