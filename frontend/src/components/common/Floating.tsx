import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

interface Props {
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
  /** Least width; "anchor" takes the width of the anchor when that is larger */
  minWidth?: number
  matchAnchor?: boolean
  align?: 'start' | 'end'
  maxHeight?: number
  onKeyDown?: (e: KeyboardEvent) => void
}

type Place = { left: number; width?: number; minWidth?: number; top?: number; bottom?: number; maxHeight: number }

/** A popup next to its anchor, drawn over the page so that a table or a dialog does not cut it */
export default function Floating({ anchorRef, onClose, children, minWidth = 200, matchAnchor, align = 'start', maxHeight = 340, onKeyDown }: Props) {
  const popupRef = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<Place | null>(null)

  useLayoutEffect(() => {
    const update = () => {
      const rect = anchorRef.current?.getBoundingClientRect()
      if (!rect) return
      const below = window.innerHeight - rect.bottom - 12
      const above = rect.top - 12
      const up = below < 220 && above > below
      const width = Math.max(matchAnchor ? rect.width : 0, minWidth)
      const wanted = align === 'end' ? rect.right - width : rect.left
      const left = Math.max(8, Math.min(wanted, window.innerWidth - width - 8))
      setPlace({
        left, width, maxHeight: Math.min(up ? above : below, maxHeight),
        ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [anchorRef, minWidth, matchAnchor, align, maxHeight])

  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose })
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!popupRef.current?.contains(target) && !anchorRef.current?.contains(target)) closeRef.current()
    }
    // The dialog under the popup must not take this Escape
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      closeRef.current()
      anchorRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [anchorRef])

  if (!place) return null
  return createPortal(
    <div
      ref={popupRef}
      onKeyDown={onKeyDown}
      // React sends the events of the popup to the parents of its anchor too, e.g. to a card that opens on a click
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      style={{ position: 'fixed', zIndex: 60, ...place }}
      className="flex flex-col rounded-lg border border-surface-200 dark:border-dark-surface-200 bg-white dark:bg-dark-surface-50 shadow-xl overflow-hidden"
    >
      {children}
    </div>,
    document.body,
  )
}
