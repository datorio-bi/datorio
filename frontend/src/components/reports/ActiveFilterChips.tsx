import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Filter, Highlighter, X } from 'lucide-react'
import { useActionStore } from '@/store/useActionStore'
import type { ActionFilter } from '@/store/useActionStore'

/** Filters and highlights set by clicks on the widgets: each can be removed */
export default function ActiveFilterChips({ widgetTitle }: { widgetTitle: (widgetId: number) => string | undefined }) {
  const { t } = useTranslation()
  const activeFilters = useActionStore(s => s.activeFilters)
  const highlights = useActionStore(s => s.highlights)

  const chips = useMemo(() => {
    const unique = new Map<string, { filter: ActionFilter; highlight: boolean }>()
    const add = (filter: ActionFilter, highlight: boolean) => {
      if (filter.drill || filter.hover) return
      const key = `${filter.sourceWidgetId}|${filter.field}|${String(filter.value)}`
      if (!unique.has(key)) unique.set(key, { filter, highlight })
    }
    Object.values(activeFilters).flat().forEach(f => add(f, false))
    Object.values(highlights).forEach(f => add(f, true))
    return [...unique.entries()]
  }, [activeFilters, highlights])

  if (chips.length === 0) return null
  const { removeFilter, clearFilters } = useActionStore.getState()

  return (
    <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
      <span className="text-slate-500 dark:text-slate-400">{t('interactive.active_filters')}</span>
      {chips.map(([key, { filter, highlight }]) => {
        const Icon = highlight ? Highlighter : Filter
        return (
          <span key={key} title={widgetTitle(filter.sourceWidgetId)}
            className="inline-flex items-center gap-1 max-w-xs rounded-full ps-2.5 pe-1 py-0.5 bg-brand-100 text-brand-700 dark:bg-brand-900 dark:text-brand-200">
            <Icon className="w-3 h-3 shrink-0" />
            <span className="truncate">{filter.field}: <b className="font-semibold">{String(filter.value)}</b></span>
            <button type="button" onClick={() => removeFilter(filter)} title={t('common.remove')} aria-label={t('common.remove')}
              className="shrink-0 p-0.5 rounded-full hover:bg-brand-200 dark:hover:bg-brand-800">
              <X className="w-3 h-3" />
            </button>
          </span>
        )
      })}
      {chips.length > 1 && (
        <button type="button" onClick={clearFilters} className="text-brand-600 dark:text-brand-400 hover:underline">{t('interactive.clear_all')}</button>
      )}
    </div>
  )
}
