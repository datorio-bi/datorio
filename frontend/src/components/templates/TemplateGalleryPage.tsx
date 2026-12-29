import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Copy, Download, Eye, LayoutTemplate, Pencil, Plus, Search, Upload, X } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { templateApi, type ReportExportConfig, type TemplateItem } from '@/api/templates'
import { usePermissions } from '@/components/auth/usePermissions'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import ActionMenu from '@/components/common/ActionMenu'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { safeImageUrl } from '@/utils/sanitizeHtml'
import TemplateDialog from './TemplateDialog'
import UseTemplateDialog from './UseTemplateDialog'
import SaveReportDialog from './SaveReportDialog'
import LoadReportDialog from './LoadReportDialog'
import { readReportFile, saveReportFile } from './reportFile'

const PAGE = 100

async function loadTemplates(): Promise<TemplateItem[]> {
  const all = new Map<number, TemplateItem>()
  for (let page = 0; ; page++) {
    const part = await templateApi.list(page, PAGE)
    part.forEach(x => all.set(x.id, x))
    if (part.length < PAGE) return [...all.values()].sort((a, b) => a.name.localeCompare(b.name))
  }
}

type Dialog = { type: 'mark' | 'save' } | { type: 'edit' | 'use'; template: TemplateItem } | { type: 'load'; config: ReportExportConfig }

export default function TemplateGalleryPage() {
  const { t } = useTranslation()
  const canEdit = usePermissions()('REPORT_EDIT')
  const [templates, setTemplates] = useState<TemplateItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [badImages, setBadImages] = useState<Set<string>>(new Set())
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    setError(null)
    loadTemplates().then(setTemplates).catch(e => setError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [t])
  useEffect(load, [load])

  const openFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const config = await readReportFile(file)
    if (config) setDialog({ type: 'load', config })
    else toast.error(t('templates.bad_file'))
  }

  const unmark = async (template: TemplateItem) => {
    if (!await confirmDialog({ title: t('templates.unmark_title', { name: template.name }), message: t('templates.unmark_message'), confirmText: t('templates.unmark') })) return
    try {
      await templateApi.unmarkAsTemplate(template.id)
      setTemplates(prev => (prev ?? []).filter(x => x.id !== template.id))
      toast.success(t('templates.unmarked'))
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
    }
  }

  const categories = [...new Set((templates ?? []).map(x => x.category).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b))
  // The last template of the chosen category may be gone
  const chosen = categories.includes(category) ? category : ''
  const needle = search.trim().toLowerCase()
  const shown = (templates ?? []).filter(x => (!chosen || x.category === chosen)
    && `${x.name} ${x.description ?? ''} ${x.preview ?? ''}`.toLowerCase().includes(needle))

  const markButton = canEdit && <button type="button" onClick={() => setDialog({ type: 'mark' })} className="btn-primary"><Plus className="w-4 h-4" /> {t('templates.add')}</button>

  return (
    <div className="max-w-[1100px] mx-auto">
      <PageHeader title={t('templates.title')} description={t('templates.page_desc')} actions={canEdit && (
        <>
          <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={openFile} />
          <button type="button" onClick={() => setDialog({ type: 'save' })} className="btn-secondary"><Download className="w-4 h-4" /> {t('templates.save_report')}</button>
          <button type="button" onClick={() => fileRef.current?.click()} className="btn-secondary"><Upload className="w-4 h-4" /> {t('templates.load_from_file')}</button>
          {markButton}
        </>
      )} />

      {error ? <ErrorState message={error} onRetry={load} /> : !templates ? <LoadingSpinner /> : templates.length === 0 ? (
        <EmptyState icon={<LayoutTemplate className="w-12 h-12" />} title={t('templates.no_templates')} description={t(canEdit ? 'templates.no_templates_desc' : 'templates.none_yet')} action={markButton} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-5">
            <div className="relative w-full sm:w-64 mr-2">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input className="input pl-9" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('templates.search_placeholder')} aria-label={t('templates.search_placeholder')} />
            </div>
            {categories.length > 0 && ['', ...categories].map(c => (
              <button key={c} type="button" aria-pressed={chosen === c} onClick={() => setCategory(c)}
                className={clsx('px-3 py-1.5 rounded-full text-sm font-medium transition-colors', chosen === c
                  ? 'bg-brand-600 text-white'
                  : 'bg-surface-100 dark:bg-dark-surface-100 text-slate-600 dark:text-slate-300 hover:bg-surface-200 dark:hover:bg-dark-surface-200')}>
                {c || t('templates.all_categories')}
              </button>
            ))}
          </div>
          {shown.length === 0 ? <EmptyState icon={<Search className="w-12 h-12" />} title={t('common.no_results')} /> : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {shown.map(template => {
                const image = safeImageUrl(template.thumbnailUrl)
                return (
                  <div key={template.id} className="card flex flex-col overflow-hidden">
                    <div className="h-32 bg-linear-to-br from-brand-50 to-violet-50 dark:from-brand-900/20 dark:to-violet-900/20 flex items-center justify-center">
                      {image && !badImages.has(image)
                        ? <img src={image} alt="" className="w-full h-full object-cover" onError={() => setBadImages(prev => new Set(prev).add(image))} />
                        : <LayoutTemplate className="w-12 h-12 text-brand-300 dark:text-brand-700" />}
                    </div>
                    <div className="flex flex-col flex-1 p-4">
                      <div className="flex items-start gap-2">
                        <h2 className="flex-1 min-w-0 font-semibold text-slate-800 dark:text-white break-words">{template.name}</h2>
                        <ActionMenu className="-mt-1 -mr-2" actions={[
                          canEdit && { label: t('templates.edit'), icon: Pencil, onClick: () => setDialog({ type: 'edit', template }) },
                          { label: t('templates.save_to_file'), icon: Download, onClick: () => { saveReportFile(template.id).catch(e => toastApiError(e, t('common.operation_failed'))) } },
                          canEdit && { label: t('templates.unmark'), icon: X, onClick: () => { void unmark(template) } },
                        ]} />
                      </div>
                      {(template.preview || template.description) && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 line-clamp-3">{template.preview || template.description}</p>}
                      <div className="flex flex-wrap items-center gap-2 mt-2 mb-4 text-xs text-slate-500 dark:text-slate-400">
                        {template.category && <span className="px-1.5 py-0.5 rounded-sm bg-surface-100 dark:bg-dark-surface-100">{template.category}</span>}
                        <span>{t('templates.widgets_count', { count: template.widgetCount })}</span>
                      </div>
                      <div className="flex flex-wrap gap-2 mt-auto">
                        {canEdit && <button type="button" onClick={() => setDialog({ type: 'use', template })} className="btn-primary"><Copy className="w-4 h-4" /> {t('templates.new_report')}</button>}
                        <Link to={`/reports/${template.id}`} className="btn-secondary"><Eye className="w-4 h-4" /> {t('templates.open')}</Link>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {dialog?.type === 'mark' && <TemplateDialog categories={categories} onClose={() => setDialog(null)} onSaved={load} />}
      {dialog?.type === 'edit' && <TemplateDialog template={dialog.template} categories={categories} onClose={() => setDialog(null)} onSaved={load} />}
      {dialog?.type === 'use' && <UseTemplateDialog template={dialog.template} onClose={() => setDialog(null)} />}
      {dialog?.type === 'save' && <SaveReportDialog onClose={() => setDialog(null)} />}
      {dialog?.type === 'load' && <LoadReportDialog config={dialog.config} onClose={() => setDialog(null)} onTemplateAdded={load} />}
    </div>
  )
}
