import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ChevronDown, Plus, SlidersHorizontal } from 'lucide-react'
import clsx from 'clsx'
import Floating from '@/components/common/Floating'
import { useDesignerStore } from '@/store/useDesignerStore'
import { paramGroup } from '@/utils/paramConfig'
import { rangeNames } from '@/utils/reportParams'
import type { DesignerWidget } from '../model'
import { SortableList } from '../ui'
import { filterFor, neededParams, usedFilters, useQueryTexts } from '../usedFilters'
import { FILTER_KINDS, freeName, guessKind, kindOf, newFilter, type FilterKind } from './filterKinds'
import FilterEditor from './FilterEditor'

interface Props {
  /** Key of the filter whose settings are open */
  open: string | null
  onOpen: (key: string | null) => void
}

/** Filters of the report: their order, look, values and defaults in one place */
export default function FiltersPanel({ open, onOpen }: Props) {
  const { t } = useTranslation()
  const parameters = useDesignerStore(s => s.parameters)
  const widgets = useDesignerStore(s => s.widgets)
  const layers = useDesignerStore(s => s.widgetLayers)
  const texts = useQueryTexts(s => s.texts)
  const { setParameters } = useDesignerStore.getState()
  const [adding, setAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)

  const { users, unknown } = useMemo(() => {
    const users = new Map<string, DesignerWidget[]>()
    const unknown = new Set<string>()
    const onPage = widgets.flatMap(w => {
      const column = w.widgetType === 'FILTER' && typeof w.chartConfig.filterColumn === 'string' ? w.chartConfig.filterColumn : ''
      return column ? [column, ...Object.values(rangeNames(column))] : []
    })
    for (const w of widgets) {
      for (const name of usedFilters(w, parameters, texts, layers[w.id])) users.set(name, [...(users.get(name) ?? []), w])
      for (const name of neededParams(w, parameters, texts, layers[w.id])) {
        if (!filterFor(w.paramMapping[name] || name, parameters) && !onPage.includes(name)) unknown.add(name)
      }
    }
    return { users, unknown: [...unknown] }
  }, [widgets, layers, parameters, texts])

  const add = (name: string, kind: FilterKind) => {
    const filter = newFilter(name, kind)
    setParameters([...parameters, filter])
    onOpen(filter.key)
  }
  const names = parameters.map(p => p.name.trim())

  return (
    <div className="p-2 space-y-2">
      {unknown.length > 0 && (
        <div className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-xs text-amber-900 dark:text-amber-200">
          <p className="flex items-start gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0" /> {t('designer.filters_missing')}</p>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {unknown.map(name => (
              <button
                key={name} type="button" onClick={() => add(name, guessKind(name))} title={t('designer.filter_create', { name })}
                className="inline-flex items-center gap-1 max-w-full px-2 py-1 rounded-md font-mono bg-white dark:bg-dark-surface-50 border border-amber-300 dark:border-amber-700 hover:border-brand-500"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {parameters.length === 0 && unknown.length === 0 && (
        <div className="px-3 py-6 text-center">
          <SlidersHorizontal className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('designer.filters_empty')}</p>
        </div>
      )}

      <SortableList items={parameters} keyOf={p => p.key} onReorder={next => setParameters(next)} className="space-y-1.5">
        {(p, handle, index) => {
          const Icon = FILTER_KINDS.find(k => k.kind === kindOf(p))!.icon
          const isOpen = p.key === open
          const group = paramGroup(p.config)
          const newGroup = group && (index === 0 || paramGroup(parameters[index - 1].config) !== group)
          const usedBy = users.get(p.name.trim()) ?? []
          return (
            <>
              {newGroup && <p className="px-1 pt-2 pb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{group}</p>}
              <div className={clsx('rounded-lg border bg-white dark:bg-dark-surface-50', isOpen ? 'border-brand-400 dark:border-brand-600' : 'border-surface-200 dark:border-dark-surface-100')}>
                <div className="flex items-center pl-1">
                  {handle}
                  <button type="button" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? null : p.key)} className="flex-1 min-w-0 flex items-center gap-2 pl-1 pr-2 py-2 text-left">
                    <Icon className="w-4 h-4 shrink-0 text-brand-600 dark:text-brand-400" />
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-[13px] font-medium text-slate-800 dark:text-slate-100">{p.label || p.name || t('designer.filter_unnamed')}{p.isRequired && <span className="text-red-500"> *</span>}</span>
                      {!isOpen && <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{usedBy.length > 0 ? t('designer.filter_used', { count: usedBy.length }) : t('designer.filter_unused')}</span>}
                    </span>
                    <ChevronDown className={clsx('w-4 h-4 shrink-0 text-slate-400 transition-transform', !isOpen && '-rotate-90')} />
                  </button>
                </div>
                {isOpen && <FilterEditor parameter={p} parameters={parameters} usedBy={usedBy} onRemoved={() => onOpen(null)} />}
              </div>
            </>
          )
        }}
      </SortableList>

      <button ref={addButton} type="button" onClick={() => setAdding(!adding)} aria-expanded={adding} className="btn-secondary w-full text-sm"><Plus className="w-4 h-4" /> {t('designer.filter_add')}</button>
      {adding && (
        <Floating anchorRef={addButton} matchAnchor minWidth={240} onClose={() => setAdding(false)}>
          <div className="p-1 overflow-y-auto">
            {FILTER_KINDS.map(({ kind, icon: Icon }) => (
              <button
                key={kind} type="button" onClick={() => { setAdding(false); add(freeName('filter', names), kind) }}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-surface-100 dark:hover:bg-dark-surface-100"
              >
                <Icon className="w-4 h-4 text-brand-600 dark:text-brand-400" /> {t(`designer.filter_kind.${kind}`)}
              </button>
            ))}
          </div>
        </Floating>
      )}
    </div>
  )
}
