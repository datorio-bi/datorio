import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowRight, ExternalLink, Filter, Highlighter, Layers, Pencil, Trash2, X, Zap } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { interactiveApi } from '@/api/interactive'
import { reportApi } from '@/api/reports'
import { useReportOptions } from '@/components/common/allReports'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import SearchSelect from '@/components/common/SearchSelect'
import type { DesignerWidget } from '@/components/designer/model'
import { usePreview } from '@/components/designer/previewStore'
import { AddButton, PanelMessage, Row, Segmented, Select, Toggle, control, iconButton } from '@/components/designer/ui'
import { widgetName } from '@/components/designer/widgetTypes'
import { useDesignerStore } from '@/store/useDesignerStore'
import type { DashboardActionItem, DashboardActionRequest, ReportParameter } from '@/types'

const TYPES = [
  { type: 'DRILL_REPLACE', icon: Layers, key: 'drill_replace' },
  { type: 'FILTER', icon: Filter, key: 'cross_filter' },
  { type: 'HIGHLIGHT', icon: Highlighter, key: 'highlight' },
  { type: 'NAVIGATE', icon: ArrowRight, key: 'navigate' },
  { type: 'URL', icon: ExternalLink, key: 'open_url' },
] as const
type ActionType = typeof TYPES[number]['type']

const SOURCES = ['CHART', 'TABLE']
const DATA_TARGETS = ['CHART', 'TABLE', 'KPI']

/** A value of the clicked row that goes to a filter; `split` takes a part of it and is kept as it is */
interface Passed { paramName: string; sourceField?: string; split?: unknown }

interface Draft {
  id?: number
  name: string
  type: ActionType
  onHover: boolean
  source: number | null
  /** Every widget except the source and `targets` */
  all: boolean
  targets: number[]
  sourceField: string
  targetField: string
  /** A drill either gives values to filters of the report or keeps the loaded rows with the clicked value */
  byFilter: boolean
  passed: Passed[]
  reportId: number | null
  url: string
  isActive: boolean
  config: Record<string, unknown>
}

const parts = (action: DashboardActionItem) => (action.targetWidgetIds || '').split(',').map(s => s.trim()).filter(Boolean)
const targetsOf = (action: DashboardActionItem) => {
  const all = parts(action).includes('*')
  return { all, ids: parts(action).filter(s => s !== '*').map(s => Math.abs(Number(s))).filter(n => n > 0) }
}

function toDraft(action: DashboardActionItem): Draft {
  const config = action.config ?? {}
  const type = action.actionType as ActionType
  const { all, ids } = targetsOf(action)
  const mappings = Array.isArray(config.paramMappings) ? (config.paramMappings as Passed[]).filter(m => m?.paramName) : []
  const sourceField = action.sourceField ?? ''
  const single = typeof config.paramName === 'string' && config.paramName ? config.paramName
    : type === 'NAVIGATE' ? action.targetField || sourceField : ''
  return {
    id: action.id, name: action.name, type, onHover: action.triggerType === 'HOVER', source: action.sourceWidgetId ?? null,
    all, targets: ids, sourceField, targetField: action.targetField ?? '',
    byFilter: mappings.length > 0 || !!single,
    passed: mappings.length > 0
      ? mappings.map(m => ({ ...m, sourceField: m.sourceField || sourceField }))
      : single ? [{ paramName: single, sourceField, ...(config.split ? { split: config.split } : {}) }] : [],
    reportId: action.targetReportId ?? null, url: action.urlTemplate ?? '', isActive: action.isActive, config,
  }
}

