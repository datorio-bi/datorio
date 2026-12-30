import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { WidgetData } from '@/types'
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown, ChevronsUpDown, Download, ZoomIn, ZoomOut, TrendingUp, TrendingDown, Minus } from 'lucide-react'
import InfoTooltip from '@/components/common/InfoTooltip'
import { downloadCsv, downloadXlsx, safeFileName } from '@/utils/exportRows'
import { formatLocale } from '@/utils/formatLocale'
import { parseJson } from '@/utils/safeJson'
import { isLongInteger, sumNumbers, toFiniteNumber, toNumber } from '@/utils/toFiniteNumber'
import { hexToRgb, pickThresholdColor } from './chartFeatures'

// ═════════════════════════════════════════════════════════════════════
// Column formatters — visual enrichment for individual table columns.
// ═════════════════════════════════════════════════════════════════════

type ColorStop = { at: number; color: string }

interface DeltaFormatter {
  type: 'delta'
  // When `true`, renders an up/down arrow icon alongside the number. Default: true.
  showArrow?: boolean
  // Determines text color. 'sign' colors positive green / negative red (default);
  // 'none' keeps the default text color.
  colorMode?: 'sign' | 'none'
}

interface HeatmapFormatter {
  type: 'heatmap'
  // step = discrete buckets, gradient = linear interpolation (default).
  colorMode?: 'step' | 'gradient'
  // Mandatory - defines the color scale for the column's value range.
  colorStops: ColorStop[]
  // When true, colors the whole cell background. Otherwise colors the text.
  background?: boolean
}

interface BarFormatter {
  type: 'bar'
  // Maximum for the bar scale. 'auto' (default) uses the max of the column.
  // Number sets a fixed scale (useful for absolute context like "out of 100").
  max?: number | 'auto'
  // Color of the filled portion of the bar (default brand blue).
  color?: string
}

type ColumnFormatter = DeltaFormatter | HeatmapFormatter | BarFormatter

// Number format of a column (chartConfig.columnNumberFormats), applied on top of the formatter.
interface ColumnNumberFormat {
  // Fixed digits after the decimal point, 0-6; unset keeps the digits of the value.
  decimals?: number
  // Without decimals: at most so many digits after the point, so that sums of floats lose their binary tail.
  // Values below one keep as many significant digits.
  maxDecimals?: number
  // Thousands separator of the format locale. Default: true.
  grouping?: boolean
  prefix?: string
  suffix?: string
}

function formatColumnNumber(num: number, nf: ColumnNumberFormat): string {
  const d = Number(nf.decimals)
  const digits = nf.decimals != null && Number.isFinite(d) ? Math.max(0, Math.min(6, Math.round(d))) : undefined
  const text = num.toLocaleString(formatLocale, digits != null
    ? { useGrouping: nf.grouping !== false, minimumFractionDigits: digits, maximumFractionDigits: digits }
    : nf.maxDecimals != null
      ? { useGrouping: nf.grouping !== false, ...(Math.abs(num) < 1 ? { maximumSignificantDigits: nf.maxDecimals } : { maximumFractionDigits: nf.maxDecimals }) }
      : { useGrouping: nf.grouping !== false, maximumFractionDigits: 20 })
  return `${nf.prefix ?? ''}${text}${nf.suffix ?? ''}`
}

// Text over a fill set by the report: the theme text colour is light in dark mode and fades on the light
// fills usual for conditional colours, so the text takes whichever of a dark and a light colour contrasts
// more with the fill (WCAG contrast ratio). A colour that is not #rgb or #rrggbb keeps the theme text.
const DARK_FILL_TEXT = '#1e293b'
const LIGHT_FILL_TEXT = '#f8fafc'

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function readableTextOn(fill: string | undefined): string | undefined {
  const rgb = fill ? hexToRgb(fill) : null
  const dark = hexToRgb(DARK_FILL_TEXT)
  const light = hexToRgb(LIGHT_FILL_TEXT)
  if (!rgb || !dark || !light) return undefined
  const l = relativeLuminance(rgb)
  const contrast = (other: [number, number, number]) => {
    const o = relativeLuminance(other)
    return (Math.max(l, o) + 0.05) / (Math.min(l, o) + 0.05)
  }
  return contrast(dark) >= contrast(light) ? DARK_FILL_TEXT : LIGHT_FILL_TEXT
}

