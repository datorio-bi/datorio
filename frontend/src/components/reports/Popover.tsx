import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'

const GAP = 4
const MARGIN = 8

interface Props {
  anchor: HTMLElement | null
  onClose: (reason: 'outside' | 'escape') => void
  minWidth?: number
  className?: string
  children: ReactNode
}

/** A panel under its anchor, drawn over the page so that a widget card does not cut it off */
export default function Popover({ anchor, onClose, minWidth = 220, className, children }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ top: number; left: number; width: number } | null>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })

  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!anchor || !panel) return
    const update = () => {
      const a = anchor.getBoundingClientRect()
      const width = Math.min(Math.max(a.width, minWidth), window.innerWidth - 2 * MARGIN)
      const height = panel.offsetHeight
      const below = window.innerHeight - a.bottom - GAP - MARGIN
      const top = height > below && a.top - GAP - MARGIN > below ? Math.max(MARGIN, a.top - GAP - height) : a.bottom + GAP
      const start = document.documentElement.dir === 'rtl' ? a.right - width : a.left
      const left = Math.max(MARGIN, Math.min(start, window.innerWidth - MARGIN - width))
      setPlace(p => p && p.top === top && p.left === left && p.width === width ? p : { top, left, width })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(panel)
    observer.observe(anchor)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [anchor, minWidth])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!panelRef.current?.contains(target) && !anchor?.contains(target)) onCloseRef.current('outside')
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onCloseRef.current('escape')
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [anchor])

  return createPortal(
    <div
      ref={panelRef}
      className={clsx(
        'fixed z-[60] rounded-lg border border-surface-200 dark:border-dark-surface-200 bg-white dark:bg-dark-surface-50 shadow-xl',
        className,
      )}
      // Not visibility: a hidden search box cannot take the focus when the panel opens
      style={{ top: place?.top ?? 0, left: place?.left ?? 0, width: place?.width, opacity: place ? undefined : 0 }}
    >
      {children}
    </div>,
    document.body,
  )
}
