import type { CSSProperties, ReactNode } from 'react'
import type { RenderedWidget } from '@/types'
import { GRID_GAP, GRID_ROW_HEIGHT, widgetPosition, widgetZIndex } from '@/utils/widgetPosition'

interface Props {
  widgets: RenderedWidget[]
  /** Empty rows above the widgets are dropped: inside a tab they keep their places of the whole page */
  trimTop?: boolean
  children: (widget: RenderedWidget) => ReactNode
}

/** Widgets at their places on the 24-column grid; on a narrow screen one under another, in reading order */
export default function ReportGrid({ widgets, trimTop = false, children }: Props) {
  const top = trimTop ? Math.min(...widgets.map(w => widgetPosition(w.position).y)) : 0
  return (
    <div className="grid gap-4 grid-cols-1 md:grid-cols-[repeat(24,minmax(0,1fr))] md:auto-rows-[70px]">
      {widgets.map(w => {
        const { x, y, w: cols, h: rows } = widgetPosition(w.position)
        const place = {
          '--grid-column': `${x + 1} / span ${cols}`,
          '--grid-row': `${y - top + 1} / span ${rows}`,
          '--stack-order': y * 100 + x,
          '--stack-height': `${rows * GRID_ROW_HEIGHT + (rows - 1) * GRID_GAP}px`,
          zIndex: widgetZIndex(w.style),
        } as CSSProperties
        return (
          <div
            key={w.widgetId}
            data-export-block
            style={place}
            className="relative min-w-0 max-md:order-(--stack-order) max-md:h-(--stack-height) md:[grid-column:var(--grid-column)] md:[grid-row:var(--grid-row)]"
          >
            {children(w)}
          </div>
        )
      })}
    </div>
  )
}