function toRequest(draft: Draft, reportId: number, name: string): DashboardActionRequest {
  const { paramName: _name, paramMappings: _mappings, split: _split, ...config } = draft.config
  const passes = draft.type === 'NAVIGATE' || (draft.type === 'DRILL_REPLACE' && draft.byFilter)
  const passed = passes ? draft.passed.filter(p => p.paramName && p.sourceField) : []
  const onData = draft.type === 'FILTER' || draft.type === 'HIGHLIGHT'
  const [first] = passed
  if (passed.length === 1) Object.assign(config, { paramName: first.paramName }, first.split ? { split: first.split } : {})
  else if (passed.length > 1) config.paramMappings = passed
  return {
    reportId, name, config,
    actionType: draft.type,
    triggerType: draft.onHover && onData ? 'HOVER' : 'CLICK',
    sourceWidgetId: draft.source ?? undefined,
    targetWidgetIds: onData && draft.all ? ['*', ...draft.targets.map(id => -id)].join(',')
      : onData || draft.type === 'DRILL_REPLACE' ? draft.targets.join(',') || undefined : undefined,
    sourceField: (passes ? first?.sourceField : draft.type === 'URL' ? '' : draft.sourceField) || undefined,
    targetField: onData || (draft.type === 'DRILL_REPLACE' && !draft.byFilter) ? draft.targetField || undefined : undefined,
    targetReportId: draft.type === 'NAVIGATE' ? draft.reportId ?? undefined : undefined,
    urlTemplate: draft.type === 'URL' ? draft.url.trim() : undefined,
    isActive: draft.isActive,
  }
}

/** What happens in the report on a click on an element of a chart or a row of a table. Actions are saved at once, not with the report. */
export default function ActionConfigPanel() {
  const { t } = useTranslation()
  const reportId = useDesignerStore(s => s.reportId)
  const widgets = useDesignerStore(s => s.widgets)
  const selectedId = useDesignerStore(s => s.selectedWidgetId)
  const [actions, setActions] = useState<DashboardActionItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)

  const load = useCallback(() => {
    if (!reportId) return
    setError(null)
    interactiveApi.getActionsForReport(reportId).then(setActions).catch(e => setError(apiErrorMessage(e, t('interactive.action.failed_load'))))
  }, [reportId, t])
  useEffect(load, [load])

  if (!reportId) return <PanelMessage>{t('interactive.action.save_first')}</PanelMessage>
  if (error) {
    return <PanelMessage>{error}<button type="button" onClick={load} className="block mx-auto mt-3 btn-secondary text-xs">{t('common.retry')}</button></PanelMessage>
  }
  if (!actions) return <PanelMessage>{t('common.loading')}</PanelMessage>

  const store = (saved: DashboardActionItem) =>
    setActions(list => (list ?? []).some(a => a.id === saved.id) ? list!.map(a => a.id === saved.id ? saved : a) : [...(list ?? []), saved])

  if (draft) {
    return <ActionEditor key={draft.id ?? 'new'} initial={draft} reportId={reportId} onClose={() => setDraft(null)} onSaved={saved => { store(saved); setDraft(null) }} />
  }

  const selected = widgets.find(w => w.id === selectedId)
  const ofSelected = selected?.serverId ? actions.filter(a => a.sourceWidgetId === selected.serverId) : []
  const others = actions.filter(a => !ofSelected.includes(a))
  const canStart = selected && SOURCES.includes(selected.widgetType) ? selected.serverId ?? null : null

  const add = () => setDraft({
    name: '', type: 'DRILL_REPLACE', onHover: false, source: canStart, all: false, targets: [], sourceField: '', targetField: '',
    byFilter: true, passed: [], reportId: null, url: '', isActive: true, config: {},
  })
  const setActive = async (action: DashboardActionItem, isActive: boolean) => {
    const { id, createdAt: _created, ...request } = action
    try { store(await interactiveApi.updateAction(id, { ...request, isActive })) } catch (e) { toastApiError(e, t('interactive.action.failed_update')) }
  }
  const remove = async (action: DashboardActionItem) => {
    if (!await confirmDialog({ title: t('interactive.action.delete_title', { name: action.name }), confirmText: t('common.delete'), danger: true })) return
    try {
      await interactiveApi.deleteAction(action.id)
      setActions(list => (list ?? []).filter(a => a.id !== action.id))
    } catch (e) { toastApiError(e, t('interactive.action.failed_delete')) }
  }
  const list = (items: DashboardActionItem[]) => items.map(a => (
    <ActionCard key={a.id} action={a} widgets={widgets} onEdit={() => setDraft(toDraft(a))} onActive={on => void setActive(a, on)} onDelete={() => void remove(a)} />
  ))

  return (
    <div className="p-3 space-y-3">
      <p className="text-xs text-slate-500 dark:text-slate-400">{t('interactive.action.hint')}</p>
      {ofSelected.length > 0 && <Heading>{widgetName(selected!, t)}</Heading>}
      {list(ofSelected)}
      {ofSelected.length > 0 && others.length > 0 && <Heading>{t('interactive.action.other_widgets')}</Heading>}
      {list(others)}
      {actions.length === 0 && <PanelMessage>{t('interactive.action.no_actions')}</PanelMessage>}
      <button type="button" onClick={add} className="w-full btn-secondary justify-center text-sm"><Zap className="w-4 h-4" />{t('interactive.action.add')}</button>
    </div>
  )
}

