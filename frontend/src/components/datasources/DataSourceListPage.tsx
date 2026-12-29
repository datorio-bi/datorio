import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CheckCircle, Database, Pencil, Plus, Trash2, XCircle, Zap } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { datasourceApi } from '@/api/datasources'
import type { DataSource } from '@/types'
import { usePermissions } from '@/components/auth/usePermissions'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import DataSourceDialog from './DataSourceDialog'

const TYPES: Record<string, string> = { POSTGRESQL: 'PostgreSQL', CLICKHOUSE: 'ClickHouse' }

export default function DataSourceListPage() {
  const { t } = useTranslation()
  const can = usePermissions()
  const [params] = useSearchParams()
  // A link from the search or from a folder points at one data source
  const wanted = Number(params.get('id')) || null
  const [sources, setSources] = useState<DataSource[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ source?: DataSource } | null>(null)
  const [tests, setTests] = useState<Record<number, 'running' | { success: boolean; message: string }>>({})

  const load = useCallback(() => {
    setError(null)
    datasourceApi.list().then(setSources).catch(e => setError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [t])
  useEffect(load, [load])
  const loaded = sources !== null
  useEffect(() => {
    if (loaded && wanted) document.getElementById(`datasource-${wanted}`)?.scrollIntoView({ block: 'nearest' })
  }, [loaded, wanted])

  const test = async (id: number) => {
    setTests(prev => ({ ...prev, [id]: 'running' }))
    let result: { success: boolean; message: string }
    try {
      result = await datasourceApi.test(id)
    } catch (e) {
      result = { success: false, message: apiErrorMessage(e, t('datasources.connection_test_failed')) }
    }
    setTests(prev => ({ ...prev, [id]: result }))
  }

  const remove = async (ds: DataSource) => {
    if (!await confirmDialog({
      title: t('datasources.delete_title', { name: ds.name }), message: t('datasources.delete_message'), confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await datasourceApi.delete(ds.id)
      setSources(prev => (prev ?? []).filter(s => s.id !== ds.id))
      toast.success(t('common.deleted'))
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }

  const newButton = can('DATASOURCE_CREATE') && (
    <button type="button" onClick={() => setDialog({})} className="btn-primary"><Plus className="w-4 h-4" /> {t('datasources.add_source')}</button>
  )

  return (
    <div className="max-w-[1000px] mx-auto">
      <PageHeader title={t('datasources.title')} description={t('datasources.page_desc')} actions={newButton} />

      {error ? <ErrorState message={error} onRetry={load} /> : !sources ? <LoadingSpinner /> : sources.length === 0 ? (
        <EmptyState icon={<Database className="w-12 h-12" />} title={t('datasources.no_datasources')} description={newButton ? t('datasources.connect_first') : undefined} action={newButton} />
      ) : (
        <div className="space-y-3">
          {sources.map(ds => {
            const state = tests[ds.id]
            return (
              <div key={ds.id} id={`datasource-${ds.id}`} className={clsx('card p-4 flex items-center gap-4', ds.id === wanted && 'ring-2 ring-brand-500')}>
                <div className="w-10 h-10 rounded-lg bg-brand-50 dark:bg-brand-900/30 flex items-center justify-center shrink-0">
                  <Database className="w-5 h-5 text-brand-600 dark:text-brand-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-slate-800 dark:text-white break-words">{ds.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 break-all">{TYPES[ds.type] ?? ds.type}, {ds.host}:{ds.port}{ds.databaseName && `/${ds.databaseName}`}</p>
                  {ds.description && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{ds.description}</p>}
                  {typeof state === 'object' && (
                    <p role="status" className={clsx('mt-1.5 flex items-start gap-1.5 text-xs break-words', state.success ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>
                      {state.success ? <CheckCircle className="w-3.5 h-3.5 mt-px shrink-0" /> : <XCircle className="w-3.5 h-3.5 mt-px shrink-0" />}
                      <span className="min-w-0">{state.success ? t('datasources.connection_success') : t('datasources.connection_failed', { message: state.message })}</span>
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button type="button" onClick={() => test(ds.id)} disabled={state === 'running'} className="btn-ghost p-2" title={t('datasources.test')} aria-label={t('datasources.test')}>
                    <Zap className={clsx('w-4 h-4', state === 'running' && 'animate-pulse text-brand-500')} />
                  </button>
                  {can('DATASOURCE_EDIT') && (
                    <button type="button" onClick={() => setDialog({ source: ds })} className="btn-ghost p-2" title={t('common.edit')} aria-label={t('common.edit')}><Pencil className="w-4 h-4" /></button>
                  )}
                  {can('DATASOURCE_DELETE') && (
                    <button type="button" onClick={() => remove(ds)} className="btn-ghost p-2 text-red-500! dark:text-red-400!" title={t('common.delete')} aria-label={t('common.delete')}><Trash2 className="w-4 h-4" /></button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {dialog && <DataSourceDialog source={dialog.source} onClose={() => setDialog(null)} onSaved={load} />}
    </div>
  )
}
