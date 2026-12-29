import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Filter, Search } from 'lucide-react'
import clsx from 'clsx'
import type { ModelTableItem } from '@/api/modeling'
import { ROLE_ICONS } from './fields'

interface Props {
  tables: ModelTableItem[]
  selected: number[]
  onToggle: (fieldId: number) => void
  onFilter: (fieldId: number) => void
}

export default function FieldPicker({ tables, selected, onToggle, onFilter }: Props) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const needle = search.trim().toLowerCase()
  const shown = tables
    .map(table => ({ table, fields: table.fields.filter(f => !f.hidden && `${f.label} ${f.columnName ?? ''}`.toLowerCase().includes(needle)) }))
    .filter(x => x.fields.length > 0)

  return (
    <div className="card p-3 lg:sticky lg:top-0">
      <div className="relative mb-2">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input className="input pl-9" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('models.search_fields')} aria-label={t('models.search_fields')} />
      </div>
      <div className="max-h-60 lg:max-h-[calc(100vh-15rem)] overflow-y-auto">
        {shown.length === 0 && <p className="py-4 text-sm text-center text-slate-500 dark:text-slate-400">{t('common.no_results')}</p>}
        {shown.map(({ table, fields }) => {
          const open = !!needle || !collapsed.has(table.id)
          return (
            <div key={table.id} className="mb-1">
              <button type="button" aria-expanded={open} className="flex items-center gap-1.5 w-full px-1 py-1.5 text-sm font-medium text-left text-slate-700 dark:text-slate-200"
                onClick={() => setCollapsed(prev => {
                  const next = new Set(prev)
                  if (!next.delete(table.id)) next.add(table.id)
                  return next
                })}>
                <ChevronDown className={clsx('w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform', !open && '-rotate-90')} />
                <span className="truncate">{table.label || table.tableName}</span>
              </button>
              {open && fields.map(field => {
                const Icon = ROLE_ICONS[field.fieldRole] ?? ROLE_ICONS.DIMENSION
                const on = selected.includes(field.id)
                return (
                  <div key={field.id} className={clsx('group flex items-center rounded-md text-sm', on
                    ? 'bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-surface-100 dark:hover:bg-dark-surface-100')}>
                    <button type="button" aria-pressed={on} onClick={() => onToggle(field.id)} title={field.description || field.label} className="flex flex-1 min-w-0 items-center gap-2 pl-5 py-1 text-left">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{field.label}</span>
                    </button>
                    <button type="button" onClick={() => onFilter(field.id)} title={t('models.filter_by', { name: field.label })} aria-label={t('models.filter_by', { name: field.label })}
                      className="p-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"><Filter className="w-3.5 h-3.5" /></button>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