function renderCellStyle(
  fmt: ColumnFormatter | undefined,
  rawValue: unknown,
  colMax: number | undefined,
  baseBg: string | undefined,
  rowBg?: string,
): CSSProperties | undefined {
  const style: CSSProperties = {}
  if (baseBg) style.backgroundColor = baseBg
  const fillText = readableTextOn(baseBg ?? rowBg)
  if (fillText) style.color = fillText
  if (fmt?.type === 'heatmap') {
    const num = toNumber(rawValue)
    if (num !== null) {
      const color = pickThresholdColor(num, fmt.colorStops || [], fmt.colorMode === 'step' ? 'step' : 'gradient')
      if (color) {
        if (fmt.background) {
          style.backgroundColor = color
          const heatText = readableTextOn(color)
          if (heatText) style.color = heatText
        } else style.color = color
      }
    }
  }
  if (fmt?.type === 'bar') {
    // Fill the cell background with a light pastel bar from left to the
    // value ratio (in-cell bar formatter). The number itself is rendered
    // right-aligned by renderCellContent so it reads naturally over the bar.
    const max = colMax && colMax > 0 ? colMax : 1
    const ratio = Math.min(1, Math.abs(toNumber(rawValue) ?? 0) / max)
    if (ratio > 0) {
      const rgb = hexToRgb(fmt.color || '#3b82f6')
      const bg = rgb ? `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.25)` : 'rgba(59,130,246,0.25)'
      style.backgroundImage = `linear-gradient(to right, ${bg} ${ratio * 100}%, transparent ${ratio * 100}%)`
    }
    if (toNumber(rawValue) !== null) style.textAlign = 'right'
  }
  return Object.keys(style).length > 0 ? style : undefined
}

function renderCellContent(
  fmt: ColumnFormatter | undefined,
  rawValue: unknown,
  nf: ColumnNumberFormat | undefined,
  nullText: string,
): ReactNode {
  if (rawValue == null) return nullText ? <span className="text-slate-400">{nullText}</span> : null

  const text = typeof rawValue === 'object' ? JSON.stringify(rawValue) : String(rawValue)
  // An identifier too long for a number is shown digit by digit
  const num = typeof rawValue === 'string' && isLongInteger(rawValue) ? null : toNumber(rawValue)

  if (fmt?.type === 'delta' && num !== null) {
    const showArrow = fmt.showArrow !== false
    const colorMode = fmt.colorMode === 'none' ? 'none' : 'sign'
    const colorClass = colorMode === 'sign'
      ? (num > 0 ? 'text-emerald-600 dark:text-emerald-400'
        : num < 0 ? 'text-red-600 dark:text-red-400'
        : 'text-slate-500')
      : ''
    const Icon = num > 0 ? TrendingUp : num < 0 ? TrendingDown : Minus
    // With a number format the sign goes before the prefix: +$1,200.00, -$300.00
    const change = nf ? `${num > 0 ? '+' : num < 0 ? '-' : ''}${formatColumnNumber(Math.abs(num), nf)}`
      : `${num > 0 ? '+' : ''}${num}`
    return (
      <span className={`inline-flex items-center gap-1 ${colorClass}`}>
        {showArrow && <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />}
        <span dir="ltr">{change}</span>
      </span>
    )
  }

  if (fmt?.type === 'bar') {
    // The bar itself is painted on the cell background via renderCellStyle
    // (linear-gradient). Here we just emit the right-aligned number with
    // tabular-nums so values line up cleanly across rows.
    return (
      <span className="tabular-nums" dir={num === null ? undefined : 'ltr'}>
        {num === null ? text : nf ? formatColumnNumber(num, nf) : num.toLocaleString(formatLocale)}
      </span>
    )
  }

  // Default / heatmap text (style is applied via renderCellStyle).
  const plain = toFiniteNumber(rawValue)
  if (plain === null) return text
  // The minus stays before the number in a right-to-left interface
  return <span dir="ltr">{nf ? formatColumnNumber(plain, nf) : text}</span>
}