const Heading = ({ children }: { children: string }) => <h3 className="truncate text-xs font-semibold text-slate-500 dark:text-slate-400">{children}</h3>

function ActionCard({ action, widgets, onEdit, onActive, onDelete }: {
  action: DashboardActionItem; widgets: DesignerWidget[]; onEdit: () => void; onActive: (on: boolean) => void; onDelete: () => void
}) {
  const { t } = useTranslation()
  const type = TYPES.find(x => x.type === action.actionType)
  const Icon = type?.icon ?? Zap
  const nameOf = (id: number | undefined) => {
    const widget = widgets.find(w => w.serverId === id)
    return widget ? widgetName(widget, t) : t('designer.widget_missing', { id: id ?? '?' })
  }
  const { all, ids } = targetsOf(action)
  const target = action.actionType === 'NAVIGATE' ? `#${action.targetReportId ?? '?'}`
    : action.actionType === 'URL' ? action.urlTemplate ?? ''
      : all ? t('interactive.action.all_widgets') : ids.map(nameOf).join(', ')
  const broken = !widgets.some(w => w.serverId === action.sourceWidgetId) || (!all && ids.some(id => !widgets.some(w => w.serverId === id)))
  return (
    <div className={clsx('group rounded-lg border bg-white dark:bg-dark-surface-0/40', broken ? 'border-amber-400 dark:border-amber-600' : 'border-surface-200 dark:border-dark-surface-100', !action.isActive && 'opacity-60')}>
      <button type="button" onClick={onEdit} className="w-full flex items-start gap-2 px-2.5 pt-2 text-left">
        <Icon className="w-4 h-4 mt-0.5 shrink-0 text-brand-600 dark:text-brand-400" />
        <span className="flex-1 min-w-0">
          <span className="block truncate text-[13px] font-medium text-slate-700 dark:text-slate-200" title={action.name}>{action.name}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400 break-words">
            {t(`interactive.action.${type?.key ?? 'title'}`)}. {t(action.triggerType === 'HOVER' ? 'interactive.action.on_hover' : 'interactive.action.on_click')}: {nameOf(action.sourceWidgetId)}
          </span>
          {target && <span className="block truncate text-xs text-slate-500 dark:text-slate-400" title={target}>{t('interactive.action.target')}: {target}</span>}
        </span>
      </button>
      <div className="flex items-center gap-1 px-2 pb-1">
        <div className="flex-1 min-w-0 pl-6"><Toggle label={t('interactive.action.active')} checked={action.isActive} onChange={onActive} /></div>
        <button type="button" onClick={onEdit} title={t('common.edit')} aria-label={`${t('common.edit')}: ${action.name}`} className={iconButton}><Pencil className="w-4 h-4" /></button>
        <button type="button" onClick={onDelete} title={t('common.delete')} aria-label={`${t('common.delete')}: ${action.name}`} className={clsx(iconButton, 'hover:text-red-600! dark:hover:text-red-400!')}><Trash2 className="w-4 h-4" /></button>
      </div>
    </div>
  )
}

