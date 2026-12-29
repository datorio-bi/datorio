import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import Floating from './Floating'

export interface SelectOption<T extends string | number> {
  value: T
  label: string
  hint?: string
  group?: string
}

interface Props<T extends string | number> {
  value: T | null
  options: SelectOption<T>[]
  onChange: (value: T) => void
  placeholder?: string
  disabled?: boolean
  loading?: boolean
  emptyText?: string
  className?: string
  ariaLabel?: string
}

const MAX_SHOWN = 200

/** A dropdown with a search field, for lists too long for a plain select */
export default function SearchSelect<T extends string | number>({
  value, options, onChange, placeholder, disabled, loading, emptyText, className = '', ariaLabel,
}: Props<T>) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const selected = options.find(o => o.value === value)
  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length === 0) return options
    return options.filter(o => {
      const text = `${o.label} ${o.hint ?? ''} ${o.group ?? ''}`.toLowerCase()
      return words.every(w => text.includes(w))
    })
  }, [options, query])
  const shown = found.slice(0, MAX_SHOWN)

  const show = () => {
    setQuery('')
    setActive(Math.max(0, options.findIndex(o => o.value === value)))
    setOpen(true)
  }
  const hide = () => {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }
  const choose = (option: SelectOption<T> | undefined) => {
    if (!option) return
    onChange(option.value)
    hide()
  }

  useEffect(() => {
    if (open) listRef.current?.querySelector('[data-active=true]')?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const onKeyDown = (e: KeyboardEvent) => {
    // The dialog around must not take these keys
    e.stopPropagation()
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(i + 1, shown.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); choose(shown[active]) }
    else if (e.key === 'Tab') hide()
  }

  return (
    <>
      <button
        ref={triggerRef} type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel}
        onClick={() => (open ? hide() : show())}
        onKeyDown={e => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); show() } }}
        className={clsx('input flex items-center justify-between gap-2 text-left disabled:opacity-60 disabled:cursor-not-allowed', className)}
      >
        <span className={clsx('truncate', !selected && 'text-slate-400 dark:text-slate-500')}>
          {selected?.label ?? (loading ? t('common.loading') : placeholder ?? t('common.choose'))}
        </span>
        <ChevronDown className="w-4 h-4 shrink-0 text-slate-400" />
      </button>
      {open && (
        <Floating anchorRef={triggerRef} matchAnchor minWidth={240} onClose={() => setOpen(false)} onKeyDown={onKeyDown}>
          <div className="relative p-2 border-b border-surface-200 dark:border-dark-surface-100">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              autoFocus type="text" value={query} placeholder={t('common.search')} aria-label={t('common.search')} className="input pl-8 py-1.5"
              onChange={e => { setQuery(e.target.value); setActive(0) }}
            />
          </div>
          <div ref={listRef} role="listbox" className="flex-1 min-h-0 overflow-y-auto p-1">
            {shown.map((o, i) => (
              <div key={o.value}>
                {o.group && o.group !== shown[i - 1]?.group && (
                  <div className="px-3 pt-2 pb-1 text-xs font-medium text-slate-400 dark:text-slate-500">{o.group}</div>
                )}
                <div
                  role="option" aria-selected={o.value === value} data-active={i === active}
                  onMouseMove={() => setActive(i)} onClick={() => choose(o)}
                  className={clsx(
                    'flex items-center gap-2 px-3 py-1.5 rounded-md text-sm cursor-pointer text-slate-700 dark:text-slate-200',
                    i === active && 'bg-surface-100 dark:bg-dark-surface-100',
                  )}
                >
                  <span className="flex-1 min-w-0">
                    <span className="block truncate" title={o.label}>{o.label}</span>
                    {o.hint && <span className="block text-xs text-slate-400 truncate">{o.hint}</span>}
                  </span>
                  {o.value === value && <Check className="w-4 h-4 shrink-0 text-brand-600 dark:text-brand-400" />}
                </div>
              </div>
            ))}
            {shown.length === 0 && (
              <div className="px-3 py-4 text-sm text-center text-slate-400">
                {loading ? t('common.loading') : options.length === 0 && emptyText ? emptyText : t('common.no_results')}
              </div>
            )}
            {found.length > shown.length && (
              <div className="px-3 py-2 text-xs text-center text-slate-400">{t('common.more_results', { count: found.length - shown.length })}</div>
            )}
          </div>
        </Floating>
      )}
    </>
  )
}