/** The total of a column as text, '' for a column without numbers */
function columnTotal(
  rows: Record<string, unknown>[], col: string, agg: string, explicit: boolean, nf: ColumnNumberFormat | undefined,
): string {
  const cells = rows.map(r => r[col])
  const known = cells.filter(v => v !== null && v !== undefined && v !== '')
  // Codes with leading zeros and identifiers too long for a number are added up only when the column is set so
  if (!explicit && known.some(v => typeof v === 'string' && isLongInteger(v))) return ''
  const numbers = known.flatMap(v => {
    const num = explicit ? toNumber(v) : toFiniteNumber(v)
    return num === null ? [] : [num]
  })
  const isNumeric = numbers.length > 0 && numbers.length >= known.length * 0.5
  if (!isNumeric && !(explicit && rows.length > 0 && (agg === 'COUNT' || agg === 'DISTINCT_COUNT'))) return ''

  // Counts stay plain; sums, averages and extremes take the number format of the column
  const format = (n: number, avg = false) => nf
    ? formatColumnNumber(n, avg && nf.decimals == null ? { ...nf, decimals: 2 } : nf)
    : n.toLocaleString(formatLocale, avg ? { maximumFractionDigits: 2 } : undefined)
  switch (agg) {
    case 'SUM': return format(sumNumbers(numbers))
    case 'COUNT': return String(rows.length)
    case 'DISTINCT_COUNT': return String(new Set(cells).size)
    case 'AVG': return format(sumNumbers(numbers) / numbers.length, true)
    case 'MIN': return format(numbers.reduce((a, b) => Math.min(a, b)))
    case 'MAX': return format(numbers.reduce((a, b) => Math.max(a, b)))
    default: return ''
  }
}

/** The total of a calculated field: its formula over the totals of the other columns */
function formulaTotal(value: string | null | undefined, nf: ColumnNumberFormat | undefined): string {
  const num = toFiniteNumber(value)
  if (num === null) return value ?? ''
  return nf ? formatColumnNumber(num, nf) : num.toLocaleString(formatLocale, { maximumFractionDigits: 2 })
}

/** Numbers by size, text by the alphabet with numbers inside it by size, numbers before text */
function compareCells(a: unknown, b: unknown): number {
  const x = toNumber(a), y = toNumber(b)
  if (x !== null && y !== null && x !== y) return x - y
  if ((x === null) !== (y === null)) return x === null ? 1 : -1
  return String(a).localeCompare(String(b), undefined, { numeric: x !== null })
}

const DENSITY_CONFIG = {
  compact:  { rowHeight: 25, textClass: 'text-xs',  cellPad: 'px-2 py-0.5', headerHeight: 29 },
  default:  { rowHeight: 33, textClass: 'text-sm',  cellPad: 'px-3 py-2',   headerHeight: 37 },
  large:    { rowHeight: 44, textClass: 'text-base', cellPad: 'px-3 py-3',   headerHeight: 46 },
} as const
type Density = keyof typeof DENSITY_CONFIG

const FOOTER_HEIGHT = 36 // pagination bar + stats + controls

interface Props {
  data: WidgetData
  title?: string
  chartConfig?: string
  onRowClick?: (row: Record<string, unknown>) => void
  clickable?: boolean
  // The pointer is over a row; null when it left the table
  onRowHover?: (row: Record<string, unknown> | null) => void
  // The rows of the page with another value in this column fade
  highlightField?: string
  highlightValue?: unknown
  // Publishes the currently sorted/column-filtered table state so the parent
  // (ReportViewerPage) can feed the exact on-screen data into export.
  onDisplayStateChange?: (state: { columns: string[]; rows: Record<string, unknown>[] }) => void
}

