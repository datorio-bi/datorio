import { useDeferredValue, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, Eye, EyeOff, Search, Trash2, X } from 'lucide-react'
import clsx from 'clsx'
import { useDesignerStore } from '@/store/useDesignerStore'
import { COLS, DATA_WIDGETS, placeOf, type DesignerWidget, type Position } from './model'
import { usePreview } from './previewStore'
import ButtonSettings from './settings/ButtonSettings'
import ChartSettings from './settings/ChartSettings'
import DataSettings from './settings/DataSettings'
import FilterLinks from './settings/FilterLinks'
import KpiSettings from './settings/KpiSettings'
import { DividerSettings, ImageSettings, PageFilterSettings, SpacerSettings, TextContent, TextLook, WebPageSettings } from './settings/ObjectSettings'
import TableSettings from './settings/TableSettings'
import { NumberField, PanelMessage, Row, Section, Select, SettingsSearch, control, iconButton } from './ui'
import { widgetIcon, widgetName } from './widgetTypes'

const NO_COLUMNS: string[] = []
const NO_ROWS: Record<string, unknown>[] = []
const WITHOUT_TITLE = new Set(['SPACER', 'DIVIDER'])
const WITHOUT_DESCRIPTION = new Set(['SPACER', 'DIVIDER', 'TEXT', 'BUTTON', 'IMAGE', 'WEBPAGE', 'FILTER'])

/** Settings of the selected widget */
export default function PropertyPanel({ onOpenFilter }: { onOpenFilter: (key?: string) => void }) {
  const { t } = useTranslation()
  const widget = useDesignerStore(s => s.widgets.find(w => w.id === s.selectedWidgetId))
  if (!widget) return <PanelMessage>{t('designer.select_widget')}</PanelMessage>
  return <WidgetSettings key={widget.id} widget={widget} onOpenFilter={onOpenFilter} />
}

function WidgetSettings({ widget, onOpenFilter }: { widget: DesignerWidget; onOpenFilter: (key?: string) => void }) {
  const { t } = useTranslation()
  const parameters = useDesignerStore(s => s.parameters)
  const { updateWidget, setConfig, removeWidget, duplicateWidget } = useDesignerStore.getState()
  const [query, setQuery] = useState('')
  const search = useDeferredValue(query.trim().toLowerCase())
  const preview = usePreview(widget, parameters)
  const columns = preview?.data?.columns ?? NO_COLUMNS
  const rows = preview?.data?.rows ?? NO_ROWS
  const Icon = widgetIcon(widget)
  const type = widget.widgetType
  const props = { widget, columns, rows }

  return (
    <SettingsSearch value={search}>
      <div className="sticky top-0 z-10 px-3 pt-2.5 pb-2 space-y-2 bg-white dark:bg-dark-surface-50 border-b border-surface-200 dark:border-dark-surface-100">
        <div className="flex items-center gap-1">
          <Icon className="w-4 h-4 mr-1 shrink-0 text-brand-600 dark:text-brand-400" />
          <span className="flex-1 min-w-0">
            <span className="block truncate text-sm font-semibold text-slate-800 dark:text-white">{widgetName(widget, t)}</span>
            <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{t(`widgets.type.${type.toLowerCase()}`)}</span>
          </span>
          <button type="button" onClick={() => duplicateWidget(widget.id)} title={`${t('common.duplicate')} (Ctrl+D)`} aria-label={t('common.duplicate')} className={iconButton}><Copy className="w-4 h-4" /></button>
          <button type="button" aria-pressed={widget.isVisible} onClick={() => updateWidget(widget.id, { isVisible: !widget.isVisible })} title={t(widget.isVisible ? 'designer.hide' : 'designer.show')} aria-label={t(widget.isVisible ? 'designer.hide' : 'designer.show')} className={iconButton}>
            {widget.isVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4 text-amber-600" />}
          </button>
          <button type="button" onClick={() => removeWidget(widget.id)} title={`${t('common.delete')} (Del)`} aria-label={t('common.delete')} className={clsx(iconButton, 'hover:text-red-600! dark:hover:text-red-400!')}><Trash2 className="w-4 h-4" /></button>
        </div>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
          <input
            value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery('') } }}
            placeholder={t('designer.search_options')} aria-label={t('designer.search_options')} className={clsx(control, 'pl-8 pr-8')}
          />
          {query && <button type="button" onClick={() => setQuery('')} title={t('common.clear')} aria-label={t('common.clear')} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"><X className="w-3.5 h-3.5" /></button>}
        </div>
      </div>

      <div className={clsx('peer', search && 'has-[[data-setting]]:[&+p]:hidden')}>
        {!WITHOUT_TITLE.has(type) && (
          <Section id="general" title={t('designer.section_general')} defaultOpen>
            <Row label={t('designer.widget_title')} hint={DATA_WIDGETS.has(type) && type !== 'FILTER' ? t('designer.title_interpolation_hint') : undefined} stacked>
              <input value={widget.title} onChange={e => updateWidget(widget.id, { title: e.target.value })} placeholder={t('designer.widget_title_placeholder')} aria-label={t('designer.widget_title')} className={control} />
            </Row>
            {!WITHOUT_DESCRIPTION.has(type) && (
              <Row label={t('designer.widget_description')} hint={t('designer.widget_description_hint')} stacked>
                <textarea
                  value={typeof widget.chartConfig.description === 'string' ? widget.chartConfig.description : ''} rows={2} aria-label={t('designer.widget_description')}
                  onChange={e => setConfig(widget.id, { description: e.target.value || undefined })} placeholder={t('designer.widget_description_placeholder')} className="input px-2 py-1.5 text-[13px] resize-y"
                />
              </Row>
            )}
          </Section>
        )}
        {type === 'TEXT' && <TextContent {...props} />}
        {DATA_WIDGETS.has(type) && <DataSettings widget={widget} preview={preview} />}
        {type === 'CHART' && <ChartSettings {...props} />}
        {type === 'TABLE' && <TableSettings {...props} preview={preview} />}
        {type === 'KPI' && <KpiSettings {...props} />}
        {type === 'TEXT' && <TextLook {...props} />}
        {type === 'FILTER' && <PageFilterSettings {...props} />}
        {type === 'BUTTON' && <ButtonSettings {...props} />}
        {type === 'IMAGE' && <ImageSettings {...props} />}
        {type === 'WEBPAGE' && <WebPageSettings {...props} />}
        {type === 'SPACER' && <SpacerSettings {...props} />}
        {type === 'DIVIDER' && <DividerSettings {...props} />}
        {type !== 'FILTER' && !WITHOUT_TITLE.has(type) && <FilterLinks widget={widget} onOpenFilter={onOpenFilter} />}
        <Placement widget={widget} />
      </div>
      {search && <p className="px-4 py-8 text-center text-sm text-slate-400 dark:text-slate-500">{t('designer.no_options_found')}</p>}
    </SettingsSearch>
  )
}

