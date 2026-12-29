import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { WidgetData } from '@/types'
import { TrendingUp, TrendingDown, Minus } from 'lucide-react'
import clsx from 'clsx'
import InfoTooltip from '@/components/common/InfoTooltip'
import { buildValueFormatter } from '@/utils/formatValue'
import { formatLocale } from '@/utils/formatLocale'
import { parseJson } from '@/utils/safeJson'
import { sumNumbers, toNumber } from '@/utils/toFiniteNumber'
import { pickThresholdColor } from './chartFeatures'

interface Props { data: WidgetData; title?: string; chartConfig?: string }

type ColorStop = { at: number; color: string }
type ColorMode = 'step' | 'gradient'
type SparklinePoint = { label: string; value: number }

type Aggregation = 'first' | 'last' | 'sum' | 'avg' | 'min' | 'max' | 'count'

interface KpiConfig {
  valueColumn?: string
  deltaColumn?: string
  // Optional column whose value (of the same row as the number) is rendered as a small
  // caption below the main number (e.g. the report week or as-of date).
  labelColumn?: string
  // How to compute the displayed value across rows of the SQL result.
  // 'first' (default) takes row[0]; 'last' takes the last row; 'sum'/'avg'/
  // 'min'/'max' aggregate the valueColumn numerically; 'count' returns the
  // row count. When sparklineField is set with multi-row data and aggregation
  // is not specified, defaults to 'last' so the KPI shows the most recent
  // point - keeps the prior implicit behavior intact.
  aggregation?: Aggregation
  prefix?: string
  suffix?: string
  // Display format applied to the numeric value before prefix/suffix.
  // 'number' is treated as a synonym of 'plain' (kept for backward compat
  // with existing reports that wrote 'number' before this field was honored).
  format?: 'number' | 'plain' | 'thousands' | 'millions' | 'billions' | 'currency' | 'percent'
  // Override decimal places. When omitted, format-specific defaults apply
  // (currency 0, percent/thousands/millions/billions 1, plain raw via toLocaleString).
  decimals?: number
  // ISO 4217 code used when format=currency. Defaults to 'USD'.
  currency?: string
  colorMode?: ColorMode
  colorStops?: ColorStop[]
  // When true, the card background is tinted with the resolved color (low alpha).
  // Otherwise only the value text is colored.
  tintBackground?: boolean
  // Sparkline: small trend line across all data rows' values in `sparklineField`.
  // If `sparklineField` is an array cell (ClickHouse groupArray) it is used directly;
  // if it's a comma-separated/JSON string it is parsed; otherwise values are read
  // from all rows of the data (row[sparklineField] per row).
  sparklineField?: string
  sparklineColor?: string
  // When set, sparkline uses the same colorStops to pick its stroke color based on
  // the LAST data point's value. Useful to make the sparkline go red/green too.
  sparklineColorFromStops?: boolean
  // Free-form description shown as a markdown tooltip on a small (i) icon next
  // to the title. Empty/undefined hides the icon entirely.
  description?: string
}

function parseSparklinePoints(
  cell: unknown,
  rows: Array<Record<string, unknown>>,
  field: string,
  labelField: string | undefined,
): SparklinePoint[] {
  // Priority 1: cell itself contains the trend (array or comma/JSON string).
  // No labels available - fall back to 1-based index.
  const point = (label: string, raw: unknown): SparklinePoint[] => {
    const value = toNumber(raw)
    return value === null ? [] : [{ label, value }]
  }
  const fromArr = (arr: unknown[]): SparklinePoint[] => arr.flatMap((v, i) => point(String(i + 1), v))

  if (Array.isArray(cell)) return fromArr(cell)
  if (typeof cell === 'string' && cell.length > 0) {
    const trimmed = cell.trim()
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) return fromArr(parsed)
      } catch { /* fall through */ }
    }
    if (trimmed.includes(',')) {
      return fromArr(trimmed.split(',').map(s => s.trim()))
    }
  }
  // Priority 2: trend spans across multiple data rows. Pull a paired label
  // from labelField when available (typically the X-axis column - week/date).
  if (rows.length > 1) {
    return rows.flatMap(r => point(labelField ? String(r[labelField] ?? '') : '', r[field]))
  }
  return []
}

// Vertical inset for sparkline drawing area: keeps the line stroke a few px
// inside the SVG so min/max points (and the hover marker on them) are not
// half-clipped at the top or bottom edges.
const SPARK_PAD_Y = 3

function sparkY(value: number, min: number, range: number, height: number): number {
  const drawH = Math.max(1, height - 2 * SPARK_PAD_Y)
  return SPARK_PAD_Y + drawH - ((value - min) / range) * drawH
}

