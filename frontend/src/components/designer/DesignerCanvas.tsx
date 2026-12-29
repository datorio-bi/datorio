import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, DragEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, BarChart3, Copy, Database, EyeOff, Loader2, RefreshCw, Settings2, SlidersHorizontal, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import ErrorBoundary from '@/components/common/ErrorBoundary'
import TabContainer from '@/components/interactive/TabContainer'
import WidgetRenderer from '@/components/reports/WidgetRenderer'
import { useDesignerStore } from '@/store/useDesignerStore'
import type { ChartLayerItem, RenderedWidget } from '@/types'
import { cardClass, isCardless } from '@/utils/widgetData'
import { GRID_GAP, GRID_ROW_HEIGHT } from '@/utils/widgetPosition'
import {
  COLS, DATA_WIDGETS, WIDGET_DEFAULTS, hasData, nextRow,
  type DesignerContainer, type DesignerWidget, type Position, type WidgetType,
} from './model'
import { useLayerPreviews, usePreview, usePreviews } from './previewStore'
import { DRAG_WIDGET, widgetIcon, widgetName } from './widgetTypes'

/** Height of a grid row together with the gap under it */
const ROW = GRID_ROW_HEIGHT + GRID_GAP
/** A shorter move of the pointer is a click */
const DRAG_THRESHOLD = 4
const NO_LAYERS: ChartLayerItem[] = []

type Tab = { clientId: string; tab: number }

/** Columns are counted from the right in a right-to-left interface, as in the viewer */
const isRtl = () => document.documentElement.dir === 'rtl'

const cellStyle = (p: Position): CSSProperties => ({
  insetInlineStart: `calc((100% + ${GRID_GAP}px) * ${p.x / COLS})`,
  width: `calc((100% + ${GRID_GAP}px) * ${p.w / COLS} - ${GRID_GAP}px)`,
  top: p.y * ROW,
  height: p.h * ROW - GRID_GAP,
})

interface CanvasProps {
  onOpenFilters: (key?: string) => void
  onOpenContainers: () => void
}

/** The page of the report as the viewer shows it, with widgets that are selected, moved and resized */
export default function DesignerCanvas({ onOpenFilters, onOpenContainers }: CanvasProps) {
  const { t } = useTranslation()
  const widgets = useDesignerStore(s => s.widgets)
  const containers = useDesignerStore(s => s.containers)
  const parameters = useDesignerStore(s => s.parameters)
  const previewMode = useDesignerStore(s => s.previewMode)
  const selectWidget = useDesignerStore(s => s.selectWidget)
  const inside = useMemo(() => new Set(containers.flatMap(c => c.tabGroups.flat())), [containers])
  const free = widgets.filter(w => !inside.has(w.id))

  return (
    <div className="min-h-full p-4 space-y-4" onPointerDown={e => { if (e.target === e.currentTarget) selectWidget(null) }}>
      {!previewMode && parameters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => onOpenFilters()} className="flex items-center gap-1.5 mr-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400">
            <SlidersHorizontal className="w-4 h-4" /> {t('designer.filters')}
          </button>
          {parameters.map(p => (
            <button
              key={p.key} type="button" onClick={() => onOpenFilters(p.key)}
              className="max-w-48 truncate px-2.5 py-1 rounded-full text-xs border border-surface-300 dark:border-dark-surface-100 bg-white dark:bg-dark-surface-50 text-slate-600 dark:text-slate-300 hover:border-brand-400 dark:hover:border-brand-500"
            >
              {p.label || p.name}
            </button>
          ))}
        </div>
      )}
      {containers.map(c => <ContainerBlock key={c.clientId} container={c} widgets={widgets} onSettings={onOpenContainers} />)}
      {(free.length > 0 || !previewMode) && <Grid widgets={free} target={null} />}
    </div>
  )
}

