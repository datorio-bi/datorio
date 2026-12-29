import type { TooltipConfigItem, TooltipFieldDef } from '@/api/visualization'
import { formatLocale } from '@/utils/formatLocale'
import { escapeHtml, safeColor, sanitizeHtml } from '@/utils/sanitizeHtml'
import { toNumber } from '@/utils/toFiniteNumber'

type Row = Record<string, unknown>

/** What ECharts passes to a tooltip formatter for one element */
interface TooltipItem {
  name?: string
  value?: unknown
  seriesName?: string
  color?: unknown
  data?: unknown
  dataIndex?: number
}

/**
 * Build an ECharts tooltip configuration from TooltipConfigItem.
 * Returns tooltip option to merge into chart options.
 */
export function buildRichTooltip(
  config: TooltipConfigItem, trigger: 'axis' | 'item' = 'axis', rows: Row[] = [],
): { tooltip: Record<string, unknown> } {
  if (!config.isEnabled) return { tooltip: { show: false } }

  // Custom HTML template
  if (config.htmlTemplate) {
    const template = config.htmlTemplate
    return {
      tooltip: {
        trigger,
        confine: true,
        formatter: (params: TooltipItem | TooltipItem[]) => {
          const item = Array.isArray(params) ? params[0] : params
          if (!item) return ''
          // Placeholders: {name}, {value}, {seriesName}, {field_name}
          return sanitizeHtml(template.replace(/\{([^{}]+)\}/g, (match, field: string) => {
            const value = field === 'name' ? item.name ?? '' : field === 'seriesName' ? item.seriesName ?? '' : getFieldValue(item, field)
            return value === undefined ? match : escapeHtml(value)
          }))
        },
      },
    }
  }

  // Structured rich tooltip
  return {
    tooltip: {
      trigger,
      confine: true,
      formatter: (params: TooltipItem | TooltipItem[]) => {
        const items = Array.isArray(params) ? params : [params]
        if (items.length === 0) return ''

        const parts: string[] = []

        // Title
        if (config.showTitle) {
          const title = config.titleField ? getFieldValue(items[0], config.titleField) : items[0].name
          parts.push(`<div style="font-weight:600;margin-bottom:4px;font-size:13px">${escapeHtml(title)}</div>`)
        }

        // Configured fields, or all series when there are none
        const seen = new Set<string>()
        items.forEach(item => {
          if (config.fields.length === 0) {
            const value = getFieldValue(item, 'value')
            parts.push(line(item.color, item.seriesName, value === null || value === undefined ? '-' : String(value)))
            return
          }
          config.fields.forEach(def => {
            const value = getFieldValue(item, def.field)
            if (value === undefined || value === null) return
            // Series of one row repeat its fields
            const html = line(def.color || item.color, def.label || def.field, formatValue(value, def))
            const key = `${def.field} ${String(value)}`
            if (def.field !== 'value' && def.field !== 'seriesName' && seen.has(key)) return
            seen.add(key)
            parts.push(html)
          })
        })

        if (config.showSparkline && config.sparklineField) {
          parts.push(sparkline(rows.map(r => toNumber(r[config.sparklineField!])), items[0].dataIndex))
        }

        return `<div style="padding:2px 0">${parts.join('')}</div>`
      },
    },
  }
}

function line(color: unknown, label: unknown, value: string): string {
  return `<div style="display:flex;align-items:center;gap:6px;margin:2px 0">` +
    `<span style="width:8px;height:8px;border-radius:50%;background:${safeColor(color, '#666')};display:inline-block"></span>` +
    `<span style="color:#888;font-size:11px">${escapeHtml(label)}:</span>` +
    `<span style="font-weight:500;font-size:12px">${escapeHtml(value)}</span>` +
    `</div>`
}

/** The column over all rows as a small line with a dot at the row under the pointer */
function sparkline(values: (number | null)[], current: number | undefined): string {
  const points = values.flatMap((v, i) => v === null ? [] : [{ v, i }])
  if (points.length < 2) return ''
  const min = points.reduce((m, p) => Math.min(m, p.v), Infinity)
  const max = points.reduce((m, p) => Math.max(m, p.v), -Infinity)
  const x = (i: number) => (3 + i / (values.length - 1) * 114).toFixed(1)
  const y = (v: number) => (max === min ? 12 : 21 - (v - min) / (max - min) * 18).toFixed(1)
  const dot = points.find(p => p.i === current)
  return `<svg width="120" height="24" viewBox="0 0 120 24" style="display:block;margin-top:6px">` +
    `<polyline fill="none" stroke="#3b82f6" stroke-width="1.5" points="${points.map(p => `${x(p.i)},${y(p.v)}`).join(' ')}"/>` +
    (dot ? `<circle r="2.5" fill="#3b82f6" cx="${x(dot.i)}" cy="${y(dot.v)}"/>` : '') +
    `</svg>`
}

function getFieldValue(item: TooltipItem, field: string): unknown {
  // The element carries the columns of its row, in a custom chart inside sourceRow
  if (item.data && typeof item.data === 'object' && !Array.isArray(item.data)) {
    const data = item.data as Row
    if (field in data) return data[field]
    const row = data.sourceRow as Row | undefined
    if (row && field in row) return row[field]
  }
  if (field === 'value') return item.value
  if (field === 'name') return item.name
  if (field === 'seriesName') return item.seriesName
  return undefined
}

function formatValue(val: unknown, def: TooltipFieldDef): string {
  const prefix = def.prefix || ''
  const suffix = def.suffix || ''
  const num = toNumber(val)

  if (num === null) return `${prefix}${val}${suffix}`

  switch (def.format) {
    case 'number':
      return `${prefix}${num.toLocaleString(formatLocale)}${suffix}`
    case 'percent':
      return `${prefix}${(num * 100).toFixed(1)}%${suffix}`
    case 'currency':
      return `${prefix}$${num.toLocaleString(formatLocale, { minimumFractionDigits: 2 })}${suffix}`
    case 'compact': {
      const size = Math.abs(num)
      if (size >= 1_000_000) return `${prefix}${(num / 1_000_000).toFixed(1)}M${suffix}`
      if (size >= 1_000) return `${prefix}${(num / 1_000).toFixed(1)}K${suffix}`
      return `${prefix}${num}${suffix}`
    }
    default:
      return `${prefix}${val}${suffix}`
  }
}
