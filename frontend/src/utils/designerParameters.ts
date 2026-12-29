import type { ReportParameter } from '@/types'
import { extractSqlParams } from '@/components/sql/sqlText'
import { defaultValueOf, rangeValues } from './reportParams'

type ParameterLike = Pick<ReportParameter, 'name' | 'paramType' | 'defaultValue'>

/** Default values of the filters as the viewer sends them when a report is opened */
export function designerParameterValues(parameters: ParameterLike[]): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const parameter of parameters) {
    const p = { ...parameter, name: parameter.name.trim(), isRequired: false }
    if (!p.name) continue
    const value = defaultValueOf(p)
    if (p.paramType === 'DATE_RANGE') Object.assign(values, rangeValues(p, value))
    else if (value === '') values[p.name] = ''
    else if (p.paramType === 'NUMBER') values[p.name] = Number.isNaN(Number(value)) ? value : Number(value)
    else if (p.paramType === 'BOOLEAN') values[p.name] = value === 'true'
    else values[p.name] = value
  }
  return values
}

/** Values for the parameters of one query: the mapping of the widget first, null for a name without a filter */
export function queryParameterValues(
  sql: string, parameters: ParameterLike[], mapping: Record<string, string> = {},
): Record<string, unknown> {
  const all = designerParameterValues(parameters)
  return Object.fromEntries(extractSqlParams(sql).map(name => {
    const source = mapping[name]
    return [name, (source !== undefined && source in all ? all[source] : all[name]) ?? null]
  }))
}
