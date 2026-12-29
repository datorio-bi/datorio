import { useTranslation } from 'react-i18next'
import { ColorButton, ColorStops, ColumnSelect, Nested, NumberField, Row, Section, Select, Toggle, type ColorStop } from '../ui'
import { ColorMode, CurrencySelect, TextInput, digits, num, str, useConfig, type SettingsProps } from './shared'

/** Settings of a card with one value */
export default function KpiSettings({ widget, columns }: SettingsProps) {
  const { t } = useTranslation()
  const { cc, set } = useConfig(widget)
  const format = str(cc.format, 'number')
  const stops = Array.isArray(cc.colorStops) ? cc.colorStops as ColorStop[] : undefined
  const mode = cc.colorMode === 'gradient' ? 'gradient' : 'step'
  const column = (key: string, label: string, emptyLabel?: string) => (
    <Row label={label}><ColumnSelect label={label} value={str(cc[key]) || undefined} columns={columns} emptyLabel={emptyLabel} onChange={v => set({ [key]: v })} /></Row>
  )

  return (
    <>
      <Section id="kpi" title={t('designer.section_kpi')} defaultOpen>
        {column('valueColumn', t('designer.kpi_value_column'), t('designer.auto_first_column'))}
        <Row label={t('designer.kpi_aggregation')} hint={t('designer.kpi_aggregation_hint')}>
          <Select
            label={t('designer.kpi_aggregation')} value={str(cc.aggregation, 'first')} onChange={v => set({ aggregation: v === 'first' ? undefined : v })}
            choices={['first', 'last', 'sum', 'avg', 'min', 'max', 'count'].map(v => ({ value: v, label: t(`designer.agg.${v}`) }))}
          />
        </Row>
        {column('labelColumn', t('designer.kpi_label_column'))}
        {column('deltaColumn', t('designer.kpi_delta_column'))}
      </Section>

      <Section id="kpi-format" title={t('designer.number_format')} defaultOpen>
        <Row label={t('designer.show_as')}>
          <Select
            label={t('designer.show_as')} value={format === 'plain' ? 'number' : format} onChange={v => set({ format: v })}
            choices={['number', 'thousands', 'millions', 'billions', 'currency', 'percent'].map(v => ({ value: v, label: t(`designer.format.${v}`) }))}
          />
        </Row>
        {format === 'currency' && <Row label={t('designer.currency')}><CurrencySelect value={str(cc.currency, 'USD')} onChange={currency => set({ currency })} /></Row>}
        <Row label={t('designer.data_label_decimals')}>
          <NumberField value={num(cc.decimals)} placeholder={t('designer.kpi_decimals_placeholder')} onChange={v => set({ decimals: digits(v) })} />
        </Row>
        <Row label={t('designer.prefix_suffix')}>
          <div className="flex gap-1.5">
            <TextInput label={t('designer.prefix')} placeholder={t('designer.prefix')} value={cc.prefix} onChange={v => set({ prefix: v || undefined })} />
            <TextInput label={t('designer.suffix')} placeholder={t('designer.suffix')} value={cc.suffix} onChange={v => set({ suffix: v || undefined })} />
          </div>
        </Row>
      </Section>

      <Section id="kpi-colors" title={t('designer.section_colors')}>
        <Row label={t('designer.kpi_color_stops')} hint={t('designer.kpi_color_stops_hint')} stacked>
          <ColorStops stops={stops} gradient={mode === 'gradient'} onChange={colorStops => set({ colorStops })} />
        </Row>
        {stops && (
          <>
            <ColorMode value={mode} onChange={v => set({ colorMode: v === 'step' ? undefined : v })} />
            <Toggle label={t('designer.kpi_tint_background')} checked={!!cc.tintBackground} onChange={on => set({ tintBackground: on || undefined })} />
          </>
        )}
      </Section>

      <Section id="kpi-sparkline" title={t('designer.section_sparkline')}>
        {column('sparklineField', t('designer.kpi_sparkline_field'))}
        {!!cc.sparklineField && (
          <Nested>
            <Toggle label={t('designer.kpi_sparkline_color_from_stops')} checked={!!cc.sparklineColorFromStops} disabled={!stops} onChange={on => set({ sparklineColorFromStops: on || undefined })} />
            {!cc.sparklineColorFromStops && (
              <Row label={t('designer.kpi_sparkline_color')}>
                <ColorButton label={t('designer.kpi_sparkline_color')} value={str(cc.sparklineColor) || undefined} fallback="#3b82f6" onChange={sparklineColor => set({ sparklineColor })} />
              </Row>
            )}
          </Nested>
        )}
      </Section>
    </>
  )
}