function ActionEditor({ initial, reportId, onClose, onSaved }: {
  initial: Draft; reportId: number; onClose: () => void; onSaved: (action: DashboardActionItem) => void
}) {
  const { t } = useTranslation()
  const widgets = useDesignerStore(s => s.widgets)
  const parameters = useDesignerStore(s => s.parameters)
  const [draft, setDraft] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [asked, setAsked] = useState(false)
  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }))

  const saved = useMemo(() => widgets.filter(w => w.serverId), [widgets])
  const source = saved.find(w => w.serverId === draft.source)
  const target = draft.all ? undefined : saved.find(w => w.serverId === draft.targets[0])
  const fields = useClickedFields(source, usePreview(source, parameters)?.data?.columns)
  const targetColumns = usePreview(target, parameters)?.data?.columns ?? []
  // A click on a chart is mostly about its category
  const category = source?.widgetType === 'CHART' ? String(source.chartConfig.categoryField || fields[0]?.value || '') : ''
  useEffect(() => {
    if (!initial.id && category) setDraft(d => d.sourceField ? d : { ...d, sourceField: category })
  }, [initial.id, category])
  const type = TYPES.find(x => x.type === draft.type) ?? TYPES[0]
  const onData = draft.type === 'FILTER' || draft.type === 'HIGHLIGHT'
  const byRows = onData || (draft.type === 'DRILL_REPLACE' && !draft.byFilter)
  const suggested = `${t(`interactive.action.${type.key}`)}: ${source ? widgetName(source, t) : ''}`.replace(/: $/, '')

  const problem = !draft.source ? 'choose_source'
    : (onData || draft.type === 'DRILL_REPLACE') && !draft.all && draft.targets.length === 0 ? 'choose_target'
      : byRows && !draft.sourceField ? 'choose_value'
        : draft.type === 'DRILL_REPLACE' && draft.byFilter && !draft.passed.some(p => p.paramName && p.sourceField) ? 'choose_filter'
          : draft.type === 'NAVIGATE' && !draft.reportId ? 'choose_report'
            : draft.type === 'URL' && !draft.url.trim() ? 'enter_url' : null

  const save = async () => {
    setAsked(true)
    if (problem) return
    setSaving(true)
    try {
      const request = toRequest(draft, reportId, draft.name.trim() || suggested)
      const action = draft.id ? await interactiveApi.updateAction(draft.id, request) : await interactiveApi.createAction(request)
      toast.success(t(draft.id ? 'interactive.action.updated' : 'interactive.action.created'))
      onSaved(action)
    } catch (e) {
      toastApiError(e, t(draft.id ? 'interactive.action.failed_update' : 'interactive.action.failed_create'))
      setSaving(false)
    }
  }

  const widgetOptions = (types: string[] | null) => saved
    .filter(w => w.serverId !== draft.source && !draft.targets.includes(w.serverId!) && (types ? types.includes(w.widgetType) : w.widgetType !== 'FILTER'))
    .map(w => ({ value: w.serverId!, label: widgetName(w, t), hint: t(`widgets.type.${w.widgetType.toLowerCase()}`) }))
  const sourceOptions = saved.filter(w => SOURCES.includes(w.widgetType) || w.serverId === draft.source)
    .map(w => ({ value: w.serverId!, label: widgetName(w, t), hint: t(`widgets.type.${w.widgetType.toLowerCase()}`) }))

  return (
    <div className="flex flex-col min-h-full">
      <div className="flex-1 p-3 space-y-4">
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white">
          <ArrowLeft className="w-4 h-4" />{t('interactive.action.title')}
        </button>

        <Row label={t('interactive.action.source')} hint={t('interactive.action.source_hint')} stacked>
          <SearchSelect value={draft.source} options={sourceOptions} onChange={source => set({ source, targets: draft.targets.filter(id => id !== source), ...(initial.id ? {} : { sourceField: '' }) })} placeholder={t('interactive.action.source_widget')} ariaLabel={t('interactive.action.source')} className="h-8 py-0 text-[13px]" />
          {widgets.some(w => !w.serverId && SOURCES.includes(w.widgetType)) && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('designer.button_unsaved_hint')}</p>}
        </Row>

        <Row label={t('interactive.action.what')} stacked>
          <div role="radiogroup" aria-label={t('interactive.action.what')} className="space-y-1">
            {TYPES.map(({ type: v, icon: Icon, key }) => (
              <button
                key={v} type="button" role="radio" aria-checked={v === draft.type} onClick={() => set({ type: v })}
                className={clsx('w-full flex items-start gap-2 px-2.5 py-2 rounded-lg border text-left', v === draft.type
                  ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/30'
                  : 'border-surface-200 dark:border-dark-surface-100 hover:border-brand-300 dark:hover:border-brand-700')}
              >
                <Icon className={clsx('w-4 h-4 mt-0.5 shrink-0', v === draft.type ? 'text-brand-600 dark:text-brand-400' : 'text-slate-400')} />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-slate-700 dark:text-slate-200">{t(`interactive.action.${key}`)}</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">{t(`interactive.action.${key}_desc`)}</span>
                </span>
              </button>
            ))}
          </div>
        </Row>

        {onData && (
          <Row label={t('interactive.action.when')}>
            <Segmented label={t('interactive.action.when')} value={draft.onHover ? 'HOVER' : 'CLICK'} onChange={v => set({ onHover: v === 'HOVER' })}
              choices={[{ value: 'CLICK', label: t('interactive.action.on_click') }, { value: 'HOVER', label: t('interactive.action.on_hover') }]} />
          </Row>
        )}

        {(onData || draft.type === 'DRILL_REPLACE') && (
          <Row label={t(draft.type === 'DRILL_REPLACE' ? 'interactive.action.shown_instead' : 'interactive.action.targets')} stacked>
            <div className="space-y-1.5">
              {onData && (
                <Segmented label={t('interactive.action.targets')} value={draft.all ? 'all' : 'some'} onChange={v => set({ all: v === 'all', targets: [] })}
                  choices={[{ value: 'some', label: t('interactive.action.chosen_widgets') }, { value: 'all', label: t('interactive.action.all_widgets') }]} />
              )}
              {onData && draft.all && <p className="text-xs text-slate-500 dark:text-slate-400">{t('interactive.action.except')}</p>}
              {draft.targets.map(id => {
                const widget = saved.find(w => w.serverId === id)
                return (
                  <div key={id} className="flex items-center gap-2 pl-2.5 pr-1 py-0.5 rounded-lg border border-surface-200 dark:border-dark-surface-100">
                    <span className={clsx('flex-1 min-w-0 truncate text-[13px]', widget ? 'text-slate-700 dark:text-slate-200' : 'text-red-600 dark:text-red-400')}>{widget ? widgetName(widget, t) : t('designer.widget_missing', { id })}</span>
                    <button type="button" onClick={() => set({ targets: draft.targets.filter(x => x !== id) })} title={t('common.delete')} aria-label={t('common.delete')} className={iconButton}><X className="w-4 h-4" /></button>
                  </div>
                )
              })}
              <SearchSelect value={null} options={widgetOptions(onData ? DATA_TARGETS : null)} onChange={id => set({ targets: [...draft.targets, id] })} placeholder={t('designer.button_select_widget')} ariaLabel={t('designer.button_select_widget')} className="h-8 py-0 text-[13px]" />
            </div>
          </Row>
        )}

        {draft.type === 'DRILL_REPLACE' && (
          <Row label={t('interactive.action.data')} hint={t('interactive.action.data_hint')} stacked>
            <Segmented label={t('interactive.action.data')} value={draft.byFilter ? 'filter' : 'rows'} onChange={v => set({ byFilter: v === 'filter' })}
              choices={[{ value: 'filter', label: t('interactive.action.by_filter') }, { value: 'rows', label: t('interactive.action.by_rows') }]} />
          </Row>
        )}
        {byRows && (
          <>
            <Row label={t('interactive.action.source_field')}><FieldSelect label={t('interactive.action.source_field')} value={draft.sourceField} fields={fields} onChange={sourceField => set({ sourceField })} /></Row>
            <Row label={t('interactive.action.target_field')} hint={t('interactive.action.target_field_hint')}>
              <FieldSelect label={t('interactive.action.target_field')} value={draft.targetField} fields={targetColumns.map(c => ({ value: c, label: c }))} empty={t('interactive.action.same_name')} onChange={targetField => set({ targetField })} />
            </Row>
          </>
        )}
        {draft.type === 'DRILL_REPLACE' && draft.byFilter && (
          <PassedValues passed={draft.passed} fields={fields} filters={parameters.map(p => ({ value: p.name.trim(), label: p.label || p.name })).filter(p => p.value)} onChange={passed => set({ passed })} />
        )}
        {draft.type === 'NAVIGATE' && <Navigation draft={draft} fields={fields} set={set} />}
        {draft.type === 'URL' && <UrlTemplate value={draft.url} fields={fields} onChange={url => set({ url })} />}

        <Row label={t('interactive.action.action_name')} stacked>
          <input value={draft.name} onChange={e => set({ name: e.target.value })} placeholder={suggested} maxLength={300} aria-label={t('interactive.action.action_name')} className={control} />
        </Row>
      </div>

      <div className="sticky bottom-0 p-3 space-y-2 bg-surface-50 dark:bg-dark-surface-50 border-t border-surface-200 dark:border-dark-surface-100">
        {asked && problem && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{t(`interactive.action.${problem}`)}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary text-sm">{t('common.cancel')}</button>
          <button type="button" onClick={() => void save()} disabled={saving} className="btn-primary text-sm">{t('common.save')}</button>
        </div>
      </div>
    </div>
  )
}

