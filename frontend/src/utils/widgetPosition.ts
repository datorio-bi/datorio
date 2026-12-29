import { parseJson } from './safeJson'

export const GRID_COLUMNS = 24
export const GRID_ROW_HEIGHT = 70
export const GRID_GAP = 16

export interface WidgetPosition { x: number; y: number; w: number; h: number }

/** Place of a widget on the grid of the report; a missing position is the full width and four rows */
export function widgetPosition(raw?: string): WidgetPosition {
  const pos = parseJson<Partial<Record<keyof WidgetPosition, unknown>>>(raw, {}) || {}
  return {
    x: Math.max(0, Number(pos.x) || 0),
    y: Math.max(0, Number(pos.y) || 0),
    w: Math.min(GRID_COLUMNS, Math.max(1, Number(pos.w) || GRID_COLUMNS)),
    h: Math.max(1, Number(pos.h) || 4),
  }
}

export function widgetZIndex(style?: string): number {
  return Number(parseJson<{ zIndex?: unknown }>(style, {})?.zIndex) || 0
}
