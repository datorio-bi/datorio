import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import type { ModelFieldItem } from '@/api/modeling'
import ListInput from '@/components/common/ListInput'
import { isComplete, operatorsOf, valueType, WITHOUT_VALUE, type FilterState } from './fields'

interface Props {
  filter: FilterState
  field: ModelFieldItem
  /** Marks an empty value after an attempt to run the query */
  checked: boolean
  onChange: (patch: Partial<FilterState>) => void
  onRemove: () => void
}

const INPUT_TYPES: Record<string, string> = { number: 'number', date: 'date', timestamp: 'datetime-local' }

export default function FilterRow({ filter, field, checked, onChange, onRemove }: Props) {
  const { t } = useTranslation()
  const { operator, values } = filter
  const type = valueType(field)

  const input = (index: number, label: string) => (
    <input type={INPUT_TYPES[type] ?? 'text'} step="any" className="input flex-1 min-w-32" aria-label={label} placeholder={label} value={values[index] ?? ''}
      onChange={e => onChange({ values: index === 0 ? [e.target.value, values[1] ?? ''] : [values[0] ?? '', e.target.value] })} />
  )

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-40 truncate text-sm text-slate-700 dark:text-slate-300" title={field.label}>{field.label}</span>
      <select value={operator} className="input w-auto!" aria-label={t('models.condition')} onChange={e => {
        // One value and a list are typed differently, the first value is kept
        const keep = e.target.value !== 'IN' && operator !== 'IN'
        onChange({ operator: e.target.value, values: keep ? values : values.slice(0, 1).filter(Boolean) })
      }}>
        {operatorsOf(field).map(o => <option key={o} value={o}>{t(`models.op.${o}`)}</option>)}
      </select>
      {WITHOUT_VALUE.includes(operator) ? <span className="flex-1" />
        : operator === 'IN' ? <ListInput className="input flex-1 min-w-32 w-auto!" value={values} onChange={next => onChange({ values: next })} placeholder={t('models.values_hint')} />
          : type === 'boolean' ? (
            <select className="input flex-1 min-w-32" aria-label={t('models.value')} value={values[0] ?? ''} onChange={e => onChange({ values: [e.target.value] })}>
              <option value="" disabled>{t('common.choose')}</option>
              <option value="true">{t('common.yes')}</option>
              <option value="false">{t('common.no')}</option>
            </select>
          ) : operator === 'BETWEEN' ? <>{input(0, t('models.value_from'))}{input(1, t('models.value_to'))}</>
            : input(0, t('models.value'))}
      <button type="button" onClick={onRemove} className="btn-ghost p-1.5" title={t('models.remove_filter')} aria-label={t('models.remove_filter')}><X className="w-4 h-4" /></button>
      {checked && !isComplete(filter) && <span className="w-full text-xs text-red-600 dark:text-red-400">{t(operator === 'BETWEEN' ? 'models.two_values_required' : 'models.value_required')}</span>}
    </div>
  )
}