function ContainerBlock({ container: c, widgets, onSettings }: { container: DesignerContainer; widgets: DesignerWidget[]; onSettings: () => void }) {
  const { t } = useTranslation()
  const previewMode = useDesignerStore(s => s.previewMode)
  const active = useDesignerStore(s => s.activeTabs[c.clientId] ?? c.activeTab)
  const showTab = useDesignerStore(s => s.showTab)
  const tabs = c.tabNames.map((name, tab) => ({
    key: tab,
    label: name || t('designer.tabs.tab_name_default', { n: tab + 1 }),
    content: <div className="pt-2"><Grid widgets={widgets.filter(w => c.tabGroups[tab]?.includes(w.id))} target={{ clientId: c.clientId, tab }} /></div>,
  }))
  return (
    <div className={clsx('relative card p-2', !previewMode && 'group/container')}>
      {!previewMode && (
        <button
          type="button" onClick={onSettings} title={t('designer.tabs.settings')} aria-label={t('designer.tabs.settings')}
          className="absolute end-2 top-2 z-10 p-1.5 rounded-md text-slate-400 bg-white dark:bg-dark-surface-50 hover:text-brand-600 dark:hover:text-brand-400"
        >
          <Settings2 className="w-4 h-4" />
        </button>
      )}
      {/* While the report is edited, all sections of an accordion are open */}
      {c.containerType === 'ACCORDION' && !previewMode
        ? tabs.map(tab => (
          <div key={tab.key} className="mb-2">
            <p className="px-3 py-2 rounded-lg text-sm font-medium bg-surface-100 dark:bg-dark-surface-100/50 text-slate-700 dark:text-slate-200">{tab.label}</p>
            {tab.content}
          </div>
        ))
        : <TabContainer type={c.containerType} tabs={tabs} active={active} onTabChange={tab => showTab(c.clientId, tab)} autoDistribute={c.autoDistribute} />}
    </div>
  )
}

/** The grid of a tab or of the page; a component dragged from the palette is dropped on it */
function Grid({ widgets, target }: { widgets: DesignerWidget[]; target: Tab | null }) {
  const { t } = useTranslation()
  const previewMode = useDesignerStore(s => s.previewMode)
  const selectedId = useDesignerStore(s => s.selectedWidgetId)
  const { selectWidget, addWidget } = useDesignerStore.getState()
  const [cell, setCell] = useState<{ x: number; y: number } | null>(null)
  // Widgets hidden at first are shown by a button in the preview as in the viewer
  const [toggled, setToggled] = useState<ReadonlySet<number>>(() => new Set())
  const toggle = (ids: number[]) => setToggled(prev => {
    const next = new Set(prev)
    ids.forEach(id => { if (!next.delete(id)) next.add(id) })
    return next
  })

  const shown = previewMode ? widgets.filter(w => w.isVisible !== toggled.has(w.serverId ?? -1)) : widgets
  const rows = nextRow(widgets) + (previewMode ? 0 : 2)

  const cellAt = (e: DragEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(COLS - 1, Math.floor((isRtl() ? rect.right - e.clientX : e.clientX - rect.left) / ((rect.width + GRID_GAP) / COLS)))),
      y: Math.max(0, Math.floor((e.clientY - rect.top) / ROW)),
    }
  }
  const accepts = (e: DragEvent) => !previewMode && e.dataTransfer.types.includes(DRAG_WIDGET)

  return (
    <div
      className="relative" style={{ minHeight: Math.max(rows, previewMode ? 0 : 3) * ROW }}
      onPointerDown={e => { if (e.target === e.currentTarget) selectWidget(null) }}
      onDragOver={e => {
        if (!accepts(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        const next = cellAt(e)
        if (next.x !== cell?.x || next.y !== cell.y) setCell(next)
      }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setCell(null) }}
      onDrop={e => {
        if (!accepts(e)) return
        e.preventDefault()
        setCell(null)
        const type = e.dataTransfer.getData(DRAG_WIDGET) as WidgetType
        if (type in WIDGET_DEFAULTS) addWidget(type, { position: cellAt(e), tab: target })
      }}
    >
      {!previewMode && (
        <div
          aria-hidden className="absolute inset-0 pointer-events-none rounded-lg text-slate-300/50 dark:text-slate-600/40"
          style={{
            backgroundImage: 'linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)',
            backgroundSize: `calc((100% + ${GRID_GAP}px) / ${COLS}) ${ROW}px`,
          }}
        />
      )}
      {widgets.length === 0 && !previewMode && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none text-slate-400 dark:text-slate-500">
          <BarChart3 className="w-8 h-8 mb-2 opacity-50" />
          <p className="px-4 text-sm">{t('designer.canvas_hint')}</p>
        </div>
      )}
      {shown.map(w => (
        <WidgetBlock key={w.id} widget={w} selected={w.id === selectedId} previewMode={previewMode} onToggleWidgets={toggle} />
      ))}
      {cell && (
        <div className="absolute z-40 w-10 h-10 rounded-lg border-2 border-dashed border-brand-500 bg-brand-500/20 pointer-events-none"
          style={{ insetInlineStart: `calc((100% + ${GRID_GAP}px) * ${cell.x / COLS})`, top: cell.y * ROW }} />
      )}
    </div>
  )
}

