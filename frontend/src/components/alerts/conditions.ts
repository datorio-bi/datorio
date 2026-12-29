import type { TFunction } from 'i18next'
import type { DataAlert } from '@/types'
import { formatNumber } from '@/components/common/dates'

export const CONDITION_TYPES: DataAlert['conditionType'][] = ['THRESHOLD', 'ROW_COUNT', 'CHANGE_PERCENT', 'ANOMALY']
export const OPERATORS: DataAlert['operator'][] = ['GT', 'GTE', 'LT', 'LTE', 'EQ', 'NEQ', 'BETWEEN']
export const DEFAULT_DEVIATIONS = 3

/** "Every 15 minutes", "Every hour", "Every 2 days" */
export function intervalText(minutes: number, t: TFunction): string {
  const [unit, count] = minutes % 1440 === 0 ? ['day', minutes / 1440] : minutes % 60 === 0 ? ['hour', minutes / 60] : ['minute', minutes]
  return count === 1 ? t(`alerts.each_${unit}`) : t(`alerts.every_${unit}`, { count })
}

/** The condition in words, e.g. "total is greater than 100" */
export function conditionText(alert: DataAlert, t: TFunction): string {
  const low = formatNumber(alert.thresholdValue, 6)
  if (alert.conditionType === 'ANOMALY') {
    return t('alerts.text.anomaly', { field: alert.fieldName, value: low || DEFAULT_DEVIATIONS })
  }
  const percent = alert.conditionType === 'CHANGE_PERCENT' ? '%' : ''
  const limit = alert.operator === 'BETWEEN'
    ? t('alerts.text.between', { low: low + percent, high: formatNumber(alert.thresholdHigh, 6) + percent })
    : `${t(`alerts.op.${alert.operator}`)} ${low}${percent}`
  if (alert.conditionType === 'ROW_COUNT') return t('alerts.text.row_count', { limit })
  if (alert.conditionType === 'CHANGE_PERCENT') return t('alerts.text.change', { field: alert.fieldName, limit })
  return t('alerts.text.threshold', { field: alert.fieldName, limit })
}