/** Where the widget is on the page */
function Placement({ widget }: { widget: DesignerWidget }) {
  const { t } = useTranslation()
  const containers = useDesignerStore(s => s.containers)
  const { moveWidget, placeWidget, updateWidget } = useDesignerStore.getState()
  const place = placeOf(containers, widget.id)
  const p = widget.position
  const field = (key: keyof Position, label: string, min: number, max: number) => (
    <label className="block min-w-0 text-xs text-slate-600 dark:text-slate-300">
      <span className="block mb-1 truncate" title={label}>{label}</span>
      <NumberField value={p[key]} onChange={v => { if (v !== undefined) moveWidget(widget.id, { ...p, [key]: Math.max(min, Math.min(max, Math.round(v))) }) }} />
    </label>
  )
  return (
    <Section id="layout" title={t('designer.section_layout')}>
      {containers.length > 0 && (
        <Row label={t('designer.placed_in')}>
          <Select
            label={t('designer.placed_in')} value={place ? `${place.container.clientId}:${place.tab}` : ''}
            onChange={v => { const [clientId, tab] = v.split(':'); placeWidget(widget.id, v ? { clientId, tab: Number(tab) } : null) }}
            choices={[
              { value: '', label: t('designer.page') },
              ...containers.flatMap(c => c.tabNames.map((name, i) => ({ value: `${c.clientId}:${i}`, label: [c.name, name].filter(Boolean).join(' / ') }))),
            ]}
          />
        </Row>
      )}
      <Row label={t('designer.position_size')} hint={t('designer.position_hint', { columns: COLS })} stacked>
        <div className="grid grid-cols-4 gap-2">
          {field('x', t('designer.position_x'), 0, COLS - p.w)}
          {field('y', t('designer.position_y'), 0, 10000)}
          {field('w', t('designer.width'), 1, COLS - p.x)}
          {field('h', t('designer.height'), 1, 200)}
        </div>
      </Row>
      <Row label={t('designer.zindex')} hint={t('designer.zindex_hint')}>
        <NumberField value={Number(widget.style.zIndex) || undefined} placeholder="0" onChange={v => {
          const { zIndex: _old, ...style } = widget.style
          updateWidget(widget.id, { style: v ? { ...style, zIndex: v } : style })
        }} />
      </Row>
    </Section>
  )
}
