import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, Copy } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import type { ColumnMeta } from '@/types'
import { copyText } from '@/utils/clipboard'
import { toFiniteNumber } from '@/utils/toFiniteNumber'
import { cellText, compareCells, isNumericType } from './cells'

interface Props {
  /** A blank type is not shown; the values then tell a numeric column. */
  columns: ColumnMeta[]
  rows: Record<string, unknown>[]
}

const ROW = 28
const OVERSCAN = 12
const NUMBER_WIDTH = 52

function initialWidths(columns: ColumnMeta[], rows: Record<string, unknown>[]): number[] {
  const sample = rows.slice(0, 60)
  return columns.map(c => {
    const chars = sample.reduce((n, row) => Math.max(n, cellText(row[c.name]).length), Math.max(c.name.length + 2, c.type.length * 0.8))
    return Math.round(Math.min(360, Math.max(72, chars * 7.4 + 22)))
  })
}

/** Rows of a query result as the database returned them. Only the visible rows are in the document. */
export default function ResultGrid({ columns, rows }: Props) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [height, setHeight] = useState(300)
  const [widths, setWidths] = useState(() => initialWidths(columns, rows))
  const [sort, setSort] = useState<{ column: number; desc: boolean } | null>(null)
  const [cell, setCell] = useState<{ row: number; column: number } | null>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(() => setHeight(el.clientHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const numeric = useMemo(() => columns.map(c => {
    if (c.type) return isNumericType(c.type)
    const filled = rows.slice(0, 200).map(r => r[c.name]).filter(v => v !== null && v !== undefined && v !== '')
    return filled.length > 0 && filled.every(v => toFiniteNumber(v) !== null)
  }), [columns, rows])
  const sorted = useMemo(() => {
    if (!sort) return rows
    const name = columns[sort.column].name
    const filled = rows.filter(r => r[name] !== null && r[name] !== undefined)
    const empty = rows.filter(r => r[name] === null || r[name] === undefined)
    filled.sort((a, b) => compareCells(a[name], b[name], numeric[sort.column]) * (sort.desc ? -1 : 1))
    return [...filled, ...empty]
  }, [rows, columns, numeric, sort])

  const first = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN)
  const last = Math.min(sorted.length, Math.ceil((scrollTop + height) / ROW) + OVERSCAN)
  const width = NUMBER_WIDTH + widths.reduce((a, b) => a + b, 0)
  const selected = cell ? sorted[cell.row]?.[columns[cell.column]?.name] : undefined

  const toggleSort = (column: number) => {
    setCell(null)
    setSort(s => (s?.column !== column ? { column, desc: false } : s.desc ? null : { column, desc: true }))
  }

  const resize = (e: ReactPointerEvent, column: number) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startWidth = widths[column]
    const move = (ev: PointerEvent) => setWidths(w => w.map((v, i) => (i === column ? Math.max(40, startWidth + ev.clientX - startX) : v)))
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }

  const moveTo = (row: number, column: number) => {
    const next = { row: Math.max(0, Math.min(sorted.length - 1, row)), column: Math.max(0, Math.min(columns.length - 1, column)) }
    setCell(next)
    const el = box.current
    if (!el) return
    const top = next.row * ROW
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + 2 * ROW + 20 > el.scrollTop + el.clientHeight) el.scrollTop = top + 2 * ROW + 20 - el.clientHeight
    const left = widths.slice(0, next.column).reduce((a, b) => a + b, 0)
    if (left < el.scrollLeft) el.scrollLeft = left
    else if (NUMBER_WIDTH + left + widths[next.column] > el.scrollLeft + el.clientWidth) el.scrollLeft = NUMBER_WIDTH + left + widths[next.column] - el.clientWidth
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!cell) return
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyC') {
      if (window.getSelection()?.toString()) return
      e.preventDefault()
      void copyCell()
      return
    }
    const page = Math.max(1, Math.floor(height / ROW) - 2)
    const steps: Record<string, [number, number]> = {
      ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageDown: [page, 0], PageUp: [-page, 0],
    }
    const step = steps[e.key]
    if (!step) return
    e.preventDefault()
    moveTo(cell.row + step[0], cell.column + step[1])
  }

  const copyCell = async () => {
    if (await copyText(cellText(selected))) toast.success(t('common.copied'), { id: 'copied' })
  }

  return (
    <div className="flex flex-col h-full min-h-0" dir="ltr">
      <div
        ref={box} tabIndex={0} onKeyDown={onKeyDown}
        onScroll={e => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 min-h-0 overflow-auto outline-hidden font-mono text-xs"
      >
        <div style={{ width, minWidth: '100%' }}>
          <div className="sticky top-0 z-10 flex bg-surface-50 dark:bg-dark-surface-50 border-b border-surface-200 dark:border-dark-surface-100">
            <div style={{ width: NUMBER_WIDTH }} className="sticky left-0 z-10 shrink-0 bg-surface-50 dark:bg-dark-surface-50 border-r border-surface-200 dark:border-dark-surface-100" />
            {columns.map((c, i) => (
              <div key={i} style={{ width: widths[i] }} className="relative shrink-0 border-r border-surface-200 dark:border-dark-surface-100">
                <button
                  type="button" onClick={() => toggleSort(i)} title={c.type ? `${c.name}: ${c.type}` : c.name}
                  className={clsx('w-full px-2.5 py-1 leading-4 hover:bg-surface-100 dark:hover:bg-dark-surface-100', numeric[i] ? 'text-right' : 'text-left')}
                >
                  <span className="flex items-center gap-1">
                    <span className="flex-1 min-w-0 truncate font-semibold text-slate-700 dark:text-slate-200">{c.name}</span>
                    {sort?.column === i && (sort.desc ? <ArrowDown className="w-3 h-3 shrink-0" /> : <ArrowUp className="w-3 h-3 shrink-0" />)}
                  </span>
                  {c.type && <span className="block truncate text-[10px] text-slate-400 dark:text-slate-500">{c.type}</span>}
                </button>
                <span onPointerDown={e => resize(e, i)} className="absolute top-0 -right-1 z-10 w-2 h-full cursor-col-resize hover:bg-brand-500/40" />
              </div>
            ))}
          </div>
          <div style={{ height: sorted.length * ROW, position: 'relative' }}>
            {sorted.slice(first, last).map((row, offset) => {
              const index = first + offset
              return (
                <div
                  key={index} style={{ position: 'absolute', top: index * ROW, height: ROW }}
                  className={clsx('flex', index % 2 === 1 && 'bg-surface-50/70 dark:bg-dark-surface-50/40')}
                >
                  <div style={{ width: NUMBER_WIDTH }}
                    className="sticky left-0 shrink-0 px-2 leading-7 text-right select-none bg-surface-50 dark:bg-dark-surface-50 text-slate-400 dark:text-slate-500 border-r border-surface-200 dark:border-dark-surface-100">
                    {index + 1}
                  </div>
                  {columns.map((c, i) => {
                    const value = row[c.name]
                    const missing = value === null || value === undefined
                    const active = cell?.row === index && cell.column === i
                    return (
                      <div
                        key={i} style={{ width: widths[i] }} onClick={() => setCell({ row: index, column: i })}
                        className={clsx(
                          'shrink-0 px-2.5 leading-7 truncate border-r border-surface-100 dark:border-dark-surface-100/60 cursor-default whitespace-pre',
                          numeric[i] && 'text-right tabular-nums',
                          missing ? 'italic text-slate-300 dark:text-slate-600' : 'text-slate-700 dark:text-slate-300',
                          active && 'outline-2 -outline-offset-2 outline-brand-500',
                        )}
                      >
                        {missing ? 'NULL' : cellText(value)}
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      {cell && (
        <div className="flex items-start gap-2 px-3 py-1.5 border-t border-surface-200 dark:border-dark-surface-100 bg-surface-50 dark:bg-dark-surface-50 text-xs">
          <span className="shrink-0 font-semibold text-slate-500 dark:text-slate-400">{columns[cell.column]?.name}</span>
          <span className="flex-1 min-w-0 max-h-24 overflow-auto font-mono whitespace-pre-wrap break-words text-slate-700 dark:text-slate-200 select-text">
            {selected === null || selected === undefined ? 'NULL' : cellText(selected)}
          </span>
          <button type="button" onClick={() => void copyCell()} title={t('common.copy')} className="btn-ghost p-1 shrink-0"><Copy className="w-3.5 h-3.5" /></button>
        </div>
      )}
    </div>
  )
}
