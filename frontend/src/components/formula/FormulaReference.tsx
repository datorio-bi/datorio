import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Calendar, Filter, Hash, Search, SquareFunction, Type } from 'lucide-react'
import type { FunctionGroup } from '@/api/calculatedFields'
import Tabs from '@/components/common/Tabs'
import { isNumericType } from '@/components/sql/cells'
import type { FormulaNames } from './formulaCompletion'
import { functionText } from './formulaMessages'

const GROUPS: FunctionGroup[] = ['LOGIC', 'MATH', 'TEXT', 'DATE', 'TOTAL', 'ROWS']
export const CALCULATED = 'fx'

const iconOf = (kind = '') => kind === CALCULATED ? SquareFunction
  : isNumericType(kind) ? Hash
    : /^(?:(?:nullable|lowcardinality)\()*(?:date|time)/i.test(kind) ? Calendar : Type

interface Props {
  names: FormulaNames
  onColumn: (name: string) => void
  onFilter: (name: string) => void
  onFunction: (name: string) => void
}

/** What a formula can be made of; a click puts it at the cursor */
export default function FormulaReference({ names: { columns, filters, functions }, onColumn, onFilter, onFunction }: Props) {
  const { t, i18n } = useTranslation()
  const [tab, setTab] = useState<'columns' | 'functions'>('columns')
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const has = (...texts: string[]) => texts.some(text => text.toLowerCase().includes(needle))

  const groups = useMemo(() => GROUPS.map(group => ({
    group, items: functions.filter(f => f.group === group).map(f => ({ ...f, text: functionText(f.name) })),
  })), [functions, i18n.language]) // eslint-disable-line react-hooks/exhaustive-deps
  const shownColumns = columns.filter(c => has(c.name))
  const shownFilters = filters.filter(f => has(f.name, f.label))
  const shownGroups = groups.map(g => ({ ...g, items: g.items.filter(f => has(f.name, f.text)) })).filter(g => g.items.length > 0)
  const nothing = tab === 'columns' ? shownColumns.length + shownFilters.length === 0 : shownGroups.length === 0

  return (
    <div className="flex flex-col h-full min-h-0 rounded-lg border border-surface-200 dark:border-dark-surface-100">
      <Tabs
        value={tab} onChange={setTab} className="shrink-0 px-1"
        tabs={[{ id: 'columns', label: t('designer.columns') }, { id: 'functions', label: t('formula.functions') }]}
      />
      <div className="relative shrink-0 p-2">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('common.search')} aria-label={t('common.search')} className="input h-8 py-0 pl-8 pr-2 text-[13px]" />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto pb-2">
        {nothing && <p className="px-3 py-2 text-xs text-slate-400">{t('common.no_results')}</p>}
        {tab === 'columns' ? (
          <>
            {shownColumns.map(c => {
              const Icon = iconOf(c.kind)
              return (
                <Item key={c.name} onClick={() => onColumn(c.name)} title={c.kind && c.kind !== CALCULATED ? `${c.name}\n${c.kind}` : c.name}>
                  <Icon className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">{c.name}</span>
                </Item>
              )
            })}
            {shownFilters.length > 0 && <Heading>{t('designer.filters')}</Heading>}
            {shownFilters.map(f => (
              <Item key={f.name} onClick={() => onFilter(f.name)} title={`:${f.name}`}>
                <Filter className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                <span className="truncate">{f.label || f.name}</span>
                {f.label && f.label !== f.name && <span className="ms-auto shrink-0 max-w-[45%] truncate font-mono text-[11px] text-slate-400">:{f.name}</span>}
              </Item>
            ))}
          </>
        ) : shownGroups.map(({ group, items }) => (
          <div key={group}>
            <Heading>{t(`formula.group.${group.toLowerCase()}`)}</Heading>
            {items.map(f => (
              <Item key={f.name} onClick={() => onFunction(f.name)} title={f.example}>
                <span className="min-w-0 flex-1">
                  <span dir="ltr" className="block rtl:text-right font-mono text-xs text-violet-700 dark:text-violet-300 break-words">{f.signature}</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">{f.text}</span>
                </span>
              </Item>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

const Heading = ({ children }: { children: ReactNode }) => (
  <p className="px-3 pt-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">{children}</p>
)

const Item = ({ onClick, title, children }: { onClick: () => void; title: string; children: ReactNode }) => (
  // The editor keeps its cursor and its selection
  <button type="button" onMouseDown={e => e.preventDefault()} onClick={onClick} title={title} className="w-full flex items-center gap-2 px-3 py-1.5 text-start text-[13px] text-slate-700 dark:text-slate-200 hover:bg-surface-100 dark:hover:bg-dark-surface-100">
    {children}
  </button>
)
