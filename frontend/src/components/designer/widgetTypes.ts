import type { TFunction } from 'i18next'
import {
  AreaChart, BarChart3, Box, ChartCandlestick, ChartNetwork, ChartNoAxesCombined, Droplets, Filter, Funnel, Gauge, Globe,
  Grid3x3, Hash, ImageIcon, LayoutGrid, LineChart, Minus, MousePointerClick, PieChart, Radar, ScatterChart, SeparatorHorizontal,
  Table, Type, type LucideIcon,
} from 'lucide-react'
import type { DesignerWidget, WidgetType } from './model'

export const WIDGET_TYPES: ReadonlyArray<{ type: WidgetType; icon: LucideIcon }> = [
  { type: 'CHART', icon: BarChart3 },
  { type: 'TABLE', icon: Table },
  { type: 'KPI', icon: Hash },
  { type: 'TEXT', icon: Type },
  { type: 'FILTER', icon: Filter },
  { type: 'BUTTON', icon: MousePointerClick },
  { type: 'IMAGE', icon: ImageIcon },
  { type: 'WEBPAGE', icon: Globe },
  { type: 'DIVIDER', icon: Minus },
  { type: 'SPACER', icon: SeparatorHorizontal },
]

export const CHART_ICONS: Record<string, LucideIcon> = {
  bar: BarChart3, line: LineChart, area: AreaChart, mixed: ChartNoAxesCombined, pie: PieChart, scatter: ScatterChart,
  radar: Radar, heatmap: Grid3x3, treemap: LayoutGrid, funnel: Funnel, gauge: Gauge, sankey: ChartNetwork, boxplot: Box,
  waterfall: Droplets, candlestick: ChartCandlestick,
}

export function widgetIcon(w: DesignerWidget): LucideIcon {
  const chart = w.widgetType === 'CHART' ? CHART_ICONS[String(w.chartConfig.type)] : undefined
  return chart ?? WIDGET_TYPES.find(x => x.type === w.widgetType)?.icon ?? BarChart3
}

/** The name of a widget in lists: its title, the text of a button, or the type */
export function widgetName(w: DesignerWidget, t: TFunction): string {
  const label = w.widgetType === 'BUTTON' && typeof w.chartConfig.label === 'string' ? w.chartConfig.label.trim() : ''
  return label || w.title.trim() || t(`widgets.type.${w.widgetType.toLowerCase()}`)
}

/** Drag and drop of a component from the palette to the page */
export const DRAG_WIDGET = 'application/x-datorio-widget'