function buildSparklinePath(points: SparklinePoint[], width: number, height: number, min: number, range: number): string {
  if (points.length === 0) return ''
  const step = points.length > 1 ? width / (points.length - 1) : 0
  return points.map((p, i) => {
    const x = i * step
    const y = sparkY(p.value, min, range, height)
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
}

/** The number of the card and the row it comes from; no row when it sums up several of them */
function pickValue(
  rows: Record<string, unknown>[], valueCol: string, aggregation: Aggregation,
): { value: unknown; row?: Record<string, unknown> } {
  const single = rows.length === 1 ? rows[0] : undefined
  if (aggregation === 'count') return { value: rows.length, row: single }
  if (aggregation === 'last') return { value: rows[rows.length - 1]?.[valueCol], row: rows[rows.length - 1] }
  const known = rows.flatMap(r => {
    const num = toNumber(r[valueCol])
    return num === null ? [] : [{ num, row: r }]
  })
  if (known.length > 0) {
    const sum = () => sumNumbers(known.map(k => k.num))
    const extreme = (better: (a: number, b: number) => boolean) => {
      const best = known.reduce((a, b) => better(b.num, a.num) ? b : a)
      return { value: best.num, row: best.row }
    }
    switch (aggregation) {
      case 'sum': return { value: sum(), row: single }
      case 'avg': return { value: sum() / known.length, row: single }
      case 'min': return extreme((a, b) => a < b)
      case 'max': return extreme((a, b) => a > b)
    }
  }
  return { value: rows[0]?.[valueCol], row: rows[0] }
}

export default function KpiCard({ data, title, chartConfig }: Props) {
  const { t } = useTranslation()
  const config = useMemo(() => parseJson<KpiConfig>(chartConfig, {}) || {}, [chartConfig])
  const rows = data.rows || []
  const cols = data.columns || []
  const firstRow = rows[0] || {}

  const valueCol = config.valueColumn || cols[0]
  const sparklineField = config.sparklineField
  // Without a setting the second column is the change, unless it has another role in the card
  const deltaCol = config.deltaColumn || [cols[1]].find(c => c && c !== valueCol && c !== sparklineField && c !== config.labelColumn)

  // Pick a label column for sparkline points: first column that is not the
  // value/sparkline/delta column. Typical SQL shape: SELECT x_label, y_value FROM ...
  // - so the first non-value column happens to be the X axis.
  const labelField = cols.find(c => c !== valueCol && c !== sparklineField && c !== deltaCol)
  const sparklinePoints = sparklineField
    ? parseSparklinePoints(firstRow[sparklineField], rows, sparklineField, labelField)
    : []
  // Resolve aggregation: explicit config wins; otherwise default to 'last'
  // when there is a multi-row sparkline (preserves prior implicit behavior of
  // showing the latest point), else 'first'.
  const sparkSpansRows = !!sparklineField && rows.length > 1 && !Array.isArray(firstRow[sparklineField])
  const { value: primaryValue, row } = pickValue(rows, valueCol, config.aggregation ?? (sparkSpansRows ? 'last' : 'first'))

  // An empty or non-numeric delta (no previous period, a text column) is not shown, not as 0% or NaN%
  const delta = (deltaCol ? toNumber(row?.[deltaCol]) : null) ?? undefined
  const isPositive = delta !== undefined && delta > 0
  const isNegative = delta !== undefined && delta < 0
  // A caption common to all rows stays under a sum as well
  const labelCol = config.labelColumn
  const label = labelCol
    ? (row ?? (rows.every(r => r[labelCol] === firstRow[labelCol]) ? firstRow : undefined))?.[labelCol]
    : undefined

  // ClickHouse returns Decimal types as strings (e.g. "18.4300") - the number drops trailing
  // zeros and is formatted consistently with other widget types.
  const numericValue = toNumber(primaryValue)
  const isEmpty = primaryValue === null || primaryValue === undefined || primaryValue === ''
  // 'number' is a legacy alias for 'plain' (older reports stored it before
  // this field was honored). Treat them identically so existing configs
  // keep their semantics after this change.
  const fmtKey = config.format === 'number' ? 'plain' : (config.format || 'plain')
  const formatter = buildValueFormatter(fmtKey, config.currency || 'USD', config.decimals)
  const displayValue = numericValue === null
    ? String(primaryValue)
    : formatter ? formatter(numericValue) : numericValue.toLocaleString(formatLocale)
  const formatted = `${config.prefix || ''}${displayValue}${config.suffix || ''}`

  const statusColor = config.colorStops && config.colorStops.length > 0 && numericValue !== null
    ? pickThresholdColor(numericValue, config.colorStops, config.colorMode === 'gradient' ? 'gradient' : 'step')
    : undefined

  // Semi-transparent background tint - only when explicitly enabled. Default: color the
  // number itself, leave the card background neutral so the overall dashboard stays calm.
  const tintStyle = statusColor && config.tintBackground
    ? { backgroundColor: statusColor + '1A' }  // ~10% alpha
    : undefined
  const sparklineColor = config.sparklineColorFromStops && statusColor
    ? statusColor
    : config.sparklineColor || '#3b82f6'

  const SVG_W = 100
  const SVG_H = 24
  const sparkValues = sparklinePoints.map(p => p.value)
  const sparkMin = sparkValues.reduce((a, b) => Math.min(a, b), sparkValues[0] ?? 0)
  const sparkMax = sparkValues.reduce((a, b) => Math.max(a, b), sparkValues[0] ?? 0)
  const sparkRange = sparkMax - sparkMin || 1
  const sparklinePath = sparklinePoints.length > 1
    ? buildSparklinePath(sparklinePoints, SVG_W, SVG_H, sparkMin, sparkRange)
    : ''

  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const onSparkMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (sparklinePoints.length < 2) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width === 0) return
    const xRel = (e.clientX - rect.left) / rect.width
    const exact = xRel * (sparklinePoints.length - 1)
    const idx = Math.max(0, Math.min(sparklinePoints.length - 1, Math.round(exact)))
    if (idx !== hoverIdx) setHoverIdx(idx)
  }

  const hoverPoint = hoverIdx !== null ? sparklinePoints[hoverIdx] : null
  const hoverX = hoverIdx !== null && sparklinePoints.length > 1
    ? (hoverIdx / (sparklinePoints.length - 1)) * SVG_W
    : 0
  const hoverY = hoverPoint
    ? sparkY(hoverPoint.value, sparkMin, sparkRange, SVG_H)
    : 0

  return (
    <div className="@container h-full flex flex-col justify-center px-4 rounded-lg" style={tintStyle}>
      {(title || config.description) && (
        <div className="flex items-center gap-1 mb-1 pe-3">
          {title && (
            <p className="min-w-0 text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider line-clamp-2" title={title}>
              {title}
            </p>
          )}
          <InfoTooltip description={config.description} />
        </div>
      )}
      {isEmpty ? (
        <p className="py-1 text-lg text-slate-400 dark:text-slate-500">{t('common.no_data')}</p>
      ) : (
        <p
          className={clsx('text-3xl font-bold', numericValue === null ? 'break-words' : 'whitespace-nowrap',
            !statusColor && 'text-slate-800 dark:text-white')}
          // A number too long for the card gets smaller to stay in one line
          style={{
            color: statusColor,
            fontSize: numericValue === null ? undefined : `max(0.875rem, min(1.875rem, ${(160 / formatted.length).toFixed(1)}cqw))`,
          }}
          title={formatted}
        >
          {formatted}
        </p>
      )}
      {label !== null && label !== undefined && label !== '' && (
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 truncate" title={String(label)}>
          {String(label)}
        </p>
      )}
      {delta !== undefined && (
        <div className={clsx(
          'flex items-center gap-1 mt-1 text-sm font-medium',
          isPositive && 'text-emerald-600 dark:text-emerald-400',
          isNegative && 'text-red-600 dark:text-red-400',
          !isPositive && !isNegative && 'text-slate-500'
        )}>
          {isPositive ? <TrendingUp className="w-4 h-4" /> : isNegative ? <TrendingDown className="w-4 h-4" /> : <Minus className="w-4 h-4" />}
          {/* In a right-to-left interface the sign would move behind the number */}
          <span dir="ltr">{delta > 0 ? '+' : ''}{delta.toLocaleString(formatLocale, { maximumFractionDigits: 2 })}%</span>
        </div>
      )}
      {sparklinePath && (
        <div className="relative mt-1 w-full h-6">
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="none"
            className="w-full h-full"
            onMouseMove={onSparkMove}
            onMouseLeave={() => setHoverIdx(null)}
          >
            <path
              d={sparklinePath}
              fill="none"
              stroke={sparklineColor}
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
            {hoverPoint && (
              <circle
                cx={hoverX}
                cy={hoverY}
                r="2.5"
                fill={sparklineColor}
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
            )}
          </svg>
          {hoverPoint && (
            <div
              className="absolute pointer-events-none -translate-x-1/2 bg-slate-800 text-white text-[10px] rounded-sm px-1.5 py-0.5 whitespace-nowrap shadow-sm"
              style={{
                left: `${(hoverIdx! / (sparklinePoints.length - 1)) * 100}%`,
                top: '-22px',
              }}
            >
              {hoverPoint.label && <span className="opacity-80">{hoverPoint.label}: </span>}
              <strong>{hoverPoint.value.toLocaleString(formatLocale)}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
