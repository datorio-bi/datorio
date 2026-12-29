import type { ActionFilter } from '@/store/useActionStore'
import type { RenderedWidget } from '@/types'

const NON_DATA_WIDGETS = new Set(['TEXT', 'IMAGE', 'BUTTON', 'WEBPAGE', 'SPACER', 'DIVIDER'])
const CARDLESS_WIDGETS = new Set(['BUTTON', 'SPACER', 'DIVIDER'])

/** Widgets that show no rows of their own */
export const isNonData = (widgetType: string) => NON_DATA_WIDGETS.has(widgetType)
/** Widgets drawn without a frame */
export const isCardless = (widgetType: string) => CARDLESS_WIDGETS.has(widgetType)
/** Frame of a widget on a report; a text has margins of its own, so that it can fill the height of a low widget */
export const cardClass = (widgetType: string) =>
  isCardless(widgetType) ? '' : widgetType === 'TEXT' ? 'card' : widgetType === 'FILTER' ? 'card px-4 py-2' : 'card p-4'

/** The widget with the rows left by the cross-filters; a filter on a column that it does not have is skipped */
export function applyRowFilters(widget: RenderedWidget, filters: ActionFilter[] | undefined): RenderedWidget {
  const data = widget.data
  const suitable = data ? (filters || []).filter(f => data.columns.includes(f.field)) : []
  if (!data || suitable.length === 0) return widget
  const rows = data.rows.filter(row => suitable.every(f =>
    row[f.field] !== null && row[f.field] !== undefined && String(row[f.field]) === String(f.value)))
  return { ...widget, data: { ...data, rows, rowCount: rows.length } }
}
