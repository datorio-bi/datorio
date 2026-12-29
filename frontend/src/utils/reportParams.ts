import type { ReportParameter } from '@/types'
import { resolveDateToken } from './dateRanges'

/** The ends of a DATE_RANGE parameter reach the queries as :name_from and :name_to; :name is its first day */
export const rangeNames = (name: string) => ({ from: `${name}_from`, to: `${name}_to` })

const text = (value: unknown) => value === null || value === undefined ? '' : String(value)

/** Default value of a parameter as text; both ends of a DATE_RANGE as "from,to" */
export function defaultValueOf(p: ReportParameter): string {
  if (p.paramType !== 'DATE_RANGE') return resolveDateToken(p.defaultValue)
  const [from = '', to = ''] = (p.defaultValue || '').split(',').map(v => resolveDateToken(v))
  return from || to ? `${from},${to}` : ''
}

/** The value of a parameter among the applied ones, or its default when none was applied, as the server takes it */
export function appliedValueOf(p: ReportParameter, applied: Record<string, unknown> | undefined): string {
  if (p.paramType === 'DATE_RANGE') {
    const names = rangeNames(p.name)
    const from = applied?.[names.from] ?? applied?.[p.name]
    const to = applied?.[names.to]
    if (from === undefined && to === undefined) return defaultValueOf(p)
    return text(from) || text(to) ? `${text(from)},${text(to)}` : ''
  }
  const value = applied?.[p.name]
  return value === undefined || value === null ? defaultValueOf(p) : String(value)
}

export function rangeValues(p: ReportParameter, value: string): Record<string, string> {
  const names = rangeNames(p.name)
  const [from = '', to = ''] = value.split(',')
  return { [p.name]: from, [names.from]: from, [names.to]: to }
}

/** The server knows only the whole DATE_RANGE parameter, so the ends of its default are sent with the request */
export function withRangeEnds(parameters: ReportParameter[], applied: Record<string, unknown>): Record<string, unknown> {
  const ranges = parameters.filter(p => p.paramType === 'DATE_RANGE' && !(rangeNames(p.name).from in applied))
  if (ranges.length === 0) return applied
  return Object.assign({}, applied, ...ranges.map(p => rangeValues(p, appliedValueOf(p, applied))))
}

/** The applied values that differ from the defaults: enough for a link that opens the same report */
export function changedParams(parameters: ReportParameter[], applied: Record<string, unknown>): Record<string, string> {
  const byName = new Map(parameters.map(p => [p.name, p]))
  return Object.fromEntries(Object.entries(applied)
    .filter(([name, value]) => {
      if (value === undefined || value === null) return false
      const p = byName.get(name)
      return p ? text(value) !== defaultValueOf(p) : text(value) !== ''
    })
    .map(([name, value]) => [name, String(value)]))
}

/** All values in use: the applied ones and the defaults of the others */
export function effectiveParams(parameters: ReportParameter[], applied: Record<string, unknown>): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const p of parameters) {
    const value = appliedValueOf(p, applied)
    if (p.paramType === 'DATE_RANGE') Object.assign(values, rangeValues(p, value))
    else values[p.name] = value
  }
  return { ...values, ...applied }
}

/** Required parameters with neither an applied value nor a default: the server refuses to render without them */
export function missingRequired(parameters: ReportParameter[], applied: Record<string, unknown>): ReportParameter[] {
  return parameters.filter(p => p.isRequired && (applied[p.name] === undefined || applied[p.name] === null) && !defaultValueOf(p))
}

/**
 * Values set on the page outside the panel (a FILTER widget, a button). A cleared optional parameter is sent
 * empty, which means "all": without it the server would take the default again.
 */
export function patchParams(parameters: ReportParameter[], applied: Record<string, unknown>, patch: Record<string, string>): Record<string, unknown> {
  const next = { ...applied }
  for (const [name, value] of Object.entries(patch)) {
    if (!name) continue
    if (value !== '') { next[name] = value; continue }
    const known = parameters.find(p => p.name === name || (p.paramType === 'DATE_RANGE' && Object.values(rangeNames(p.name)).includes(name)))
    if (known && !known.isRequired) next[name] = ''
    else delete next[name]
  }
  return next
}
