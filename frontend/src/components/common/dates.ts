import i18n from '@/i18n'
import { formatLocale } from '@/utils/formatLocale'

type DateInput = string | number | Date | null | undefined

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

// The format chosen in the header, otherwise the language of the interface
const locale = () => formatLocale ?? i18n.language

export function formatDate(value: DateInput): string {
  const date = toDate(value)
  return date ? new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(date) : ''
}

export function formatDateTime(value: DateInput, timeZone?: string): string {
  const date = toDate(value)
  if (!date) return ''
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }
  try {
    return new Intl.DateTimeFormat(locale(), { ...options, timeZone }).format(date)
  } catch {
    return new Intl.DateTimeFormat(locale(), options).format(date)
  }
}

const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60],
]

/** "5 minutes ago", "in 2 hours" in the language of the interface */
export function formatRelative(value: DateInput): string {
  const date = toDate(value)
  if (!date) return ''
  const seconds = Math.round((date.getTime() - Date.now()) / 1000)
  const format = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' })
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit)
  }
  return format.format(0, 'minute')
}

export function formatNumber(value: number | null | undefined, digits = 2): string {
  return value === null || value === undefined
    ? '' : value.toLocaleString(locale(), { maximumFractionDigits: digits })
}