interface Field { value: string; label: string }

/** Values that a click gives: the columns of the row, and for a chart also the element itself */
function useClickedFields(source: DesignerWidget | undefined, columns: string[] | undefined): Field[] {
  const { t } = useTranslation()
  const own = (columns ?? []).map(c => ({ value: c, label: c }))
  if (source?.widgetType !== 'CHART') return own
  const element = [
    { value: 'name', label: t('interactive.action.clicked_name') },
    { value: 'seriesName', label: t('interactive.action.clicked_series') },
    { value: 'value', label: t('interactive.action.clicked_value') },
  ]
  return [...own, ...element.filter(e => !own.some(c => c.value === e.value))]
}

function FieldSelect({ value, fields, onChange, label, empty }: { value: string; fields: Field[]; onChange: (value: string) => void; label: string; empty?: string }) {
  const { t } = useTranslation()
  return (
    <Select
      label={label} value={value} onChange={onChange}
      choices={[{ value: '', label: empty ?? t('designer.choose_column') }, ...(value && !fields.some(f => f.value === value) ? [{ value, label: value }] : []), ...fields]}
    />
  )
}

/** Which filter takes which value of the clicked row */
function PassedValues({ passed, fields, filters, onChange }: { passed: Passed[]; fields: Field[]; filters: Field[]; onChange: (passed: Passed[]) => void }) {
  const { t } = useTranslation()
  const rows = passed.length > 0 ? passed : [{ paramName: '', sourceField: '' }]
  const patch = (i: number, change: Partial<Passed>) => onChange(rows.map((row, j) => j === i ? { ...row, ...change } : row))
  return (
    <Row label={t('interactive.action.passed')} hint={t('interactive.action.passed_hint')} stacked>
      <div className="space-y-2">
        {rows.map((row, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <div className="flex-1 min-w-0"><FieldSelect label={t('interactive.action.source_field')} value={row.sourceField ?? ''} fields={fields} onChange={sourceField => patch(i, { sourceField, split: undefined })} /></div>
            <ArrowRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <div className="flex-1 min-w-0"><FieldSelect label={t('designer.filter')} value={row.paramName} fields={filters} empty={t('designer.choose_filter')} onChange={paramName => patch(i, { paramName })} /></div>
            <button type="button" disabled={passed.length === 0} onClick={() => onChange(rows.filter((_, j) => j !== i))} title={t('common.delete')} aria-label={t('common.delete')} className={iconButton}><X className="w-4 h-4" /></button>
          </div>
        ))}
        <AddButton label={t('designer.add')} disabled={rows.some(r => !r.paramName || !r.sourceField)} onClick={() => onChange([...rows, { paramName: '', sourceField: '' }])} />
      </div>
    </Row>
  )
}

