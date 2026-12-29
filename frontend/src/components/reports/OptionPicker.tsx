import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react'
import clsx from 'clsx'
import Popover from './Popover'

// A longer list gets a search box
const SEARCH_FROM = 8
// A list of thousands of rows is slow to draw; the search reaches the rest
const MAX_SHOWN = 300
const CHIPS_SHOWN = 2
const SEARCH_DELAY_MS = 300

interface Props {
  options: string[]
  value: string[]
  onChange: (next: string[]) => void
  multiple?: boolean
  /** A value is required: it cannot be cleared */
  required?: boolean
  /** Shown while nothing is chosen, and as the first item of a single choice */
  emptyLabel?: string
  /** Several values are applied together, on closing the list or with "Apply", not on every tick */
  applyOnClose?: boolean
  /** The list is cut, so the search asks the server */
  onSearch?: (query: string) => Promise<string[]>
  ariaLabel?: string
  className?: string
}

const sameValues = (a: string[], b: string[]) => a.length === b.length && a.every(v => b.includes(v))

/** A dropdown with a search: one value, or several with checkboxes */
export default function OptionPicker({
  options, value, onChange, multiple = false, required = false, emptyLabel, applyOnClose = false, onSearch, ariaLabel, className,
}: Props) {
  const { t } = useTranslation()
  const listId = useId()
  const anchorRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<string[]>(value)
  const [active, setActive] = useState(-1)
  const [found, setFound] = useState<string[] | null>(null)
  const [searching, setSearching] = useState(false)

  const chosen = open && applyOnClose ? draft : value
  const placeholder = emptyLabel ?? (multiple ? t('common.all') : t('common.choose'))

  // The search on the server: the answer to an older text is dropped
  const onSearchRef = useRef(onSearch)
  useEffect(() => { onSearchRef.current = onSearch })
  const remote = !!onSearch
  useEffect(() => {
    const needle = query.trim()
    if (!open || !remote || !needle) { setFound(null); setSearching(false); return }
    let stale = false
    setSearching(true)
    const timer = setTimeout(() => {
      onSearchRef.current!(needle)
        .then(result => { if (!stale) setFound(result) })
        .catch(() => { if (!stale) setFound([]) })
        .finally(() => { if (!stale) setSearching(false) })
    }, SEARCH_DELAY_MS)
    return () => { stale = true; clearTimeout(timer) }
  }, [query, open, remote])

  const matching = useMemo(() => {
    if (found) return found
    const needle = query.trim().toLocaleLowerCase()
    // Chosen values that the list no longer offers stay visible, so they can be removed
    const all = [...value.filter(v => !options.includes(v)), ...options]
    return needle ? all.filter(o => o.toLocaleLowerCase().includes(needle)) : all
  }, [found, options, query, value])
  const shown = matching.slice(0, MAX_SHOWN)
  // Item 0 of a single choice clears the value
  const hasEmptyItem = !multiple && !required && !query.trim()
  const itemCount = shown.length + (hasEmptyItem ? 1 : 0)

  const openList = () => {
    setDraft(value)
    setQuery('')
    setFound(null)
    setActive(multiple ? -1 : Math.max(0, value.length ? options.indexOf(value[0]) + (required ? 0 : 1) : 0))
    setOpen(true)
  }
  const close = (keep: boolean) => {
    setOpen(false)
    if (keep && applyOnClose && !sameValues(draft, value)) onChange(draft)
    if (keep) return
    anchorRef.current?.querySelector('button')?.focus()
  }
  const change = (next: string[]) => {
    if (applyOnClose && open) setDraft(next)
    else onChange(next)
  }
  // Values keep the order of the list, so the same choice is always the same parameter value
  const inOrder = (next: Set<string>) => [...options.filter(o => next.has(o)), ...[...next].filter(o => !options.includes(o))]
  const pick = (option: string) => {
    if (!multiple) {
      setOpen(false)
      anchorRef.current?.querySelector('button')?.focus()
      if (option !== (value[0] ?? '')) onChange(option ? [option] : [])
      return
    }
    const next = new Set(chosen)
    if (next.has(option)) next.delete(option)
    else next.add(option)
    change(inOrder(next))
  }
  const pickShown = (mode: 'all' | 'none' | 'invert') => {
    const next = new Set(chosen)
    matching.forEach(o => {
      if (mode === 'all' || (mode === 'invert' && !next.has(o))) next.add(o)
      else next.delete(o)
    })
    change(inOrder(next))
  }

  useEffect(() => {
    if (open && active >= 0) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openList() }
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (itemCount > 0) setActive(i => (i + (e.key === 'ArrowDown' ? 1 : -1) + itemCount) % itemCount)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (active < 0 || active >= itemCount) { if (multiple) close(true); return }
      if (hasEmptyItem && active === 0) pick('')
      else pick(shown[active - (hasEmptyItem ? 1 : 0)])
    } else if (e.key === 'Tab') {
      close(true)
    }
  }

  const bulk = 'px-1.5 py-0.5 rounded-sm text-xs text-brand-600 dark:text-brand-400 hover:bg-surface-100 dark:hover:bg-dark-surface-100'
  const item = (index: number) => clsx(
    'w-full flex items-center gap-2 px-3 py-1.5 text-sm text-start cursor-pointer text-slate-700 dark:text-slate-200',
    index === active ? 'bg-surface-100 dark:bg-dark-surface-100' : 'hover:bg-surface-50 dark:hover:bg-dark-surface-100',
  )

  return (
    <div ref={anchorRef} className={clsx('relative', className)} onKeyDown={onKeyDown}>
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        onClick={() => open ? close(true) : openList()}
        title={chosen.length > 0 ? chosen.join(', ') : undefined}
        className={clsx('input h-[38px] flex items-center gap-1 text-start pe-8', open && 'ring-2 ring-brand-500')}
      >
        {chosen.length === 0 ? (
          <span className="truncate text-slate-400 dark:text-slate-500">{placeholder}</span>
        ) : !multiple ? (
          <span className="truncate">{chosen[0]}</span>
        ) : (
          <>
            {chosen.slice(0, CHIPS_SHOWN).map(v => (
              <span key={v} className="min-w-0 truncate rounded-sm px-1.5 py-0.5 text-xs bg-brand-100 text-brand-700 dark:bg-brand-900 dark:text-brand-200">{v}</span>
            ))}
            {chosen.length > CHIPS_SHOWN && (
              <span className="shrink-0 rounded-sm px-1.5 py-0.5 text-xs tabular-nums bg-surface-200 text-slate-600 dark:bg-dark-surface-100 dark:text-slate-300">
                +{chosen.length - CHIPS_SHOWN}
              </span>
            )}
          </>
        )}
      </button>
      {chosen.length > 0 && !required ? (
        <button
          type="button"
          onClick={() => { if (open) { setOpen(false) } onChange([]) }}
          title={t('common.clear')}
          aria-label={t('common.clear')}
          className="absolute end-2 top-1/2 -translate-y-1/2 p-0.5 rounded-sm text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          <X className="w-4 h-4" />
        </button>
      ) : (
        <ChevronDown className="absolute end-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
      )}

      {open && (
        <Popover anchor={anchorRef.current} onClose={reason => close(reason === 'outside')} minWidth={multiple ? 300 : 200}>
          {(options.length > SEARCH_FROM || onSearch) && (
            <div className="relative p-2 border-b border-surface-200 dark:border-dark-surface-100">
              <Search className="absolute start-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
              <input
                autoFocus
                value={query}
                onChange={e => { setQuery(e.target.value); setActive(0) }}
                placeholder={t('common.search')}
                className="input py-1.5 ps-8"
              />
              {searching && <Loader2 className="absolute end-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 animate-spin" />}
            </div>
          )}
          {multiple && matching.length > 0 && (
            <div className="flex items-center gap-1 px-2 py-1 border-b border-surface-200 dark:border-dark-surface-100">
              <button type="button" className={bulk} onClick={() => pickShown('all')}>{t('common.select_all')}</button>
              <button type="button" className={bulk} onClick={() => pickShown('none')}>{t('common.deselect_all')}</button>
              <button type="button" className={bulk} onClick={() => pickShown('invert')}>{t('common.invert')}</button>
              <span className="ms-auto text-xs tabular-nums whitespace-nowrap text-slate-400">{t('filters.selected', { count: chosen.length })}</span>
            </div>
          )}
          <div ref={listRef} id={listId} role="listbox" aria-multiselectable={multiple} className="max-h-64 overflow-y-auto py-1">
            {hasEmptyItem && (
              <button type="button" role="option" aria-selected={chosen.length === 0} data-index={0} className={item(0)} onClick={() => pick('')}>
                <span className="w-4 shrink-0">{chosen.length === 0 && <Check className="w-4 h-4 text-brand-500" />}</span>
                <span className="truncate text-slate-400 dark:text-slate-500">{placeholder}</span>
              </button>
            )}
            {shown.map((option, i) => {
              const index = i + (hasEmptyItem ? 1 : 0)
              const selected = chosen.includes(option)
              return (
                <button key={option} type="button" role="option" aria-selected={selected} data-index={index} title={option}
                  className={item(index)} onClick={() => pick(option)}>
                  {multiple ? (
                    <span className={clsx('w-4 h-4 shrink-0 rounded-sm border flex items-center justify-center',
                      selected ? 'bg-brand-600 border-brand-600 text-white' : 'border-surface-300 dark:border-dark-surface-300')}>
                      {selected && <Check className="w-3 h-3" />}
                    </span>
                  ) : (
                    <span className="w-4 shrink-0">{selected && <Check className="w-4 h-4 text-brand-500" />}</span>
                  )}
                  <span className="truncate">{option}</span>
                </button>
              )
            })}
            {shown.length === 0 && (
              <p className="px-3 py-2 text-xs text-slate-400">{searching ? t('common.loading') : t('common.no_results')}</p>
            )}
            {matching.length > MAX_SHOWN && (
              <p className="px-3 py-2 text-xs text-slate-400">{t('common.more_results', { count: matching.length - MAX_SHOWN })}</p>
            )}
          </div>
          {applyOnClose && multiple && (
            <div className="flex justify-end gap-2 p-2 border-t border-surface-200 dark:border-dark-surface-100">
              <button type="button" className="btn-ghost text-xs px-3 py-1" onClick={() => close(false)}>{t('common.cancel')}</button>
              <button type="button" className="btn-primary text-xs px-3 py-1" onClick={() => close(true)}>{t('common.apply')}</button>
            </div>
          )}
        </Popover>
      )}
    </div>
  )
}
