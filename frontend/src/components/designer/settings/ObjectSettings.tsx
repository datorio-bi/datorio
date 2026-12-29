import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyStart, Bold, Heading2, Italic, Link2, List,
} from 'lucide-react'
import { useDesignerStore } from '@/store/useDesignerStore'
import { ColorButton, ColumnSelect, NumberField, Row, Section, Segmented, Select, control, iconButton } from '../ui'
import { TextInput, num, str, useConfig, type SettingsProps } from './shared'

const TAGS = [
  { icon: Bold, key: 'bold', open: '<b>', close: '</b>' },
  { icon: Italic, key: 'italic', open: '<i>', close: '</i>' },
  { icon: Heading2, key: 'heading', open: '<h2>', close: '</h2>' },
  { icon: List, key: 'list', open: '<ul>\n  <li>', close: '</li>\n</ul>' },
  { icon: Link2, key: 'link', open: '<a href="https://">', close: '</a>' },
] as const

/** Text of the widget: HTML with the values of the first row of its query */
export function TextContent({ widget, columns }: SettingsProps) {
  const { t } = useTranslation()
  const area = useRef<HTMLTextAreaElement>(null)
  const { updateWidget } = useDesignerStore.getState()
  const wrap = (open: string, close: string) => {
    const el = area.current
    const from = el?.selectionStart ?? widget.body.length
    const to = el?.selectionEnd ?? from
    updateWidget(widget.id, { body: widget.body.slice(0, from) + open + widget.body.slice(from, to) + close + widget.body.slice(to) })
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + open.length, to + open.length) })
  }
  return (
    <Section id="text" title={t('designer.content')} defaultOpen>
      <Row label={t('designer.content_html')} hint={t('designer.title_interpolation_hint')} stacked>
        <div className="rounded-lg border border-surface-300 dark:border-dark-surface-200 overflow-hidden focus-within:border-brand-500">
          <div className="flex items-center gap-0.5 px-1 py-0.5 border-b border-surface-200 dark:border-dark-surface-100 bg-surface-50 dark:bg-dark-surface-0/40">
            {TAGS.map(({ icon: Icon, key, open, close }) => (
              <button key={key} type="button" onMouseDown={e => e.preventDefault()} onClick={() => wrap(open, close)} title={t(`designer.text_${key}`)} aria-label={t(`designer.text_${key}`)} className={iconButton}><Icon className="w-4 h-4" /></button>
            ))}
            {columns.length > 0 && (
              <select value="" aria-label={t('designer.insert_value')} onChange={e => wrap(`{${e.target.value}}`, '')} className="ms-auto max-w-[45%] h-7 px-1 rounded-md bg-transparent text-xs text-brand-600 dark:text-brand-400 dark:[color-scheme:dark]">
                <option value="">{t('designer.insert_value')}</option>
                {columns.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
          </div>
          <textarea
            ref={area} value={widget.body} onChange={e => updateWidget(widget.id, { body: e.target.value })} rows={12} spellCheck={false}
            placeholder={t('designer.html_placeholder')} aria-label={t('designer.content_html')}
            className="block w-full p-2 resize-y font-mono text-xs leading-5 outline-none bg-white dark:bg-dark-surface-50 text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
          />
        </div>
      </Row>
    </Section>
  )
}

export function TextLook({ widget }: SettingsProps) {
  const { t } = useTranslation()
  const { style } = widget
  const set = (patch: Record<string, unknown>) => useDesignerStore.getState().updateWidget(widget.id, {
    style: Object.fromEntries(Object.entries({ ...style, ...patch }).filter(([, v]) => v !== undefined)),
  })
  return (
    <Section id="text-look" title={t('designer.section_look')}>
      <Row label={t('designer.text_align')}>
        <div className="flex gap-2">
          <div className="flex-[3]">
            <Segmented
              label={t('designer.text_align')} value={str(style.textAlign, 'left')} onChange={v => set({ textAlign: v === 'left' ? undefined : v })}
              choices={[{ value: 'left', label: t('designer.align.left'), icon: AlignLeft }, { value: 'center', label: t('designer.align.center'), icon: AlignCenter }, { value: 'right', label: t('designer.align.right'), icon: AlignRight }]}
            />
          </div>
          <div className="flex-[2]">
            <Segmented
              label={t('designer.text_align')} value={style.verticalAlign === 'top' ? 'top' : 'middle'} onChange={v => set({ verticalAlign: v === 'top' ? 'top' : undefined })}
              choices={[{ value: 'top', label: t('designer.align.top'), icon: AlignVerticalJustifyStart }, { value: 'middle', label: t('designer.align.middle'), icon: AlignVerticalJustifyCenter }]}
            />
          </div>
        </div>
      </Row>
      <Row label={t('designer.font_size')}><NumberField value={num(style.fontSize)} placeholder="14" unit="px" onChange={v => set({ fontSize: v && v > 0 ? v : undefined })} /></Row>
      <Row label={t('designer.text_color')}><ColorButton value={str(style.color) || undefined} fallback="#334155" onChange={color => set({ color })} /></Row>
      <Row label={t('designer.background_color')}><ColorButton value={str(style.backgroundColor) || undefined} fallback="#ffffff" onChange={backgroundColor => set({ backgroundColor })} /></Row>
      <Row label={t('designer.padding')}><NumberField value={num(style.padding)} placeholder="0" unit="px" onChange={v => set({ padding: v || undefined })} /></Row>
    </Section>
  )
}

export function ImageSettings({ widget }: SettingsProps) {
  const { t } = useTranslation()
  const { cc, set } = useConfig(widget)
  return (
    <Section id="image" title={t('widgets.type.image')} defaultOpen>
      <Row label={t('designer.image_url')} stacked><TextInput label={t('designer.image_url')} placeholder="https://..." value={cc.src || cc.url} onChange={v => set({ src: v || undefined, url: v || undefined })} /></Row>
      <Row label={t('designer.image_link')} stacked><TextInput label={t('designer.image_link')} placeholder="https://..." value={cc.linkUrl} onChange={v => set({ linkUrl: v || undefined })} /></Row>
      <Row label={t('designer.image_fit')}>
        <Select
          label={t('designer.image_fit')} value={str(cc.fit, 'contain')} onChange={v => set({ fit: v === 'contain' ? undefined : v })}
          choices={['contain', 'cover', 'fill'].map(v => ({ value: v, label: t(`designer.image_fit.${v}`) }))}
        />
      </Row>
      <Row label={t('designer.corner_radius')}><NumberField value={num(cc.borderRadius)} placeholder="0" unit="px" onChange={v => set({ borderRadius: v || undefined })} /></Row>
    </Section>
  )
}

export function WebPageSettings({ widget }: SettingsProps) {
  const { t } = useTranslation()
  const { cc, set } = useConfig(widget)
  return (
    <Section id="webpage" title={t('widgets.type.webpage')} defaultOpen>
      <Row label={t('designer.page_url')} hint={t('designer.page_url_hint')} stacked><TextInput label={t('designer.page_url')} placeholder="https://..." value={cc.url} onChange={v => set({ url: v || undefined })} /></Row>
    </Section>
  )
}

export function SpacerSettings({ widget }: SettingsProps) {
  const { t } = useTranslation()
  const { cc, set } = useConfig(widget)
  return (
    <Section id="spacer" title={t('widgets.type.spacer')} defaultOpen>
      <Row label={t('designer.height')}><NumberField value={num(cc.height)} placeholder={t('designer.kpi_decimals_placeholder')} unit="px" onChange={v => set({ height: v && v > 0 ? v : undefined })} /></Row>
      <Row label={t('designer.background_color')}><ColorButton value={str(cc.color) || undefined} fallback="#ffffff" onChange={color => set({ color })} /></Row>
    </Section>
  )
}

export function DividerSettings({ widget }: SettingsProps) {
  const { t } = useTranslation()
  const { cc, set } = useConfig(widget)
  const vertical = cc.orientation === 'vertical'
  return (
    <Section id="divider" title={t('widgets.type.divider')} defaultOpen>
      <Row label={t('designer.orientation')}>
        <Segmented
          label={t('designer.orientation')} value={vertical ? 'vertical' : 'horizontal'} onChange={v => set({ orientation: v === 'vertical' ? v : undefined })}
          choices={[{ value: 'horizontal', label: t('designer.orientation.horizontal') }, { value: 'vertical', label: t('designer.orientation.vertical') }]}
        />
      </Row>
      <Row label={t('designer.line_style')}>
        <Select
          label={t('designer.line_style')} value={str(cc.style, 'solid')} onChange={v => set({ style: v === 'solid' ? undefined : v })}
          choices={['solid', 'dashed', 'dotted'].map(v => ({ value: v, label: t(`designer.chart_threshold_style.${v}`) }))}
        />
      </Row>
      <Row label={t('designer.thickness')}><NumberField value={num(cc.thickness)} placeholder="1" unit="px" onChange={v => set({ thickness: v && v > 0 ? v : undefined })} /></Row>
      <Row label={t('designer.button_color')}><ColorButton value={str(cc.color) || undefined} fallback="#e2e8f0" onChange={color => set({ color })} /></Row>
      {!vertical && <Row label={t('designer.divider_label')}><TextInput label={t('designer.divider_label')} value={cc.label} onChange={v => set({ label: v || undefined })} /></Row>}
    </Section>
  )
}

const FILTER_TYPES = ['select', 'multi_select', 'text', 'number_range', 'date_range'] as const

/** A filter placed on the page: it sets the report filter named after its column */
export function PageFilterSettings({ widget, columns }: SettingsProps) {
  const { t } = useTranslation()
  const { cc, set } = useConfig(widget)
  const type = str(cc.filterType, 'select')
  const column = str(cc.filterColumn) || columns[0] || ''
  const range = type === 'number_range' || type === 'date_range'
  return (
    <Section id="filter" title={t('designer.section_filter')} defaultOpen>
      <Row label={t('designer.filter_column')}>
        {columns.length > 0
          ? <ColumnSelect label={t('designer.filter_column')} value={str(cc.filterColumn) || undefined} columns={columns} emptyLabel={t('designer.auto_first_column')} onChange={filterColumn => set({ filterColumn })} />
          : <input value={str(cc.filterColumn)} onChange={e => set({ filterColumn: e.target.value.trim() || undefined })} aria-label={t('designer.filter_column')} className={control} />}
      </Row>
      <Row label={t('designer.filter_type')}>
        <Select
          label={t('designer.filter_type')} value={type} onChange={v => set({ filterType: v })}
          choices={FILTER_TYPES.map(v => ({ value: v as string, label: t(`designer.filter_types.${v}`) }))}
        />
      </Row>
      {!range && <Row label={t('designer.filter_placeholder')}><TextInput label={t('designer.filter_placeholder')} value={cc.placeholder} onChange={v => set({ placeholder: v || undefined })} /></Row>}
      {column && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('designer.page_filter_hint')}{' '}
          <code className="px-1 rounded-sm bg-surface-100 dark:bg-dark-surface-100 text-slate-700 dark:text-slate-200">{range ? `:${column}_from, :${column}_to` : `:${column}`}</code>
        </p>
      )}
    </Section>
  )
}
