import { Calendar, Hash, Type, type LucideIcon } from 'lucide-react'
import type { ModelFieldItem, ModelFieldRequest } from '@/api/modeling'

export const ROLES = ['DIMENSION', 'TIME_DIMENSION', 'MEASURE']
export const AGGREGATIONS = ['SUM', 'AVG', 'COUNT', 'COUNT_DISTINCT', 'MIN', 'MAX']
export const JOIN_TYPES = ['LEFT', 'INNER', 'RIGHT', 'FULL']
export const DATA_TYPES = ['string', 'number', 'date', 'timestamp', 'boolean']

export const ROLE_ICONS: Record<string, LucideIcon> = { DIMENSION: Type, MEASURE: Hash, TIME_DIMENSION: Calendar }
export const ROLE_COLORS: Record<string, string> = {
  DIMENSION: 'text-blue-600 bg-blue-50 dark:text-blue-400 dark:bg-blue-900/30',
  MEASURE: 'text-emerald-600 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-900/30',
  TIME_DIMENSION: 'text-amber-600 bg-amber-50 dark:text-amber-400 dark:bg-amber-900/30',
}

export function fieldRequest(field: ModelFieldItem, patch: Partial<ModelFieldRequest>): ModelFieldRequest {
  const { columnName, fieldRole, label, description, dataType, aggregation, expression, format, hidden, sortOrder } = field
  const next = { columnName, fieldRole, label, description, dataType, aggregation, expression, format, hidden, sortOrder, ...patch }
  return { ...next, aggregation: next.fieldRole === 'MEASURE' ? next.aggregation || 'SUM' : null }
}

export const OPERATORS = ['EQ', 'NEQ', 'GT', 'GTE', 'LT', 'LTE', 'BETWEEN', 'IN', 'LIKE', 'IS_NULL', 'IS_NOT_NULL']
export const WITHOUT_VALUE = ['IS_NULL', 'IS_NOT_NULL']

export interface FilterState {
  key: number
  fieldId: number
  operator: string
  /** One value, two for BETWEEN, any number for IN */
  values: string[]
}

/** A text can be searched, a total cannot */
export function operatorsOf(field: ModelFieldItem): string[] {
  const text = field.fieldRole !== 'MEASURE' && (!field.dataType || field.dataType === 'string')
  if (field.fieldRole !== 'MEASURE' && field.dataType === 'boolean') return ['EQ', 'NEQ', ...WITHOUT_VALUE]
  return OPERATORS.filter(o => text || o !== 'LIKE')
}

export function isComplete(filter: FilterState): boolean {
  if (WITHOUT_VALUE.includes(filter.operator)) return true
  const filled = filter.values.filter(v => v.trim() !== '')
  return filter.operator === 'BETWEEN' ? filled.length === 2 : filled.length > 0
}

/** Kind of the values a filter compares with; a total is a number whatever its column holds */
export function valueType(field: ModelFieldItem): string {
  const total = field.fieldRole === 'MEASURE' && !['MIN', 'MAX'].includes(field.aggregation ?? '')
  return total ? 'number' : field.dataType ?? 'string'
}

export function filterRequest({ operator, values }: FilterState, field: ModelFieldItem) {
  const base = { fieldId: field.id, operator }
  if (WITHOUT_VALUE.includes(operator)) return base
  // The browser gives 2026-01-31T10:00, not every database reads it
  const sent = values.map(v => v.trim()).filter(Boolean).map(v => (valueType(field) === 'timestamp' && v.length === 16 ? `${v.replace('T', ' ')}:00` : v))
  return operator === 'IN' || operator === 'BETWEEN' ? { ...base, values: sent } : { ...base, value: sent[0] }
}
