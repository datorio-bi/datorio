import { useState, useEffect, useCallback, useRef, Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import type { ReportParameter } from '@/types'
import { controlsApi, ParameterControlConfig } from '@/api/controls'
import NumberInput from '@/components/common/NumberInput'
import { Play, ChevronDown, ChevronRight } from 'lucide-react'
import clsx from 'clsx'
import { log } from '@/utils/logger'
import { groupParameters } from '@/utils/paramConfig'
import { useJobRunStore } from '@/store/useJobRunStore'

interface Props {
  reportId: number
  parameters: ReportParameter[]
  onApply: (values: Record<string, unknown>) => void
  loading?: boolean
  compact?: boolean
  className?: string
  currentParameters?: Record<string, unknown>
  /** Changing this value triggers a reload of all dropdown options.
   *  Bump from the parent (e.g. on Refresh button) to refetch filter options
   *  after the underlying data source changed. */
  refreshKey?: number
}

export default function EnhancedParameterPanel({
  reportId,
  parameters,
  onApply,
  loading,
  compact = false,
  className = '',
  currentParameters,
  refreshKey = 0,
}: Props) {
  const { t } = useTranslation()
  const resolveDynamicDefault = (p: ReportParameter): string => {
    const raw = (p.defaultValue || '').trim()
    if (!raw) return ''
    const token = raw.toLowerCase()
    const now = new Date()
    // Local calendar date: toISOString() would give the previous day east of UTC before the offset passes
    const toDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    if (token === 'today' || token === '__today__' || token === '${today}') return toDate(now)
    if (token === 'start_of_year' || token === '__start_of_year__' || token === '${start_of_year}') {
      return toDate(new Date(now.getFullYear(), 0, 1))
    }
    if (token === 'start_of_month' || token === '__start_of_month__' || token === '${start_of_month}') {
      return toDate(new Date(now.getFullYear(), now.getMonth(), 1))
    }
    if (token === 'end_of_year' || token === '__end_of_year__' || token === '${end_of_year}') {
      return toDate(new Date(now.getFullYear(), 11, 31))
    }
    return raw
  }

  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    parameters.forEach(p => {
      const current = currentParameters?.[p.name]
      if (current !== undefined) {
        init[p.name] = String(current)
      } else if (p.defaultValue) {
        init[p.name] = resolveDynamicDefault(p)
      }
    })
    return init
  })
  const [controls, setControls] = useState<ParameterControlConfig[]>([])
  const [dynamicOptions, setDynamicOptions] = useState<Record<string, string[]>>({})
  const [hasMoreByParam, setHasMoreByParam] = useState<Record<string, boolean>>({})
  const [columnByParam, setColumnByParam] = useState<Record<string, string>>({})

  // Remember last non-empty user-selected value per parameter for smart cascade restore
  const lastKnownRef = useRef<Record<string, string>>({})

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
    controlsApi.getParameterControls(reportId)
      .then(setControls)
      .catch(() => {})
  }, [reportId, refreshKey])

  // Values changed by the person since the last "Apply" (a change put back counts too): only then "Apply" is
  // offered, and a job button of the report waits for it, since it sends the applied values
  const [dirty, setDirty] = useState(false)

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

  // Load dynamic options for a single parameter. Returns the loaded options
  // so callers can decide whether to auto-select (e.g. for required params).
  const loadOptions = useCallback(async (paramName: string, parentValues: Record<string, string> = {}): Promise<string[]> => {
    try {
      const result = await controlsApi.loadOptions(reportId, paramName, parentValues)
      setDynamicOptions(prev => ({ ...prev, [paramName]: result.options }))
      setHasMoreByParam(prev => ({ ...prev, [paramName]: result.hasMore ?? false }))
      if (result.columnName) {
        setColumnByParam(prev => ({ ...prev, [paramName]: result.columnName! }))
      }
      return result.options
    } catch {
      return []
    }
  }, [reportId])

  // Collect all other non-empty parameter values (so any :param in options SQL gets substituted)
  const collectParentValues = useCallback((paramName: string, vals: Record<string, string>) => {
    const result: Record<string, string> = {}
    for (const [k, v] of Object.entries(vals)) {
      if (k !== paramName && v && v.trim()) result[k] = v
    }
    return result
  }, [])

  // Convert string-valued form state into typed params for the render API.
  // Used by handleApply (user click) and by the auto-fill cascade (initial render).
  const toTyped = useCallback((vals: Record<string, string>): Record<string, unknown> => {
    const typed: Record<string, unknown> = {}
    parameters.forEach(p => {
      const v = vals[p.name]
      if (v === undefined) return
      if (v === '') {
        // Send empty string so backend knows user chose "All" (don't fall back to default)
        typed[p.name] = ''
        return
      }
      switch (p.paramType) {
        case 'NUMBER': typed[p.name] = Number(v); break
        case 'BOOLEAN': typed[p.name] = v === 'true'; break
        default: typed[p.name] = v
      }
    })
    return typed
  }, [parameters])

  // Stable key derived from parameter names — avoids resetting values on every render
  const paramKey = parameters.map(p => p.name).join(',')

  // Build values from parameters + currentParameters, then load all dropdown options
  useEffect(() => {
    const init: Record<string, string> = {}
    parameters.forEach(p => {
      const current = currentParameters?.[p.name]
      if (current !== undefined) {
        init[p.name] = String(current)
      } else if (p.defaultValue) {
        init[p.name] = resolveDynamicDefault(p)
      }
    })
    setValues(init)
    setDirty(false)  // other parameters (another tab): the panel shows the applied values again
  }, [paramKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Values applied outside the panel (a table row click) replace the shown ones.
  useEffect(() => {
    if (!currentParameters) return
    setValues(prev => {
      let changed = false
      const next = { ...prev }
      parameters.forEach(p => {
        const v = currentParameters[p.name]
        if (v === undefined || v === null) return
        const s = String(v)
        if (s !== prev[p.name]) { next[p.name] = s; changed = true }
      })
      return changed ? next : prev
    })
  }, [currentParameters]) // eslint-disable-line react-hooks/exhaustive-deps

  // Load dropdown options whenever controls are ready, visible parameters change,
  // or the parent bumps refreshKey (e.g. via the Refresh button after data changed).
  //
  // Two-phase loading handles required parameters with auto-select:
  //   Phase 1: Load options for ALL dropdowns in parallel with known values.
  //   Phase 2: For any required parameter that ended up empty, auto-select
  //            the first option, then reload dropdowns whose SQL references
  //            that parameter (so their options reflect the auto-fill).
  //
  // Without phase 2, ClickHouse queries like `WHERE toDate(:ml_dt)` fail on
  // empty strings, leaving dependent dropdowns with no options.
  useEffect(() => {
    if (controls.length === 0) return

    const runCascade = async () => {
      const allVals: Record<string, string> = {}
      if (currentParameters) {
        for (const [k, v] of Object.entries(currentParameters)) {
          if (v !== undefined && v !== null && v !== '') allVals[k] = String(v)
        }
      }
      parameters.forEach(p => {
        if (!(p.name in allVals) && p.defaultValue) {
          allVals[p.name] = resolveDynamicDefault(p)
        }
      })
      const visibleNames = new Set(parameters.map(p => p.name))
      const relevantControls = controls.filter(
        c => c.optionsQuery && c.datasourceId && visibleNames.has(c.parameterName),
      )

      // Phase 1: load all dropdown options in parallel
      const phase1 = await Promise.all(
        relevantControls.map(async c => {
          const options = await loadOptions(
            c.parameterName,
            collectParentValues(c.parameterName, allVals),
          )
          return { control: c, options }
        }),
      )

      // Phase 2: auto-select first option for required params and collect affected names
      const autoFilled: Record<string, string> = {}
      phase1.forEach(({ control: c, options }) => {
        if (options.length === 0) return
        const p = parameters.find(p => p.name === c.parameterName)
        if (!p?.isRequired) return
        const currentVal = allVals[c.parameterName] || ''
        if (!currentVal || !options.includes(currentVal)) {
          autoFilled[c.parameterName] = options[0]
        }
      })

      if (Object.keys(autoFilled).length === 0) return

      setValues(prev => ({ ...prev, ...autoFilled }))
      const updatedVals = { ...allVals, ...autoFilled }

      // Reload dropdowns that reference any auto-filled parameter
      const affected = new Set<string>()
      for (const filledName of Object.keys(autoFilled)) {
        const pattern = new RegExp(`:${filledName}(?![a-zA-Z0-9_])`)
        relevantControls.forEach(c => {
          if (c.parameterName === filledName) return
          if (pattern.test(c.optionsQuery!)) affected.add(c.parameterName)
        })
      }
      await Promise.all(
        [...affected].map(name =>
          loadOptions(name, collectParentValues(name, updatedVals)),
        ),
      )

      // Re-render widgets with the auto-filled required params.
      // Without this, widgets initially render with empty :ml_dt, and their
      // SQL fails on toDate('') in ClickHouse.
      onApply(toTyped(updatedVals))
    }

    runCascade()
  }, [controls, paramKey, refreshKey, loadOptions, collectParentValues]) // eslint-disable-line react-hooks/exhaustive-deps

  // Handle cascading: when any parameter changes, reload dropdowns whose SQL references it.
  // Keep the current value of dependent params; only clear it if the new options no longer include it.
  const handleChange = (paramName: string, value: string) => {
    log.filter('handleChange', { paramName, value })
    setDirty(true)
    // Track last non-empty selection
    if (value) lastKnownRef.current[paramName] = value

    setValues(prev => {
      const next = { ...prev, [paramName]: value }
      const pattern = new RegExp(`:${paramName}(?![a-zA-Z0-9_])`)

      controls.forEach(c => {
        if (!c.optionsQuery || !c.datasourceId) return
        if (c.parameterName === paramName) return
        if (!pattern.test(c.optionsQuery)) return
        const prevValue = next[c.parameterName] || ''
        const param = parameters.find(p => p.name === c.parameterName)
        const parentVals = collectParentValues(c.parameterName, next)
        controlsApi.loadOptions(reportId, c.parameterName, parentVals)
          .then(result => {
            setDynamicOptions(prev => ({ ...prev, [c.parameterName]: result.options }))
            setHasMoreByParam(prev => ({ ...prev, [c.parameterName]: result.hasMore ?? false }))
            if (result.columnName) {
              setColumnByParam(prev => ({ ...prev, [c.parameterName]: result.columnName! }))
            }
            // Decide new value for dependent parameter
            if (c.controlType === 'MULTI_CHECKBOX') {
              // A multi-select keeps the chosen values that are still offered and drops the rest
              const kept = prevValue.split(',').map(s => s.trim()).filter(v => v && result.options.includes(v))
              log.filter('cascade multi keep', { param: c.parameterName, prevValue, kept })
              setValues(v => ({ ...v, [c.parameterName]: kept.join(',') }))
            } else if (prevValue && result.options.includes(prevValue)) {
              log.filter('cascade keep', { param: c.parameterName, prevValue })
            } else if (result.options.length > 0) {
              // Priority: last user selection > default value > first option (required) > empty
              const lastKnown = lastKnownRef.current[c.parameterName] || ''
              const defaultVal = param?.defaultValue ? resolveDynamicDefault(param) : ''
              const fallback = result.options.includes(lastKnown) ? lastKnown
                : result.options.includes(defaultVal) ? defaultVal
                : param?.isRequired ? (result.options[0] || '') : ''
              log.filter('cascade fallback', { param: c.parameterName, prevValue, lastKnown, defaultVal, fallback, optionsCount: result.options.length })
              setValues(v => ({ ...v, [c.parameterName]: fallback }))
            } else {
              // No options available -- clear
              setValues(v => ({ ...v, [c.parameterName]: '' }))
            }
          })
          .catch(() => {})
      })

      return next
    })
  }

  if (parameters.length === 0) return null

  // Required parameters left empty: "Apply" is unavailable until they are filled
  const missingRequired = parameters.filter(p => p.isRequired && !(values[p.name] || '').trim())

  const handleApply = () => {
    if (missingRequired.length > 0 || !dirty) return
    // The auto-fill cascade applies values too, but is not counted: a job button waits for the person
    useJobRunStore.getState().markApplied(reportId)
    setDirty(false)
    onApply(toTyped(values))
  }

  const getControl = (paramName: string) => controls.find(c => c.parameterName === paramName)

  const renderParam = (p: ReportParameter) => {
    const ctrl = getControl(p.name)
    const controlType = ctrl?.controlType || guessControlType(p)
    const options = dynamicOptions[p.name] || (p.config?.options as string[] | undefined) || []

    if (controlType === 'CHECKBOX') {
      // A flag: the box and its label on one line; the value is "true" or "false", and the controls whose
      // options query names the flag reload their options when it changes, like for any other parameter
      return (
        <div key={p.name} className={compact ? 'w-full' : 'flex-1 min-w-[180px] max-w-[300px]'}>
          <label className="inline-flex items-start gap-2 text-xs font-medium text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={values[p.name] === 'true'}
              onChange={e => handleChange(p.name, e.target.checked ? 'true' : 'false')}
              className="h-3.5 w-3.5 mt-px"
            />
            <span>
              {p.label || p.name}
              {p.isRequired && <span className="text-red-500 ml-0.5">*</span>}
            </span>
          </label>
        </div>
      )
    }

    return (
      <div key={p.name} className={compact ? 'w-full' : 'flex-1 min-w-[180px] max-w-[300px]'}>
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
          {p.label || p.name}
          {p.isRequired && <span className="text-red-500 ml-0.5">*</span>}
        </label>

        {controlType === 'SLIDER' && ctrl ? (
          <SliderControl
            value={values[p.name] || ''}
            min={ctrl.sliderMin ?? 0}
            max={ctrl.sliderMax ?? 100}
            step={ctrl.sliderStep ?? 1}
            onChange={v => handleChange(p.name, v)}
          />
        ) : controlType === 'RADIO' ? (
          <RadioControl
            value={values[p.name] || ''}
            options={options}
            onChange={v => handleChange(p.name, v)}
          />
        ) : controlType === 'MULTI_CHECKBOX' ? (
          <MultiCheckboxControl
            value={values[p.name] || ''}
            options={options}
            onChange={v => handleChange(p.name, v)}
          />
        ) : (controlType === 'DROPDOWN' || p.paramType === 'SELECT') && hasMoreByParam[p.name] && columnByParam[p.name] ? (
          <TypeaheadControl
            value={values[p.name] || ''}
            paramName={p.name}
            reportId={reportId}
            columnName={columnByParam[p.name]}
            initialOptions={dynamicOptions[p.name] || []}
            parentValues={collectParentValues(p.name, values)}
            onChange={v => handleChange(p.name, v)}
          />
        ) : controlType === 'DROPDOWN' || p.paramType === 'SELECT' ? (
          <select
            value={values[p.name] || ''}
            onChange={e => handleChange(p.name, e.target.value)}
            className="input text-sm"
          >
            {!p.isRequired && <option value="">{t('common.all')}</option>}
            {options.map(opt => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
        ) : p.paramType === 'DATE' || p.paramType === 'DATE_RANGE' || controlType === 'DATE_PICKER' ? (
          <input
            type="date"
            value={values[p.name] || ''}
            onChange={e => handleChange(p.name, e.target.value)}
            className="input text-sm"
          />
        ) : p.paramType === 'BOOLEAN' ? (
          <select
            value={values[p.name] || ''}
            onChange={e => handleChange(p.name, e.target.value)}
            className="input text-sm"
          >
            <option value="">—</option>
            <option value="true">{t('common.yes')}</option>
            <option value="false">{t('common.no')}</option>
          </select>
        ) : p.paramType === 'NUMBER' ? (
          <NumberInput
            value={values[p.name] || ''}
            onChange={v => handleChange(p.name, v)}
            placeholder={p.defaultValue || ''}
            className="input text-sm"
          />
        ) : (
          <input
            type="text"
            value={values[p.name] || ''}
            onChange={e => handleChange(p.name, e.target.value)}
            placeholder={p.defaultValue || ''}
            className="input text-sm"
          />
        )}
      </div>
    )
  }

  return (
    <div className={`card ${compact ? 'p-3' : 'p-4'} ${className}`}>
      <div className={`flex ${compact ? 'flex-col items-stretch gap-3' : 'flex-wrap items-end gap-4'}`}>
        {groupParameters(parameters).map((section, si) => {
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
                  'flex items-center gap-1 text-left text-sm font-semibold text-slate-700 dark:text-slate-200 hover:text-brand-600 dark:hover:text-brand-400',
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
        })}

        <button
          onClick={handleApply}
          disabled={loading || missingRequired.length > 0 || !dirty}
          className={`btn-primary h-[38px] ${compact ? 'w-full justify-center' : ''}`}
        >
          <Play className="w-4 h-4" />
          {t('common.apply')}
        </button>
        {missingRequired.length > 0 && (
          <p className={clsx('text-xs text-amber-600 dark:text-amber-400', compact ? 'w-full' : 'basis-full')}>
            {t('reports.fill_required', { fields: missingRequired.map(p => p.label || p.name).join(', ') })}
          </p>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════
//  Sub-components
// ═══════════════════════════════════════════

function TypeaheadControl({ value, paramName, reportId, columnName, initialOptions, parentValues, onChange }: {
  value: string
  paramName: string
  reportId: number
  columnName: string
  initialOptions?: string[]
  parentValues?: Record<string, string>
  onChange: (v: string) => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState(value)
  const [options, setOptions] = useState<string[]>(initialOptions || [])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const containerRef = useRef<HTMLDivElement>(null)

  // Update options when initialOptions change (e.g. after cascade reload)
  useEffect(() => {
    if (initialOptions) setOptions(initialOptions)
  }, [initialOptions])

  const search = useCallback((q: string) => {
    if (!q.trim()) {
      // Show initial options when input is cleared
      setOptions(initialOptions || [])
      setOpen((initialOptions || []).length > 0)
      return
    }
    setLoading(true)
    controlsApi.searchOptions(reportId, paramName, q, columnName, 50, parentValues)
      .then(res => { setOptions(res.options); setOpen(true) })
      .catch(() => setOptions([]))
      .finally(() => setLoading(false))
  }, [reportId, paramName, columnName, initialOptions, parentValues])

  const handleInput = (q: string) => {
    setQuery(q)
    onChange(q)
    clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => search(q), 300)
  }

  const handleSelect = (opt: string) => {
    setQuery(opt)
    onChange(opt)
    setOpen(false)
  }

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Sync value from outside (e.g. reset)
  useEffect(() => { setQuery(value) }, [value])

  return (
    <div className="relative" ref={containerRef}>
      <input
        value={query}
        onChange={e => handleInput(e.target.value)}
        onFocus={() => { if (query.trim()) search(query); else if (options.length > 0) setOpen(true) }}
        className="input text-sm w-full"
        placeholder="..."
        autoComplete="off"
      />
      {open && (loading || options.length > 0) && (
        <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-white dark:bg-dark-surface-50 border border-surface-200 dark:border-dark-surface-100 rounded-lg shadow-lg max-h-52 overflow-y-auto">
          {loading ? (
            <div className="px-3 py-2 text-xs text-slate-400">...</div>
          ) : (
            <>
              <button
                onClick={() => handleSelect('')}
                className="w-full text-left px-3 py-1.5 text-xs text-slate-400 hover:bg-surface-50 dark:hover:bg-dark-surface-100 border-b border-surface-100 dark:border-dark-surface-100"
              >
                {t('params.all_option')}
              </button>
              {options.map(opt => (
                <button
                  key={opt}
                  onClick={() => handleSelect(opt)}
                  className="w-full text-left px-3 py-1.5 text-sm hover:bg-surface-50 dark:hover:bg-dark-surface-100 truncate"
                >
                  {opt}
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function SliderControl({ value, min, max, step, onChange }: {
  value: string; min: number; max: number; step: number; onChange: (v: string) => void
}) {
  const numVal = value ? Number(value) : min
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min} max={max} step={step}
        value={numVal}
        onChange={e => onChange(e.target.value)}
        className="flex-1 h-2 rounded-lg appearance-none cursor-pointer
          bg-surface-200 dark:bg-dark-surface-100
          accent-brand-500"
      />
      <span className="text-sm font-mono text-slate-600 dark:text-slate-300 w-12 text-right">
        {numVal}
      </span>
    </div>
  )
}

function RadioControl({ value, options, onChange }: {
  value: string; options: string[]; onChange: (v: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(opt => (
        <label key={opt} className={clsx(
          'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors',
          value === opt
            ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-300 dark:bg-brand-900/30 dark:text-brand-400 dark:ring-brand-700'
            : 'bg-surface-100 text-slate-600 hover:bg-surface-200 dark:bg-dark-surface-100 dark:text-slate-300'
        )}>
          <input
            type="radio" checked={value === opt}
            onChange={() => onChange(opt)} className="sr-only"
          />
          {opt}
        </label>
      ))}
    </div>
  )
}

function MultiCheckboxControl({ value, options, onChange }: {
  value: string; options: string[]; onChange: (v: string) => void
}) {
  const selected = value ? value.split(',').map(s => s.trim()) : []

  const toggle = (opt: string) => {
    const next = selected.includes(opt)
      ? selected.filter(s => s !== opt)
      : [...selected, opt]
    onChange(next.join(','))
  }

  if (options.length > MULTI_CHECKBOX_CHIPS_MAX) {
    return (
      <SearchableChecklist
        selected={selected} options={options} onToggle={toggle}
        onSelect={next => onChange(next.join(','))}
      />
    )
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(opt => (
        <label key={opt} className={clsx(
          'inline-flex items-center gap-1 px-2 py-1 rounded-sm text-xs cursor-pointer transition-colors',
          selected.includes(opt)
            ? 'bg-brand-100 text-brand-700 dark:bg-brand-900/30 dark:text-brand-400'
            : 'bg-surface-100 text-slate-500 hover:bg-surface-200 dark:bg-dark-surface-100 dark:text-slate-400'
        )}>
          <input
            type="checkbox" checked={selected.includes(opt)}
            onChange={() => toggle(opt)} className="sr-only"
          />
          {opt}
        </label>
      ))}
    </div>
  )
}

// Up to this many options a multi-select shows them all as chips; a longer list gets a search box
const MULTI_CHECKBOX_CHIPS_MAX = 12

/** A long multi-select: a search box and a scrolling checklist whose ticks say what is chosen (no chips:
 *  a few hundred chosen values would push the list away). "All", "None" and "Invert" act on the shown
 *  options only, so a search narrows what they touch. */
function SearchableChecklist({ selected, options, onToggle, onSelect }: {
  selected: string[]; options: string[]; onToggle: (opt: string) => void; onSelect: (next: string[]) => void
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const needle = search.trim().toLocaleLowerCase()
  const shown = needle ? options.filter(o => o.toLocaleLowerCase().includes(needle)) : options
  const shownSet = new Set(shown)
  const keepOrder = (next: Set<string>) => options.filter(o => next.has(o))
  const selectShown = () => onSelect(keepOrder(new Set([...selected, ...shown])))
  const deselectShown = () => onSelect(selected.filter(o => !shownSet.has(o)))
  const invertShown = () => {
    const chosen = new Set(selected)
    shown.forEach(o => chosen.has(o) ? chosen.delete(o) : chosen.add(o))
    onSelect(keepOrder(chosen))
  }
  const bulkButton = 'text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 px-1'

  return (
    <div className="space-y-1.5">
      <input
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder={t('common.search')}
        className="input text-sm"
      />
      {shown.length > 0 && (
        <div className="flex items-center gap-2">
          <button type="button" onClick={selectShown} className={bulkButton}>{t('common.select_all')}</button>
          <button type="button" onClick={deselectShown} className={bulkButton}>{t('common.deselect_all')}</button>
          <button type="button" onClick={invertShown} className={bulkButton}>{t('common.invert')}</button>
        </div>
      )}
      <div className="max-h-48 overflow-y-auto rounded-sm border border-surface-200 dark:border-dark-surface-100 py-1">
        {shown.map(opt => (
          <label key={opt} className="flex items-center gap-2 px-2 py-0.5 text-xs cursor-pointer hover:bg-surface-100 dark:hover:bg-dark-surface-100">
            <input type="checkbox" checked={selected.includes(opt)} onChange={() => onToggle(opt)} className="h-3.5 w-3.5" />
            <span className="truncate" title={opt}>{opt}</span>
          </label>
        ))}
        {shown.length === 0 && <p className="px-2 py-1 text-xs text-slate-400">{t('common.no_data')}</p>}
      </div>
    </div>
  )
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
