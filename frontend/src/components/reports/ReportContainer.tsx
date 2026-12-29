import type { CSSProperties, ReactNode } from 'react'
import TabContainer from '@/components/interactive/TabContainer'
import type { RenderedWidget } from '@/types'
import { GRID_GAP, GRID_ROW_HEIGHT, widgetPosition } from '@/utils/widgetPosition'
import type { ContainerView } from './containerViews'
import ReportGrid from './ReportGrid'

interface Props {
  view: ContainerView
  onTabChange: (index: number) => void
  /** A widget of a tab */
  children: (widget: RenderedWidget) => ReactNode
}

/** Tabs or an accordion of a report */
export default function ReportContainer({ view: { container, groups, active }, onTabChange, children }: Props) {
  // The height of the tallest tab, so the page does not jump when tabs change
  const rows = Math.max(...groups.map(g => {
    const places = g.widgets.map(w => widgetPosition(w.position))
    return Math.max(...places.map(p => p.y + p.h)) - Math.min(...places.map(p => p.y))
  }))
  return (
    <div className="card p-2 md:min-h-(--tabs-height)" style={{ '--tabs-height': `${rows * (GRID_ROW_HEIGHT + GRID_GAP) + 56}px` } as CSSProperties}>
      <TabContainer
        type={container.containerType}
        autoDistribute={container.autoDistribute}
        tabs={groups.map(g => ({
          key: g.index,
          label: g.label,
          content: <div className="pt-2"><ReportGrid widgets={g.widgets} trimTop>{children}</ReportGrid></div>,
        }))}
        active={active}
        onTabChange={onTabChange}
      />
    </div>
  )
}
