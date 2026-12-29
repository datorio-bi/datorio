import { useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

function stored(key: string, initial: number): number {
  const value = Number(localStorage.getItem(key))
  return Number.isFinite(value) && value > 0 ? value : initial
}

/** Size of a pane that the user drags, kept in the browser. `sign` is -1 for a pane after its divider (to the right of or below it). */
export function useSplit(key: string, initial: number, { axis, min, max, sign = 1 }: { axis: 'x' | 'y'; min: number; max: () => number; sign?: 1 | -1 }) {
  const [size, setSize] = useState(() => stored(key, initial))
  const start = (e: ReactPointerEvent) => {
    e.preventDefault()
    const from = axis === 'x' ? e.clientX : e.clientY
    const direction = axis === 'x' && document.documentElement.dir === 'rtl' ? -sign : sign
    let next = size
    const move = (ev: PointerEvent) => {
      next = Math.round(Math.max(min, Math.min(max(), size + ((axis === 'x' ? ev.clientX : ev.clientY) - from) * direction)))
      setSize(next)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      document.body.style.userSelect = ''
      localStorage.setItem(key, String(next))
    }
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }
  return [size, start] as const
}
