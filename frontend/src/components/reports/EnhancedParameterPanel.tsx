import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ReportParameter } from '@/types'
import { controlsApi, ParameterControlConfig } from '@/api/controls'
import NumberInput from '@/components/common/NumberInput'
import { Play, ChevronDown, ChevronRight, ChevronUp, RotateCcw, SlidersHorizontal } from 'lucide-react'
import clsx from 'clsx'
import { log } from '@/utils/logger'
import { groupParameters, parseParamConfig } from '@/utils/paramConfig'
import { appliedValueOf, defaultValueOf, rangeValues } from '@/utils/reportParams'
import { dayPresets, pairDateNames, rangePresets } from '@/utils/dateRanges'
import { useJobRunStore } from '@/store/useJobRunStore'
import OptionPicker from './OptionPicker'
import DateField from './DateField'

interface Props {
  reportId: number
  parameters: ReportParameter[]
  onApply: (values: Record<string, unknown>) => void
  compact?: boolean
  className?: string
  currentParameters?: Record<string, unknown>
  /** Changing this value triggers a reload of all dropdown options.
   *  Bump from the parent (e.g. on Refresh button) to refetch filter options
   *  after the underlying data source changed. */
  refreshKey?: number
  /** A change shows the applied values again and drops the changes made on the panel (a bookmark, another report) */
  syncKey?: number
  onCollapse?: () => void
}

interface OptionList {
  options: string[]
  hasMore: boolean
  column?: string
  failed?: boolean
}

type Values = Record<string, string>

// Up to this many options a multi-select of the side panel shows them all as buttons; a longer list is a dropdown
const MULTI_CHIPS_MAX = 6

const splitValues = (value: string) => value.split(',').map(s => s.trim()).filter(Boolean)
const referencesParam = (query: string, name: string) => new RegExp(`:${name}(?![a-zA-Z0-9_])`).test(query)

