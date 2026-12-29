import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { ColorButton, ColorStops, NumberField, Row, Segmented, Select, Toggle, type ColorStop } from '../ui'
import { TextInput, names, num, str, type Config } from './shared'

const HEATMAP_SCALES = [
  ['#313695', '#4575b4', '#74add1', '#abd9e9', '#fee090', '#fdae61', '#f46d43', '#d73027'],
  ['#eff6ff', '#93c5fd', '#3b82f6', '#1e3a8a'],
  ['#f0fdf4', '#86efac', '#22c55e', '#14532d'],
  ['#fff7ed', '#fdba74', '#f97316', '#7c2d12'],
  ['#ef4444', '#fde68a', '#22c55e'],
  ['#22c55e', '#fde68a', '#ef4444'],
]
const GAUGE_ZONES: Array<[number, string]> = [[0.3, '#67e0e3'], [0.7, '#37a2da'], [1, '#fd666d']]

/** Settings that only one type of chart has */
export default function ChartTypeOptions({ cc, set, type }: { cc: Config; set: (patch: Config) => void; type: string }) {
  const { t } = useTranslation()
  const color = (key: string, label: string, fallback: string) => (
    <Row label={label}><ColorButton label={label} value={str(cc[key]) || undefined} fallback={fallback} onChange={v => set({ [key]: v })} /></Row>
  )
  const number = (key: string, label: string, placeholder: number | string, unit?: string) => (
    <Row label={label}><NumberField value={num(cc[key])} placeholder={String(placeholder)} unit={unit} onChange={v => set({ [key]: v })} /></Row>
  )
  const direction = (key: string) => (
    <Row label={t('designer.orientation')}>
      <Segmented
        label={t('designer.orientation')} value={cc[key] === 'vertical' ? 'vertical' : 'horizontal'} onChange={v => set({ [key]: v === 'vertical' ? v : undefined })}
        choices={[{ value: 'horizontal', label: t('designer.orientation.horizontal') }, { value: 'vertical', label: t('designer.orientation.vertical') }]}
      />
    </Row>
  )

  switch (type) {
    case 'radar': return (
      <>
        <Row label={t('designer.radar_shape')}>
          <Segmented
            label={t('designer.radar_shape')} value={cc.radarShape === 'circle' ? 'circle' : 'polygon'} onChange={v => set({ radarShape: v === 'circle' ? v : undefined })}
            choices={[{ value: 'polygon', label: t('designer.radar_shape.polygon') }, { value: 'circle', label: t('designer.radar_shape.circle') }]}
          />
        </Row>
        <Toggle label={t('designer.fill_area')} checked={cc.radarFill !== false} onChange={on => set({ radarFill: on ? undefined : false })} />
      </>
    )
    case 'heatmap': {
      const current = names(cc.heatmapColors)
      const key = (current.length > 0 ? current : HEATMAP_SCALES[0]).join()
      const scales = current.length > 0 && !HEATMAP_SCALES.some(s => s.join() === key) ? [...HEATMAP_SCALES, current] : HEATMAP_SCALES
      return (
        <>
          <Row label={t('designer.color_scale')} stacked>
            <div role="radiogroup" aria-label={t('designer.color_scale')} className="grid grid-cols-3 gap-2 p-0.5">
              {scales.map((scale, i) => (
                <button
                  key={scale.join()} type="button" role="radio" aria-checked={scale.join() === key} aria-label={`${t('designer.color_scale')} ${i + 1}`} onClick={() => set({ heatmapColors: i === 0 ? undefined : scale })}
                  className={clsx('h-6 rounded-md', scale.join() === key && 'ring-2 ring-offset-1 ring-brand-500 dark:ring-offset-dark-surface-50')} style={{ background: `linear-gradient(to right, ${scale.join(', ')})` }}
                />
              ))}
            </div>
          </Row>
          <Toggle label={t('designer.show_data_labels')} checked={cc.heatmapLabel !== false} onChange={on => set({ heatmapLabel: on ? undefined : false })} />
        </>
      )
    }
    case 'treemap': return <Toggle label={t('designer.treemap_path')} checked={cc.treemapBreadcrumb !== false} onChange={on => set({ treemapBreadcrumb: on ? undefined : false })} />
    case 'funnel': return (
      <>
        <Row label={t('designer.sort_order')}>
          <Select
            label={t('designer.sort_order')} value={str(cc.funnelSort, 'descending')} onChange={v => set({ funnelSort: v === 'descending' ? undefined : v })}
            choices={['descending', 'ascending', 'none'].map(v => ({ value: v, label: t(`designer.sort_order.${v}`) }))}
          />
        </Row>
        <Row label={t('designer.data_label_position')}>
          <Select
            label={t('designer.data_label_position')} value={str(cc.funnelLabelPos, 'inside')} onChange={v => set({ funnelLabelPos: v === 'inside' ? undefined : v })}
            choices={['inside', 'left', 'right'].map(v => ({ value: v, label: t(v === 'inside' ? 'designer.label_inside' : `designer.legend_position.${v}`) }))}
          />
        </Row>
        {number('funnelGap', t('designer.gap'), 2, 'px')}
      </>
    )
    case 'gauge': {
      const zones = Array.isArray(cc.gaugeColors) ? cc.gaugeColors as Array<[number, string]> : GAUGE_ZONES
      return (
        <>
          {number('gaugeMin', t('interactive.control.min'), 0)}
          {number('gaugeMax', t('interactive.control.max'), t('designer.auto'))}
          {number('gaugeWidth', t('designer.thickness'), 20, 'px')}
          {number('gaugeFontSize', t('designer.font_size'), 24, 'px')}
          <Toggle label={t('designer.gauge_progress')} checked={cc.gaugeProgress !== false} onChange={on => set({ gaugeProgress: on ? undefined : false })} />
          <Row label={t('designer.gauge_zones')} hint={t('designer.gauge_zones_hint')} stacked>
            <ColorStops
              stops={zones.map(([at, c]): ColorStop => ({ at: Math.round(at * 1000) / 10, color: c }))} unit="%"
              onChange={stops => set({ gaugeColors: stops?.map(s => [s.at / 100, s.color]) })}
            />
          </Row>
        </>
      )
    }
    case 'sankey': return <>{direction('sankeyOrient')}{number('sankeyNodeWidth', t('designer.node_width'), 20, 'px')}{number('sankeyNodeGap', t('designer.gap'), 12, 'px')}</>
    case 'waterfall': return (
      <>
        {color('waterfallPosColor', t('charts.increase'), '#22c55e')}
        {color('waterfallNegColor', t('charts.decrease'), '#ef4444')}
        <Row label={t('designer.waterfall_total')}><TextInput label={t('designer.waterfall_total')} placeholder={t('common.total')} value={cc.waterfallTotalLabel} onChange={v => set({ waterfallTotalLabel: v || undefined })} /></Row>
      </>
    )
    case 'candlestick': return <>{color('candleUpColor', t('charts.increase'), '#22c55e')}{color('candleDownColor', t('charts.decrease'), '#ef4444')}</>
    default: return null
  }
}
