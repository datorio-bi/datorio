import { useTranslation } from 'react-i18next'
import { ArrowRight, Download, ExternalLink, Eye, Filter, Play, X } from 'lucide-react'
import clsx from 'clsx'
import { useReportOptions } from '@/components/common/allReports'
import ListInput from '@/components/common/ListInput'
import SearchSelect from '@/components/common/SearchSelect'
import { useDesignerStore } from '@/store/useDesignerStore'
import type { DesignerWidget } from '../model'
import { AddButton, Row, Section, Segmented, Select, Toggle, control, iconButton } from '../ui'
import { widgetName } from '../widgetTypes'
import { FilterSelect } from './TableSettings'
import { TextInput, names, str, useConfig, type Config, type SettingsProps } from './shared'

const TYPES = [
  { type: 'SHOW_HIDE', icon: Eye }, { type: 'NAVIGATE', icon: ArrowRight }, { type: 'FILTER', icon: Filter },
  { type: 'URL', icon: ExternalLink }, { type: 'EXPORT', icon: Download }, { type: 'RUN_JOB', icon: Play },
] as const

const COLORS = { brand: '#3b82f6', green: '#10b981', red: '#ef4444', orange: '#f59e0b', slate: '#64748b' } as const

type SetConfig = (patch: Config) => void

