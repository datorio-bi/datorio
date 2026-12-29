import { SERIES_PALETTE } from '@/components/charts/chartFeatures'
import type { ChartLayerItem } from '@/types'
import { newLayerId } from '../model'
import { names, numericColumns, str, type Config } from './shared'

export const seriesColor = (index: number) => SERIES_PALETTE[index % SERIES_PALETTE.length]

/** Charts whose columns have fixed roles: the category column is the first, the others follow in this order */
export const ROLES: Record<string, string[]> = {
  heatmap: ['axis_x', 'axis_y', 'value'],
  sankey: ['source', 'target', 'value'],
  candlestick: ['date', 'open', 'close', 'low', 'high'],
}
/** Charts of one value by category */
export const SINGLE_VALUE = new Set(['pie', 'treemap', 'funnel', 'waterfall'])
/** Bars, lines, areas and points: one series for each value column */
export const SERIES_TYPES = new Set(['bar', 'line', 'area', 'scatter'])

export interface Fields {
  category: string
  /** Value columns in the order of the series */
  shown: string[]
  hidden: string[]
  /** Colours set by hand, by column */
  colors: Record<string, string>
}

const optionOf = (cc: Config) => cc.option && typeof cc.option === 'object' ? cc.option as Config : {}

export function fieldsOf(cc: Config, columns: string[]): Fields {
  const category = str(cc.categoryField) || columns[0] || ''
  const others = columns.filter(c => c !== category)
  const shown = Array.isArray(cc.valueFields) ? names(cc.valueFields) : others
  const palette = names(optionOf(cc).color)
  // The chart takes colours by the place of a series among those it draws
  const drawn = columns.length > 0 ? shown.filter(c => columns.includes(c)) : shown
  return {
    category, shown, hidden: others.filter(c => !shown.includes(c)),
    colors: Object.fromEntries(drawn.flatMap((c, i) => palette[i] ? [[c, palette[i]]] : [])),
  }
}

/** Settings for another set or order of the series; every series keeps its colour */
export function withSeries(cc: Config, columns: string[], shown: string[], colors: Record<string, string>, category?: string): Config {
  const others = columns.filter(c => c !== (category ?? fieldsOf(cc, columns).category))
  const all = shown.length === others.length && shown.every((c, i) => c === others[i])
  const { color: _color, ...option } = optionOf(cc)
  const drawn = columns.length > 0 ? shown.filter(c => columns.includes(c)) : shown
  const palette = drawn.some(c => colors[c]) ? drawn.map((c, i) => colors[c] || SERIES_PALETTE[i % SERIES_PALETTE.length]) : undefined
  const next = palette ? { ...option, color: palette } : option
  return { valueFields: all ? undefined : shown, option: Object.keys(next).length > 0 ? next : undefined }
}

/** Columns for the roles of a heatmap, a sankey or a candlestick, guessed by their values and names */
function roleColumns(type: string, others: string[], numeric: string[]): string[] {
  if (type !== 'candlestick') {
    const first = others.find(c => !numeric.includes(c)) ?? others[0]
    return [first, numeric.find(c => c !== first)].filter((c): c is string => !!c)
  }
  const roles = ROLES.candlestick.slice(1)
  const named = roles.map(role => numeric.find(c => c.toLowerCase().includes(role)))
  const rest = numeric.filter(c => !named.includes(c))
  return named.map(c => c ?? rest.shift()).filter((c): c is string => !!c)
}

/** Fields and colours after a change of the type: what makes no sense for the new type is chosen anew */
export function fieldsForType(cc: Config, columns: string[], rows: Config[], from: string, to: string, fields = fieldsOf(cc, columns)): Config {
  const { category, shown, colors } = fields
  const others = columns.filter(c => c !== category)
  const numeric = numericColumns(others, rows)
  if (others.length === 0) return {}
  if (ROLES[to]) return withSeries(cc, columns, roleColumns(to, others, numeric), {})
  const oneValue = (type: string) => SINGLE_VALUE.has(type) || type === 'gauge' || type === 'boxplot'
  const kept = ROLES[from] ? numeric : shown
  const values = kept.length > 0 ? kept : others
  // Slices of several columns would lie on top of each other
  const next = oneValue(to) ? [values.find(c => numeric.includes(c)) ?? values[0]] : values
  // The colours of slices are not those of series
  return withSeries(cc, columns, next, ROLES[from] || oneValue(to) !== oneValue(from) ? {} : colors)
}

export function newLayer(widgetId: number, column: string, index: number, patch: Partial<ChartLayerItem> = {}): ChartLayerItem {
  return {
    id: newLayerId(), widgetId, name: column, label: column, valueField: column, chartType: index === 0 ? 'bar' : 'line', axis: index === 0 ? 'left' : 'right',
    color: seriesColor(index), opacity: 1, isVisible: true, sortOrder: index, seriesConfig: {}, createdAt: '', ...patch,
  }
}

/** Fields for a new chart or card when its query returns text columns besides the first one */
export function suggestedFields(widgetType: string, cc: Config, columns: string[], rows: Config[]): Config {
  const numeric = numericColumns(columns, rows)
  if (numeric.length === 0) return {}
  if (widgetType === 'KPI') return cc.valueColumn || numeric.includes(columns[0]) ? {} : { valueColumn: numeric[0] }
  if (widgetType !== 'CHART' || cc.categoryField || Array.isArray(cc.valueFields) || ROLES[str(cc.type)] || cc.type === 'mixed') return {}
  const others = columns.slice(1)
  const values = others.filter(c => numeric.includes(c))
  return values.length > 0 && values.length < others.length ? { valueFields: values } : {}
}
