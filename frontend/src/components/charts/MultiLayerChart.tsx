import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactECharts from 'echarts-for-react'
import { ChartNoAxesColumn } from 'lucide-react'
import type { WidgetData, ChartLayerItem } from '@/types'
import { useThemeStore } from '@/store/themeStore'
import LayerTogglePanel from '@/components/interactive/LayerTogglePanel'
import { mergeAnnotationsIntoOption } from '@/components/charts/buildAnnotationOptions'
import { buildRichTooltip } from '@/components/charts/buildRichTooltip'
import type { AnnotationItem, TooltipConfigItem } from '@/api/visualization'
import { DARK_SPLIT_LINE, isCustomChartType, buildCustomChart } from '@/components/charts/chartTypeBuilders'
import { useTranslation } from 'react-i18next'
import { createCollisionFreeLayout, createInlineLabelLayout } from '@/components/charts/labelLayout'
import type { LabelPlacement } from '@/components/charts/labelLayout'
import InfoTooltip from '@/components/common/InfoTooltip'
import { buildValueFormatter } from '@/utils/formatValue'
import {
  buildThresholdMarkLine,
  buildMarkPointPatch,
  buildMarkMinMaxData,
  applyBarConditionalColor,
  buildDeltaGraphic,
  buildCenterLabelGraphic,
  buildPieRadius,
  buildPieData,
  buildPieLabelFormatter,
  rowOption,
  highlightItems,
  buildAutoYAxisMin,
  buildZeroYAxisMin,
  SERIES_PALETTE,
  type PieLabelContent,
} from '@/components/charts/chartFeatures'
import { formatLocale } from '@/utils/formatLocale'
import { escapeHtml, safeOption } from '@/utils/sanitizeHtml'
import { toNumber } from '@/utils/toFiniteNumber'

function buildLegendOption(seriesCount: number, legendPosition: string, selectorLabels?: { all: string; inv: string }, isDark = false) {
  // Show the legend for any non-empty chart unless the user explicitly chose
  // "hidden" in the dropdown. Previously single-series charts had their
  // legend silently suppressed which surprised users in designer preview;
  // if they want it gone they can pick "Скрыта" in the position dropdown.
  if (seriesCount <= 0 || legendPosition === 'hidden') return undefined
  const selector = selectorLabels ? [
    { type: 'all' as const, title: selectorLabels.all },
    { type: 'inverse' as const, title: selectorLabels.inv },
  ] : true
  const compact = {
    type: 'scroll' as const,
    selector,
    selectorLabel: { fontSize: 10, borderRadius: 2, padding: [2, 6], ...(isDark ? { color: '#94a3b8', borderColor: '#64748b' } : {}) },
    itemWidth: 12,
    itemHeight: 7,
    itemGap: 6,
    pageIconSize: 10,
    pageTextStyle: { fontSize: 10 },
    // No text width: ECharts 6 gives every item the whole width (ECharts 5 only the text), the formatter wraps
    textStyle: {
      fontSize: 10,
      lineHeight: 12,
    },
    formatter: (name: string) => wrapLegendText(name, 22, 3),
  }
  if (legendPosition === 'top') return { ...compact, top: 0, left: 'center' as const }
  if (legendPosition === 'left') return { ...compact, left: 0, top: 'middle' as const, orient: 'vertical' as const, height: '78%' }
  if (legendPosition === 'right') return { ...compact, right: 0, top: 'middle' as const, orient: 'vertical' as const, height: '78%' }
  return { ...compact, bottom: 0, left: 'center' as const }
}

const DEFAULT_LABEL_FONT_SIZE = 10

function wrapLegendText(value: string, lineLen: number, maxLines: number): string {
  const text = String(value ?? '').trim()
  if (!text) return ''
  // A word longer than a line is cut into line-long parts
  const words = text.split(/\s+/).flatMap(word => word.match(new RegExp(`.{1,${lineLen}}`, 'gu')) ?? [word])
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (!current) {
      current = word
      continue
    }
    if ((current + ' ' + word).length <= lineLen) {
      current += ' ' + word
    } else {
      lines.push(current)
      current = word
      if (lines.length >= maxLines - 1) break
    }
  }
  if (lines.length < maxLines && current) lines.push(current)
  const hasMore = words.join(' ').length > lines.join(' ').length
  if (hasMore && lines.length > 0) lines[lines.length - 1] = `${lines[lines.length - 1]}…`
  return lines.join('\n')
}


function estimateLegendHeight(seriesNames: string[], legendPosition: string, hasSelector: boolean = false): number {
  if (legendPosition !== 'bottom' && legendPosition !== 'auto' && legendPosition !== 'top') return 0
  const maxLines = seriesNames.reduce((m, name) => {
    const lines = wrapLegendText(name, 22, 3).split('\n').length
    return Math.max(m, lines)
  }, 1)
  const lineHeight = 12
  const legendLineBlock = Math.max(10, maxLines * lineHeight)
  // Selector buttons (Все/Инв) add ~6px of vertical padding on the same row.
  const selectorPad = hasSelector ? 6 : 0
  return legendLineBlock + 14 + selectorPad
}

function estimateDataLabelTopPadding(
  showDataLabels: boolean,
  hasAxis: boolean,
  totalRows: number,
  seriesCount: number,
  mode: string,
  count: number,
  extraFontSize: number,
): number {
  if (!showDataLabels || !hasAxis || totalRows <= 0 || seriesCount <= 0) return 0
  const visiblePerSeries =
    mode === 'all' ? totalRows
      : mode === 'min_max' ? Math.min(2, totalRows)
        : Math.min(Math.max(1, count || 1), totalRows)
  const totalVisible = Math.max(1, visiblePerSeries * seriesCount)
  const rows = Math.ceil(totalVisible / 4)
  const top = 18 + rows * (18 + extraFontSize)
  return Math.max(20, Math.min(220, top))
}

function ensureXAxisLabelsVisible(option: any) {
  const ensureAxis = (axis: any) => {
    if (!axis || axis.type !== 'category') return axis
    const existing = axis.axisLabel || {}
    return {
      ...axis,
      axisLabel: {
        ...existing,
        show: true,
        hideOverlap: false,
      },
    }
  }
  if (Array.isArray(option?.xAxis)) {
    return { ...option, xAxis: option.xAxis.map(ensureAxis) }
  }
  if (option?.xAxis) {
    return { ...option, xAxis: ensureAxis(option.xAxis) }
  }
  return option
}

