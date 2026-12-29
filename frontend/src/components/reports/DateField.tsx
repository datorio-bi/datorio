import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import clsx from 'clsx'
import Popover from './Popover'
import type { DatePreset } from '@/utils/dateRanges'

interface Props {
  value: string
  onChange: (value: string) => void
  presets: DatePreset[]
  onPreset: (preset: DatePreset) => void
  onBlur?: () => void
  ariaLabel?: string
  className?: string
}

/** A date input with a list of usual dates or periods */
export default function DateField({ value, onChange, presets, onPreset, onBlur, ariaLabel, className }: Props) {
  const { t } = useTranslation()
  const anchorRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <div ref={anchorRef} className={clsx('relative flex', className)}>
      <input
        type="date"
        // A stored date with a time still shows its day
        value={/^\d{4}-\d{2}-\d{2}/.exec(value)?.[0] ?? ''}
        onChange={e => onChange(e.target.value)}
        onBlur={onBlur}
        aria-label={ariaLabel}
        className="input h-[38px] min-w-0 rounded-e-none dark:[color-scheme:dark]"
      />
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        title={t('filters.date.quick')}
        aria-label={t('filters.date.quick')}
        aria-expanded={open}
        className="shrink-0 px-2 rounded-e-lg border border-s-0 border-surface-300 dark:border-dark-surface-200 bg-surface-50 dark:bg-dark-surface-100 text-slate-500 dark:text-slate-300 hover:text-brand-600 dark:hover:text-brand-400"
      >
        <ChevronDown className="w-4 h-4" />
      </button>
      {open && (
        <Popover anchor={anchorRef.current} onClose={() => setOpen(false)} minWidth={190} className="py-1">
          {presets.map(p => (
            <button
              key={p.label}
              type="button"
              onClick={() => { setOpen(false); onPreset(p) }}
              className="w-full px-3 py-1.5 text-sm text-start text-slate-700 dark:text-slate-200 hover:bg-surface-100 dark:hover:bg-dark-surface-100"
            >
              {t(p.label)}
            </button>
          ))}
        </Popover>
      )}
    </div>
  )
}
