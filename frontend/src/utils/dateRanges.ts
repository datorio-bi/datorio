import { formatLocale } from '@/utils/formatLocale'

/** Dates of report parameters are local calendar dates as yyyy-mm-dd */

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const day = (base: Date, shift: number) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + shift)
const month = (base: Date, shift: number, date = 1) => new Date(base.getFullYear(), base.getMonth() + shift, date)
// Monday of the week, as in ISO weeks
const monday = (base: Date) => day(base, -((base.getDay() + 6) % 7))

export interface DatePreset {
  /** Translation key */
  label: string
  from: string
  to: string
}

const preset = (label: string, from: Date, to: Date): DatePreset => ({ label: `filters.date.${label}`, from: toIsoDate(from), to: toIsoDate(to) })

export function rangePresets(now = new Date()): DatePreset[] {
  return [
    preset('today', now, now),
    preset('yesterday', day(now, -1), day(now, -1)),
    preset('last_7_days', day(now, -6), now),
    preset('last_30_days', day(now, -29), now),
    preset('this_week', monday(now), now),
    preset('last_week', day(monday(now), -7), day(monday(now), -1)),
    preset('this_month', month(now, 0), now),
    preset('last_month', month(now, -1), month(now, 0, 0)),
    preset('this_year', new Date(now.getFullYear(), 0, 1), now),
  ]
}

export function dayPresets(now = new Date()): DatePreset[] {
  const single = (label: string, d: Date) => preset(label, d, d)
  return [
    single('today', now),
    single('yesterday', day(now, -1)),
    single('week_start', monday(now)),
    single('month_start', month(now, 0)),
    single('prev_month_start', month(now, -1)),
    single('year_start', new Date(now.getFullYear(), 0, 1)),
  ]
}

/** Default value of a parameter as the server resolves it: plain text or a date token, "" when none */
export function resolveDateToken(raw: string | undefined, now = new Date()): string {
  const value = (raw || '').trim()
  switch (value.toLowerCase().replace(/^\$\{(.*)\}$|^__(.*)__$/, '$1$2')) {
    case 'today': return toIsoDate(now)
    case 'start_of_year': return toIsoDate(new Date(now.getFullYear(), 0, 1))
    case 'start_of_month': return toIsoDate(month(now, 0))
    case 'end_of_year': return toIsoDate(new Date(now.getFullYear(), 11, 31))
    default: return value
  }
}

const FROM_WORDS: Record<string, string> = { from: 'to', start: 'end', begin: 'end', since: 'until' }

/** Pairs of date parameters that make one period (date_from and date_to, start_date and end_date): by name, both ways */
export function pairDateNames(names: string[]): Record<string, { from: string; to: string }> {
  const known = new Set(names)
  const pairs: Record<string, { from: string; to: string }> = {}
  for (const name of names) {
    const parts = name.split('_')
    const at = parts.findIndex(p => FROM_WORDS[p.toLowerCase()])
    if (at < 0) continue
    const to = parts.map((p, i) => i === at ? FROM_WORDS[p.toLowerCase()] : p).join('_')
    if (!known.has(to)) continue
    pairs[name] = pairs[to] = { from: name, to }
  }
  return pairs
}

/** yyyy-mm-dd in the chosen format, any other text as it is */
export function shownDate(value: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  return parts ? new Date(+parts[1], +parts[2] - 1, +parts[3]).toLocaleDateString(formatLocale) : value
}