function Navigation({ draft, fields, set }: { draft: Draft; fields: Field[]; set: (patch: Partial<Draft>) => void }) {
  const { t } = useTranslation()
  const { options, loading, error } = useReportOptions()
  const [filters, setFilters] = useState<Field[]>([])
  const target = draft.reportId
  useEffect(() => {
    let current = true
    setFilters([])
    if (target) {
      reportApi.getParameters(target)
        .then((list: ReportParameter[]) => { if (current) setFilters(list.map(p => ({ value: p.name, label: p.label || p.name }))) })
        .catch(() => { /* the names already chosen stay in the list */ })
    }
    return () => { current = false }
  }, [target])
  return (
    <>
      <Row label={t('designer.target_report')} stacked>
        <SearchSelect
          value={target} loading={loading} emptyText={error ?? undefined} ariaLabel={t('designer.target_report')} className="h-8 py-0 text-[13px]"
          options={target !== null && !loading && !options.some(o => o.value === target) ? [{ value: target, label: `#${target}` }, ...options] : options}
          onChange={reportId => set({ reportId, passed: reportId === target ? draft.passed : [] })}
        />
      </Row>
      {target !== null && <PassedValues passed={draft.passed} fields={fields} filters={filters} onChange={passed => set({ passed })} />}
    </>
  )
}

function UrlTemplate({ value, fields, onChange }: { value: string; fields: Field[]; onChange: (value: string) => void }) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const insert = (field: string) => {
    const el = input.current
    const [from, to] = [el?.selectionStart ?? value.length, el?.selectionEnd ?? value.length]
    const text = `{${field}}`
    onChange(value.slice(0, from) + text + value.slice(to))
    window.requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + text.length, from + text.length) })
  }
  return (
    <Row label="URL" hint={t('interactive.action.url_hint')} stacked>
      <input ref={input} value={value} onChange={e => onChange(e.target.value)} placeholder={t('interactive.action.url_template_placeholder')} aria-label="URL" spellCheck={false} className={clsx(control, 'font-mono')} />
      <div className="mt-1.5 flex flex-wrap gap-1">
        {fields.map(f => (
          <button key={f.value} type="button" onClick={() => insert(f.value)} title={t('designer.insert_value')} className="max-w-full truncate px-1.5 py-0.5 rounded-md text-xs bg-surface-100 dark:bg-dark-surface-100 text-slate-600 dark:text-slate-300 hover:text-brand-600 dark:hover:text-brand-400">{f.label}</button>
        ))}
      </div>
    </Row>
  )
}
