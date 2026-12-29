/**
 * Chart Type Builders
 *
 * Transforms raw WidgetData into ECharts option fragments for each chart type.
 * Each builder returns { series, xAxis?, yAxis?, visualMap?, radar?, ... }
 * that gets merged into the final ECharts option.
 *
 * Every element of a chart carries the row it was made of in `sourceRow`: its index is not the index
 * of the row in a treemap, a sankey, a box plot. A cell without a value is a gap, not a zero.
 */

import type { TFunction } from 'i18next'
import type { WidgetData } from '@/types'
import { formatLocale } from '@/utils/formatLocale'
import { buildValueFormatter } from '@/utils/formatValue'
import { escapeHtml } from '@/utils/sanitizeHtml'
import { toNumber } from '@/utils/toFiniteNumber'

type Row = Record<string, unknown>
type ChartConfig = Record<string, any>
type Fragment = Record<string, unknown>

export interface BuildResult extends Fragment {
  series: Fragment[]
  tooltip: Fragment
  // Names worth a legend: undefined when the chart has nothing to switch on and off
  legendNames?: string[]
}

interface Context {
  rows: Row[]
  cols: string[]
  categoryCol: string
  categories: string[]
  valueCols: string[]
  config: ChartConfig
  t: TFunction
  isDark: boolean
  // A value as text in the number format of the chart
  format: (value: unknown) => string
}

// What ECharts takes for a missing value
const GAP = '-'

const text = (value: unknown) => String(value ?? '')
const unique = (values: string[]) => [...new Set(values)]

function extent(values: number[], min: number, max: number): [number, number] {
  return values.reduce<[number, number]>(([lo, hi], v) => [Math.min(lo, v), Math.max(hi, v)], [min, max])
}

function tooltipHtml(title: unknown, lines: [unknown, string][]): string {
  return `<div style="font-weight:600">${escapeHtml(title)}</div>` + lines.map(([name, value]) =>
    `<div style="display:flex;justify-content:space-between;gap:16px"><span>${escapeHtml(name)}</span><b>${escapeHtml(value)}</b></div>`).join('')
}

function categoryAxis({ config }: Context, data: string[], extra?: Fragment): Fragment {
  const rotate = Number(config.xAxisRotation) || 0
  return { type: 'category', data, ...(rotate ? { axisLabel: { rotate } } : {}), ...extra }
}

function valueAxis({ isDark, format }: Context, extra?: Fragment): Fragment {
  return { type: 'value', ...(isDark ? DARK_SPLIT_LINE : {}), axisLabel: { formatter: format }, ...extra }
}

// The lines of the dark theme of ECharts are made for a darker background than the card has
export const DARK_SPLIT_LINE = { splitLine: { lineStyle: { color: '#334155' } } }

const GRID = { left: 12, right: 16, top: 24, bottom: 8, containLabel: true }

// ─────────────────────────────────────────────────────────────────────────────
//  Radar
// ─────────────────────────────────────────────────────────────────────────────

