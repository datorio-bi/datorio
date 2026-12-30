import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { confirmDialog } from './confirmStore'

const WIDTHS = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Open dialogs from the bottom to the top: only the top one reacts to the keyboard
const openDialogs: symbol[] = []

interface Props {
  title: ReactNode
  description?: ReactNode
  onClose: () => void
  size?: keyof typeof WIDTHS
  /** Buttons at the bottom; they stay visible while the content scrolls */
  footer?: ReactNode
  children: ReactNode
  /** Unsaved input: the backdrop does not close the dialog, Escape and the cross ask first */
  dirty?: boolean
  /** Makes the dialog a form: Enter in a field and a submit button in the footer call it */
  onSubmit?: () => void
}

export default function Modal({ title, description, onClose, size = 'md', footer, children, dirty = false, onSubmit }: Props) {
  const { t } = useTranslation()
  const titleId = useId()
  const panelRef = useRef<HTMLElement | null>(null)
  const pressedOnBackdrop = useRef(false)

  const requestClose = async () => {
    if (dirty && !await confirmDialog({
      title: t('common.discard_title'), message: t('common.discard_message'),
      confirmText: t('common.discard'), danger: true,
    })) return
    onClose()
  }
  const requestCloseRef = useRef(requestClose)
  useEffect(() => { requestCloseRef.current = requestClose })

  useEffect(() => {
    const id = Symbol('dialog')
    openDialogs.push(id)
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    const focusables = () => [...(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(el => el.offsetParent !== null)

    if (panel && !panel.contains(document.activeElement)) {
      const body = panel.querySelector<HTMLElement>('[data-dialog-body]')
      const field = body?.querySelector<HTMLElement>('[data-autofocus], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled])')
      ;(field ?? panel).focus({ preventScroll: true })
    }

    const onKey = (e: KeyboardEvent) => {
      // An open list of an editor inside the dialog takes Escape and Tab first
      if (e.defaultPrevented || openDialogs[openDialogs.length - 1] !== id) return
      if (e.key === 'Escape') {
        e.preventDefault()
        void requestCloseRef.current()
      } else if (e.key === 'Tab') {
        const items = focusables()
        if (items.length === 0) return
        const first = items[0]
        const last = items[items.length - 1]
        const active = document.activeElement
        const inside = !!panel?.contains(active)
        if (e.shiftKey && (active === first || active === panel || !inside)) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && (active === last || !inside)) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      openDialogs.splice(openDialogs.indexOf(id), 1)
      previous?.focus({ preventScroll: true })
    }
  }, [])

  // The first wrong field may be scrolled out of sight
  const showFirstError = () => panelRef.current?.querySelector('[data-field-error]')?.scrollIntoView({ block: 'nearest' })

  const className = clsx(
    'flex flex-col w-full max-h-full bg-white dark:bg-dark-surface-50 rounded-xl shadow-2xl outline-hidden',
    'border border-surface-200 dark:border-dark-surface-100', WIDTHS[size],
  )
  const content = (
    <>
      <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-semibold text-slate-800 dark:text-white break-words">{title}</h2>
          {description && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{description}</p>}
        </div>
        <button type="button" onClick={requestClose} title={t('common.close')} aria-label={t('common.close')}
          className="btn-ghost p-1.5 -mr-2 shrink-0">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div data-dialog-body className="flex-1 min-h-0 overflow-y-auto px-6 py-2">{children}</div>
      {footer
        ? <div className="flex flex-wrap items-center justify-end gap-2 px-6 py-4 mt-2 border-t border-surface-200 dark:border-dark-surface-100">{footer}</div>
        : <div className="pb-4" />}
    </>
  )

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/50"
      // A text selection that starts in the dialog and ends outside is not a click on the backdrop
      onMouseDown={e => { pressedOnBackdrop.current = e.target === e.currentTarget }}
      onClick={e => { if (e.target === e.currentTarget && pressedOnBackdrop.current && !dirty) onClose() }}
    >
      {onSubmit ? (
        <form ref={el => { panelRef.current = el }} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} noValidate
          className={className} onSubmit={(e: FormEvent) => { e.preventDefault(); e.stopPropagation(); onSubmit(); requestAnimationFrame(showFirstError) }}>
          {content}
        </form>
      ) : (
        <div ref={el => { panelRef.current = el }} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={className}>
          {content}
        </div>
      )}
    </div>,
    document.body,
  )
}