type DragMode = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

const HANDLES: Array<{ mode: Exclude<DragMode, 'move'>; className: string }> = [
  { mode: 'n', className: 'top-0 inset-x-3 h-1.5 cursor-ns-resize' },
  { mode: 's', className: 'bottom-0 inset-x-3 h-1.5 cursor-ns-resize' },
  { mode: 'w', className: 'top-3 bottom-3 start-0 w-1.5 cursor-ew-resize' },
  { mode: 'e', className: 'top-3 bottom-3 end-0 w-1.5 cursor-ew-resize' },
  { mode: 'nw', className: 'top-0 start-0 w-3 h-3 cursor-nwse-resize rtl:cursor-nesw-resize' },
  { mode: 'ne', className: 'top-0 end-0 w-3 h-3 cursor-nesw-resize rtl:cursor-nwse-resize' },
  { mode: 'sw', className: 'bottom-0 start-0 w-3 h-3 cursor-nesw-resize rtl:cursor-nwse-resize' },
  { mode: 'se', className: 'bottom-0 end-0 w-3 h-3 cursor-nwse-resize rtl:cursor-nesw-resize' },
]

function dragged(from: Position, dx: number, dy: number, mode: DragMode): Position {
  if (mode === 'move') return { ...from, x: Math.max(0, Math.min(COLS - from.w, from.x + dx)), y: Math.max(0, from.y + dy) }
  let { x, y, w, h } = from
  if (mode.includes('e')) w = Math.max(1, Math.min(COLS - x, w + dx))
  if (mode.includes('s')) h = Math.max(1, h + dy)
  if (mode.includes('w')) {
    const left = Math.max(0, Math.min(x + w - 1, x + dx))
    w += x - left
    x = left
  }
  if (mode.includes('n')) {
    const top = Math.max(0, Math.min(y + h - 1, y + dy))
    h += y - top
    y = top
  }
  return { x, y, w, h }
}

/** True from the moment the element first comes near the screen: queries of tabs that were not opened do not run */
function useSeen<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (seen || !ref.current) return
    const observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) setSeen(true) }, { rootMargin: '200px' })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [seen])
  return [ref, seen] as const
}

interface BlockProps {
  widget: DesignerWidget
  selected: boolean
  previewMode: boolean
  onToggleWidgets: (ids: number[]) => void
}

