import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Loader2, Search, X } from 'lucide-react'
import clsx from 'clsx'
import { searchApi, type SearchResult } from '@/api/tagsearch'
import { usePermissions } from '@/components/auth/usePermissions'
import { TAG_CHIP, tagChipStyle } from '@/components/tags/tagChip'
import { objectType } from '@/components/workspace/objectTypes'
import { apiErrorMessage } from '@/components/common/apiError'

const LIMIT = 10
const MIN_LENGTH = 2

interface Found { query: string; results: SearchResult[]; total: number; error?: string }

export default function GlobalSearchBar() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const canSearch = usePermissions()('REPORT_VIEW')
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Found | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const needle = query.trim()
  const loading = needle.length >= MIN_LENGTH && found?.query !== needle

  // The answer to an older text is dropped: it may come after the answer to the newer one
  useEffect(() => {
    if (needle.length < MIN_LENGTH) return
    let stale = false
    const timer = setTimeout(() => {
      searchApi.search(needle, undefined, undefined, LIMIT)
        .then(r => { if (!stale) { setFound({ query: needle, results: r.results, total: r.total }); setActive(0) } })
        .catch(e => { if (!stale) setFound({ query: needle, results: [], total: 0, error: apiErrorMessage(e, t('search.failed')) }) })
    }, 250)
    return () => { stale = true; clearTimeout(timer) }
  }, [needle, attempt, t])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    // By the key itself, so the shortcut works in any keyboard layout
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.code === 'KeyK') {
        e.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  useEffect(() => {
    listRef.current?.querySelector('[data-active=true]')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const goTo = (r: SearchResult | undefined) => {
    if (!r) return
    navigate(objectType(r.objectType).path(r.objectId))
    setQuery('')
    setOpen(false)
    inputRef.current?.blur()
  }

  const results = !loading && found ? found.results : []

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(i => Math.min(i + 1, results.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); goTo(results[active]) }
    else if (e.key === 'Escape') { setOpen(false); inputRef.current?.blur() }
    else if (e.key === 'Tab') setOpen(false)
  }

  if (!canSearch) return <div />

  const message = 'px-4 py-3 text-sm text-slate-500 dark:text-slate-400'

  return (
    <div className="relative min-w-0 w-64 lg:w-96" ref={boxRef}>
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
      <input
        ref={inputRef} value={query} onChange={e => { setQuery(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)} onKeyDown={onKeyDown}
        placeholder={t('search.placeholder')} aria-label={t('common.search')} role="combobox" aria-expanded={open} aria-controls="global-search-results"
        className="input pl-9 pr-8 py-1.5 bg-surface-100 dark:bg-dark-surface-100 border-surface-200 dark:border-dark-surface-100"
      />
      {loading ? <Loader2 className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 animate-spin" /> : query && (
        <button type="button" onClick={() => { setQuery(''); inputRef.current?.focus() }} title={t('common.clear')} aria-label={t('common.clear')}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-sm text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {open && needle.length > 0 && (
        <div id="global-search-results" ref={listRef} role="listbox" className="absolute top-full left-0 w-full min-w-72 mt-1 card shadow-xl z-50 overflow-y-auto max-h-96">
          {needle.length < MIN_LENGTH ? <p className={message}>{t('search.too_short')}</p>
            : loading ? <p className={message}>{t('search.searching')}</p>
              : found?.error ? (
                <p className={message}>
                  <span className="text-red-600 dark:text-red-400">{found.error}</span>{' '}
                  <button type="button" className="underline" onClick={() => { setFound(null); setAttempt(a => a + 1) }}>{t('common.retry')}</button>
                </p>
              ) : results.length === 0 ? <p className={message}>{t('search.no_results', { query: needle })}</p> : (
                <div className="py-1">
                  {results.map((r, i) => {
                    const type = objectType(r.objectType)
                    return (
                      <div key={`${r.objectType}-${r.objectId}`} role="option" aria-selected={i === active} data-active={i === active}
                        onClick={() => goTo(r)} onMouseMove={() => setActive(i)}
                        className={clsx('flex items-center gap-3 px-4 py-2 cursor-pointer', i === active && 'bg-surface-100 dark:bg-dark-surface-100')}>
                        <type.icon className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-700 dark:text-slate-200" title={r.name}>{r.name}</span>
                          {r.description && <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{r.description}</span>}
                        </span>
                        {r.tags.slice(0, 2).map(tag => (
                          <span key={tag.tagId} style={tagChipStyle(tag.tagColor)}
                            className={clsx('hidden lg:block max-w-24 truncate text-[11px] px-1.5 py-0.5 shrink-0', TAG_CHIP)}>
                            {tag.tagName}
                          </span>
                        ))}
                        <span className="text-xs text-slate-400 shrink-0">{t(type.label)}</span>
                      </div>
                    )
                  })}
                  {found && found.total > results.length && (
                    <p className="px-4 py-2 text-xs text-slate-400">{t('common.more_results', { count: found.total - results.length })}</p>
                  )}
                </div>
              )}
        </div>
      )}
    </div>
  )
}
