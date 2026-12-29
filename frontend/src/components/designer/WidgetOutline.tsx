import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, Search } from 'lucide-react'
import clsx from 'clsx'
import { useDesignerStore } from '@/store/useDesignerStore'
import type { DesignerWidget } from './model'
import { PanelMessage, control, iconButton } from './ui'
import { widgetIcon, widgetName } from './widgetTypes'

const inReadingOrder = (a: DesignerWidget, b: DesignerWidget) => a.position.y - b.position.y || a.position.x - b.position.x

/** All widgets of the report by tabs; a click selects a widget and opens its tab */
export default function WidgetOutline() {
  const { t } = useTranslation()
  const widgets = useDesignerStore(s => s.widgets)
  const containers = useDesignerStore(s => s.containers)
  const selectedId = useDesignerStore(s => s.selectedWidgetId)
  const { selectWidget, updateWidget } = useDesignerStore.getState()
  const [query, setQuery] = useState('')

  const groups = useMemo(() => {
    const inside = new Set(containers.flatMap(c => c.tabGroups.flat()))
    const ofTab = (ids: string[]) => widgets.filter(w => ids.includes(w.id))
    return [
      ...containers.flatMap(c => c.tabNames.map((name, i) => ({
        key: `${c.clientId}:${i}`,
        title: [containers.length > 1 ? c.name : '', name || t('designer.tabs.tab_name_default', { n: i + 1 })].filter(Boolean).join(' / '),
        widgets: ofTab(c.tabGroups[i] ?? []),
      }))),
      { key: 'page', title: containers.length > 0 ? t('designer.page') : '', widgets: widgets.filter(w => !inside.has(w.id)) },
    ].map(g => ({ ...g, widgets: [...g.widgets].sort(inReadingOrder) }))
  }, [widgets, containers, t])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = groups
    .map(g => ({ ...g, widgets: g.widgets.filter(w => words.every(word => widgetName(w, t).toLowerCase().includes(word))) }))
    .filter(g => g.widgets.length > 0)

  if (widgets.length === 0) return <PanelMessage>{t('designer.no_widgets')}</PanelMessage>
  return (
    <div className="p-2">
      <div className="relative mb-2">
        <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('common.search')} aria-label={t('common.search')} className={clsx(control, 'pl-8')} />
      </div>
      {found.length === 0 && <PanelMessage>{t('common.no_results')}</PanelMessage>}
      {found.map(g => (
        <div key={g.key} className="mb-2">
          {g.title && <p className="px-2 py-1 text-xs font-semibold text-slate-500 dark:text-slate-400 truncate" title={g.title}>{g.title}</p>}
          {g.widgets.map(w => {
            const Icon = widgetIcon(w)
            const name = widgetName(w, t)
            const selected = w.id === selectedId
            const visibility = t(w.isVisible ? 'designer.hide' : 'designer.show')
            return (
              <div key={w.id} className={clsx('group flex items-center rounded-md', selected ? 'bg-brand-50 dark:bg-brand-900/30' : 'hover:bg-surface-200/70 dark:hover:bg-dark-surface-100')}>
                <button type="button" onClick={() => selectWidget(w.id)} className="flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 text-left">
                  <Icon className="w-4 h-4 shrink-0 text-brand-600 dark:text-brand-400" />
                  <span title={name} className={clsx('truncate text-[13px]', selected ? 'font-medium text-brand-700 dark:text-brand-300' : 'text-slate-700 dark:text-slate-300', !w.isVisible && 'opacity-50')}>{name}</span>
                </button>
                <button
                  type="button" title={visibility} aria-label={visibility} onClick={() => updateWidget(w.id, { isVisible: !w.isVisible })}
                  className={clsx(iconButton, w.isVisible && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}
                >
                  {w.isVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