const WidgetBlock = memo(function WidgetBlock({ widget, selected, previewMode, onToggleWidgets }: BlockProps) {
  const { t } = useTranslation()
  const { selectWidget, moveWidget, duplicateWidget, removeWidget } = useDesignerStore.getState()
  const [ref, seen] = useSeen<HTMLDivElement>()
  const [moved, setMoved] = useState<Position | null>(null)
  const position = moved ?? widget.position
  const name = widgetName(widget, t)
  const Icon = widgetIcon(widget)

  const startDrag = (e: ReactPointerEvent, mode: DragMode) => {
    if (e.button !== 0) return
    e.stopPropagation()
    selectWidget(widget.id)
    const grid = ref.current?.parentElement
    if (!grid) return
    const start = grid.getBoundingClientRect()
    const from = widget.position
    let last: Position | null = null
    const onMove = (ev: PointerEvent) => {
      // The page may be scrolled by the wheel during the drag, so the distance is counted from the grid
      const now = grid.getBoundingClientRect()
      const dx = (ev.clientX - e.clientX - (now.left - start.left)) * (isRtl() ? -1 : 1)
      const dy = ev.clientY - e.clientY - (now.top - start.top)
      if (!last && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
      last = dragged(from, Math.round(dx / ((now.width + GRID_GAP) / COLS)), Math.round(dy / ROW), mode)
      setMoved(last)
    }
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      document.body.style.userSelect = ''
      if (last) moveWidget(widget.id, last)
      setMoved(null)
    }
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  const cardless = isCardless(widget.widgetType)
  const zIndex = Number(widget.style.zIndex) || 0
  return (
    <div
      ref={ref} data-widget={widget.id}
      style={{ ...cellStyle(position), zIndex: moved ? 1000 : selected ? Math.max(zIndex, 0) + 100 : zIndex }}
      className={clsx('absolute', !previewMode && 'group/widget')}
    >
      <div
        onPointerDown={previewMode ? undefined : e => startDrag(e, 'move')}
        className={clsx(
          'h-full overflow-hidden',
          cardClass(widget.widgetType),
          !previewMode && 'cursor-move rounded-xl outline-2 outline-offset-0',
          !previewMode && (selected ? 'outline-solid outline-brand-500' : clsx('hover:outline-solid hover:outline-brand-300 dark:hover:outline-brand-700', cardless ? 'outline-1 outline-dashed outline-surface-300 dark:outline-dark-surface-100' : 'outline-none')),
          !previewMode && !widget.isVisible && 'opacity-50',
          moved && 'shadow-xl opacity-80',
        )}
      >
        <div className={clsx('h-full', !previewMode && 'pointer-events-none select-none')}>
          <WidgetContent widget={widget} seen={seen} onToggleWidgets={onToggleWidgets} />
        </div>
      </div>
      {!previewMode && (
        <>
          <div className={clsx(
            'absolute -top-3 start-2 z-20 flex items-center max-w-[calc(100%-1rem)] rounded-md shadow-sm text-white bg-brand-600 text-xs pointer-events-none',
            selected ? 'flex' : 'hidden group-hover/widget:flex',
          )}>
            <span className="flex items-center gap-1 min-w-0 px-2 py-1">
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{name}</span>
              {!widget.isVisible && <EyeOff className="w-3.5 h-3.5 shrink-0" />}
              {moved && <span className="shrink-0 opacity-80">{position.w} x {position.h}</span>}
            </span>
            {selected && !moved && (
              <span className="flex shrink-0 pointer-events-auto border-l border-white/30">
                <button type="button" onClick={() => duplicateWidget(widget.id)} title={`${t('common.duplicate')} (Ctrl+D)`} aria-label={t('common.duplicate')} className="p-1.5 hover:bg-brand-700"><Copy className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => removeWidget(widget.id)} title={`${t('common.delete')} (Del)`} aria-label={t('common.delete')} className="p-1.5 rounded-r-md hover:bg-brand-700"><Trash2 className="w-3.5 h-3.5" /></button>
              </span>
            )}
          </div>
          {HANDLES.map(({ mode, className }) => <div key={mode} onPointerDown={e => startDrag(e, mode)} className={clsx('absolute z-10', className)} />)}
          {selected && <span className="absolute -bottom-1 -end-1 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-dark-surface-50 bg-brand-500 pointer-events-none" />}
        </>
      )}
    </div>
  )
})