function buildRadar({ rows, categories, valueCols, config, format }: Context): BuildResult {
  const maxima = new Map<string, number>()
  categories.forEach((name, i) => {
    const values = valueCols.map(col => toNumber(rows[i][col]) ?? 0)
    maxima.set(name, Math.max(...values, maxima.get(name) ?? 100))
  })
  const indicator = categories.map(name => ({ name, max: Math.ceil(maxima.get(name)! * 1.2) }))

  return {
    radar: { indicator, shape: config.radarShape || 'polygon' },
    series: [{
      type: 'radar',
      // A line goes through all rows, so it belongs to no single one
      data: valueCols.map(col => ({ name: col, value: rows.map(r => toNumber(r[col]) ?? GAP), sourceRow: {} })),
      areaStyle: config.radarFill !== false ? { opacity: 0.15 } : undefined,
    }],
    tooltip: {
      trigger: 'item',
      formatter: (p: { name: string }) => tooltipHtml(p.name, rows.map((r, i) => [categories[i], format(r[p.name])])),
    },
    legendNames: valueCols,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Heatmap: columns x category, y category, value
// ─────────────────────────────────────────────────────────────────────────────

function buildHeatmap(ctx: Context): BuildResult {
  const { rows, cols, config, format } = ctx
  const [xCol, yCol, valueCol] = cols
  const xNames = unique(rows.map(r => text(r[xCol])))
  const yNames = unique(rows.map(r => text(r[yCol])))
  const xIndex = new Map(xNames.map((name, i) => [name, i]))
  const yIndex = new Map(yNames.map((name, i) => [name, i]))
  const numbers = rows.map(r => toNumber(r[valueCol]))
  const [min, max] = extent(numbers.filter(v => v !== null), 0, 1)

  return {
    xAxis: categoryAxis(ctx, xNames, { splitArea: { show: true } }),
    yAxis: { type: 'category', data: yNames, splitArea: { show: true } },
    visualMap: {
      min, max, calculable: true,
      orient: 'horizontal', left: 'center', bottom: 0, itemHeight: 120, itemWidth: 12,
      formatter: format,
      inRange: {
        color: config.heatmapColors || ['#313695', '#4575b4', '#74add1', '#abd9e9', '#fee090', '#fdae61', '#f46d43', '#d73027'],
      },
    },
    series: [{
      type: 'heatmap',
      data: rows.map((r, i) => ({ value: [xIndex.get(text(r[xCol])), yIndex.get(text(r[yCol])), numbers[i] ?? GAP], sourceRow: r })),
      label: { show: config.heatmapLabel !== false, fontSize: 10, formatter: (p: { value: unknown[] }) => format(p.value[2]) },
      emphasis: { itemStyle: { shadowBlur: 10, shadowColor: 'rgba(0,0,0,0.5)' } },
    }],
    tooltip: {
      position: 'top',
      formatter: (p: { value: [number, number, unknown] }) =>
        tooltipHtml(xNames[p.value[0]], [[yNames[p.value[1]], format(p.value[2])]]),
    },
    grid: { ...GRID, bottom: 44 },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Treemap
// ─────────────────────────────────────────────────────────────────────────────

function buildTreemap({ rows, categoryCol, valueCols, config, isDark, format }: Context): BuildResult {
  const valueCol = valueCols[0]
  return {
    series: [{
      type: 'treemap',
      // Shown in the path under the chart as the way back to all rectangles
      name: valueCol,
      data: rows.map(r => ({ name: text(r[categoryCol]), value: toNumber(r[valueCol]) ?? 0, sourceRow: r })),
      breadcrumb: { show: config.treemapBreadcrumb !== false, bottom: 0 },
      top: 8, left: 8, right: 8, bottom: config.treemapBreadcrumb !== false ? 32 : 8,
      label: { show: true, formatter: (p: { name: string; value: unknown }) => `${p.name}\n${format(p.value)}` },
      levels: [
        { itemStyle: { borderWidth: 2, borderColor: isDark ? '#1e293b' : '#fff', gapWidth: 2 } },
      ],
    }],
    tooltip: { trigger: 'item', formatter: (p: { name: string; value: unknown }) => tooltipHtml(p.name, [[valueCol, format(p.value)]]) },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Funnel
// ─────────────────────────────────────────────────────────────────────────────

function buildFunnel({ rows, categoryCol, categories, valueCols, config, isDark, format }: Context): BuildResult {
  const valueCol = valueCols[0]
  return {
    series: [{
      type: 'funnel',
      name: valueCol,
      data: rows.map(r => ({ name: text(r[categoryCol]), value: toNumber(r[valueCol]) ?? 0, sourceRow: r })),
      sort: config.funnelSort || 'descending',
      gap: config.funnelGap ?? 2,
      label: {
        show: true, position: config.funnelLabelPos || 'inside',
        // The grey text of the dark theme is lost on the light parts
        ...(isDark ? { color: '#fff', textBorderColor: 'rgba(15,23,42,0.6)', textBorderWidth: 2 } : {}),
      },
      emphasis: { label: { fontSize: 14 } },
      left: '10%', right: '10%', top: '10%', bottom: '10%',
    }],
    tooltip: { trigger: 'item', formatter: (p: { name: string; value: unknown }) => tooltipHtml(p.name, [[valueCol, format(p.value)]]) },
    legendNames: categories,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Gauge: columns of the first row
// ─────────────────────────────────────────────────────────────────────────────

/** The end of a scale that holds the value: 1, 2 or 5 with zeros */
function roundUp(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value))
  return ([1, 2, 5].find(step => step * power >= value) ?? 10) * power
}

function buildGauge({ rows, cols, config, format }: Context): BuildResult {
  const row = rows[0] || {}
  const pointers = cols.slice(0, config.gaugePointers || 1)
  const highest = Math.max(...pointers.map(col => toNumber(row[col]) ?? 0))
  const max = config.gaugeMax ?? (highest > 100 ? roundUp(highest) : 100)
  const width = Number(config.gaugeWidth) || 20
  return {
    series: [{
      type: 'gauge',
      data: pointers.map((col, i) => {
        const value = toNumber(row[col])
        // The name and the value of each pointer have their own place under the scale
        const x = `${Math.round((i - (pointers.length - 1) / 2) * 120 / pointers.length)}%`
        return {
          name: col, value: value ?? 0, sourceRow: row,
          title: { offsetCenter: [x, '92%'] }, detail: { offsetCenter: [x, '68%'], ...(value === null ? { formatter: GAP } : {}) },
        }
      }),
      min: config.gaugeMin ?? 0,
      max,
      // Long numbers of ten marks lie on top of each other
      splitNumber: config.gaugeSplits ?? (max >= 10_000 ? 4 : 10),
      progress: { show: config.gaugeProgress !== false },
      detail: {
        formatter: config.gaugeFormat || format,
        fontSize: config.gaugeFontSize || 24,
      },
      // ECharts counts this distance from the outer edge, the coloured band included
      axisLabel: {
        distance: width + 8, fontSize: 10,
        ...(max >= 1_000_000 ? { formatter: (v: number) => new Intl.NumberFormat(formatLocale, { notation: 'compact' }).format(v) } : {}),
      },
      axisLine: {
        lineStyle: {
          width,
          color: config.gaugeColors || [
            [0.3, '#67e0e3'], [0.7, '#37a2da'], [1, '#fd666d']
          ],
        },
      },
    }],
    tooltip: { formatter: (p: { name: string }) => tooltipHtml(p.name, [['', format(row[p.name])]]) },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Sankey: columns source, target, value
// ─────────────────────────────────────────────────────────────────────────────

function buildSankey({ rows, cols, config, format }: Context): BuildResult {
  const [sourceCol, targetCol, valueCol] = cols
  // A node stands for a value of the source column, of the target column or of both
  const nodes = new Map<string, Row>()
  const addNode = (row: Row, col: string) => {
    const name = text(row[col])
    nodes.set(name, { ...nodes.get(name), [col]: row[col] })
  }
  if (targetCol) rows.forEach(r => { addNode(r, sourceCol); addNode(r, targetCol) })

  return {
    series: [{
      type: 'sankey',
      data: [...nodes].map(([name, sourceRow]) => ({ name, sourceRow })),
      // A link of a node to itself is an error for ECharts
      links: rows.filter(r => targetCol && text(r[sourceCol]) !== text(r[targetCol])).map(r => ({ source: text(r[sourceCol]), target: text(r[targetCol]), value: toNumber(r[valueCol]) ?? 0, sourceRow: r })),
      emphasis: { focus: 'adjacency' },
      lineStyle: { color: 'gradient', curveness: 0.5 },
      orient: config.sankeyOrient || 'horizontal',
      nodeWidth: config.sankeyNodeWidth || 20,
      nodeGap: config.sankeyNodeGap || 12,
      top: 12, bottom: 12,
    }],
    tooltip: { trigger: 'item', valueFormatter: format },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Boxplot
// ─────────────────────────────────────────────────────────────────────────────

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q
  const base = Math.floor(pos)
  const rest = pos - base
  return sorted[base + 1] !== undefined ? sorted[base] + rest * (sorted[base + 1] - sorted[base]) : sorted[base]
}

function buildBoxplot(ctx: Context): BuildResult {
  const { rows, categoryCol, categories, valueCols, t, isDark, format } = ctx
  const groups = new Map<string, number[]>(categories.map(name => [name, []]))
  rows.forEach((r, i) => valueCols.forEach(col => {
    const value = toNumber(r[col])
    if (value !== null) groups.get(categories[i])!.push(value)
  }))

  const names = [...groups.keys()]
  const boxes = names.map(name => {
    const values = groups.get(name)!.sort((a, b) => a - b)
    return values.length > 0
      ? [values[0], quantile(values, 0.25), quantile(values, 0.5), quantile(values, 0.75), values[values.length - 1]]
      : [GAP, GAP, GAP, GAP, GAP]
  })
  const labels = [t('charts.min'), t('charts.lower_quartile'), t('charts.median'), t('charts.upper_quartile'), t('charts.max')]

  return {
    xAxis: categoryAxis(ctx, names),
    yAxis: valueAxis(ctx),
    series: [{
      type: 'boxplot',
      data: boxes.map((value, i) => ({ value, sourceRow: { [categoryCol]: names[i] } })),
      ...(isDark ? { itemStyle: { color: 'transparent' } } : {}),
    }],
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number }) =>
        tooltipHtml(names[p.dataIndex], boxes[p.dataIndex].map((v, i) => [labels[i], format(v)] as [string, string]).reverse()),
    },
    grid: GRID,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Waterfall: an invisible base with the change on top of it
// ─────────────────────────────────────────────────────────────────────────────

function buildWaterfall(ctx: Context): BuildResult {
  const { rows, categories, valueCols, config, t, format } = ctx
  const valueCol = valueCols[0]
  const changes = rows.map(r => toNumber(r[valueCol]))
  const names = [...categories, String(config.waterfallTotalLabel || t('common.total'))]

  const base: (number | string)[] = []
  const totals: number[] = []
  let total = 0
  for (const change of changes) {
    base.push(change === null ? GAP : Math.min(total, total + change))
    total += change ?? 0
    totals.push(total)
  }
  const values = [...changes, total]
  base.push(0)

  const bars = (shown: (v: number) => boolean) => values.map((v, i) =>
    ({ value: v !== null && shown(v) ? Math.abs(v) : GAP, sourceRow: rows[i] ?? {} }))
  const label = (position: string) => ({ show: true, position, fontSize: 10, formatter: (p: { dataIndex: number }) => format(values[p.dataIndex]) })
  const hidden = { borderColor: 'transparent', color: 'transparent' }

  return {
    xAxis: categoryAxis(ctx, names),
    yAxis: valueAxis(ctx),
    series: [
      { name: 'Base', type: 'bar', stack: 'waterfall', data: base, silent: true, itemStyle: hidden, emphasis: { itemStyle: hidden } },
      {
        name: t('charts.increase'), type: 'bar', stack: 'waterfall', data: bars(v => v >= 0),
        itemStyle: { color: config.waterfallPosColor || '#22c55e' }, label: label('top'),
      },
      {
        name: t('charts.decrease'), type: 'bar', stack: 'waterfall', data: bars(v => v < 0),
        itemStyle: { color: config.waterfallNegColor || '#ef4444' }, label: label('bottom'),
      },
    ],
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: { dataIndex: number }[]) => {
        const i = params[0]?.dataIndex ?? 0
        return tooltipHtml(names[i], i < changes.length
          ? [[valueCol, format(changes[i])], [names[changes.length], format(totals[i])]]
          : [[valueCol, format(total)]])
      },
    },
    grid: GRID,
    legendNames: [t('charts.increase'), t('charts.decrease')],
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Candlestick: columns date, open, close, low, high
// ─────────────────────────────────────────────────────────────────────────────

function buildCandlestick(ctx: Context): BuildResult {
  const { rows, cols, categories, config, format } = ctx
  const priceCols: string[] = [config.openCol || cols[1], config.closeCol || cols[2], config.lowCol || cols[3], config.highCol || cols[4]]
  const up = config.candleUpColor || '#22c55e'
  const down = config.candleDownColor || '#ef4444'

  return {
    xAxis: categoryAxis(ctx, categories, { boundaryGap: true }),
    yAxis: valueAxis(ctx, { scale: true }),
    series: [{
      type: 'candlestick',
      data: rows.map(r => {
        const prices = priceCols.map(col => toNumber(r[col]))
        return { value: prices.includes(null) ? [GAP, GAP, GAP, GAP] : prices, sourceRow: r }
      }),
      itemStyle: { color: up, color0: down, borderColor: up, borderColor0: down },
    }],
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'cross' },
      formatter: (params: { dataIndex: number }[]) => {
        const i = params[0]?.dataIndex ?? 0
        return tooltipHtml(categories[i], priceCols.map(col => [col, format(rows[i]?.[col])]))
      },
    },
    grid: { ...GRID, bottom: 40 },
    dataZoom: [
      { type: 'inside', start: 0, end: 100 },
      { type: 'slider', start: 0, end: 100, bottom: 4, height: 24 },
    ],
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Registry
// ─────────────────────────────────────────────────────────────────────────────

// Chart types whose option needs a fully custom builder (axes/series shape
// differs significantly from the bar/line/area family). bar/line/area now
// take their stacked/horizontal variants from chartConfig.stacked /
// chartConfig.orientation rather than spawning extra type values, so they
// stay out of this list and flow through the generic main path.
const BUILDERS: Record<string, (ctx: Context) => BuildResult> = {
  radar: buildRadar,
  heatmap: buildHeatmap,
  treemap: buildTreemap,
  funnel: buildFunnel,
  gauge: buildGauge,
  sankey: buildSankey,
  boxplot: buildBoxplot,
  waterfall: buildWaterfall,
  candlestick: buildCandlestick,
}

export function isCustomChartType(type: string): boolean {
  return Object.keys(BUILDERS).includes(type)
}

/** The columns in the order of their roles: the category and the values chosen for the chart, as in a bar or a line */
function chosenColumns(type: string, columns: string[], config: ChartConfig): string[] {
  const values = Array.isArray(config.valueFields)
    ? (config.valueFields as unknown[]).filter((f): f is string => typeof f === 'string' && columns.includes(f))
    : undefined
  if (type === 'gauge') return values ?? columns
  const category = columns.includes(config.categoryField) ? config.categoryField as string : columns[0]
  if (category === undefined) return []
  return [category, ...(values ?? columns.filter(c => c !== category))]
}

export function buildCustomChart(
  type: string, data: WidgetData, config: ChartConfig, { t, isDark }: Pick<Context, 't' | 'isDark'>,
): BuildResult | null {
  if (!isCustomChartType(type)) return null
  const cols = chosenColumns(type, data.columns || [], config)
  const rows = data.rows || []
  const categoryCol = cols[0]
  const formatter = buildValueFormatter(
    config.yAxisFormat || 'plain', config.yAxisCurrency || 'USD', config.yAxisDecimals != null ? Number(config.yAxisDecimals) : undefined)
  return BUILDERS[type]({
    rows, cols, categoryCol, config, t, isDark,
    categories: rows.map(r => text(r[categoryCol])),
    valueCols: cols.slice(1),
    format: value => {
      const num = toNumber(value)
      if (num === null) return GAP
      return formatter ? formatter(num) : num.toLocaleString(formatLocale, { maximumFractionDigits: Math.abs(num) < 1 ? 6 : 3 })
    },
  })
}

/** All available chart types for UI selectors */
export const CHART_TYPE_OPTIONS = [
  { value: 'bar', i18nKey: 'charts.type.bar', icon: '📊' },
  { value: 'line', i18nKey: 'charts.type.line', icon: '📈' },
  { value: 'area', i18nKey: 'charts.type.area', icon: '🏔️' },
  { value: 'mixed', i18nKey: 'charts.type.mixed', icon: '🔀' },
  { value: 'pie', i18nKey: 'charts.type.pie', icon: '🥧' },
  { value: 'scatter', i18nKey: 'charts.type.scatter', icon: '🔵' },
  { value: 'radar', i18nKey: 'charts.type.radar', icon: '🕸️' },
  { value: 'heatmap', i18nKey: 'charts.type.heatmap', icon: '🟥' },
  { value: 'treemap', i18nKey: 'charts.type.treemap', icon: '🟩' },
  { value: 'funnel', i18nKey: 'charts.type.funnel', icon: '🔻' },
  { value: 'gauge', i18nKey: 'charts.type.gauge', icon: '🎯' },
  { value: 'sankey', i18nKey: 'charts.type.sankey', icon: '🌊' },
  { value: 'boxplot', i18nKey: 'charts.type.boxplot', icon: '📦' },
  { value: 'waterfall', i18nKey: 'charts.type.waterfall', icon: '💧' },
  { value: 'candlestick', i18nKey: 'charts.type.candlestick', icon: '🕯️' },
]