export default function TableWidget({
  data, title, chartConfig, onRowClick, clickable, onRowHover, highlightField, highlightValue, onDisplayStateChange,
}: Props) {
  const { t } = useTranslation()
  const config = useMemo(() => parseJson<Record<string, unknown>>(chartConfig, {}), [chartConfig])
  const density: Density = (config.tableDensity as string) in DENSITY_CONFIG
    ? (config.tableDensity as Density)
    : 'default'
  const { rowHeight, textClass, cellPad, headerHeight } = DENSITY_CONFIG[density]
  // Text of a cell without a value (chartConfig.nullText): "null" unless set, empty for a blank cell
  const nullText = typeof config.nullText === 'string' ? config.nullText : 'null'
  const cols = useMemo(() => data.columns || [], [data.columns])
  const allRows = useMemo(() => data.rows || [], [data.rows])

  // Determine visible columns from config
  const visibleCols = useMemo(() => (
    Array.isArray(config.visibleColumns)
      ? (config.visibleColumns as string[]).filter(c => cols.includes(c))
      : cols
  ), [config.visibleColumns, cols])

  // Per-column formatters (delta arrows, heatmap, bar). Keyed by column name.
  const columnFormatters = useMemo(() => {
    const raw = config.columnFormatters as Record<string, ColumnFormatter> | undefined
    return raw && typeof raw === 'object' ? raw : {}
  }, [config.columnFormatters])

  const numberFormats = useMemo(() => {
    const raw = config.columnNumberFormats as Record<string, ColumnNumberFormat> | undefined
    return raw && typeof raw === 'object' ? raw : {}
  }, [config.columnNumberFormats])

  // Pre-compute column max absolute value for 'bar' formatters with max='auto'.
  // Also used as the heatmap normalization hint when colorStops lie in 0..1.
  const columnMax = useMemo(() => {
    const out: Record<string, number> = {}
    for (const [col, fmt] of Object.entries(columnFormatters)) {
      if (fmt.type !== 'bar') continue
      if (typeof fmt.max === 'number' && Number.isFinite(fmt.max)) {
        out[col] = Math.abs(fmt.max)
      } else {
        let m = 0
        for (const r of allRows) {
          m = Math.max(m, Math.abs(toNumber(r[col]) ?? 0))
        }
        out[col] = m
      }
    }
    return out
  }, [columnFormatters, allRows])

  // Configurable page size from chartConfig, 0 or undefined = auto
  const configPageSize = Number(config.tablePageSize) || 0

  // Sorting
  const [sortCol, setSortCol] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const sortedRows = useMemo(() => (
    sortCol
      ? [...allRows].sort((a, b) => {
          const av = a[sortCol], bv = b[sortCol]
          if (av == null && bv == null) return 0
          if (av == null) return 1
          if (bv == null) return -1
          const cmp = compareCells(av, bv)
          return sortDir === 'asc' ? cmp : -cmp
        })
      : allRows
  ), [allRows, sortCol, sortDir])

  const handleSort = useCallback((col: string) => {
    if (sortCol === col) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    } else {
      setSortCol(col)
      setSortDir('asc')
    }
    setPage(0)
  }, [sortCol])

  // Zoom (50% - 200%)
  const [zoom, setZoom] = useState(100)
  const zoomFactor = zoom / 100
  const effectiveRowHeight = Math.round(rowHeight * zoomFactor)
  const effectiveHeaderHeight = Math.round(headerHeight * zoomFactor)

  const containerRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [autoPageSize, setAutoPageSize] = useState(20)
  const [userPageSize, setUserPageSize] = useState<number>(0) // 0 = use config/auto
  const [page, setPage] = useState(0)

  const showTotals = !!config.showTotals
  const totals = useMemo(() => {
    if (!showTotals) return null
    const perColumn = (config.totalsPerColumn as Record<string, string>) || {}
    const common = (config.totalsAggregation as string) || 'SUM'
    return visibleCols.map(col => {
      const own = perColumn[col]
      if (own === 'FORMULA') return formulaTotal(data.fieldTotals?.[col], numberFormats[col])
      return own === 'NONE' || !own && common === 'NONE' ? null : columnTotal(allRows, col, own || common, !!own, numberFormats[col])
    })
  }, [showTotals, config.totalsPerColumn, config.totalsAggregation, visibleCols, allRows, data.fieldTotals, numberFormats])

  const hasRows = allRows.length > 0
  // Auto-calculate page size based on container height
  useEffect(() => {
    if (configPageSize > 0 || userPageSize > 0) return
    const el = containerRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      const box = scrollRef.current
      const row = box?.querySelector('tbody tr')
      if (box && row) {
        // The real sizes: the scale of the table is part of them
        const heightOf = (selector: string) => box.querySelector(selector)?.getBoundingClientRect().height ?? 0
        const available = box.clientHeight - heightOf('thead') - heightOf('tfoot')
        setAutoPageSize(Math.max(5, Math.floor(available / row.getBoundingClientRect().height)))
        return
      }
      const available = entry.contentRect.height - effectiveHeaderHeight - FOOTER_HEIGHT - (title ? 28 : 0)
      setAutoPageSize(Math.max(5, Math.floor(available / effectiveRowHeight)))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [title, configPageSize, userPageSize, effectiveRowHeight, effectiveHeaderHeight, showTotals, hasRows])

  const pageSize = userPageSize > 0 ? userPageSize : configPageSize > 0 ? configPageSize : autoPageSize

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize))
  const safeePage = Math.min(page, totalPages - 1)
  const pageRows = useMemo(
    () => sortedRows.slice(safeePage * pageSize, (safeePage + 1) * pageSize),
    [sortedRows, safeePage, pageSize]
  )

  // Publish current page (what's literally on screen) so export acts like a screenshot.
  useEffect(() => {
    onDisplayStateChange?.({ columns: visibleCols, rows: pageRows })
  }, [onDisplayStateChange, visibleCols, pageRows])

  const goTo = useCallback((p: number) => {
    setPage(Math.max(0, Math.min(p, totalPages - 1)))
  }, [totalPages])

  const handlePageSizeChange = useCallback((val: string) => {
    const n = Number(val)
    setUserPageSize(n)
    setPage(0)
  }, [])

  // A highlighted value fades the other rows only on the page where it is seen
  const isHighlighted = (row: Record<string, unknown>) =>
    !!highlightField && highlightField in row && String(row[highlightField] ?? '') === String(highlightValue ?? '')
  const fadeOthers = pageRows.some(isHighlighted)

  // The whole table in the order of the screen
  const exported = () => ({ columns: visibleCols, rows: sortedRows })
  const filename = safeFileName(title, 'data')

  const onEnter = (action: () => void) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' && e.target === e.currentTarget) action()
  }

  const description = config.description as string | undefined

  return (
    <div ref={containerRef} className="@container h-full flex flex-col overflow-hidden">
      {(title || description) && (
        <div className="flex items-center gap-1 mb-2 ps-1 pe-7">
          {title && <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 truncate" title={title}>{title}</h3>}
          <InfoTooltip description={description} />
        </div>
      )}
      <div ref={scrollRef} className="flex-1 overflow-auto rounded-lg border border-surface-200 dark:border-dark-surface-100">
        <table className={`w-full ${textClass}`} style={{
          transform: `scale(${zoomFactor})`,
          transformOrigin: 'top left',
          width: `${100 / zoomFactor}%`,
        }}>
          <thead className="sticky top-0 bg-surface-100 dark:bg-dark-surface-100">
            <tr>
              {visibleCols.map((col) => {
                const isActive = sortCol === col
                return (
                  <th
                    key={col}
                    onClick={() => handleSort(col)}
                    onKeyDown={onEnter(() => handleSort(col))}
                    tabIndex={0}
                    aria-sort={!isActive ? undefined : sortDir === 'asc' ? 'ascending' : 'descending'}
                    className={`${cellPad} ${numberFormats[col] ? 'text-end' : 'text-start'} font-medium whitespace-nowrap cursor-pointer select-none hover:text-slate-800 dark:hover:text-slate-200 ${
                      isActive ? 'text-brand-600 dark:text-brand-400' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      {col}
                      {isActive ? (
                        sortDir === 'asc'
                          ? <ChevronUp className="w-3 h-3" />
                          : <ChevronDown className="w-3 h-3" />
                      ) : (
                        <ChevronsUpDown className="w-3 h-3 opacity-30" />
                      )}
                    </span>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody
            className="divide-y divide-surface-200 dark:divide-dark-surface-100"
            onMouseLeave={onRowHover ? () => onRowHover(null) : undefined}
          >
            {pageRows.map((row, i) => {
              // Conditional background via chartConfig.rowColorBy + rowColors.
              //   "rowColorBy": "Приоритет",
              //   "rowColors": { "Высокий": "#dcfce7", "Средний": "#fef3c7" },
              //   "rowColorMode": "row" | "cell"   (default: "row")
              // When rowColorMode === "cell", only the cell in the rowColorBy
              // column gets the background; the rest of the row stays neutral.
              // The text over either fill takes a contrasting colour (readableTextOn).
              const rowColorBy = typeof config.rowColorBy === 'string' ? config.rowColorBy : undefined
              const rowColors = (config.rowColors as Record<string, string> | undefined) || undefined
              const rowColorMode = config.rowColorMode === 'cell' ? 'cell' : 'row'
              const matchedBg = rowColorBy && rowColors
                ? rowColors[String(row[rowColorBy] ?? '')]
                : undefined
              const rowBg = rowColorMode === 'row' ? matchedBg : undefined
              const cellBg = rowColorMode === 'cell' ? matchedBg : undefined
              return (
                <tr
                  key={safeePage * pageSize + i}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={clickable && onRowClick ? onEnter(() => onRowClick(row)) : undefined}
                  tabIndex={clickable ? 0 : undefined}
                  onMouseEnter={onRowHover ? () => onRowHover(row) : undefined}
                  style={rowBg ? { backgroundColor: rowBg } : undefined}
                  className={`transition ${fadeOthers && !isHighlighted(row) ? 'opacity-40 ' : ''}${
                    clickable
                      ? 'cursor-pointer hover:bg-brand-100 dark:hover:bg-brand-900/40'
                      : 'hover:bg-surface-50 dark:hover:bg-dark-surface-50/50'
                  }`}
                >
                  {visibleCols.map((col) => {
                    const baseBg = cellBg && col === rowColorBy ? cellBg : undefined
                    const fmt = columnFormatters[col]
                    const rawValue = row[col]
                    return (
                      <td
                        key={col}
                        style={renderCellStyle(fmt, rawValue, columnMax[col], baseBg, rowBg)}
                        className={`${cellPad} whitespace-nowrap text-slate-700 dark:text-slate-300${numberFormats[col] ? ' text-end tabular-nums' : ''}`}
                      >
                        {renderCellContent(fmt, rawValue, numberFormats[col], nullText)}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
          {totals && allRows.length > 0 && (
            <tfoot className="sticky bottom-0 bg-surface-100 dark:bg-dark-surface-100 border-t-2 border-surface-300 dark:border-dark-surface-100">
              <tr>
                {visibleCols.map((col, i) => (
                  <td key={col} className={`${cellPad} whitespace-nowrap font-semibold text-slate-800 dark:text-slate-200${numberFormats[col] ? ' text-end tabular-nums' : ''}`}>
                    {totals[i] ? <span dir="ltr">{totals[i]}</span> : i === 0 && totals[i] !== null ? t('common.total') : ''}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
        {allRows.length === 0 && (
          <div className="py-8 text-center text-sm text-slate-400">{t('common.no_data')}</div>
        )}
      </div>
      {/* Footer: stats + page size + export + pagination */}
      <div className="flex items-center justify-between mt-1 px-1 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap">
            {t('table.row_count', { shown: data.rowCount.toLocaleString(formatLocale) })}<span className="hidden @md:inline"> · {data.executionMs}ms</span>
            {data.truncated && <span className="ml-1 text-amber-500" title={t('table.truncated_hint')}>{t('table.truncated')}</span>}
          </span>
          <select
            data-export-hidden
            value={userPageSize || ''}
            onChange={e => handlePageSizeChange(e.target.value)}
            aria-label={t('common.pagination.page_size')}
            className="hidden @xs:block text-[10px] border border-surface-200 dark:border-dark-surface-100 rounded-sm px-1 py-0.5 bg-white dark:bg-dark-surface-200 text-slate-600 dark:text-slate-300"
          >
            <option value="0">{t('common.pagination.auto')}</option>
            <option value="10">10</option>
            <option value="20">20</option>
            <option value="50">50</option>
            <option value="100">100</option>
            <option value="500">500</option>
          </select>
        </div>
        {/* Zoom controls */}
        <div data-export-hidden className="hidden @lg:flex items-center gap-1">
          <button
            onClick={() => setZoom(z => Math.max(50, z - 10))}
            disabled={zoom <= 50}
            className="p-0.5 rounded-sm hover:bg-surface-100 dark:hover:bg-dark-surface-100 disabled:opacity-30 text-slate-500"
            title={t('charts.zoom_out')}
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span
            className="text-[10px] text-slate-400 min-w-[32px] text-center cursor-pointer"
            onClick={() => setZoom(100)}
            title={t('charts.zoom_reset')}
          >
            {zoom}%
          </span>
          <button
            onClick={() => setZoom(z => Math.min(200, z + 10))}
            disabled={zoom >= 200}
            className="p-0.5 rounded-sm hover:bg-surface-100 dark:hover:bg-dark-surface-100 disabled:opacity-30 text-slate-500"
            title={t('charts.zoom_in')}
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          {allRows.length > 0 && (
            <>
              <button
                data-export-hidden
                onClick={() => downloadCsv(exported(), filename)}
                className="text-[10px] px-1.5 py-0.5 rounded-sm hover:bg-surface-100 dark:hover:bg-dark-surface-100 text-slate-500 dark:text-slate-400 flex items-center gap-0.5"
                title={t('common.export_csv')}
              >
                <Download className="w-3 h-3" /> CSV
              </button>
              <button
                data-export-hidden
                onClick={() => downloadXlsx([{ ...exported(), title }], filename)}
                className="text-[10px] px-1.5 py-0.5 rounded-sm hover:bg-surface-100 dark:hover:bg-dark-surface-100 text-slate-500 dark:text-slate-400 flex items-center gap-0.5"
                title={t('common.export_excel')}
              >
                <Download className="w-3 h-3" /> Excel
              </button>
            </>
          )}
          {totalPages > 1 && (
            <>
              <button
                onClick={() => goTo(safeePage - 1)}
                disabled={safeePage === 0}
                className="p-0.5 rounded-sm hover:bg-surface-100 dark:hover:bg-dark-surface-100 disabled:opacity-30"
              >
                <ChevronLeft className="w-4 h-4 text-slate-500" />
              </button>
              <span className="text-xs text-slate-500 dark:text-slate-400 min-w-[60px] text-center">
                {t('common.pagination.page_of', { current: safeePage + 1, total: totalPages })}
              </span>
              <button
                onClick={() => goTo(safeePage + 1)}
                disabled={safeePage >= totalPages - 1}
                className="p-0.5 rounded-sm hover:bg-surface-100 dark:hover:bg-dark-surface-100 disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4 text-slate-500" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
