import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import {
  ArrowLeft, Download, ExternalLink, Eye, Layers, ListTree, Loader2, PanelRightClose, PanelRightOpen, Pencil, Redo2, Save,
  Settings2, Shapes, SlidersHorizontal, Undo2, Upload, Wrench, Zap, type LucideIcon,
} from 'lucide-react'
import clsx from 'clsx'
import { reportApi } from '@/api/reports'
import { usePermissions } from '@/components/auth/usePermissions'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import ErrorState from '@/components/common/ErrorState'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import { useUnsavedGuard } from '@/components/common/useUnsavedGuard'
import ActionConfigPanel from '@/components/interactive/ActionConfigPanel'
import { useSplit } from '@/components/sql/useSplit'
import { docOf, useDesignerStore } from '@/store/useDesignerStore'
import ComponentPalette from './ComponentPalette'
import ContainerDesigner from './ContainerDesigner'
import DesignerCanvas from './DesignerCanvas'
import FiltersPanel from './filters/FiltersPanel'
import { COLS } from './model'
import { usePreviews } from './previewStore'
import PropertyPanel from './PropertyPanel'
import ReportSettings from './ReportSettings'
import { loadReport, newSavedIds, saveReport } from './saveReport'
import { useQueryTexts } from './usedFilters'
import WidgetOutline from './WidgetOutline'

/** A report created here keeps its state when the address changes to its own: it is not loaded again */
let createdSlug: string | null = null

type LeftTab = 'components' | 'filters' | 'widgets' | 'report'
type RightTab = 'props' | 'containers' | 'actions'

const LEFT_TABS: Array<{ id: LeftTab; icon: LucideIcon; label: string }> = [
  { id: 'components', icon: Shapes, label: 'widgets.components' },
  { id: 'filters', icon: SlidersHorizontal, label: 'designer.filters' },
  { id: 'widgets', icon: ListTree, label: 'designer.outline' },
  { id: 'report', icon: Settings2, label: 'designer.report_settings' },
]
const RIGHT_TABS: Array<{ id: RightTab; icon: LucideIcon; label: string }> = [
  { id: 'props', icon: Wrench, label: 'designer.tabs.properties_panel' },
  { id: 'containers', icon: Layers, label: 'designer.tabs.panel_title' },
  { id: 'actions', icon: Zap, label: 'interactive.actions' },
]

/** Is the text being typed, or a dialog open: the keys belong to them */
const isBusy = (target: EventTarget | null) =>
  (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) || !!document.querySelector('[role=dialog]')

