import { useRef, useState, type KeyboardEvent } from 'react'
import { MoreVertical, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import Floating from './Floating'

export interface MenuAction {
  label: string
  icon: LucideIcon
  onClick: () => void
  danger?: boolean
  disabled?: boolean
  title?: string
}

interface Props {
  actions: Array<MenuAction | false | null | undefined>
  className?: string
}

/** The "three dots" button with the less frequent actions of a row or a card */
export default function ActionMenu({ actions, className }: Props) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLSpanElement>(null)
  const shown = actions.filter((a): a is MenuAction => !!a)
  if (shown.length === 0) return null

  // Arrows move the focus between the items
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Tab') { setOpen(false); return }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not([disabled])')]
    const next = items.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)
    items[(next + items.length) % items.length]?.focus()
  }

  return (
    <span ref={anchorRef} className="inline-flex">
      <button type="button" aria-haspopup="menu" aria-expanded={open} title={t('common.more_actions')} aria-label={t('common.more_actions')}
        onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(o => !o) }}
        className={clsx('btn-ghost p-1.5', className)}>
        <MoreVertical className="w-4 h-4" />
      </button>
      {open && (
        <Floating anchorRef={anchorRef} align="end" minWidth={210} onClose={() => setOpen(false)} onKeyDown={onKeyDown}>
          <div role="menu" className="overflow-y-auto p-1">
            {shown.map(({ label, icon: Icon, onClick, danger, disabled, title }, i) => (
              <button key={label} type="button" role="menuitem" autoFocus={i === 0} disabled={disabled} title={title}
                onClick={() => { setOpen(false); onClick() }}
                className={clsx('flex items-center gap-2 w-full px-3 py-2 text-sm text-left rounded-md outline-hidden disabled:opacity-50 disabled:cursor-not-allowed',
                  danger
                    ? 'text-red-600 dark:text-red-400 hover:bg-red-50 focus-visible:bg-red-50 dark:hover:bg-red-900/20 dark:focus-visible:bg-red-900/20'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-surface-100 focus-visible:bg-surface-100 dark:hover:bg-dark-surface-100 dark:focus-visible:bg-dark-surface-100')}>
                <Icon className="w-4 h-4 shrink-0" /> {label}
              </button>
            ))}
          </div>
        </Floating>
      )}
    </span>
  )
}
