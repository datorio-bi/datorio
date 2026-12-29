import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { useDesignerStore } from '@/store/useDesignerStore'
import type { DesignerWidget } from '../model'
import { AddButton, ColorButton, Nested, NumberField, Row, Select, Toggle, control, iconButton } from '../ui'

export interface SettingsProps {
  widget: DesignerWidget
  /** Columns and a sample of rows of its query */
  columns: string[]
  rows: Record<string, unknown>[]
}

export type Config = Record<string, unknown>

/** Writes settings of the widget; undefined removes one */
export const useConfig = (widget: DesignerWidget) => ({
  cc: widget.chartConfig,
  set: (patch: Config) => useDesignerStore.getState().setConfig(widget.id, patch),
})

export const str = (value: unknown, fallback = '') => typeof value === 'string' && value ? value : fallback
export const num = (value: unknown): number | undefined => value === null || value === undefined || value === '' || Number.isNaN(Number(value)) ? undefined : Number(value)
export const names = (value: unknown): string[] => Array.isArray(value) ? value.map(String) : []

const inRange = (value: number | undefined, min: number, max: number) => value === undefined ? undefined : Math.max(min, Math.min(max, value))
export const digits = (value: number | undefined) => inRange(value === undefined ? undefined : Math.round(value), 0, 6)

/** Columns whose values in the sample are numbers */
export function numericColumns(columns: string[], rows: Config[]): string[] {
  return columns.filter(c => {
    const values = rows.map(r => r[c]).filter(v => v !== null && v !== undefined && v !== '')
    return values.length > 0 && values.every(v => typeof v !== 'boolean' && Number.isFinite(Number(v)))
  })
}

export const distinct = (rows: Config[], column: string | undefined): string[] =>
  column ? [...new Set(rows.map(r => r[column]).filter(v => v !== null && v !== undefined && String(v).trim() !== '').map(String))].slice(0, 200) : []

const CURRENCIES = [
  ['USD', '$'], ['EUR', '€'], ['GBP', '£'], ['RUB', '₽'], ['CNY', '¥'], ['JPY', '¥'],
  ['KRW', '₩'], ['INR', '₹'], ['BRL', 'R$'], ['CHF', 'Fr'], ['CAD', 'C$'], ['AUD', 'A$'],
] as const