export default function EnhancedParameterPanel({
  reportId,
  parameters,
  onApply,
  compact = false,
  className = '',
  currentParameters,
  refreshKey = 0,
  syncKey = 0,
  onCollapse,
}: Props) {
  const { t } = useTranslation()

  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(parameters.map(p => [p.name, appliedValueOf(p, currentParameters)])))
  // The latest values for the answers that arrive later (the lists of dependent parameters)
  const valuesRef = useRef(values)
  const commitValues = useCallback((next: Values) => {
    valuesRef.current = next
    setValues(next)
  }, [])

  const [controls, setControls] = useState<ParameterControlConfig[]>([])
  const [lists, setLists] = useState<Record<string, OptionList>>({})
  const listRequests = useRef<Record<string, number>>({})

  // Remember last non-empty user-selected value per parameter for smart cascade restore
  const lastKnownRef = useRef<Values>({})

  // Parameter groups collapsed by this viewer, kept per report in the browser
  const groupsKey = `datorio.filterGroups.${reportId}`
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(groupsKey) || '[]')
      return Array.isArray(saved) ? saved.filter((g): g is string => typeof g === 'string') : []
    } catch {
      return []
    }
  })
  const toggleGroup = (title: string) => {
    setCollapsedGroups(prev => {
      const next = prev.includes(title) ? prev.filter(g => g !== title) : [...prev, title]
      try { localStorage.setItem(groupsKey, JSON.stringify(next)) } catch { /* storage unavailable */ }
      return next
    })
  }

  // Load control configs. Refetch when refreshKey bumps so users pick up
  // newly added controls without page reload.
  useEffect(() => {
    let stale = false
    controlsApi.getParameterControls(reportId)
      .then(result => { if (!stale) setControls(result) })
      .catch(() => {})
    return () => { stale = true }
  }, [reportId, refreshKey])

  const controlByName = useMemo(() => new Map(controls.map(c => [c.parameterName, c])), [controls])
  const isMulti = useCallback((p: ReportParameter) =>
    p.paramType === 'MULTI_SELECT' || controlByName.get(p.name)?.controlType === 'MULTI_CHECKBOX', [controlByName])

  // Values changed by the person since the last "Apply" (a change put back counts too): only then "Apply" is
  // offered, and a job button of the report waits for it, since it sends the applied values
  const [dirty, setDirty] = useState(false)
  const editedRef = useRef<Set<string>>(new Set())

  // A job button of the report waits for "Apply" only while a panel with parameters is shown
  const hasParameters = parameters.length > 0
  useEffect(() => {
    if (!hasParameters) return
    const { addPanel } = useJobRunStore.getState()
    addPanel(reportId, 1)
    return () => addPanel(reportId, -1)
  }, [reportId, hasParameters])

  useEffect(() => {
    const { setDirty: publish } = useJobRunStore.getState()
    publish(reportId, hasParameters && dirty)
    return () => publish(reportId, false)
  }, [reportId, hasParameters, dirty])

  // Load the options of one parameter; undefined when they are not known (an error, a newer request)
  const loadList = useCallback(async (paramName: string, vals: Values): Promise<OptionList | undefined> => {
    const request = (listRequests.current[paramName] ?? 0) + 1
    listRequests.current[paramName] = request
    // All other non-empty values, so any :param in the options SQL gets substituted
    const parents = Object.fromEntries(Object.entries(vals).filter(([k, v]) => k !== paramName && v?.trim()))
    let list: OptionList
    try {
      const result: { options: string[]; hasMore?: boolean; columnName?: string | null; error?: string | null } =
        await controlsApi.loadOptions(reportId, paramName, parents)
      list = { options: result.options, hasMore: !!result.hasMore, column: result.columnName ?? undefined, failed: !!result.error }
    } catch {
      list = { options: [], hasMore: false, failed: true }
    }
    if (listRequests.current[paramName] !== request) return undefined
    setLists(prev => ({ ...prev, [paramName]: list }))
    return list.failed ? undefined : list
  }, [reportId])

  // Convert string-valued form state into typed params for the render API.
  // Used by handleApply (user click) and by the auto-fill cascade (initial render).
  const toTyped = useCallback((vals: Values): Record<string, unknown> => {
    const typed: Record<string, unknown> = {}
    parameters.forEach(p => {
      const v = vals[p.name]
      if (v === undefined) return
      if (p.paramType === 'DATE_RANGE') { Object.assign(typed, rangeValues(p, v)); return }
      // Send empty string so backend knows user chose "All" (don't fall back to default);
      // several numbers go as one string "1,2" like any other multiple choice
      if (v === '' || isMulti(p)) { typed[p.name] = v; return }
      switch (p.paramType) {
        case 'NUMBER': typed[p.name] = Number.isNaN(Number(v)) ? v : Number(v); break
        case 'BOOLEAN': typed[p.name] = v === 'true'; break
        default: typed[p.name] = v
      }
    })
    return typed
  }, [parameters, isMulti])

  // Stable key derived from parameter names - avoids resetting values on every render
  const paramKey = parameters.map(p => p.name).join(',')

  // The panel follows the applied values: a bookmark, a table row click, a filter on the page. A field the person
  // is changing keeps its value, except after other parameters (another tab) or a new syncKey
  const shownFor = useRef({ paramKey, syncKey })
  useEffect(() => {
    if (shownFor.current.paramKey !== paramKey || shownFor.current.syncKey !== syncKey) {
      shownFor.current = { paramKey, syncKey }
      editedRef.current.clear()
      setDirty(false)
    }
    commitValues(Object.fromEntries(parameters.map(p => [
      p.name,
      editedRef.current.has(p.name) ? valuesRef.current[p.name] ?? '' : appliedValueOf(p, currentParameters),
    ])))
  }, [paramKey, currentParameters, syncKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const listControls = useCallback(() => {
    const visible = new Set(parameters.map(p => p.name))
    return controls.filter(c => c.optionsQuery && c.datasourceId && visible.has(c.parameterName))
  }, [controls, parameters])

  // Load dropdown options whenever controls are ready, visible parameters change,
  // or the parent bumps refreshKey (e.g. via the Refresh button after data changed).
  //
  // Two-phase loading handles required parameters with auto-select:
  //   Phase 1: Load options for ALL dropdowns in parallel with known values.
  //   Phase 2: For any required parameter that ended up empty, auto-select
  //            the first option, then reload dropdowns whose SQL references
  //            that parameter (so their options reflect the auto-fill).
  //
  // Without phase 2, a query like `WHERE toDate(:day)` fails on an empty
  // string and leaves the dependent dropdowns with no options.
  useEffect(() => {
    if (controls.length === 0) return
    let stale = false

    const run = async () => {
      const relevant = listControls()
      const vals = valuesRef.current
      const loaded = await Promise.all(relevant.map(async c => ({ name: c.parameterName, list: await loadList(c.parameterName, vals) })))
      if (stale) return

      const autoFilled: Values = {}
      loaded.forEach(({ name, list }) => {
        const p = parameters.find(x => x.name === name)
        if (!p?.isRequired || !list || list.options.length === 0) return
        const current = valuesRef.current[name] || ''
        // A list cut by the server cannot tell that a value is not offered
        const offered = (isMulti(p) ? splitValues(current) : [current]).some(v => list.options.includes(v))
        if (!current || (!offered && !list.hasMore)) autoFilled[name] = list.options[0]
      })
      if (Object.keys(autoFilled).length === 0) return

      const updated = { ...valuesRef.current, ...autoFilled }
      commitValues(updated)
      const affected = relevant.filter(c => !(c.parameterName in autoFilled)
        && Object.keys(autoFilled).some(name => referencesParam(c.optionsQuery!, name)))
      await Promise.all(affected.map(c => loadList(c.parameterName, updated)))

      // Render the widgets with the auto-filled values: before, their queries had an empty one.
      // Changes that wait for "Apply" are not sent with them
      if (!stale && editedRef.current.size === 0) onApply(toTyped(updated))
    }

    run()
    return () => { stale = true }
  }, [controls, paramKey, refreshKey, loadList]) // eslint-disable-line react-hooks/exhaustive-deps

  /** What a dependent parameter keeps after its list changed */
  const fitValue = (p: ReportParameter, list: OptionList): string => {
    const current = valuesRef.current[p.name] || ''
    // A multi-select keeps the chosen values that are still offered and drops the rest
    if (isMulti(p)) return list.hasMore ? current : splitValues(current).filter(v => list.options.includes(v)).join(',')
    if (current && (list.hasMore || list.options.includes(current))) return current
    // Priority: last user selection > default value > first option (required) > empty
    const candidates = [lastKnownRef.current[p.name], defaultValueOf(p)]
    return candidates.find(v => v && list.options.includes(v)) ?? (p.isRequired ? list.options[0] ?? '' : '')
  }

  // The lists whose SQL names a changed parameter are loaded again, then the lists that depend on them
  const reloadDependents = async (changed: string[]) => {
    const done = new Set(changed)
    let level = changed
    while (level.length > 0) {
      const dependents = listControls().filter(c => !done.has(c.parameterName)
        && level.some(name => referencesParam(c.optionsQuery!, name)))
      dependents.forEach(c => done.add(c.parameterName))
      const loaded = await Promise.all(dependents.map(async c => ({ name: c.parameterName, list: await loadList(c.parameterName, valuesRef.current) })))
      level = []
      for (const { name, list } of loaded) {
        const p = parameters.find(x => x.name === name)
        if (!p || !list) continue
        const next = fitValue(p, list)
        if (next === (valuesRef.current[name] || '')) continue
        log.filter('dependent value', { param: name, next })
        editedRef.current.add(name)
        commitValues({ ...valuesRef.current, [name]: next })
        level.push(name)
      }
    }
  }

  const change = (patch: Values) => {
    log.filter('change', patch)
    const names = Object.keys(patch)
    setDirty(true)
    names.forEach(name => {
      editedRef.current.add(name)
      if (patch[name]) lastKnownRef.current[name] = patch[name]
    })
    commitValues({ ...valuesRef.current, ...patch })
    void reloadDependents(names)
  }

  const pairs = useMemo(() => pairDateNames(parameters.filter(p => p.paramType === 'DATE').map(p => p.name)), [parameters])
  const presets = useMemo(() => ({ day: dayPresets(), range: rangePresets() }), [])

  if (parameters.length === 0) return null

  // Required parameters left empty: "Apply" is unavailable until they are filled
  const missingRequired = parameters.filter(p => p.isRequired && !(values[p.name] || '').replace(/,/g, '').trim())
  const canApply = dirty && missingRequired.length === 0

  const handleApply = (e?: FormEvent) => {
    e?.preventDefault()
    if (!canApply) return
    // The auto-fill cascade applies values too, but is not counted: a job button waits for the person
    useJobRunStore.getState().markApplied(reportId)
    editedRef.current.clear()
    setDirty(false)
    onApply(toTyped(valuesRef.current))
  }

  const changedFromDefault = Object.fromEntries(parameters
    .filter(p => (values[p.name] || '') !== defaultValueOf(p))
    .map(p => [p.name, defaultValueOf(p)]))

  const fieldClass = compact ? 'w-full' : 'grow basis-[190px] max-w-[320px] min-w-0'
  const labelOf = (p: ReportParameter) => (
    <>
      {p.label || p.name}
      {p.isRequired && <span className="text-red-500 ms-0.5">*</span>}
    </>
  )

  const renderControl = (p: ReportParameter): ReactNode => {
    const ctrl = controlByName.get(p.name)
    const controlType = ctrl?.controlType || guessControlType(p)
    const list = lists[p.name]
    const options = list?.options.length ? list.options : configOptions(p)
    const value = values[p.name] || ''
    const label = p.label || p.name
    const onChange = (v: string) => change({ [p.name]: v })
    // The list is longer than one answer of the server
    const onSearch = list?.hasMore && list.column
      ? (q: string) => controlsApi.searchOptions(reportId, p.name, q, list.column!, 50,
          Object.fromEntries(Object.entries(valuesRef.current).filter(([k, v]) => k !== p.name && v?.trim()))).then(r => r.options)
      : undefined

    if (isMulti(p) && (options.length > 0 || ctrl?.optionsQuery)) {
      if (compact && !onSearch && options.length > 0 && options.length <= MULTI_CHIPS_MAX) {
        return <ChoiceButtons options={options} value={splitValues(value)} multiple onChange={next => onChange(next.join(','))} />
      }
      return <OptionPicker multiple options={options} value={splitValues(value)} onSearch={onSearch} ariaLabel={label}
        onChange={next => onChange(next.join(','))} />
    }
    if (controlType === 'SLIDER' && ctrl) {
      return <SliderControl value={value} min={ctrl.sliderMin ?? 0} max={ctrl.sliderMax ?? 100} step={ctrl.sliderStep ?? 1} label={label} onChange={onChange} />
    }
    if (controlType === 'RADIO' && options.length > 0) {
      return <ChoiceButtons options={options} value={value ? [value] : []} allLabel={p.isRequired ? undefined : t('common.all')}
        onChange={next => onChange(next[0] ?? '')} />
    }
    if ((controlType === 'DROPDOWN' || p.paramType === 'SELECT') && (options.length > 0 || ctrl?.optionsQuery)) {
      return <OptionPicker options={options} value={value ? [value] : []} required={p.isRequired} onSearch={onSearch} ariaLabel={label}
        emptyLabel={p.isRequired ? t('common.choose') : t('common.all')} onChange={next => onChange(next[0] ?? '')} />
    }
    if (p.paramType === 'DATE_RANGE') {
      const [from = '', to = ''] = value.split(',')
      const setRange = (a: string, b: string) => onChange(a || b ? `${a},${b}` : '')
      return (
        <div className={clsx('flex gap-1.5', compact && 'flex-col')}>
          <DateField className="flex-1 min-w-0" value={from} ariaLabel={`${label}: ${t('filters.from')}`} presets={presets.range}
            onChange={v => setRange(v, to)} onPreset={r => setRange(r.from, r.to)} />
          <DateField className="flex-1 min-w-0" value={to} ariaLabel={`${label}: ${t('filters.to')}`} presets={presets.range}
            onChange={v => setRange(from, v)} onPreset={r => setRange(r.from, r.to)} />
        </div>
      )
    }
    if (p.paramType === 'DATE' || controlType === 'DATE_PICKER') {
      const pair = pairs[p.name]
      return <DateField value={value} ariaLabel={label} onChange={onChange} presets={pair ? presets.range : presets.day}
        onPreset={r => change(pair ? { [pair.from]: r.from, [pair.to]: r.to } : { [p.name]: r.from })} />
    }
    if (p.paramType === 'BOOLEAN') {
      return <OptionPicker options={[t('common.yes'), t('common.no')]} required={p.isRequired} ariaLabel={label}
        value={value === 'true' ? [t('common.yes')] : value === 'false' ? [t('common.no')] : []}
        onChange={next => onChange(next.length === 0 ? '' : next[0] === t('common.yes') ? 'true' : 'false')} />
    }
    return p.paramType === 'NUMBER' && !isMulti(p) ? (
      <NumberInput value={value} onChange={v => { if (v !== value) onChange(v) }} placeholder={p.defaultValue || ''} className="input h-[38px]" />
    ) : (
      <input type="text" value={value} aria-label={label} onChange={e => onChange(e.target.value)}
        placeholder={p.defaultValue || (isMulti(p) ? t('filters.list_hint') : '')} className="input h-[38px]" />
    )
  }

  const renderParam = (p: ReportParameter) => {
    const controlType = controlByName.get(p.name)?.controlType || guessControlType(p)

    if (controlType === 'CHECKBOX') {
      // A flag: the box and its label on one line; the value is "true" or "false", and the controls whose
      // options query names the flag reload their options when it changes, like for any other parameter
      return (
        <div key={p.name} className={clsx(fieldClass, !compact && 'self-end')}>
          <label className={clsx('flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer', !compact && 'h-[38px]')}>
            <input
              type="checkbox"
              checked={values[p.name] === 'true'}
              onChange={e => change({ [p.name]: e.target.checked ? 'true' : 'false' })}
              className="h-4 w-4 shrink-0 accent-brand-600"
            />
            <span>{labelOf(p)}</span>
          </label>
        </div>
      )
    }

    return (
      <div key={p.name} className={fieldClass}>
        <p title={p.label || p.name}
          className={clsx('text-xs font-medium text-slate-600 dark:text-slate-400 mb-1', compact ? 'break-words' : 'truncate')}>
          {labelOf(p)}
        </p>
        {renderControl(p)}
        {lists[p.name]?.failed && (
          <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t('filters.options_failed')}</p>
        )}
      </div>
    )
  }

  const sections = groupParameters(parameters).map((section, si) => {
    if (!section.title) return <Fragment key={si}>{section.items.map(renderParam)}</Fragment>
    const collapsed = collapsedGroups.includes(section.title)
    return (
      <Fragment key={si}>
        <button
          type="button"
          onClick={() => toggleGroup(section.title)}
          aria-expanded={!collapsed}
          title={t('reports.filter_group_toggle')}
          className={clsx(
            'flex items-center gap-1 text-start text-sm font-semibold text-slate-700 dark:text-slate-200 hover:text-brand-600 dark:hover:text-brand-400',
            compact ? 'w-full' : 'basis-full',
            si > 0 && 'pt-2 border-t border-surface-200 dark:border-dark-surface-100',
          )}
        >
          {collapsed ? <ChevronRight className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
          <span className="min-w-0 break-words">{section.title}</span>
          {collapsed && <span className="text-xs font-normal text-slate-400">({section.items.length})</span>}
        </button>
        {!collapsed && section.items.map(renderParam)}
      </Fragment>
    )
  })

  const buttons = (
    <div className={clsx('flex items-center gap-2', !compact && 'self-end')}>
      <button type="submit" disabled={!canApply} className={clsx('btn-primary h-[38px]', compact && 'flex-1')}>
        <Play className="w-4 h-4" />
        {t('common.apply')}
      </button>
      <button
        type="button"
        onClick={() => change(changedFromDefault)}
        disabled={Object.keys(changedFromDefault).length === 0}
        title={t('filters.reset_hint')}
        className="btn-ghost h-[38px] px-3"
      >
        <RotateCcw className="w-4 h-4" />
        {t('filters.reset')}
      </button>
    </div>
  )

  const notes = (dirty || missingRequired.length > 0) && (
    <p role="status" className={clsx('text-xs text-amber-600 dark:text-amber-400', !compact && 'basis-full')}>
      {missingRequired.length > 0
        ? t('reports.fill_required', { fields: missingRequired.map(p => p.label || p.name).join(', ') })
        : t('filters.not_applied')}
    </p>
  )

  return (
    <form
      onSubmit={handleApply}
      className={clsx('card flex flex-col', compact && 'md:max-h-[calc(100vh-7rem)]', dirty && 'ring-1 ring-amber-300 dark:ring-amber-700', className)}
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
          <SlidersHorizontal className="w-4 h-4 text-slate-400" />
          {t('reports.filters_short')}
        </span>
        {onCollapse && (
          <button type="button" onClick={onCollapse} title={t('reports.hide_filters')} className="btn-ghost text-xs px-2 py-1 gap-1">
            <ChevronUp className="w-3.5 h-3.5" /> {t('filters.collapse')}
          </button>
        )}
      </div>
      {compact ? (
        <>
          <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-3 space-y-3">{sections}</div>
          <div className="px-4 py-3 space-y-2 border-t border-surface-200 dark:border-dark-surface-100">{notes}{buttons}</div>
        </>
      ) : (
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3 px-4 pb-4">{sections}{buttons}{notes}</div>
      )}
    </form>
  )
}

// ===========================================
//  Sub-components
// ===========================================

function SliderControl({ value, min, max, step, label, onChange }: {
  value: string; min: number; max: number; step: number; label: string; onChange: (v: string) => void
}) {
  const numVal = value ? Number(value) : min
  return (
    <div className="flex items-center gap-3 h-[38px]">
      <input
        type="range"
        min={min} max={max} step={step}
        value={numVal}
        aria-label={label}
        onChange={e => onChange(e.target.value)}
        className="flex-1 min-w-0 h-2 rounded-lg appearance-none cursor-pointer
          bg-surface-200 dark:bg-dark-surface-100
          accent-brand-500"
      />
      <span className="text-sm tabular-nums text-slate-600 dark:text-slate-300 min-w-8 text-end">
        {numVal}
      </span>
    </div>
  )
}

/** A few options shown all at once: one of them, or several */
function ChoiceButtons({ options, value, multiple = false, allLabel, onChange }: {
  options: string[]; value: string[]; multiple?: boolean; allLabel?: string; onChange: (next: string[]) => void
}) {
  const button = (key: string, text: string, selected: boolean, onClick: () => void) => (
    <button
      key={key}
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={clsx(
        'px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors text-start break-words max-w-full',
        selected
          ? 'bg-brand-50 border-brand-300 text-brand-700 dark:bg-brand-900 dark:border-brand-700 dark:text-brand-200'
          : 'bg-white border-surface-300 text-slate-600 hover:border-brand-300 dark:bg-dark-surface-50 dark:border-dark-surface-200 dark:text-slate-300',
      )}
    >
      {text}
    </button>
  )
  const toggle = (option: string) => {
    if (!multiple) return onChange([option])
    const next = value.includes(option) ? value.filter(v => v !== option) : [...value, option]
    onChange(options.filter(o => next.includes(o)))
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {allLabel && button('', allLabel, value.length === 0, () => onChange([]))}
      {options.map(o => button(o, o, value.includes(o), () => toggle(o)))}
    </div>
  )
}

/** Options written in the settings of the parameter, for one without an options query */
function configOptions(p: ReportParameter): string[] {
  const { options } = parseParamConfig(p.config)
  if (Array.isArray(options)) return options.map(String)
  return typeof options === 'string' ? splitValues(options) : []
}

/** Infer control type from parameter definition */
function guessControlType(p: ReportParameter): string {
  if (p.paramType === 'SELECT') return 'DROPDOWN'
  if (p.paramType === 'MULTI_SELECT') return 'MULTI_CHECKBOX'
  // A BOOLEAN parameter without a control is a flag; a RADIO without options showed nothing
  if (p.paramType === 'BOOLEAN') return 'CHECKBOX'
  if (p.paramType === 'DATE' || p.paramType === 'DATE_RANGE') return 'DATE_PICKER'
  return 'INPUT'
}
