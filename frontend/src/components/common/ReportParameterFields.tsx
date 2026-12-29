import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { controlsApi } from '@/api/controls'
import type { ReportParameter } from '@/types'
import Field from './Field'

interface Props {
  reportId: number
  parameters: ReportParameter[]
  /** Only the filled parameters; the others keep the default of the report */
  values: Record<string, string>
  onChange: (values: Record<string, string>) => void
}

const INPUT_TYPES: Record<string, string> = { DATE: 'date', NUMBER: 'number' }

/** Fixed values of report parameters, for a schedule or an embed link */
export default function ReportParameterFields({ reportId, parameters, values, onChange }: Props) {
  const { t } = useTranslation()
  const [options, setOptions] = useState<Record<string, string[]>>({})

  useEffect(() => {
    let stale = false
    controlsApi.getParameterControls(reportId).then(controls => {
      for (const c of controls.filter(item => item.optionsQuery)) {
        controlsApi.loadOptions(reportId, c.parameterName)
          .then(r => { if (!stale) setOptions(prev => ({ ...prev, [c.parameterName]: r.options })) })
          .catch(() => { /* suggestions only: the value can be typed */ })
      }
    }).catch(() => { /* suggestions only: the value can be typed */ })
    return () => { stale = true }
  }, [reportId])

  const set = (name: string, value: string) => {
    const next = { ...values }
    if (value === '') delete next[name]
    else next[name] = value
    onChange(next)
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {parameters.map(p => {
        const several = p.paramType === 'MULTI_SELECT'
        const byDefault = p.defaultValue ? t('common.param_default', { value: p.defaultValue }) : t('common.param_no_default')
        const list = `param-${reportId}-${p.name}`
        return (
          <Field key={p.name} label={p.label || p.name} required={p.isRequired && !p.defaultValue}
            hint={several ? `${t('common.param_several')} ${byDefault}` : byDefault}>
            {p.paramType === 'BOOLEAN' ? (
              <select className="input" value={values[p.name] ?? ''} onChange={e => set(p.name, e.target.value)}>
                <option value="">-</option>
                <option value="true">{t('common.yes')}</option>
                <option value="false">{t('common.no')}</option>
              </select>
            ) : (
              <>
                <input className="input dark:[color-scheme:dark]" type={INPUT_TYPES[p.paramType] ?? 'text'} step="any"
                  list={options[p.name] && !several ? list : undefined}
                  value={values[p.name] ?? ''} onChange={e => set(p.name, e.target.value)} />
                {options[p.name] && !several && (
                  <datalist id={list}>{options[p.name].slice(0, 500).map(o => <option key={o} value={o} />)}</datalist>
                )}
              </>
            )}
          </Field>
        )
      })}
    </div>
  )
}