export function CurrencySelect({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const { t } = useTranslation()
  const known = CURRENCIES.some(([code]) => code === value)
  return (
    <Select
      label={t('designer.currency')} value={value} onChange={onChange}
      choices={[...(known ? [] : [{ value, label: value }]), ...CURRENCIES.map(([code, sign]) => ({ value: code as string, label: `${code} (${sign})` }))]}
    />
  )
}

/** Format, currency and decimals of the values of an axis. `suffix` is "Right" for the right axis. */
export function ValueFormat({ cc, set, suffix = '', label }: { cc: Config; set: (patch: Config) => void; suffix?: string; label: string }) {
  const { t } = useTranslation()
  const format = str(cc[`yAxisFormat${suffix}`], 'plain')
  return (
    <>
      <Row label={label}>
        <Select
          label={label} value={format} onChange={v => set({ [`yAxisFormat${suffix}`]: v === 'plain' ? undefined : v })}
          choices={['plain', 'thousands', 'millions', 'billions', 'currency', 'percent'].map(v => ({ value: v, label: t(`designer.axis_format.${v}`) }))}
        />
      </Row>
      {format === 'currency' && (
        <Row label={t('designer.currency')}>
          <CurrencySelect value={str(cc[`yAxisCurrency${suffix}`], 'USD')} onChange={v => set({ [`yAxisCurrency${suffix}`]: v })} />
        </Row>
      )}
      <Row label={t('designer.data_label_decimals')}>
        <NumberField value={num(cc[`yAxisDecimals${suffix}`])} placeholder={t('designer.kpi_decimals_placeholder')} onChange={v => set({ [`yAxisDecimals${suffix}`]: digits(v) })} />
      </Row>
    </>
  )
}

export function AxisMinimum({ cc, set, suffix = '' }: { cc: Config; set: (patch: Config) => void; suffix?: string }) {
  const { t } = useTranslation()
  const key = `yAxisMin${suffix}`
  return (
    <Row label={t('designer.y_axis_min')}>
      <Select
        label={t('designer.y_axis_min')} value={str(cc[key], 'zero')} onChange={v => set({ [key]: v === 'zero' ? undefined : v })}
        choices={[{ value: 'zero', label: t('designer.y_axis_min.zero') }, { value: 'auto', label: t('designer.y_axis_min.auto') }]}
      />
    </Row>
  )
}

/** Which points have labels, and how the labels look. The same keys are used by a chart and by one layer. */
export function LabelSettings({ values, set, inline, defaultDecimals }: {
  values: Config; set: (patch: Config) => void; inline: boolean; defaultDecimals: number
}) {
  const { t } = useTranslation()
  const mode = str(values.dataLabelMode, 'all')
  return (
    <>
      <Row label={t('designer.data_labels_shown')}>
        <Select
          label={t('designer.data_labels_shown')} value={mode} onChange={v => set({ dataLabelMode: v === 'all' ? undefined : v })}
          choices={[
            { value: 'all', label: t('designer.label_mode.all') }, { value: 'first', label: t('designer.label_mode.first_n') },
            { value: 'last', label: t('designer.label_mode.last_n') }, { value: 'min_max', label: t('designer.label_mode.min_max') },
          ]}
        />
      </Row>
      {(mode === 'first' || mode === 'last') && (
        <Row label={t('designer.label_count_placeholder')}>
          <NumberField value={num(values.dataLabelCount)} placeholder="3" onChange={v => set({ dataLabelCount: v && v >= 1 ? Math.round(v) : undefined })} />
        </Row>
      )}
      <LabelNumbers values={values} set={set} defaultDecimals={defaultDecimals} />
      <Row label={t('designer.data_label_rotation')}>
        <Select
          label={t('designer.data_label_rotation')} value={String(num(values.dataLabelRotation) ?? 0)} onChange={v => set({ dataLabelRotation: Number(v) || undefined })}
          choices={['0', '-45', '45', '-90'].map(v => ({ value: v, label: `${v}°` }))}
        />
      </Row>
      <Toggle label={t('designer.data_label_boxed')} checked={!!values.dataLabelBoxed} onChange={on => set({ dataLabelBoxed: on || undefined })} />
      {!inline && (
        <>
          <Toggle label={t('designer.data_label_spread')} checked={!!values.dataLabelSpread} onChange={on => set({ dataLabelSpread: on || undefined })} />
          <Toggle
            label={t('designer.data_label_fixed_space')} hint={t('designer.data_label_fixed_space_hint')}
            checked={values.dataLabelTopSpacingMode === 'fixed'} onChange={on => set({ dataLabelTopSpacingMode: on ? 'fixed' : undefined })}
          />
        </>
      )}
    </>
  )
}

/** Decimals, separator and size of the numbers in labels */
export function LabelNumbers({ values, set, defaultDecimals }: { values: Config; set: (patch: Config) => void; defaultDecimals: number }) {
  const { t } = useTranslation()
  return (
    <>
      <Row label={t('designer.data_label_decimals')}>
        <NumberField value={num(values.dataLabelDecimals)} placeholder={String(defaultDecimals)} onChange={v => set({ dataLabelDecimals: digits(v) })} />
      </Row>
      <Row label={t('designer.font_size')}>
        <NumberField value={num(values.dataLabelFontSize)} placeholder="10" unit="px" onChange={v => set({ dataLabelFontSize: v })} />
      </Row>
      <Toggle label={t('designer.data_label_thousands_sep')} checked={values.dataLabelThousandsSep !== false} onChange={on => set({ dataLabelThousandsSep: on ? undefined : false })} />
    </>
  )
}

export function LabelPosition({ value, onChange }: { value: string; onChange: (position: string | undefined) => void }) {
  const { t } = useTranslation()
  return (
    <Row label={t('designer.data_label_position')}>
      <Select
        label={t('designer.data_label_position')} value={value === 'inline' ? 'inline' : 'top'} onChange={onChange}
        choices={[{ value: 'top', label: t('designer.data_label_position.top') }, { value: 'inline', label: t('designer.data_label_position.inline') }]}
      />
    </Row>
  )
}

interface ThresholdLine { value: number | string; color?: string; label?: string; style?: string }

export function ThresholdLines({ lines, onChange }: { lines: unknown; onChange: (lines: ThresholdLine[] | undefined) => void }) {
  const { t } = useTranslation()
  const list = Array.isArray(lines) ? lines as ThresholdLine[] : []
  const change = (next: ThresholdLine[]) => onChange(next.length > 0 ? next : undefined)
  const patch = (i: number, p: Partial<ThresholdLine>) => change(list.map((l, j) => j === i ? { ...l, ...p } : l))
  return (
    <Row label={t('designer.chart_threshold_lines')} stacked>
      <div className="space-y-2">
        {list.map((line, i) => (
          <div key={i} className="p-2 space-y-1.5 rounded-lg border border-surface-200 dark:border-dark-surface-100">
            <div className="flex items-center gap-1.5">
              <ColorButton value={line.color} onChange={color => patch(i, { color })} />
              <div className="flex-1 min-w-0"><NumberField value={num(line.value)} placeholder={t('designer.chart_threshold_value')} onChange={value => patch(i, { value: value ?? 0 })} /></div>
              <Select
                label={t('designer.line_style')} value={str(line.style, 'dashed')} onChange={style => patch(i, { style })} className="w-28!"
                choices={['solid', 'dashed', 'dotted'].map(v => ({ value: v, label: t(`designer.chart_threshold_style.${v}`) }))}
              />
              <button type="button" onClick={() => change(list.filter((_, j) => j !== i))} title={t('common.delete')} aria-label={t('common.delete')} className={iconButton}><X className="w-4 h-4" /></button>
            </div>
            <input value={line.label ?? ''} onChange={e => patch(i, { label: e.target.value || undefined })} placeholder={t('designer.chart_threshold_label')} aria-label={t('designer.chart_threshold_label')} className={control} />
          </div>
        ))}
        <AddButton label={t('designer.chart_add_threshold')} onClick={() => change([...list, { value: 0, color: '#94a3b8', style: 'dashed' }])} />
      </div>
    </Row>
  )
}

export function MinMaxMarks({ value, onChange }: { value: unknown; onChange: (value: { min: boolean; max: boolean } | undefined) => void }) {
  const { t } = useTranslation()
  const flags = value && typeof value === 'object' ? { min: false, max: false, ...value } : { min: !!value, max: !!value }
  const change = (patch: Partial<typeof flags>) => {
    const next = { ...flags, ...patch }
    onChange(next.min || next.max ? next : undefined)
  }
  return (
    <>
      <Toggle label={t('designer.mark_max')} checked={flags.max} onChange={max => change({ max })} />
      <Toggle label={t('designer.mark_min')} checked={flags.min} onChange={min => change({ min })} />
    </>
  )
}

/** Steps or a gradient for a set of colour stops */
export function ColorMode({ value, onChange }: { value: 'step' | 'gradient'; onChange: (mode: 'step' | 'gradient') => void }) {
  const { t } = useTranslation()
  return (
    <Row label={t('designer.kpi_color_mode')}>
      <Select
        label={t('designer.kpi_color_mode')} value={value} onChange={onChange}
        choices={[{ value: 'step', label: t('designer.kpi_color_mode.step') }, { value: 'gradient', label: t('designer.kpi_color_mode.gradient') }]}
      />
    </Row>
  )
}

export const TextInput = ({ value, onChange, placeholder, label, mono }: {
  value: unknown; onChange: (value: string) => void; placeholder?: string; label: string; mono?: boolean
}) => (
  <input value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={label} spellCheck={!mono} className={mono ? `${control} font-mono` : control} />
)

/** A switch with its own settings under it */
export function Feature({ label, hint, on, onChange, children }: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void; children?: ReactNode }) {
  return (
    <div className="space-y-2">
      <Toggle label={label} hint={hint} checked={on} onChange={onChange} />
      {on && children && <Nested>{children}</Nested>}
    </div>
  )
}
