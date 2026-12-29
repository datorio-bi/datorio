import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ArrowRight, Eye, EyeOff, X } from 'lucide-react'
import clsx from 'clsx'
import { useDesignerStore } from '@/store/useDesignerStore'
import { rangeNames } from '@/utils/reportParams'
import type { DesignerWidget } from '../model'
import { Section, Select, Toggle, iconButton } from '../ui'
import { filterFor, linkAllUsed, neededParams, showsAllFilters, showsFilter, useQueryTexts } from '../usedFilters'

/** A mapping that belongs to no filter: with it a tab without other links shows no filters at all */
const NO_FILTERS = 'none'

/**
 * Filters of the report for this widget: which one gives a value to each parameter of its query, and which are
 * shown on the filter panel while the widget is on the screen.
 */
export default function FilterLinks({ widget, onOpenFilter }: { widget: DesignerWidget; onOpenFilter: (key?: string) => void }) {
  const { t } = useTranslation()
  const parameters = useDesignerStore(s => s.parameters)
  const widgets = useDesignerStore(s => s.widgets)
  const layers = useDesignerStore(s => s.widgetLayers[widget.id])
  const texts = useQueryTexts(s => s.texts)
  const { updateWidget, edit } = useDesignerStore.getState()
  const allShown = showsAllFilters(widgets)
  const mapping = widget.paramMapping
  const setMapping = (paramMapping: Record<string, string>) => updateWidget(widget.id, { paramMapping })

  const needed = useMemo(() => neededParams(widget, parameters, texts, layers), [widget, parameters, texts, layers])
  const onPage = useMemo(() => new Set(widgets.flatMap(w => {
    const column = w.widgetType === 'FILTER' && typeof w.chartConfig.filterColumn === 'string' ? w.chartConfig.filterColumn : ''
    return column ? [column, ...Object.values(rangeNames(column))] : []
  })), [widgets])
  if (parameters.length === 0 && needed.length === 0 && Object.keys(mapping).length === 0) return null

  // Names that a query may take its values from; a period has two
  const sources = parameters.filter(p => p.name.trim()).flatMap(p => {
    const name = p.name.trim()
    const ends = p.paramType === 'DATE_RANGE' ? [rangeNames(name).from, rangeNames(name).to] : [name]
    return ends.map(value => ({ value, label: p.label && ends.length === 1 ? p.label : value }))
  }).map((source, _, all) => all.some(s => s !== source && s.label === source.label) ? { ...source, label: `${source.label} (${source.value})` } : source)
  const used = new Set(needed.map(name => filterFor(mapping[name] || name, parameters)?.key))
  const known = new Set([...needed, ...parameters.map(p => p.name.trim()), ...sources.map(s => s.value)])
  const rest = Object.entries(mapping).filter(([param]) => !known.has(param) && param !== NO_FILTERS)

  const choose = (param: string, source: string) => {
    const { [param]: _old, ...next } = mapping
    setMapping(source ? { ...next, [param]: source } : next)
  }
  const without = (links: Record<string, string>, name: string) => {
    const next = Object.fromEntries(Object.entries(links).filter(([param, source]) => param !== name && source !== name))
    // A widget linked to nothing would bring all the filters back
    return Object.keys(next).length > 0 ? next : { [NO_FILTERS]: NO_FILTERS }
  }
  const toggle = (name: string) => {
    if (allShown) {
      edit(doc => ({ widgets: linkAllUsed(doc, texts).map(w => w.id === widget.id ? { ...w, paramMapping: without(w.paramMapping, name) } : w) }))
      return
    }
    if (!showsFilter(widget, name)) {
      const { [NO_FILTERS]: _none, ...next } = mapping
      setMapping({ ...next, [name]: name })
      return
    }
    setMapping(without(mapping, name))
  }

  const eye = (name: string, locked: boolean) => {
    const shown = allShown || showsFilter(widget, name)
    const title = locked ? t('designer.filter_shown_always') : t(shown ? 'designer.filter_hide' : 'designer.filter_show')
    return (
      <button type="button" disabled={locked} aria-pressed={shown} title={title} aria-label={`${title}: ${name}`} onClick={() => toggle(name)} className={clsx(iconButton, shown && 'text-brand-600! dark:text-brand-400!')}>
        {shown ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
      </button>
    )
  }
  const others = parameters.filter(p => p.name.trim() && !used.has(p.key))

  return (
    <Section id="filters" title={t('designer.filters')} defaultOpen={needed.length > 0}>
      <p className="text-xs text-slate-500 dark:text-slate-400">{t('designer.filter_links_hint')}</p>
      {needed.length > 0 && (
        <div className="space-y-1.5">
          {needed.map(param => {
            const source = mapping[param] || param
            const filter = filterFor(source, parameters)
            const name = filter?.name.trim() ?? ''
            return (
              <div key={param} className="flex items-center gap-1.5">
                <code title={`:${param}`} className="w-[38%] shrink-0 truncate px-1.5 py-1 rounded-md text-xs bg-surface-100 dark:bg-dark-surface-100 text-slate-700 dark:text-slate-200">:{param}</code>
                {onPage.has(param) && !filter ? <span className="flex-1 min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">{t('designer.filter_on_page')}</span> : (
                  <div className="flex-1 min-w-0">
                    <Select
                      label={t('designer.filter')} value={filter ? source : ''} onChange={v => choose(param, v === param ? param : v)}
                      className={filter ? undefined : 'border-amber-400! dark:border-amber-600!'}
                      choices={[...(filter ? [] : [{ value: '', label: t('designer.no_such_filter') }]), ...sources]}
                    />
                  </div>
                )}
                {filter
                  ? <>{eye(name, source !== param && filter.paramType !== 'DATE_RANGE')}<button type="button" onClick={() => onOpenFilter(filter.key)} title={t('designer.filter_open')} aria-label={`${t('designer.filter_open')}: ${name}`} className={iconButton}><ArrowRight className="w-4 h-4" /></button></>
                  : !onPage.has(param) && <button type="button" onClick={() => onOpenFilter()} title={t('designer.filters_missing')} aria-label={t('designer.filters_missing')} className={clsx(iconButton, 'text-amber-600!')}><AlertTriangle className="w-4 h-4" /></button>}
              </div>
            )
          })}
        </div>
      )}
      {others.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-300">{t(needed.length > 0 ? 'designer.other_filters' : 'designer.panel_filters')}</p>
          {others.map(p => (
            <div key={p.key} className="flex items-center gap-1.5 pl-1.5">
              <button type="button" onClick={() => onOpenFilter(p.key)} title={p.name} className="flex-1 min-w-0 truncate text-left text-[13px] text-slate-600 dark:text-slate-300 hover:text-brand-600 dark:hover:text-brand-400">{p.label || p.name}</button>
              {eye(p.name.trim(), false)}
            </div>
          ))}
        </div>
      )}
      {rest.map(([param, source]) => (
        <div key={param} className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <span className="flex-1 min-w-0 truncate" title={`${param}: ${source}`}>{t('designer.link_unused', { name: param })}</span>
          <button type="button" onClick={() => choose(param, '')} title={t('common.delete')} aria-label={`${t('common.delete')}: ${param}`} className={iconButton}><X className="w-4 h-4" /></button>
        </div>
      ))}
      {parameters.length > 0 && !allShown && !parameters.some(p => showsFilter(widget, p.name.trim())) && (
        <Toggle
          label={t('designer.no_panel_filters')} hint={t('designer.no_panel_filters_hint')} checked={NO_FILTERS in mapping}
          onChange={on => { const { [NO_FILTERS]: _none, ...next } = mapping; setMapping(on ? { ...next, [NO_FILTERS]: NO_FILTERS } : next) }}
        />
      )}
    </Section>
  )
}