export default function ReportDesignerPage() {
  const { t } = useTranslation()
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const can = usePermissions()

  const reportId = useDesignerStore(s => s.reportId)
  const reportSlug = useDesignerStore(s => s.reportSlug)
  const reportName = useDesignerStore(s => s.reportName)
  const reportStatus = useDesignerStore(s => s.reportStatus)
  const dirty = useDesignerStore(s => s.dirty)
  const previewMode = useDesignerStore(s => s.previewMode)
  const canUndo = useDesignerStore(s => s.past.length > 0)
  const canRedo = useDesignerStore(s => s.future.length > 0)
  const selectedId = useDesignerStore(s => s.selectedWidgetId)
  const containerCount = useDesignerStore(s => s.containers.length)
  const filterCount = useDesignerStore(s => s.parameters.length)
  const { setReportMeta, togglePreview, undo, redo } = useDesignerStore.getState()

  const [state, setState] = useState<'loading' | 'ready' | { error: string }>(() => !id || id === createdSlug ? 'ready' : 'loading')
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [goTo, setGoTo] = useState<string | null>(null)
  const [leftTab, setLeftTab] = useState<LeftTab | null>('components')
  const [rightTab, setRightTab] = useState<RightTab>('props')
  const [rightOpen, setRightOpen] = useState(true)
  const [openFilter, setOpenFilter] = useState<string | null>(null)
  const [leftWidth, dragLeft] = useSplit('datorio.designer.left', 280, { axis: 'x', min: 220, max: () => Math.min(560, window.innerWidth / 2) })
  const [rightWidth, dragRight] = useSplit('datorio.designer.right', 340, { axis: 'x', min: 280, max: () => Math.min(640, window.innerWidth / 2), sign: -1 })

  // ── Opening ──
  useEffect(() => {
    if (id && id === createdSlug) { createdSlug = null; return }
    usePreviews.getState().clear()
    useDesignerStore.getState().reset(id ? '' : t('designer.new_report_name'))
    if (!id) { setState('ready'); return }
    let left = false
    setState('loading')
    loadReport(id)
      .then(({ report, doc, layout }) => {
        if (left) return
        useDesignerStore.getState().load({
          reportId: report.id, reportSlug: report.slug, reportStatus: report.status, reportName: report.name, reportDescription: report.description ?? '', layout,
        }, doc)
        setState('ready')
        // The texts tell which filters the widgets use
        const queries = [...doc.widgets, ...Object.values(doc.widgetLayers).flat()].flatMap(s => s.queryId ? [s.queryId] : [])
        new Set(queries).forEach(id => useQueryTexts.getState().load(id, true).catch(() => undefined))
      })
      .catch(err => { if (!left) setState({ error: apiErrorMessage(err, t('designer.failed_load')) }) })
    return () => { left = true }
  }, [id, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    if (createdSlug) return
    useDesignerStore.getState().reset()
    usePreviews.getState().clear()
  }, [])

  // ── Saving ──
  const savingRef = useRef(false)
  const save = useCallback(async () => {
    if (savingRef.current) return
    const s = useDesignerStore.getState()
    const names = s.parameters.map(p => p.name.trim())
    const repeated = names.find((name, i) => name && names.indexOf(name) !== i)
    const problem = !s.reportName.trim() ? t('designer.report_name_required')
      : names.includes('') ? t('designer.filter_name_required')
        : repeated ? t('designer.filter_name_repeated', { name: repeated }) : null
    if (problem) { toast.error(problem); return }

    savingRef.current = true
    setSaving(true)
    const ids = newSavedIds()
    const sent = { doc: docOf(s), name: s.reportName, description: s.reportDescription }
    try {
      const created = await saveReport({
        reportId: s.reportId, name: sent.name.trim(), description: sent.description, layout: s.layout, doc: sent.doc, saved: s.saved.doc,
      }, ids)
      if (created) useDesignerStore.setState({ reportId: created.id, reportSlug: created.slug, reportStatus: created.status })
      useDesignerStore.getState().applySaved(ids, sent)
      toast.success(t(created ? 'designer.report_created' : 'designer.report_saved'))
      if (created) setGoTo(`/reports/${created.slug}/edit`)
    } catch (err) {
      // What was already written keeps its ids, so the next attempt goes on from there
      useDesignerStore.getState().applySaved(ids)
      toastApiError(err, t('designer.failed_save'))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [t])

  useUnsavedGuard(dirty && !goTo)
  useEffect(() => {
    if (!goTo) return
    createdSlug = goTo.split('/')[2]
    navigate(goTo, { replace: true })
    setGoTo(null)
  }, [goTo, navigate])

  const isPublished = reportStatus === 'PUBLISHED'
  const publish = async () => {
    if (!reportId) return
    try {
      await (isPublished ? reportApi.unpublish(reportId) : reportApi.publish(reportId))
      useDesignerStore.getState().setReportStatus(isPublished ? 'DRAFT' : 'PUBLISHED')
      toast.success(t(isPublished ? 'designer.unpublished' : 'designer.published'))
    } catch (err) {
      toastApiError(err, t(isPublished ? 'designer.failed_unpublish' : 'designer.failed_publish'))
    }
  }

  // ── Keys ──
  useEffect(() => {
    if (state !== 'ready') return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const ctrl = e.ctrlKey || e.metaKey
      // The code of the key: with a national layout the letter is another one
      if (ctrl && e.code === 'KeyS') { e.preventDefault(); if (!document.querySelector('[role=dialog]')) void save(); return }
      if (isBusy(e.target)) return
      const s = useDesignerStore.getState()
      if (ctrl && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) s.redo(); else s.undo(); return }
      if (ctrl && e.code === 'KeyY') { e.preventDefault(); s.redo(); return }
      const widget = s.widgets.find(w => w.id === s.selectedWidgetId)
      if (!widget) return
      if (ctrl && e.code === 'KeyD') { e.preventDefault(); s.duplicateWidget(widget.id); return }
      if (ctrl || e.altKey) return
      if (e.key === 'Escape') { s.selectWidget(null); return }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); s.removeWidget(widget.id); return }
      const right = document.documentElement.dir === 'rtl' ? -1 : 1
      const step = { ArrowLeft: [-right, 0], ArrowRight: [right, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
      // A list or a group of buttons moves its own choice by arrows
      if (!step || (e.target instanceof HTMLElement && e.target.closest('button, [role=tablist], [role=radiogroup], [role=listbox]'))) return
      e.preventDefault()
      const { x, y, w, h } = widget.position
      s.moveWidget(widget.id, e.shiftKey
        ? { x, y, w: Math.max(1, Math.min(COLS - x, w + step[0])), h: Math.max(1, h + step[1]) }
        : { x: Math.max(0, Math.min(COLS - w, x + step[0])), y: Math.max(0, y + step[1]), w, h })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state, save])

  // A widget chosen on the page or in the list shows its settings
  useEffect(() => { if (selectedId) setRightTab(tab => tab === 'containers' ? 'props' : tab) }, [selectedId])

  if (state === 'loading') return <LoadingSpinner className="h-full" />
  if (state !== 'ready') return <ErrorState message={state.error} onRetry={() => setAttempt(a => a + 1)} />

  const showRight = (tab: RightTab) => { setRightTab(tab); setRightOpen(true) }
  const showFilters = (key?: string) => { setLeftTab('filters'); if (key) setOpenFilter(key) }
  const leftTitle = LEFT_TABS.find(x => x.id === leftTab)

  return (
    <div className="h-[calc(100%+3rem)] -m-6 flex flex-col">
      <header className="shrink-0 flex items-center gap-2 h-14 px-3 bg-white dark:bg-dark-surface-50 border-b border-surface-200 dark:border-dark-surface-100">
        <ToolButton icon={ArrowLeft} label={t('common.back')} onClick={() => navigate('/reports')} />
        <input
          value={reportName} onChange={e => setReportMeta({ reportName: e.target.value })}
          placeholder={t('designer.report_name_placeholder')} aria-label={t('designer.report_name_placeholder')}
          className="min-w-24 flex-1 max-w-2xl h-9 px-2 text-base font-semibold truncate rounded-lg bg-transparent border border-transparent outline-hidden text-slate-800 dark:text-white hover:border-surface-300 dark:hover:border-dark-surface-100 focus:border-brand-500"
        />
        {reportId && (
          <span className={clsx('hidden md:inline shrink-0 px-2 py-0.5 rounded-full text-xs font-medium', isPublished
            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
            : 'bg-surface-200 text-slate-600 dark:bg-dark-surface-100 dark:text-slate-300')}
          >
            {t(`common.status.${reportStatus.toLowerCase()}`)}
          </span>
        )}
        <div className="flex-1" />
        {dirty && (
          <span className="shrink-0 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400" title={t('designer.unsaved_changes')}>
            <span className="w-2 h-2 rounded-full bg-amber-500" /><span className="hidden xl:inline">{t('designer.unsaved_changes')}</span>
          </span>
        )}
        <ToolButton icon={Undo2} label={t('designer.undo')} onClick={undo} disabled={!canUndo} />
        <ToolButton icon={Redo2} label={t('designer.redo')} onClick={redo} disabled={!canRedo} />
        <button type="button" onClick={togglePreview} aria-pressed={previewMode} className="btn-ghost h-9 px-2.5 text-sm" title={t(previewMode ? 'designer.back_to_editing' : 'designer.preview')}>
          {previewMode ? <Pencil className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          <span className="hidden lg:inline">{t(previewMode ? 'common.edit' : 'designer.preview')}</span>
        </button>
        {reportSlug && <ToolButton icon={ExternalLink} label={t('designer.open_in_viewer')} onClick={() => window.open(`/reports/${reportSlug}`, '_blank')} />}
        {reportId && can('REPORT_PUBLISH') && (
          <button type="button" onClick={() => void publish()} className="btn-secondary h-9 px-3 text-sm" title={t(isPublished ? 'common.unpublish' : 'common.publish')}>
            {isPublished ? <Download className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
            <span className="hidden lg:inline">{t(isPublished ? 'common.unpublish' : 'common.publish')}</span>
          </button>
        )}
        <button type="button" onClick={() => void save()} disabled={saving || (!dirty && !!reportId)} className="btn-primary h-9 px-3 text-sm" title={`${t('common.save')} (Ctrl+S)`}>
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {saving ? t('common.saving') : t('common.save')}
        </button>
      </header>

      <div className="flex-1 min-h-0 flex">
        {!previewMode && (
          <>
            <nav className="shrink-0 w-14 py-2 flex flex-col items-center gap-1 bg-white dark:bg-dark-surface-50 border-r border-surface-200 dark:border-dark-surface-100">
              {LEFT_TABS.map(({ id: tab, icon: Icon, label }) => (
                <button
                  key={tab} type="button" title={t(label)} aria-label={t(label)} aria-pressed={leftTab === tab} onClick={() => setLeftTab(leftTab === tab ? null : tab)}
                  className={clsx('relative w-10 h-10 rounded-lg flex items-center justify-center transition-colors', leftTab === tab
                    ? 'bg-brand-100 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-surface-100 dark:hover:bg-dark-surface-100')}
                >
                  <Icon className="w-5 h-5" />
                  {tab === 'filters' && filterCount > 0 && <Count value={filterCount} />}
                </button>
              ))}
            </nav>
            {leftTitle && (
              <Side width={leftWidth} onDrag={dragLeft} side="left" title={t(leftTitle.label)}>
                {leftTab === 'components' && <ComponentPalette />}
                {leftTab === 'filters' && <FiltersPanel open={openFilter} onOpen={setOpenFilter} />}
                {leftTab === 'widgets' && <WidgetOutline />}
                {leftTab === 'report' && <ReportSettings />}
              </Side>
            )}
          </>
        )}

        <div className="isolate flex-1 min-w-0 overflow-auto bg-surface-100/60 dark:bg-dark-surface-0">
          <DesignerCanvas onOpenFilters={showFilters} onOpenContainers={() => showRight('containers')} />
        </div>

        {!previewMode && (rightOpen ? (
          <Side width={rightWidth} onDrag={dragRight} side="right" title={(
            <>
              <div role="tablist" className="flex-1 min-w-0 flex h-full">
                {RIGHT_TABS.map(({ id: tab, icon: Icon, label }) => (
                  <button
                    key={tab} type="button" role="tab" aria-selected={rightTab === tab} title={t(label)} onClick={() => setRightTab(tab)}
                    className={clsx('flex-auto min-w-0 px-1.5 flex items-center justify-center gap-1 text-xs font-medium border-b-2', rightTab === tab
                      ? 'border-brand-500 text-brand-600 dark:text-brand-400'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white')}
                  >
                    <Icon className="w-4 h-4 shrink-0" /><span className="truncate">{t(label)}</span>
                    {tab === 'containers' && containerCount > 0 && <span className="shrink-0 px-1.5 rounded-full text-[11px] bg-surface-200 dark:bg-dark-surface-100">{containerCount}</span>}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setRightOpen(false)} title={t('designer.collapse_panel')} aria-label={t('designer.collapse_panel')} className="shrink-0 p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white"><PanelRightClose className="w-4 h-4" /></button>
            </>
          )}>
            {rightTab === 'props' && <PropertyPanel onOpenFilter={showFilters} />}
            {rightTab === 'containers' && <ContainerDesigner />}
            {rightTab === 'actions' && <ActionConfigPanel />}
          </Side>
        ) : (
          <button type="button" onClick={() => setRightOpen(true)} title={t('designer.tabs.properties_panel')} aria-label={t('designer.tabs.properties_panel')}
            className="shrink-0 w-9 pt-3 flex justify-center bg-white dark:bg-dark-surface-50 border-l border-surface-200 dark:border-dark-surface-100 text-slate-400 hover:text-slate-700 dark:hover:text-white">
            <PanelRightOpen className="w-4 h-4" />
          </button>
        ))}
      </div>
    </div>
  )
}

const ToolButton = ({ icon: Icon, label, onClick, disabled }: { icon: LucideIcon; label: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" onClick={onClick} disabled={disabled} title={label} aria-label={label} className="btn-ghost shrink-0 w-9 h-9 p-0 justify-center disabled:opacity-40">
    <Icon className="w-4 h-4" />
  </button>
)

const Count = ({ value }: { value: number }) => (
  <span className="absolute top-0.5 right-0.5 min-w-4 h-4 px-1 rounded-full text-[10px] leading-4 text-center text-white bg-brand-600">{value}</span>
)

/** A side panel with a heading and a border that is dragged */
function Side({ width, onDrag, side, title, children }: {
  width: number; onDrag: ReturnType<typeof useSplit>[1]; side: 'left' | 'right'; title: ReactNode; children: ReactNode
}) {
  return (
    <aside style={{ width }} className={clsx('relative shrink-0 flex flex-col bg-surface-50 dark:bg-dark-surface-50 border-surface-200 dark:border-dark-surface-100', side === 'left' ? 'border-e' : 'border-s')}>
      <div className="shrink-0 h-10 flex items-center border-b border-surface-200 dark:border-dark-surface-100">
        {typeof title === 'string' ? <h2 className="px-3 truncate text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</h2> : title}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
      <div
        role="separator" aria-orientation="vertical" onPointerDown={onDrag}
        className={clsx('absolute inset-y-0 w-1.5 z-10 cursor-col-resize hover:bg-brand-400/60', side === 'left' ? '-end-1' : '-start-1')}
      />
    </aside>
  )
}