function WidgetContent({ widget, seen, onToggleWidgets }: { widget: DesignerWidget; seen: boolean; onToggleWidgets: (ids: number[]) => void }) {
  const { t } = useTranslation()
  const parameters = useDesignerStore(s => s.parameters)
  const layers = useDesignerStore(s => s.widgetLayers[widget.id]) ?? NO_LAYERS
  const preview = usePreview(widget, parameters, seen)
  const { data: layerData, items: own } = useLayerPreviews(widget, layers, parameters, seen)
  const { widgetType, title, body, chartConfig, style, serverId } = widget
  const data = preview?.data
  const rendered = useMemo<RenderedWidget>(() => ({
    widgetId: serverId ?? 0, widgetType, title, body, chartConfig: JSON.stringify(chartConfig), style: JSON.stringify(style), data, layerData,
  }), [serverId, widgetType, title, body, chartConfig, style, data, layerData])

  const failed = own.find(o => o.preview?.error)
  const error = preview?.error ?? (failed && `${failed.layer.label || failed.layer.name}: ${failed.preview!.error}`)
  if (error) {
    const retry = () => {
      const { load } = usePreviews.getState()
      if (preview?.error) load(widget, parameters, true)
      own.forEach(o => { if (o.preview?.error) load(o.source, parameters, true) })
    }
    return (
      <div className="h-full flex flex-col items-center justify-center gap-1 text-center text-xs text-red-600 dark:text-red-400">
        <AlertTriangle className="w-5 h-5 shrink-0" />
        <p className="max-w-full overflow-y-auto break-words">{error}</p>
        <button type="button" onPointerDown={e => e.stopPropagation()} onClick={retry} className="pointer-events-auto shrink-0 inline-flex items-center gap-1 font-medium text-brand-600 dark:text-brand-400 hover:underline">
          <RefreshCw className="w-3.5 h-3.5" /> {t('common.retry')}
        </button>
      </div>
    )
  }
  const needsData = DATA_WIDGETS.has(widgetType) && widgetType !== 'TEXT'
  if (needsData && !hasData(widget)) return <Hint icon={Database} title={title} text={t('designer.no_data_bound')} />
  if (needsData && !data) {
    return <div className="h-full flex items-center justify-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
  }
  const empty = (widgetType === 'TEXT' && !body.trim()) || (widgetType === 'IMAGE' && !chartConfig.src && !chartConfig.url) || (widgetType === 'WEBPAGE' && !chartConfig.url)
  if (empty) return <Hint icon={widgetIcon(widget)} title={title} text={t(widgetType === 'TEXT' ? 'designer.no_text' : 'designer.no_address')} />
  return (
    <ErrorBoundary compact resetKey={rendered}>
      <WidgetRenderer widget={rendered} layers={layers} onToggleWidgets={onToggleWidgets} />
      {(preview?.loading || own.some(o => !o.preview || o.preview.loading)) && <Loader2 className="absolute end-2 bottom-2 w-4 h-4 text-brand-500 animate-spin" />}
    </ErrorBoundary>
  )
}

function Hint({ icon: Icon, title, text }: { icon: typeof Database; title: string; text: string }) {
  return (
    <div className="h-full flex flex-col items-center justify-center text-center overflow-hidden text-slate-400 dark:text-slate-500">
      <Icon className="w-6 h-6 mb-1 shrink-0 opacity-60" />
      {title && <p className="max-w-full truncate text-sm font-medium text-slate-600 dark:text-slate-300">{title}</p>}
      <p className="text-xs">{text}</p>
    </div>
  )
}
