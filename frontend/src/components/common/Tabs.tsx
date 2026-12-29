import type { ComponentType } from 'react'
import clsx from 'clsx'

export interface TabItem<T extends string> {
  id: T
  label: string
  icon?: ComponentType<{ className?: string }>
}

interface Props<T extends string> {
  tabs: TabItem<T>[]
  value: T
  onChange: (id: T) => void
  className?: string
}

export default function Tabs<T extends string>({ tabs, value, onChange, className = 'mb-6' }: Props<T>) {
  return (
    <div role="tablist" className={clsx('flex gap-1 overflow-x-auto overflow-y-hidden border-b border-surface-200 dark:border-dark-surface-100', className)}>
      {tabs.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}
          className={clsx('flex items-center gap-2 px-3 py-2 text-sm font-medium border-b-2 whitespace-nowrap transition-colors',
            value === id
              ? 'border-brand-600 text-brand-700 dark:text-brand-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200')}>
          {Icon && <Icon className="w-4 h-4" />} {label}
        </button>
      ))}
    </div>
  )
}