export default function ButtonSettings({ widget }: SettingsProps) {
  const { t } = useTranslation()
  const { cc, set } = useConfig(widget)
  const type = str(cc.buttonType, 'SHOW_HIDE')
  const color = str(cc.color, 'brand')
  return (
    <>
      <Section id="button" title={t('designer.button_type')} defaultOpen>
        <Row label={t('designer.button_type')} stacked unlabelled>
          <div role="radiogroup" aria-label={t('designer.button_type')} className="grid grid-cols-3 gap-1.5">
            {TYPES.map(({ type: v, icon: Icon }) => (
              <button
                key={v} type="button" role="radio" aria-checked={v === type} onClick={() => set({ buttonType: v, ...(v === 'EXPORT' && !cc.exportFormat ? { exportFormat: 'EXCEL' } : {}) })}
                className={clsx('min-w-0 flex flex-col items-center gap-1 px-1 py-2 rounded-lg border text-[11px] leading-3 text-center', v === type
                  ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300'
                  : 'border-surface-200 dark:border-dark-surface-100 text-slate-600 dark:text-slate-300 hover:border-brand-300 dark:hover:border-brand-700')}
              >
                <Icon className="w-4 h-4" /><span className="max-w-full break-words">{t(`designer.button_${v.toLowerCase()}`)}</span>
              </button>
            ))}
          </div>
        </Row>
        {type === 'SHOW_HIDE' && <ToggledWidgets widget={widget} cc={cc} set={set} />}
        {type === 'NAVIGATE' && <TargetReport cc={cc} set={set} />}
        {type === 'FILTER' && <FilterValue cc={cc} set={set} />}
        {type === 'URL' && (
          <>
            <Row label="URL" stacked><TextInput label="URL" placeholder="https://..." value={cc.url} onChange={v => set({ url: v || undefined })} /></Row>
            <Toggle label={t('designer.open_in_new_tab')} checked={cc.openInNewTab !== false} onChange={on => set({ openInNewTab: on ? undefined : false })} />
          </>
        )}
        {type === 'EXPORT' && (
          <Row label={t('designer.export_format')}>
            <Segmented
              label={t('designer.export_format')} value={/^(excel|xlsx)$/i.test(str(cc.exportFormat)) ? 'EXCEL' : str(cc.exportFormat).toUpperCase()} onChange={exportFormat => set({ exportFormat })}
              choices={[{ value: 'EXCEL', label: 'Excel' }, { value: 'CSV', label: 'CSV' }, { value: 'PDF', label: 'PDF' }]}
            />
          </Row>
        )}
        {type === 'RUN_JOB' && <JobSettings cc={cc} set={set} />}
      </Section>

      <Section id="button-look" title={t('designer.section_look')} defaultOpen>
        <Row label={t('designer.button_label')}><TextInput label={t('designer.button_label')} value={cc.label} onChange={label => set({ label })} /></Row>
        {type === 'SHOW_HIDE' && <Row label={t('designer.button_label_active')}><TextInput label={t('designer.button_label_active')} value={cc.labelActive} onChange={v => set({ labelActive: v || undefined })} /></Row>}
        <Row label={t('designer.button_size')} stacked>
          <Segmented
            label={t('designer.button_size')} value={str(cc.size, 'medium')} onChange={size => set({ size })}
            choices={['small', 'medium', 'large'].map(v => ({ value: v, label: t(`designer.button_${v}`) }))}
          />
        </Row>
        <Row label={t('designer.button_color')}>
          <div role="radiogroup" aria-label={t('designer.button_color')} className="flex gap-1.5">
            {Object.entries(COLORS).map(([value, hex]) => (
              <button
                key={value} type="button" role="radio" aria-checked={value === color} aria-label={value} title={value} onClick={() => set({ color: value })}
                className={clsx('w-7 h-7 rounded-md', value === color && 'ring-2 ring-offset-2 ring-brand-500 dark:ring-offset-dark-surface-50')} style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </Row>
      </Section>
    </>
  )
}

/** Widgets that the button shows and hides. They are kept by the id of the server, so a new widget has to be saved first. */
function ToggledWidgets({ widget, cc, set }: { widget: DesignerWidget; cc: Config; set: SetConfig }) {
  const { t } = useTranslation()
  const widgets = useDesignerStore(s => s.widgets)
  const ids = Array.isArray(cc.toggleWidgetIds) ? cc.toggleWidgetIds.map(Number) : []
  const saved = widgets.filter(w => w.serverId && w.id !== widget.id)
  const unsaved = widgets.some(w => !w.serverId && w.id !== widget.id)
  const change = (next: number[]) => set({ toggleWidgetIds: next })
  return (
    <Row label={t('designer.button_toggle_ids')} hint={t('designer.button_toggle_hint')} stacked>
      <div className="space-y-1">
        {ids.map(id => {
          const target = saved.find(w => w.serverId === id)
          return (
            <div key={id} className="flex items-center gap-2 pl-2.5 pr-1 py-0.5 rounded-lg border border-surface-200 dark:border-dark-surface-100">
              <span className={clsx('flex-1 min-w-0 truncate text-[13px]', target ? 'text-slate-700 dark:text-slate-200' : 'text-red-600 dark:text-red-400')}>{target ? widgetName(target, t) : t('designer.widget_missing', { id })}</span>
              <button type="button" onClick={() => change(ids.filter(x => x !== id))} title={t('common.delete')} aria-label={t('common.delete')} className={iconButton}><X className="w-4 h-4" /></button>
            </div>
          )
        })}
        <SearchSelect
          value={null} placeholder={t('designer.button_select_widget')} ariaLabel={t('designer.button_select_widget')} className="h-8 py-0 text-[13px]"
          options={saved.filter(w => !ids.includes(w.serverId!)).map(w => ({ value: w.serverId!, label: widgetName(w, t), hint: t(`widgets.type.${w.widgetType.toLowerCase()}`) }))}
          onChange={id => change([...ids, id])}
        />
        {unsaved && <p className="text-xs text-slate-500 dark:text-slate-400">{t('designer.button_unsaved_hint')}</p>}
      </div>
    </Row>
  )
}

function TargetReport({ cc, set }: { cc: Config; set: SetConfig }) {
  const { t } = useTranslation()
  const { options, loading, error } = useReportOptions()
  const target = typeof cc.targetReportId === 'number' ? cc.targetReportId : null
  const params = Object.entries((cc.targetParams as Record<string, string> | undefined) ?? {})
  const change = (next: Array<[string, string]>) => set({ targetParams: next.length > 0 ? Object.fromEntries(next) : undefined })
  return (
    <>
      <Row label={t('designer.target_report')} stacked>
        <SearchSelect
          value={target} loading={loading} emptyText={error ?? undefined} ariaLabel={t('designer.target_report')} className="h-8 py-0 text-[13px]"
          options={target !== null && !loading && !options.some(o => o.value === target) ? [{ value: target, label: `#${target}` }, ...options] : options}
          onChange={targetReportId => set({ targetReportId })}
        />
      </Row>
      <Row label={t('designer.target_params')} hint={t('designer.target_params_hint')} stacked>
        <div className="space-y-1.5">
          {params.map(([name, value], i) => (
            <div key={i} className="flex items-center gap-1.5">
              <input value={name} placeholder={t('designer.filter_name')} aria-label={t('designer.filter_name')} onChange={e => change(params.map((p, j) => j === i ? [e.target.value.trim(), p[1]] : p))} className={clsx(control, 'font-mono')} />
              <input value={value} placeholder={t('designer.button_filter_value')} aria-label={t('designer.button_filter_value')} onChange={e => change(params.map((p, j) => j === i ? [p[0], e.target.value] : p))} className={control} />
              <button type="button" onClick={() => change(params.filter((_, j) => j !== i))} title={t('common.delete')} aria-label={t('common.delete')} className={iconButton}><X className="w-4 h-4" /></button>
            </div>
          ))}
          <AddButton label={t('designer.add')} disabled={params.some(([name]) => !name)} onClick={() => change([...params, ['', '']])} />
        </div>
      </Row>
    </>
  )
}

function FilterValue({ cc, set }: { cc: Config; set: SetConfig }) {
  const { t } = useTranslation()
  const parameters = useDesignerStore(s => s.parameters)
  return (
    <>
      <Row label={t('designer.filter')}><FilterSelect value={str(cc.filterField)} names={parameters.map(p => p.name.trim())} onChange={v => set({ filterField: v || undefined })} /></Row>
      <Row label={t('designer.button_filter_value')} hint={t('designer.button_filter_value_hint')}><TextInput label={t('designer.button_filter_value')} value={cc.filterValue} onChange={filterValue => set({ filterValue })} /></Row>
    </>
  )
}

/** Several filters of the report chosen by a click */
function FilterChips({ value, onChange }: { value: string[]; onChange: (names: string[]) => void }) {
  const parameters = useDesignerStore(s => s.parameters)
  const all = [...new Set([...parameters.map(p => p.name.trim()).filter(Boolean), ...value])]
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map(name => {
        const on = value.includes(name)
        return (
          <button
            key={name} type="button" aria-pressed={on} title={name} onClick={() => onChange(on ? value.filter(v => v !== name) : [...value, name])}
            className={clsx('max-w-full truncate px-2 py-1 rounded-md border text-xs', on
              ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300'
              : 'border-surface-200 dark:border-dark-surface-100 text-slate-600 dark:text-slate-300 hover:border-brand-300')}
          >
            {parameters.find(p => p.name.trim() === name)?.label || name}
          </button>
        )
      })}
    </div>
  )
}

function JobSettings({ cc, set }: { cc: Config; set: SetConfig }) {
  const { t } = useTranslation()
  const widgets = useDesignerStore(s => s.widgets)
  const hasFilters = useDesignerStore(s => s.parameters.length > 0)
  const rowsIn = str(cc.requireRowsIn)
  // The table is found by its title
  const titles = [...new Set([...widgets.filter(w => w.widgetType === 'TABLE' || w.widgetType === 'CHART').map(w => w.title.trim()), rowsIn])].filter(Boolean)
  const list = (key: 'jobParams' | 'requiredParams', value: string[]) => set({ [key]: value.length > 0 ? value : undefined })
  const params = (key: 'jobParams' | 'requiredParams') => hasFilters
    ? <FilterChips value={names(cc[key])} onChange={v => list(key, v)} />
    : <ListInput value={names(cc[key])} onChange={v => list(key, v)} className={control} />
  return (
    <>
      <Row label={t('designer.button_job_id')} hint={t('designer.button_job_id_hint')} stacked><TextInput mono label={t('designer.button_job_id')} value={cc.jobId} onChange={v => set({ jobId: v.trim() || undefined })} /></Row>
      <Row label={t('designer.button_job_params')} hint={t('designer.button_job_params_hint')} stacked>{params('jobParams')}</Row>
      <Row label={t('designer.button_required_params')} stacked>{params('requiredParams')}</Row>
      <Row label={t('designer.button_require_rows_in')} stacked>
        <Select label={t('designer.button_require_rows_in')} value={rowsIn} onChange={v => set({ requireRowsIn: v || undefined })} choices={[{ value: '', label: t('common.none') }, ...titles.map(v => ({ value: v, label: v }))]} />
      </Row>
      <Row label={t('designer.button_confirm_text')} stacked><TextInput label={t('designer.button_confirm_text')} placeholder={t('interactive.button.run_job_confirm')} value={cc.confirmText} onChange={v => set({ confirmText: v || undefined })} /></Row>
      <Row label={t('designer.button_job_user_param')} stacked><TextInput mono label={t('designer.button_job_user_param')} value={cc.jobUserParam} onChange={v => set({ jobUserParam: v.trim() || undefined })} /></Row>
      <Row label={t('designer.button_job_email_param')} stacked><TextInput mono label={t('designer.button_job_email_param')} value={cc.jobEmailParam} onChange={v => set({ jobEmailParam: v.trim() || undefined })} /></Row>
    </>
  )
}