// ECharts itself always writes 210,000; the other numbers of the report follow the number format of the reader
const plainAxisLabel = (v: number) => v.toLocaleString(formatLocale, { maximumFractionDigits: 10 })

function formatLabelValue(v: unknown, decimals: number, thousandsSep: boolean): string {
  const num = Number(v)
  if (!Number.isFinite(num)) return String(v ?? '')
  if (thousandsSep) {
    return num.toLocaleString(formatLocale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
  }
  return num.toFixed(decimals)
}

function formatTooltipValue(
  raw: unknown,
  valueFmt: ((value: number) => string) | undefined,
  decimals: number,
  thousandsSep: boolean
): string {
  const num = Number(raw)
  if (!Number.isFinite(num)) return String(raw ?? '')
  if (valueFmt) return valueFmt(num)
  return formatLabelValue(num, decimals, thousandsSep)
}

function buildLabelFormatter(
  mode: string, count: number, total: number,
  values: number[], decimals: number, thousandsSep: boolean,
  valueFmt?: (v: number) => string
): (p: { dataIndex: number; value: number }) => string {
  const isVisible = buildLabelVisibility(mode, count, total, values)
  return (p: { dataIndex: number; value: number }) => {
    const { dataIndex, value } = p
    if (!isVisible(dataIndex)) return ''
    const num = Number(value)
    if (valueFmt && Number.isFinite(num)) return valueFmt(num)
    return formatLabelValue(value, decimals, thousandsSep)
  }
}

function buildLabelVisibility(
  mode: string, count: number, total: number, values: number[],
): (dataIndex: number) => boolean {
  let minIdx = -1, maxIdx = -1
  if (mode === 'min_max' && values.length > 0) {
    let minVal = Infinity, maxVal = -Infinity
    values.forEach((v, i) => {
      if (v < minVal) { minVal = v; minIdx = i }
      if (v > maxVal) { maxVal = v; maxIdx = i }
    })
  }
  return (dataIndex: number) => {
    if (mode === 'first' && dataIndex >= count) return false
    if (mode === 'last' && dataIndex < total - count) return false
    if (mode === 'min_max' && dataIndex !== minIdx && dataIndex !== maxIdx) return false
    return true
  }
}

// The line through the known values, drawn over all positions
function calcLinearRegression(values: (number | null)[]): number[] {
  const known = values.flatMap((y, x) => y === null ? [] : [[x, y]])
  const n = known.length
  if (n <= 1) return known.map(([, y]) => y)
  let sumX = 0
  let sumY = 0
  let sumXY = 0
  let sumXX = 0
  for (const [x, y] of known) {
    sumX += x
    sumY += y
    sumXY += x * y
    sumXX += x * x
  }
  const denom = (n * sumXX) - (sumX * sumX)
  const slope = denom === 0 ? 0 : ((n * sumXY) - (sumX * sumY)) / denom
  const intercept = (sumY - slope * sumX) / n
  return values.map((_, i) => slope * i + intercept)
}

interface Props {
  data: WidgetData
  chartConfig?: string
  title?: string
  layers?: ChartLayerItem[]
  layerData?: Record<number, WidgetData>  // layerId → data
  onChartClick?: (data: Record<string, unknown>) => void
  // The pointer is over an element of the chart; null when it left
  onHover?: (data: Record<string, unknown> | null) => void
  // The elements whose row has another value in this column fade
  highlightField?: string
  highlightValue?: unknown
  annotations?: AnnotationItem[]
  tooltipConfig?: TooltipConfigItem
  isDesigner?: boolean
}


/** What ECharts passes to a mouse handler */
interface ChartEvent {
  componentType?: string
  name?: string
  value?: unknown
  seriesName?: string
  dataIndex: number
  data?: unknown
}

function parseConfig(raw?: string): Record<string, unknown> {
  if (!raw) return {}
  try {
    const cfg = JSON.parse(raw) as Record<string, unknown>
    // Legacy chart-type aliases. The bar/area variants used to be standalone
    // chart types; they are now options on the base type. Translate at parse
    // time so reports stored before the refactor keep rendering at runtime
    // (the designer store does the same on load).
    if (cfg.type === 'horizontal_bar') {
      cfg.type = 'bar'
      if (cfg.orientation === undefined) cfg.orientation = 'horizontal'
    } else if (cfg.type === 'stacked_bar') {
      cfg.type = 'bar'
      if (cfg.stacked === undefined) cfg.stacked = true
    } else if (cfg.type === 'stacked_area') {
      cfg.type = 'area'
      if (cfg.stacked === undefined) cfg.stacked = true
    }
    return cfg
  } catch {
    return {}
  }
}

interface DragState {
  key: string
  startMouseX: number
  startMouseY: number
  startLabelX: number
  startLabelY: number
}

export default function MultiLayerChart({
  data, chartConfig, title, layers = [], layerData = {},
  onChartClick, onHover, highlightField, highlightValue,
  annotations, tooltipConfig, isDesigner = false
}: Props) {
  const isDark = useThemeStore(s => s.isDark)
  const { t } = useTranslation()
  const config = useMemo(() => parseConfig(chartConfig), [chartConfig])
  const chartRef = useRef<ReactECharts>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const getChartWidth = useCallback(() => chartRef.current?.getEchartsInstance()?.getWidth() ?? 0, [])

  const manualLabelPositions = useRef(new Map<string, { x: number; y: number }>())
  const labelPlacements = useRef(new Map<string, LabelPlacement>())
  const dragState = useRef<DragState | null>(null)
  const [labelVersion, forceUpdate] = useState(0)
  const [dragging, setDragging] = useState<{ containerX: number; containerY: number } | null>(null)

  // Local visibility state (overrides layer.isVisible for toggling without API call)
  const [visibilityMap, setVisibilityMap] = useState<Record<number, boolean>>({})

  const handleToggle = useCallback((layerId: number, visible: boolean) => {
    setVisibilityMap(prev => ({ ...prev, [layerId]: visible }))
  }, [])

  const layersWithVisibility = useMemo(() =>
    layers.map(l => ({ ...l, isVisible: visibilityMap[l.id] ?? l.isVisible })),
    [layers, visibilityMap]
  )

  // The collision-free label layout needs a second render pass with measured
  // label rects to lift labels above the bars (callouts). The viewer gets that
  // pass for free from async meta loading; the designer renders once and would
  // leave labels stuck on the bars. Force one extra render after data/layers
  // settle so both render identically. Deps exclude labelVersion to avoid a loop.
  useEffect(() => {
    const id = requestAnimationFrame(() => forceUpdate(n => n + 1))
    return () => cancelAnimationFrame(id)
  }, [data, layersWithVisibility])

  const option = useMemo(() => {
    // Another version means that the labels are to be laid out again
    void labelVersion
    const rawType = (config.type as string) || 'bar'
    const chartType = rawType === 'mixed' ? 'bar' : rawType
    const legendPosition = (config.legendPosition as string) || 'auto'
    // Custom chart types (radar, heatmap, treemap, funnel, gauge, sankey, etc.)
    if (isCustomChartType(chartType)) {
      const custom = buildCustomChart(chartType, data, config, { t, isDark })
      if (custom) {
        const { legendNames = [], ...fragment } = custom
        const onAxis = !!custom.xAxis && chartType !== 'heatmap'
        const legendBase = legendNames.length > 0
          ? buildLegendOption(legendNames.length, legendPosition, { all: t('charts.legend_all'), inv: t('charts.legend_inv') }, isDark)
          : undefined
        const legend = legendBase ? { ...legendBase, data: legendNames } : undefined

        const result: Record<string, unknown> = {
          color: SERIES_PALETTE,
          // The card gives the background, the dark theme of ECharts has a darker one
          backgroundColor: 'transparent',
          ...fragment,
          tooltip: tooltipConfig
            ? buildRichTooltip(tooltipConfig, onAxis ? 'axis' : 'item', data.rows).tooltip
            : { confine: true, ...custom.tooltip },
          legend,
          series: highlightItems(custom.series, highlightField, highlightValue),
          ...safeOption(config.option),
        }

        // The axis labels stack on top of a bottom legend
        if (legend && result.grid && (legendPosition === 'bottom' || legendPosition === 'auto')) {
          result.grid = { ...result.grid, bottom: estimateLegendHeight(legendNames, legendPosition, true) + 8 }
        }

        return mergeAnnotationsIntoOption(result, annotations || [])
      }
    }

    const cols = data.columns || []
    const rows = data.rows || []

    // Use configured fields or fall back to defaults
    const categoryCol = (config.categoryField as string) || cols[0]
    const categories = rows.map(r => String(r[categoryCol] ?? ''))

    // Determine if we need dual axis
    const hasRightAxis = layersWithVisibility.some(l => l.axis === 'right' && l.isVisible)

    // Build base series from widget data (if no layers, use old logic)
    const series: any[] = []
    // Series indexes whose labels are callout-style (position 'top') and must be
    // lifted by the collision-free labelLayout. Layers set to 'inside' are kept
    // out so the top-level labelLayout does not lift their on-point labels.
    const calloutSeriesIdx = new Set<number>()
    // Series indexes whose labels use the inline layout (lifted just above the
    // bar/point, no long callout line) - position 'inline', mirroring the
    // non-layer path. Kept separate from calloutSeriesIdx so the top-level
    // labelLayout can dispatch the right layout per series.
    const inlineSeriesIdx = new Set<number>()

    // Display options from chartConfig
    const yAxisMin = (config.yAxisMin as string) || 'zero'
    const yAxisFormat = (config.yAxisFormat as string) || 'plain'
    const yAxisCurrency = (config.yAxisCurrency as string) || 'USD'
    const yAxisDecimals = config.yAxisDecimals != null ? Number(config.yAxisDecimals) : undefined
    const xAxisRotation = Number(config.xAxisRotation) || 0
    const showDataLabels = !!config.showDataLabels
    const dataLabelMode = (config.dataLabelMode as string) || 'all'
    const dataLabelCount = Number(config.dataLabelCount) || 3
    const dataLabelPosition = (config.dataLabelPosition as string) || 'top'
    const isInlineLabels = dataLabelPosition === 'inline'
    const dataLabelTopSpacingMode = (config.dataLabelTopSpacingMode as string) || 'dynamic'
    const dataLabelSpread = !!config.dataLabelSpread
    const dataLabelRotation = Number(config.dataLabelRotation) || 0
    const dataLabelBoxed = !!config.dataLabelBoxed
    const dataLabelDecimals = config.dataLabelDecimals != null ? Number(config.dataLabelDecimals) : 1
    const dataLabelThousandsSep = config.dataLabelThousandsSep !== false
    const dataLabelFontSize = Math.max(8, Math.min(48, toNumber(config.dataLabelFontSize) ?? DEFAULT_LABEL_FONT_SIZE))
    const nullHandling = (config.nullHandling as string) || 'zero'
    const regressionFields = Array.isArray(config.regressionFields) ? (config.regressionFields as string[]) : []
    const valueFormatter = buildValueFormatter(yAxisFormat, yAxisCurrency, yAxisDecimals)
    const regressionLabel = t('charts.regression_short')
    const palette = Array.isArray((config.option as Record<string, unknown> | undefined)?.color)
      ? ((config.option as Record<string, unknown>).color as string[])
      : SERIES_PALETTE

    const minMaxLabels = { min: t('charts.min'), max: t('charts.max') }

    const labelBg = isDark ? 'rgba(30,30,46,0.85)' : 'rgba(255,255,255,0.85)'

    // Delta/center-label graphics computed inside the non-layered branch (the
    // only one with stable seriesCols/categoryCol semantics) and applied
    // unconditionally further down via option.graphic.
    const featureGraphics: { delta?: Record<string, unknown>; center?: Record<string, unknown> } = {}

    // Composable bar/line/area variants. Replaces standalone stacked_bar/stacked_area/horizontal_bar
    // chart types. Stacked applies stack:'total' on each series; horizontal
    // swaps the axis types for bar charts only.
    const stacked = !!config.stacked && (chartType === 'bar' || chartType === 'line' || chartType === 'area')
    const horizontal = config.orientation === 'horizontal' && chartType === 'bar'
    const isAreaType = chartType === 'area'

    if (layersWithVisibility.length === 0) {
      // Use configured valueFields or fall back to all non-category columns
      const configuredValues = config.valueFields as string[] | undefined
      const seriesCols = Array.isArray(configuredValues)
        ? configuredValues.filter(f => cols.includes(f))
        : cols.filter(c => c !== categoryCol)
      seriesCols.forEach((col, seriesIndex) => {
        const seriesColor = palette[seriesIndex % palette.length]
        const colValues = rows.map(r => {
          const v = r[col]
          if (v == null || v === '') return nullHandling === 'gap' ? null : 0
          return Number(v) || 0
        })
        const isLabelVisible = buildLabelVisibility(dataLabelMode, dataLabelCount, rows.length, colValues.map(v => v ?? 0))
        if (chartType === 'pie') {
          // ECharts shows pie labels by default - we have to explicitly hide
          // them when showDataLabels is false, otherwise the toggle is a
          // no-op visually (labels keep showing, only fontSize changes).
          series.push({
            name: col,
            type: 'pie',
            radius: buildPieRadius(!!config.donut),
            // Slices take the chart palette, as bars and lines do, unless colors names a colour per category
            data: buildPieData(rows, categoryCol, col, config.colors as Record<string, string> | undefined)
              .map((d, i) => d.itemStyle ? d : { ...d, itemStyle: { color: palette[i % palette.length] } }),
            label: showDataLabels
              ? {
                  show: true,
                  position: 'outside',
                  fontSize: dataLabelFontSize,
                  formatter: buildPieLabelFormatter({
                    content: config.pieLabelContent as PieLabelContent | undefined,
                    decimals: dataLabelDecimals,
                    thousandsSep: dataLabelThousandsSep,
                    valueFormatter,
                    showPercentages: !!config.showPercentages,
                  }),
                }
              : { show: false },
            labelLine: { show: showDataLabels },
          })
        } else {
          // Per-bar/point coloring via chartConfig.colorBy + colors.
          // Usage in chartConfig:
          //   "colorBy": "Приоритет",
          //   "colors": { "Высокий": "#22c55e", "Средний": "#eab308" }
          // If a row's value in colorBy matches a key in colors, that bar
          // uses the matched colour; otherwise falls back to seriesColor.
          const colorBy = typeof config.colorBy === 'string' ? config.colorBy : undefined
          const colorMap = (config.colors as Record<string, string> | undefined) || undefined

          series.push({
            name: col,
            // ECharts uses 'line' for area; areaStyle is what makes it shaded.
            type: isAreaType ? 'line' : chartType,
            connectNulls: false,
            ...(stacked ? { stack: 'total' } : {}),
            ...(isAreaType ? { areaStyle: { opacity: 0.4 } } : {}),
            data: rows.map((r, dataIndex) => {
              const v = r[col]
              const rawValue = (v == null || v === '') ? (nullHandling === 'gap' ? '-' : 0) : (Number(v) || 0)
              const perItemColor = colorBy && colorMap ? colorMap[String(r[colorBy] ?? '')] : undefined
              const labelHidden = showDataLabels && !isLabelVisible(dataIndex)
              return {
                ...rowOption(r),
                value: rawValue,
                ...(perItemColor ? { itemStyle: { color: perItemColor } } : {}),
                ...(labelHidden ? { label: { show: false }, labelLine: { show: false } } : {}),
              }
            }),
            smooth: (chartType === 'line' || isAreaType) && config.smooth !== false,
            itemStyle: { color: seriesColor },
            lineStyle: { color: seriesColor },
            z: 12,
            ...(showDataLabels ? {
              label: {
                show: true, position: 'top', distance: isInlineLabels ? 6 : 8,
                rotate: dataLabelRotation || undefined,
                fontSize: dataLabelFontSize,
                formatter: buildLabelFormatter(dataLabelMode, dataLabelCount, rows.length, colValues.map(v => v ?? 0), dataLabelDecimals, dataLabelThousandsSep, valueFormatter),
                ...(dataLabelBoxed ? {
                  borderColor: seriesColor,
                  borderWidth: 1,
                  borderRadius: 3,
                  padding: [2, 6],
                  backgroundColor: labelBg,
                } : {}),
              },
              ...(!isInlineLabels ? {
                labelLine: { show: true, lineStyle: { color: seriesColor, width: 1.5, opacity: 0.95 } },
              } : {}),
            } : {}),
          })
        }
      })
      if (chartType !== 'pie' && regressionFields.length > 0) {
        seriesCols.forEach(col => {
          if (!regressionFields.includes(col)) return
          const seriesColor = palette[seriesCols.indexOf(col) % palette.length]
          series.push({
            name: `${regressionLabel} (${col})`,
            type: 'line',
            data: calcLinearRegression(rows.map(r => toNumber(r[col]) ?? (nullHandling === 'gap' ? null : 0))),
            symbol: 'none',
            smooth: false,
            lineStyle: { type: 'dashed', width: 2, opacity: 0.95, color: seriesColor },
            emphasis: { disabled: true },
            silent: true,
            z: 20,
          })
        })
      }

      // Chart-feature decorations: thresholdLines, markMinMax + highlightLastPoint
      // (combined into series[0].markPoint), barConditionalColor (per-bar coloring),
      // deltaAnnotation (corner overlay), centerLabel (donut center).
      // The helpers live in chartFeatures.ts.
      if (series.length > 0) {
        const ml = buildThresholdMarkLine(config, chartType)
        if (ml) series[0] = { ...series[0], ...ml }
        const mainCol = seriesCols[0]
        const lastCategory = rows.length > 0 ? String(rows[rows.length - 1][categoryCol] ?? '') : undefined
        const mp = buildMarkPointPatch(config, chartType, rows, mainCol, lastCategory, minMaxLabels)
        if (mp) series[0] = { ...series[0], ...mp }
        applyBarConditionalColor(series, config, chartType, rows, seriesCols, nullHandling)
      }
      featureGraphics.delta = buildDeltaGraphic(config, chartType, rows, seriesCols)
      featureGraphics.center = buildCenterLabelGraphic(config, chartType, rows, cols, isDark)
    } else {
      // Layer-based series
      layersWithVisibility.forEach((layer) => {
        if (!layer.isVisible) return

        // A series with its own query is joined to the rows of the chart by the category
        const own = layerData[layer.id]
        let lRows: Record<string, unknown>[] = rows
        if (own) {
          const key = layer.categoryField || own.columns[0]
          const byCategory = new Map(own.rows.map(r => [String(r[key] ?? ''), r]))
          lRows = categories.map(c => byCategory.get(c) ?? {})
        }
        const valField = layer.valueField || (own ?? data).columns?.[1]

        // Parse seriesConfig overrides
        const seriesOverrides: Record<string, any> = (layer.seriesConfig && typeof layer.seriesConfig === 'object')
          ? { ...(layer.seriesConfig as Record<string, any>) }
          : {}

        // Per-layer data-label options live in seriesConfig (set by the designer
        // accordion). Build an explicit ECharts label config the same way the
        // non-layer path does, so designer preview and viewer render identically
        // and the mode/decimals/fontSize/boxed options actually take effect.
        const lblCfg = (seriesOverrides.label as Record<string, unknown> | undefined) || {}
        const lblShow = lblCfg.show === true
        const lblPosition = (lblCfg.position as string) || 'top'
        // 'inline' = lifted just above the bar/point (createInlineLabelLayout);
        // anything else ('top' and legacy 'inside') = collision-free callouts.
        // Mirrors the non-layer path's isInlineLabels = position === 'inline'.
        const lblIsInline = lblPosition === 'inline'
        const lblMode = (seriesOverrides.dataLabelMode as string) || 'all'
        const lblCount = Number(seriesOverrides.dataLabelCount) || 3
        const lblDecimals = seriesOverrides.dataLabelDecimals != null ? Number(seriesOverrides.dataLabelDecimals) : 0
        const lblFontSize = Number.isFinite(Number(seriesOverrides.dataLabelFontSize))
          ? Math.max(8, Math.min(48, Number(seriesOverrides.dataLabelFontSize))) : 10
        const lblBoxed = seriesOverrides.dataLabelBoxed === true
        const lblThousandsSep = seriesOverrides.dataLabelThousandsSep !== false
        const lblRotation = Number(seriesOverrides.dataLabelRotation) || 0
        const lColValues = lRows.map(r => Number(r[valField || '']) || 0)

        // seriesOverrides may carry non-ECharts custom keys (dataLabel*) — strip
        // them so they are not spread onto the ECharts series.
        delete seriesOverrides.label
        delete seriesOverrides.dataLabelMode
        delete seriesOverrides.dataLabelCount
        delete seriesOverrides.dataLabelDecimals
        delete seriesOverrides.dataLabelFontSize
        delete seriesOverrides.dataLabelBoxed
        delete seriesOverrides.dataLabelThousandsSep
        delete seriesOverrides.dataLabelRotation
        delete seriesOverrides.dataLabelTopSpacingMode
        delete seriesOverrides.dataLabelSpread
        const lblMarkMinMax = seriesOverrides.markMinMax
        delete seriesOverrides.markMinMax
        const lblThresholds = Array.isArray(seriesOverrides.thresholdLines) ? (seriesOverrides.thresholdLines as Record<string, unknown>[]) : []
        delete seriesOverrides.thresholdLines

        // Per-data-point label visibility (first/last/min_max). Hidden points
        // get label+labelLine show:false so no stray callout stubs are drawn -
        // same approach as the non-layer path (relying on a '' formatter alone
        // leaves labelLine stubs that render as white dashes on the bars).
        const lIsLabelVisible = buildLabelVisibility(lblMode, lblCount, lRows.length, lColValues)

        const s: any = {
          name: layer.label || layer.name,
          type: layer.chartType || chartType,
          data: lRows.map((r, dataIndex) => {
            const labelHidden = lblShow && !lIsLabelVisible(dataIndex)
            return {
              ...rowOption(r),
              // The columns of the chart's own row, its category first of all, name the point under the pointer
              sourceRow: { ...r, ...rows[dataIndex] },
              value: r[valField || ''] ?? (nullHandling === 'gap' ? '-' : 0),
              ...(labelHidden ? { label: { show: false }, labelLine: { show: false } } : {}),
            }
          }),
          smooth: layer.chartType === 'line',
          yAxisIndex: layer.axis === 'right' ? 1 : 0,
          ...seriesOverrides,
        }

        // Color
        if (layer.color) {
          s.itemStyle = { ...(s.itemStyle || {}), color: layer.color }
          s.lineStyle = { ...(s.lineStyle || {}), color: layer.color }
        }

        // Opacity
        if (layer.opacity < 1) {
          s.itemStyle = { ...(s.itemStyle || {}), opacity: layer.opacity }
          s.areaStyle = layer.chartType === 'area'
            ? { ...(s.areaStyle || {}), opacity: layer.opacity * 0.3 }
            : s.areaStyle
        }

        // Area chart = line with areaStyle
        if (layer.chartType === 'area') {
          s.type = 'line'
          s.areaStyle = s.areaStyle || { opacity: 0.3 }
        }

        // Explicit label config (mirrors non-layer path). Position is always
        // 'top' (ECharts puts the label at the bar tip / above the point); the
        // labelLayout below lifts it - collision-free for callouts, inline for
        // 'inline'. Never use ECharts 'inside' (that centers it in the bar).
        if (lblShow) {
          s.label = {
            show: true,
            position: 'top',
            distance: lblIsInline ? 6 : 8,
            fontSize: lblFontSize,
            rotate: lblRotation || undefined,
            formatter: buildLabelFormatter(lblMode, lblCount, lRows.length, lColValues, lblDecimals, lblThousandsSep, undefined),
            ...(lblBoxed ? {
              borderColor: layer.color || '#5470c6',
              borderWidth: 1,
              borderRadius: 3,
              padding: [2, 6],
              backgroundColor: labelBg,
            } : {}),
          }
          if (lblIsInline) {
            inlineSeriesIdx.add(series.length)
          } else {
            s.labelLine = { show: true, lineStyle: { color: layer.color || undefined, width: 1.5, opacity: 0.95 } }
            calloutSeriesIdx.add(series.length)
          }
        }

        // Min/Max markers (per layer). ECharts markPoint type:'min'/'max' finds
        // the extremum of this series automatically.
        if (lblMarkMinMax) {
          const mm = buildMarkMinMaxData({ markMinMax: lblMarkMinMax }, layer.chartType === 'area' ? 'line' : layer.chartType, minMaxLabels)
          if (mm.length > 0) {
            s.markPoint = { symbol: 'pin', symbolSize: 30, label: { fontSize: 10 }, data: mm }
          }
        }

        // Threshold lines (per layer). markLine attached to this series renders
        // on the layer's own axis (yAxisIndex), so no axis selector is needed.
        if (lblThresholds.length > 0) {
          s.markLine = {
            animation: false,
            symbol: ['none', 'none'],
            silent: true,
            data: lblThresholds.map((thr: Record<string, unknown>) => ({
              yAxis: Number(thr.value),
              lineStyle: { color: (thr.color as string) || '#94a3b8', type: (thr.style as string) || 'dashed', width: 1.5 },
              label: thr.label
                ? { show: true, formatter: String(thr.label), position: 'insideEndTop', fontSize: 10, color: (thr.color as string) || '#94a3b8' }
                : { show: false },
            })),
          }
        }

        series.push(s)
      })
      if (regressionFields.length > 0) {
        const baseSeries = series.filter(s => Array.isArray(s?.data))
        baseSeries.forEach((s: any) => {
          const seriesName = String(s.name || '')
          if (!regressionFields.includes(seriesName)) return
          const vals = (s.data as any[]).map(v => toNumber(typeof v === 'object' ? v?.value : v) ?? (nullHandling === 'gap' ? null : 0))
          series.push({
            name: `${regressionLabel} (${seriesName})`,
            type: 'line',
            data: calcLinearRegression(vals),
            symbol: 'none',
            smooth: false,
            yAxisIndex: s.yAxisIndex || 0,
            lineStyle: { type: 'dashed', width: 2, opacity: 0.95, color: s.lineStyle?.color || s.itemStyle?.color },
            emphasis: { disabled: true },
            silent: true,
            z: 20,
          })
        })
      }
    }

    // Right axis settings (per-axis overrides stored in chartConfig with "Right" suffix)
    const yAxisMinRight = (config.yAxisMinRight as string) || 'zero'
    const yAxisFormatRight = (config.yAxisFormatRight as string) || 'plain'
    const yAxisCurrencyRight = (config.yAxisCurrencyRight as string) || 'USD'
    const yAxisDecimalsRight = config.yAxisDecimalsRight != null ? Number(config.yAxisDecimalsRight) : undefined
    const valueFormatterRight = buildValueFormatter(yAxisFormatRight, yAxisCurrencyRight, yAxisDecimalsRight)

    // Build yAxis
    const yAxis: any[] = [yAxisMin === 'auto'
      ? { type: 'value', min: buildAutoYAxisMin(), ...(isDark ? DARK_SPLIT_LINE : {}) }
      : { type: 'value', min: buildZeroYAxisMin(), ...(isDark ? DARK_SPLIT_LINE : {}) }]
    if (hasRightAxis) {
      const rightAxis: any = yAxisMinRight === 'auto'
        ? { type: 'value', position: 'right', splitLine: { show: false }, min: buildAutoYAxisMin() }
        : { type: 'value', position: 'right', splitLine: { show: false }, min: buildZeroYAxisMin() }
      rightAxis.axisLabel = { formatter: valueFormatterRight ?? plainAxisLabel }
      yAxis.push(rightAxis)
    }

    const isPie = chartType === 'pie' || layersWithVisibility.some(l => l.chartType === 'pie')
    const legend = buildLegendOption(series.length, legendPosition, { all: t('charts.legend_all'), inv: t('charts.legend_inv') }, isDark)
    const showLegend = !!legend
    const legendIsTop = showLegend && legendPosition === 'top'
    const legendIsBottom = showLegend && (legendPosition === 'bottom' || legendPosition === 'auto')
    const legendIsLeft = showLegend && legendPosition === 'left'
    const legendIsRight = showLegend && legendPosition === 'right'
    const legendSidePad = (legendIsLeft || legendIsRight) ? 170 : 0
    // Effective label-layout flags. For layer charts the config-level
    // showDataLabels/dataLabelTopSpacingMode/dataLabelSpread/isInlineLabels do
    // not apply (labels live per-layer in seriesConfig), so derive them from the
    // layers: any callout layer enables top padding; any layer requesting fixed
    // spacing / horizontal spread turns those on; inline-only => inline padding.
    const hasLayers2 = layersWithVisibility.length > 0
    const layerSc = (l: ChartLayerItem) => (l.seriesConfig as Record<string, unknown> | undefined) || {}
    const layerLabelShown = (l: ChartLayerItem) => !!(layerSc(l).label as Record<string, unknown> | undefined)?.show
    const effShowLabels = hasLayers2
      ? (calloutSeriesIdx.size > 0 || inlineSeriesIdx.size > 0)
      : showDataLabels
    const effInline = hasLayers2
      ? (inlineSeriesIdx.size > 0 && calloutSeriesIdx.size === 0)
      : isInlineLabels
    const effTopSpacingFixed = hasLayers2
      ? layersWithVisibility.some(l => layerLabelShown(l) && layerSc(l).dataLabelTopSpacingMode === 'fixed')
      : dataLabelTopSpacingMode === 'fixed'
    const effSpread = hasLayers2
      ? layersWithVisibility.some(l => layerLabelShown(l) && layerSc(l).dataLabelSpread === true)
      : dataLabelSpread
    // Top-band padding must reflect how many labels are actually banded at the
    // top - i.e. only callout layers, using THEIR mode/count, not the global
    // config (which for a mixed chart defaults to 'all' and over-reserves the
    // whole plot). Inline layers sit by their points and don't widen the band.
    const calloutLayers = hasLayers2
      ? layersWithVisibility.filter(l => {
          const lbl = layerSc(l).label as Record<string, unknown> | undefined
          return lbl?.show === true && lbl?.position !== 'inline'
        })
      : []
    const effLabelMode = hasLayers2
      ? (calloutLayers.some(l => ((layerSc(l).dataLabelMode as string) || 'all') === 'all') ? 'all' : 'last')
      : dataLabelMode
    const effLabelCount = hasLayers2
      ? Math.max(1, ...calloutLayers.map(l => Number(layerSc(l).dataLabelCount) || 3))
      : dataLabelCount
    const effLabelSeriesCount = hasLayers2
      ? Math.max(1, calloutLayers.length)
      : Math.max(1, series.filter(s => s?.type !== 'line' || !String(s?.name || '').startsWith(`${regressionLabel} (`)).length)
    // The paddings below are chosen for the usual size of labels
    const extraFontSize = hasLayers2 ? 0 : Math.max(0, dataLabelFontSize - DEFAULT_LABEL_FONT_SIZE)
    const dynamicLabelTopPad = estimateDataLabelTopPadding(
      effShowLabels,
      !isPie,
      rows.length,
      effLabelSeriesCount,
      effLabelMode,
      effLabelCount,
      extraFontSize,
    )
    const fixedLabelTopPad = effShowLabels && !isPie ? 120 : 0
    const inlineLabelTopPad = effShowLabels && !isPie ? 24 + extraFontSize : 0
    const labelTopPad = effInline ? inlineLabelTopPad
      : effTopSpacingFixed ? fixedLabelTopPad : dynamicLabelTopPad
    // buildLegendOption always emits a selector (Все/Инв buttons), so the legend
    // row carries the selector-button padding regardless of series count.
    const legendHeight = showLegend ? estimateLegendHeight(series.map(s => String(s.name ?? '')), legendPosition, true) : 0
    // Reserve space below a top legend: legendHeight + 4px gap so callouts
    // never tuck under the legend row.
    const topLegendReserve = legendIsTop ? legendHeight + 4 : 0
    // containLabel: true already accounts for x-axis label height, so gridBottom
    // only needs space for the legend (when at bottom) plus a small gap.
    const gridBottom = !isPie
      ? Math.max(24, legendIsBottom ? legendHeight + 8 : 6)
      : 12

    const tooltipOpts = tooltipConfig
      ? buildRichTooltip(tooltipConfig, isPie ? 'item' : 'axis', rows)
      : { tooltip: { trigger: isPie ? 'item' : 'axis', confine: true } }

    // Apply formatting to yAxis
    yAxis[0] = { ...yAxis[0], axisLabel: { formatter: valueFormatter ?? plainAxisLabel } }

    // Per-series tooltip formatting: series on the right axis use the right-axis
    // formatter (its own decimals), left-axis series use the left formatter.
    // A single tooltip.valueFormatter can't tell series apart, so for dual-axis
    // charts use a formatter callback; otherwise keep the simple valueFormatter.
    const rightAxisSeriesIdx = new Set<number>()
    series.forEach((s: any, i: number) => { if (s?.yAxisIndex === 1) rightAxisSeriesIdx.add(i) })
    const tooltipSeriesValue = (p: any): string => {
      const dv = (p?.data && typeof p.data === 'object' && 'value' in p.data) ? (p.data as { value: unknown }).value : p?.value
      const num = Number(dv)
      if (!Number.isFinite(num)) return String(dv ?? '')
      const fmt = rightAxisSeriesIdx.has(p.seriesIndex) ? valueFormatterRight : valueFormatter
      return fmt ? fmt(num) : formatLabelValue(num, dataLabelDecimals, dataLabelThousandsSep)
    }

    let result = {
      color: palette,
      backgroundColor: 'transparent',
      ...tooltipOpts,
      ...(!isPie ? {
        tooltip: {
          ...((tooltipOpts as any).tooltip || {}),
          ...(rightAxisSeriesIdx.size > 0 && !tooltipConfig ? {
            formatter: (params: unknown) => {
              const arr = Array.isArray(params) ? params : [params]
              if (arr.length === 0) return ''
              const head = (arr[0] as any).axisValueLabel ?? (arr[0] as any).name ?? ''
              const rows = arr.map((p: any) => `${p.marker ?? ''}${escapeHtml(p.seriesName)}: <b>${escapeHtml(tooltipSeriesValue(p))}</b>`)
              return [escapeHtml(head), ...rows].join('<br/>')
            },
          } : {
            valueFormatter: (v: unknown) => formatTooltipValue(v, valueFormatter, dataLabelDecimals, dataLabelThousandsSep),
          }),
        },
      } : {}),
      legend,
      grid: {
        left: legendIsLeft ? legendSidePad : '3%',
        right: legendIsRight ? (hasRightAxis ? legendSidePad + 36 : legendSidePad) : (hasRightAxis ? '8%' : '4%'),
        // A key set to undefined keeps ECharts from applying its own default (the grid then starts at 0
        // and the top axis label is cut), so a chart without top labels gets an explicit margin
        top: !isPie
          ? (legendIsTop ? Math.max(36, labelTopPad + topLegendReserve) : (labelTopPad || 20))
          : undefined,
        bottom: gridBottom,
        containLabel: true,
      },
      ...(!isPie ? (() => {
        // Horizontal bar swaps the axis types: value goes on X, category on Y.
        // Inverse keeps natural top-to-bottom reading order matching SQL sort.
        const categoryAxis: Record<string, unknown> = {
          type: 'category',
          data: categories,
        }
        if (horizontal) categoryAxis.inverse = true
        // Conditionally include axisLabel so ECharts defaults (show: true) win
        // when no override is wanted - setting axisLabel: undefined was causing
        // the category labels to disappear on horizontal_bar.
        if (xAxisRotation) categoryAxis.axisLabel = { rotate: xAxisRotation }
        if (horizontal) {
          // Apply yAxis-style options (axisLabel formatter, etc.) onto the
          // X axis since X carries the values now.
          // The last value label is centred on the right edge and was cut, so it ends at its tick;
          // without showMaxLabel ECharts drops it as overlapping instead of the label before it
          const valueAxis = { ...yAxis[0], axisLabel: { ...(yAxis[0]?.axisLabel || {}), alignMaxLabel: 'right', showMaxLabel: true, hideOverlap: true } }
          return { xAxis: valueAxis, yAxis: categoryAxis }
        }
        return { xAxis: categoryAxis, yAxis }
      })() : {}),
      series: highlightItems(series, highlightField, highlightValue),
      ...((() => {
        // Non-layers path: use chartConfig showDataLabels flag
        if (layersWithVisibility.length === 0 && showDataLabels && !isPie) {
          return {
            labelLayout: isInlineLabels
              ? createInlineLabelLayout(getChartWidth, () => labelTopPad || 8)
              : createCollisionFreeLayout(getChartWidth, manualLabelPositions.current, labelPlacements, dataLabelSpread, () => legendIsTop ? topLegendReserve : 8),
          }
        }
        // Layers path: the labelLayout callback is top-level and fires for every
        // series, so dispatch per series - collision-free callouts for 'top'
        // series, inline lift for 'inline' series, nothing for the rest. Mirrors
        // the non-layer path's two layout modes, applied selectively per layer.
        if ((calloutSeriesIdx.size > 0 || inlineSeriesIdx.size > 0) && !isPie) {
          const calloutBase = createCollisionFreeLayout(getChartWidth, manualLabelPositions.current, labelPlacements, effSpread, () => legendIsTop ? topLegendReserve : 8)
          const inlineBase = createInlineLabelLayout(getChartWidth, () => legendIsTop ? topLegendReserve : 8)
          return {
            labelLayout: (params: { seriesIndex: number } & Record<string, unknown>) => {
              if (calloutSeriesIdx.has(params.seriesIndex)) return calloutBase(params as never)
              if (inlineSeriesIdx.has(params.seriesIndex)) return inlineBase(params as never)
              return {}
            },
          }
        }
        return {}
      })()),
      ...((featureGraphics.delta || featureGraphics.center) ? {
        graphic: [
          ...(featureGraphics.delta ? [featureGraphics.delta] : []),
          ...(featureGraphics.center ? [featureGraphics.center] : []),
        ],
      } : {}),
      ...safeOption(config.option),
    }

    if (annotations && annotations.length > 0) {
      result = mergeAnnotationsIntoOption(result, annotations)
    }

    return ensureXAxisLabelsVisible(result)
  }, [data, config, layersWithVisibility, layerData, highlightField, highlightValue, annotations, tooltipConfig, isDark, labelVersion, getChartWidth, t])

  // ── Drag handlers ─────────────────────────────────────────────────────────

  const getCanvas = () =>
    containerRef.current?.querySelector('canvas') as HTMLElement | null

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const container = containerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    const cx = e.clientX - rect.left
    const cy = e.clientY - rect.top
    const HIT_PAD = 6
    for (const [key, p] of labelPlacements.current) {
      if (cx >= p.x1 - HIT_PAD && cx <= p.x2 + HIT_PAD &&
          cy >= p.y1 - HIT_PAD && cy <= p.y2 + HIT_PAD) {
        e.preventDefault()
        e.stopPropagation()
        dragState.current = {
          key,
          startMouseX: cx,
          startMouseY: cy,
          startLabelX: (p.x1 + p.x2) / 2,
          startLabelY: p.y1,
        }
        setDragging({ containerX: cx, containerY: cy })
        return
      }
    }
  }, [])

  const handleDoubleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const container = containerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    const cx = e.clientX - rect.left
    const cy = e.clientY - rect.top
    for (const [key, p] of labelPlacements.current) {
      if (cx >= p.x1 && cx <= p.x2 && cy >= p.y1 && cy <= p.y2) {
        manualLabelPositions.current.delete(key)
        forceUpdate(n => n + 1)
        return
      }
    }
  }, [])

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const container = containerRef.current
    if (!container) return
    if (dragState.current) {
      const rect = container.getBoundingClientRect()
      setDragging({ containerX: e.clientX - rect.left, containerY: e.clientY - rect.top })
      return
    }
    const rect = container.getBoundingClientRect()
    const cx = e.clientX - rect.left
    const cy = e.clientY - rect.top
    const HIT_PAD = 6
    const canvas = getCanvas()
    for (const p of labelPlacements.current.values()) {
      if (cx >= p.x1 - HIT_PAD && cx <= p.x2 + HIT_PAD &&
          cy >= p.y1 - HIT_PAD && cy <= p.y2 + HIT_PAD) {
        if (canvas) canvas.style.cursor = 'grab'
        return
      }
    }
    if (canvas) canvas.style.cursor = ''
  }

  useEffect(() => {
    const onMove = (_e: MouseEvent) => {
      if (!dragState.current) return
      const canvas = getCanvas()
      if (canvas) canvas.style.cursor = 'grabbing'
    }
    const onUp = (e: MouseEvent) => {
      if (!dragState.current) return
      const container = containerRef.current
      if (container) {
        const rect = container.getBoundingClientRect()
        const cx = e.clientX - rect.left
        const cy = e.clientY - rect.top
        const { startMouseX, startMouseY, startLabelX, startLabelY, key } = dragState.current
        manualLabelPositions.current.set(key, {
          x: startLabelX + (cx - startMouseX),
          y: startLabelY + (cy - startMouseY),
        })
        forceUpdate(n => n + 1)
      }
      const canvas = getCanvas()
      if (canvas) canvas.style.cursor = ''
      dragState.current = null
      setDragging(null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  // ── Chart click ───────────────────────────────────────────────────────────

  const handlers = useRef({ onChartClick, onHover, rows: data.rows })
  useEffect(() => { handlers.current = { onChartClick, onHover, rows: data.rows } })

  // A new object here makes the chart component build the chart anew, so the handlers are read from the ref
  const onEvents = useMemo(() => {
    const payloadOf = (params: ChartEvent): Record<string, unknown> | undefined => {
      // Pins, threshold lines and annotations belong to no row
      if (params.componentType && params.componentType !== 'series') return undefined
      const row = (params.data as { sourceRow?: Record<string, unknown> } | undefined)?.sourceRow
        ?? handlers.current.rows?.[params.dataIndex]
      return { name: params.name, value: params.value, seriesName: params.seriesName, dataIndex: params.dataIndex, ...row }
    }
    return {
      click: (params: ChartEvent) => {
        const payload = payloadOf(params)
        if (payload) handlers.current.onChartClick?.(payload)
      },
      mouseover: (params: ChartEvent) => {
        const payload = handlers.current.onHover && payloadOf(params)
        if (payload) handlers.current.onHover?.(payload)
      },
      globalout: () => handlers.current.onHover?.(null),
      mouseout: () => handlers.current.onHover?.(null),
    }
  }, [])

  const isEmpty = !data.rows?.length && !layers.some(l => layerData[l.id]?.rows?.length)

  return (
    <div className="h-full flex flex-col">
      {/* Header: title + layer toggles (designer only) */}
      <div className="flex items-start justify-between mb-1 px-1">
        <div className="flex items-center gap-1 min-w-0 pe-7">
          {title && (
            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 truncate" title={title}>
              {title}
            </h3>
          )}
          <InfoTooltip description={config.description as string | undefined} />
        </div>
        {isDesigner && layersWithVisibility.length > 0 && (
          <LayerTogglePanel
            layers={layersWithVisibility}
            onToggle={handleToggle}
            compact
          />
        )}
      </div>

      {/* Chart */}
      <div
        ref={containerRef}
        className={`flex-1 min-h-0 relative select-none${dragState.current ? ' cursor-grabbing' : ''}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onDoubleClick={handleDoubleClick}
      >
        {isEmpty ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-sm text-slate-400 dark:text-slate-500">
            <ChartNoAxesColumn className="w-8 h-8 opacity-50" aria-hidden="true" />
            {t('common.no_data')}
          </div>
        ) : (
          <ReactECharts
            ref={chartRef}
            option={option}
            notMerge={true}
            theme={isDark ? 'dark' : undefined}
            style={{ height: '100%', width: '100%' }}
            opts={{ renderer: 'canvas' }}
            onEvents={onEvents}
          />
        )}
        {!!dragging && (
          <div
            style={{
              position: 'absolute',
              left: dragging.containerX,
              top: dragging.containerY,
              transform: 'translate(-50%, -120%)',
              pointerEvents: 'none',
              background: isDark ? 'rgba(30,30,46,0.92)' : 'rgba(255,255,255,0.92)',
              border: `1px dashed ${isDark ? '#888' : '#aaa'}`,
              borderRadius: 3,
              padding: '1px 8px',
              fontSize: 10,
              color: isDark ? '#ccc' : '#444',
              zIndex: 10,
              whiteSpace: 'nowrap',
            }}
          >
            {t('charts.drag_to_move')}
          </div>
        )}
      </div>
    </div>
  )
}
