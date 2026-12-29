import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import type { WidgetData } from '@/types'
import NumberInput from '@/components/common/NumberInput'
import OptionPicker from '@/components/reports/OptionPicker'
import DateRangeField from '@/components/reports/DateRangeField'
import { parseJson } from '@/utils/safeJson'

interface FilterConfig {
  filterColumn?: string
  filterType?: 'select' | 'multi_select' | 'text' | 'number_range' | 'date_range'
  placeholder?: string
}

interface Props {
  data: WidgetData
  title?: string
  chartConfig?: string
  /** Applied parameter values of the report: the control shows them */
  params?: Record<string, unknown>
  /** The parameter named after the column must have a value */
  required?: boolean
  onApplyFilter?: (values: Record<string, string>) => void
}

const textOf = (value: unknown) => value === null || value === undefined ? '' : String(value)

/**
 * A filter on the page of the report. The value goes to the report parameter named after the column (:city),
 * several values as one string "a,b"; the ends of a range go to :column_from and :column_to.
 */
export default function FilterWidget({ data, title, chartConfig, params = {}, required = false, onApplyFilter }: Props) {
  const { t } = useTranslation()
  const config = useMemo(() => parseJson<FilterConfig>(chartConfig, {}), [chartConfig])
  const column = config.filterColumn || data.columns[0]
  const type = config.filterType || 'select'

  const options = useMemo(() => {
    if (!column) return []
    return [...new Set(data.rows.map(row => textOf(row[column])))].filter(Boolean)
  }, [data.rows, column])

  if (!column) {
    return <div className="h-full flex items-center justify-center text-slate-400 text-sm">{t('filters.no_column')}</div>
  }

  const isRange = type === 'number_range' || type === 'date_range'
  const applied = textOf(params[column])
  const label = title || column
  const range = {
    from: textOf(params[`${column}_from`]),
    to: textOf(params[`${column}_to`]),
    onApply: (from: string, to: string) => onApplyFilter?.({ [`${column}_from`]: from, [`${column}_to`]: to }),
  }
  const hint = isRange ? t('filters.range_hint', { from: `${column}_from`, to: `${column}_to` }) : undefined

  return (
    <div className="h-full [container-type:size]">
      {/* In a widget of one row the name stands beside the control: above it there is no room */}
      <div className="h-full flex flex-col justify-center gap-1 [@container(max-height:57px)]:flex-row [@container(max-height:57px)]:items-center [@container(max-height:57px)]:gap-2">
        <p className="shrink-0 truncate text-xs font-medium text-slate-600 dark:text-slate-400 [@container(max-height:57px)]:max-w-[35%]" title={hint ?? label}>{label}</p>
        <div className="[@container(max-height:57px)]:flex-1 min-w-0">
          {type === 'text' ? (
            <TextFilter value={applied} placeholder={config.placeholder} label={label}
              onApply={v => onApplyFilter?.({ [column]: v })} />
          ) : type === 'date_range' ? (
            <DateRangeField {...range} emptyLabel={config.placeholder || t('common.all')} ariaLabel={label} />
          ) : type === 'number_range' ? (
            <NumberRange {...range} label={label} />
          ) : (
            <OptionPicker
              options={options}
              value={type === 'multi_select' ? applied.split(',').map(v => v.trim()).filter(Boolean) : applied ? [applied] : []}
              onChange={next => onApplyFilter?.({ [column]: next.join(',') })}
              multiple={type === 'multi_select'}
              applyOnClose
              required={required}
              emptyLabel={config.placeholder || t('common.all')}
              ariaLabel={label}
            />
          )}
        </div>
      </div>
    </div>
  )
}

// The field keeps what is being typed and takes a value applied elsewhere
function useAppliedValue(applied: string) {
  const [text, setText] = useState(applied)
  const [seen, setSeen] = useState(applied)
  if (seen !== applied) {
    setSeen(applied)
    setText(applied)
  }
  return [text, setText] as const
}

function TextFilter({ value, placeholder, label, onApply }: {
  value: string; placeholder?: string; label: string; onApply: (value: string) => void
}) {
  const { t } = useTranslation()
  const [text, setText] = useAppliedValue(value)
  const apply = (next: string) => { if (next !== value) onApply(next) }
  return (
    <div className="relative">
      <input
        className="input h-[38px] pe-8"
        value={text}
        placeholder={placeholder || t('filters.enter_value')}
        aria-label={label}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') apply(text.trim()) }}
        onBlur={() => apply(text.trim())}
      />
      {text && <ClearButton onClick={() => { setText(''); apply('') }} />}
    </div>
  )
}

function NumberRange({ from, to, label, onApply }: {
  from: string; to: string; label: string; onApply: (from: string, to: string) => void
}) {
  const { t } = useTranslation()
  const [low, setLow] = useAppliedValue(from)
  const [high, setHigh] = useAppliedValue(to)

  // The ends typed the other way round are put in order
  const apply = (a: string, b: string) => {
    const swapped = a !== '' && b !== '' && Number(a) > Number(b)
    const [first, last] = swapped ? [b, a] : [a, b]
    if (swapped) { setLow(first); setHigh(last) }
    if (first !== from || last !== to) onApply(first, last)
  }

  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}
      onKeyDown={e => { if (e.key === 'Enter') apply(low, high) }}
      // Leaving the pair applies it, moving between its two fields does not
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) apply(low, high) }}>
      <NumberInput value={low} onChange={setLow} placeholder={t('filters.from')} className="input h-[38px] flex-1 min-w-0 px-2" />
      <NumberInput value={high} onChange={setHigh} placeholder={t('filters.to')} className="input h-[38px] flex-1 min-w-0 px-2" />
      {(low || high) && (
        <button type="button" onClick={() => { setLow(''); setHigh(''); apply('', '') }} title={t('common.clear')} aria-label={t('common.clear')}
          className="shrink-0 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  )
}

function ClearButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation()
  return (
    <button type="button" onMouseDown={e => e.preventDefault()} onClick={onClick} title={t('common.clear')} aria-label={t('common.clear')}
      className="absolute end-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
      <X className="w-4 h-4" />
    </button>
  )
}
