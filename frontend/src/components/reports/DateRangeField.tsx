import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, X } from 'lucide-react'
import clsx from 'clsx'
import { rangePresets, shownDate } from '@/utils/dateRanges'
import Popover from './Popover'

interface Props {
  /** yyyy-mm-dd, '' for an open end */
  from: string
  to: string
  onApply: (from: string, to: string) => void
  emptyLabel: string
  ariaLabel?: string
}

/** A period in one button, for a narrow place: its dates and the usual periods open in a list */
export default function DateRangeField({ from, to, onApply, emptyLabel, ariaLabel }: Props) {
  const { t } = useTranslation()
  const anchorRef = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null)

  const names = { from: t('filters.date.from'), to: t('filters.date.to') }
  const text = from && to ? (from === to ? shownDate(from) : `${shownDate(from)} - ${shownDate(to)}`)
    : from ? `${names.from} ${shownDate(from)}` : to ? `${names.to} ${shownDate(to)}` : ''

  const close = (next?: { from: string; to: string }) => {
    setDraft(null)
    if (!next) return
    // The ends chosen the other way round are put in order
    const [first, last] = next.from && next.to && next.from > next.to ? [next.to, next.from] : [next.from, next.to]
    if (first !== from || last !== to) onApply(first, last)
  }

  return (
    <div ref={anchorRef} className="relative">
      <button
        type="button"
        onClick={() => draft ? close(draft) : setDraft({ from, to })}
        aria-expanded={!!draft}
        aria-label={ariaLabel}
        title={text || undefined}
        className={clsx('input h-[38px] flex items-center text-start pe-8', draft && 'ring-2 ring-brand-500')}
      >
        <span className={clsx('truncate', !text && 'text-slate-400 dark:text-slate-500')}>{text || emptyLabel}</span>
      </button>
      {text ? (
        <button
          type="button"
          onClick={() => close({ from: '', to: '' })}
          title={t('common.clear')}
          aria-label={t('common.clear')}
          className="absolute end-2 top-1/2 -translate-y-1/2 p-0.5 rounded-sm text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          <X className="w-4 h-4" />
        </button>
      ) : (
        <ChevronDown className="absolute end-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
      )}
      {draft && (
        <Popover anchor={anchorRef.current} onClose={reason => close(reason === 'outside' ? draft : undefined)} minWidth={300}>
          <form
            className="p-3 grid grid-cols-2 gap-2"
            onSubmit={e => { e.preventDefault(); close(draft) }}
          >
            {(['from', 'to'] as const).map((end, i) => (
              <label key={end} className="text-xs text-slate-500 dark:text-slate-400">
                {names[end]}
                <input
                  type="date"
                  autoFocus={i === 0}
                  value={/^\d{4}-\d{2}-\d{2}/.exec(draft[end])?.[0] ?? ''}
                  onChange={e => setDraft({ ...draft, [end]: e.target.value })}
                  className="input h-[34px] mt-1 px-2 text-sm dark:[color-scheme:dark]"
                />
              </label>
            ))}
            <div className="col-span-2 grid grid-cols-2 gap-x-2 border-y border-surface-200 dark:border-dark-surface-100 py-1">
              {rangePresets().map(p => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => close(p)}
                  className="px-2 py-1 rounded-sm text-sm text-start text-slate-700 dark:text-slate-200 hover:bg-surface-100 dark:hover:bg-dark-surface-100"
                >
                  {t(p.label)}
                </button>
              ))}
            </div>
            <div className="col-span-2 flex justify-end gap-2">
              <button type="button" className="btn-ghost text-xs px-3 py-1" onClick={() => close()}>{t('common.cancel')}</button>
              <button type="submit" className="btn-primary text-xs px-3 py-1">{t('common.apply')}</button>
            </div>
          </form>
        </Popover>
      )}
    </div>
  )
}
