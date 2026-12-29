import { useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import clsx from 'clsx'

export interface ContainerTab {
  /** Index of the stored group: it stays the same when a group before it is hidden */
  key: number
  label: string
  content: ReactNode
}

interface TabContainerProps {
  type: string
  tabs: ContainerTab[]
  active: number
  onTabChange: (key: number) => void
  autoDistribute?: boolean
}

export default function TabContainer({ type, tabs, active, onTabChange, autoDistribute = false }: TabContainerProps) {
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set(tabs.slice(0, 1).map(tab => tab.key)))

  if (type === 'TABS') {
    const current = tabs.find(tab => tab.key === active) ?? tabs[0]
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      const forward = (e.key === 'ArrowRight') !== (document.documentElement.dir === 'rtl')
      const next = tabs[(tabs.indexOf(current) + (forward ? 1 : -1) + tabs.length) % tabs.length]
      onTabChange(next.key)
      e.currentTarget.querySelector<HTMLElement>(`[data-tab="${next.key}"]`)?.focus()
    }
    return (
      <div>
        <div role="tablist" onKeyDown={onKeyDown} className="flex overflow-x-auto border-b border-surface-200 dark:border-dark-surface-100">
          {tabs.map(tab => {
            const selected = tab.key === current.key
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                data-tab={tab.key}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => onTabChange(tab.key)}
                className={clsx(
                  'shrink-0 px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors border-b-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500',
                  selected
                    ? 'border-brand-500 text-brand-600 dark:text-brand-400'
                    : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                )}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
        <div key={current.key} role="tabpanel">{current.content}</div>
      </div>
    )
  }

  if (type === 'ACCORDION') {
    const toggle = (key: number) => setExpanded(prev => {
      const next = new Set(prev)
      if (!next.delete(key)) next.add(key)
      return next
    })
    return (
      <div className="space-y-1">
        {tabs.map(tab => {
          const open = expanded.has(tab.key)
          const Icon = open ? ChevronDown : ChevronRight
          return (
            <div key={tab.key} className="rounded-lg border border-surface-200 dark:border-dark-surface-100">
              <button
                type="button"
                onClick={() => toggle(tab.key)}
                aria-expanded={open}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-start text-slate-700 dark:text-slate-200 hover:bg-surface-50 dark:hover:bg-dark-surface-100"
              >
                <Icon className="w-4 h-4 shrink-0" />
                {tab.label}
              </button>
              {open && <div className="px-3 pb-3">{tab.content}</div>}
            </div>
          )
        })}
      </div>
    )
  }

  if (type === 'HORIZONTAL') {
    return (
      <div className="flex flex-col md:flex-row gap-3">
        {tabs.map(tab => <div key={tab.key} className={clsx('min-w-0', autoDistribute && 'flex-1')}>{tab.content}</div>)}
      </div>
    )
  }

  // VERTICAL (default)
  return <div className="space-y-3">{tabs.map(tab => <div key={tab.key}>{tab.content}</div>)}</div>
}
