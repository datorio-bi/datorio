import { createContext, useContext, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, GripVertical, Plus, RotateCcw, X } from 'lucide-react'
import clsx from 'clsx'
import Floating from '@/components/common/Floating'
import InfoTooltip from '@/components/common/InfoTooltip'
import NumericInput from '@/components/common/NumericInput'

/** Compact controls of the side panels of the designer */

export const control = 'input h-8 px-2 py-0 text-[13px]'
export const iconButton = 'inline-flex items-center justify-center w-7 h-7 shrink-0 rounded-md text-slate-500 dark:text-slate-400 hover:bg-surface-200 dark:hover:bg-dark-surface-100 hover:text-slate-800 dark:hover:text-white disabled:opacity-40'

// ── Search over the settings ──

/** Text of the search box; rows that do not match it are not drawn, sections without rows are hidden */
export const SettingsSearch = createContext('')

const matches = (label: string, query: string) => !query || label.toLowerCase().includes(query)

const SECTIONS_KEY = 'datorio.designer.sections'
function storedSections(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(SECTIONS_KEY) || '{}') as Record<string, boolean> } catch { return {} }
}

/** A group of settings; open or closed is remembered by id. `inside` names the settings that are behind one more click, for the search */
export function Section({ id, title, defaultOpen = false, extra, inside, children }: {
  id: string; title: string; defaultOpen?: boolean; extra?: ReactNode; inside?: string[]; children: ReactNode
}) {
  const query = useContext(SettingsSearch)
  const [open, setOpen] = useState(() => storedSections()[id] ?? defaultOpen)
  const shown = open || !!query
  // A section found by its title is shown with all its settings
  const whole = !!query && [title, ...(inside ?? [])].some(name => matches(name, query))
  const toggle = () => {
    setOpen(!open)
    try { localStorage.setItem(SECTIONS_KEY, JSON.stringify({ ...storedSections(), [id]: !open })) } catch { /* storage unavailable */ }
  }
  return (
    <section data-setting={whole || undefined} className={clsx('border-b border-surface-200 dark:border-dark-surface-100', query && !whole && 'hidden has-[[data-setting]]:block')}>
      <div className="flex items-center pr-2">
        <button type="button" onClick={toggle} aria-expanded={shown} className="flex-1 min-w-0 flex items-center gap-1.5 px-3 py-2.5 text-left">
          <ChevronDown className={clsx('w-4 h-4 shrink-0 text-slate-400 transition-transform', !shown && '-rotate-90')} />
          <span className="truncate text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</span>
        </button>
        {extra}
      </div>
      {shown && <SettingsSearch.Provider value={whole ? '' : query}><div className="px-3 pb-4 space-y-3">{children}</div></SettingsSearch.Provider>}
    </section>
  )
}

/** A setting: the name and the control on one line, or one under the other with `stacked`; `unlabelled` when the section already names it */
export function Row({ label, hint, stacked = false, unlabelled = false, children }: { label: string; hint?: string; stacked?: boolean; unlabelled?: boolean; children: ReactNode }) {
  const query = useContext(SettingsSearch)
  if (!matches(label, query)) return null
  const name = (
    <span className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
      <span className="min-w-0 break-words hyphens-auto">{label}</span>
      <InfoTooltip description={hint} className="shrink-0" />
    </span>
  )
  // A setting that is found is shown with everything inside it
  const content = <SettingsSearch.Provider value="">{children}</SettingsSearch.Provider>
  return stacked
    ? <div data-setting>{!unlabelled && <div className="mb-1">{name}</div>}{content}</div>
    : <div data-setting className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-2 min-h-8">{name}<div className="min-w-0">{content}</div></div>
}

/** Settings shown only together with the one above them */
export const Nested = ({ children }: { children: ReactNode }) => (
  <div className="pl-3 ml-1 space-y-2 border-l-2 border-surface-200 dark:border-dark-surface-100">{children}</div>
)

export function Toggle({ label, hint, checked, onChange, disabled }: {
  label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean
}) {
  const query = useContext(SettingsSearch)
  if (!matches(label, query)) return null
  return (
    <div data-setting className="flex items-center justify-between gap-2 min-h-7">
      <span className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">{label}<InfoTooltip description={hint} className="shrink-0" /></span>
      <button
        type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
        className={clsx('relative w-8 h-[18px] shrink-0 rounded-full transition-colors disabled:opacity-50', checked ? 'bg-brand-600' : 'bg-surface-300 dark:bg-dark-surface-200')}
      >
        <span className={clsx('absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-white shadow-xs transition-transform', checked && 'translate-x-3.5')} />
      </button>
    </div>
  )
}

export interface Choice<T extends string> { value: T; label: string; icon?: ComponentType<{ className?: string }> }

export function Select<T extends string>({ value, choices, onChange, label, disabled, className }: {
  value: T; choices: ReadonlyArray<Choice<T>>; onChange: (value: T) => void; label?: string; disabled?: boolean; className?: string
}) {
  return (
    <select value={value} disabled={disabled} aria-label={label} onChange={e => onChange(e.target.value as T)} className={clsx(control, className)}>
      {choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
    </select>
  )
}

/** Two to four choices side by side; with icons the names go to the tooltips */
export function Segmented<T extends string>({ value, choices, onChange, label }: {
  value: T; choices: ReadonlyArray<Choice<T>>; onChange: (value: T) => void; label?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex p-0.5 rounded-lg bg-surface-200/70 dark:bg-dark-surface-0/60">
      {choices.map(({ value: v, label: text, icon: Icon }) => (
        <button
          key={v} type="button" role="radio" aria-checked={v === value} title={text} aria-label={text} onClick={() => onChange(v)}
          className={clsx(
            'flex-1 min-w-0 h-7 px-1.5 flex items-center justify-center rounded-md text-xs font-medium transition-colors',
            v === value
              ? 'bg-white dark:bg-dark-surface-100 text-slate-800 dark:text-white shadow-xs'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white',
          )}
        >
          {Icon ? <Icon className="w-4 h-4" /> : <span className="truncate">{text}</span>}
        </button>
      ))}
    </div>
  )
}

/** A column of the query; one that the query no longer returns is marked and can be replaced */
export function ColumnSelect({ value, columns, onChange, emptyLabel, label }: {
  value: string | undefined; columns: string[]; onChange: (column: string | undefined) => void; emptyLabel?: string; label?: string
}) {
  const { t } = useTranslation()
  const missing = !!value && columns.length > 0 && !columns.includes(value)
  return (
    <select
      value={value ?? ''} aria-label={label} onChange={e => onChange(e.target.value || undefined)}
      title={missing ? t('designer.column_missing') : undefined}
      className={clsx(control, missing && 'border-red-400 dark:border-red-500 text-red-600 dark:text-red-400')}
    >
      <option value="">{emptyLabel ?? t('common.none')}</option>
      {value && !columns.includes(value) && <option value={value}>{value}</option>}
      {columns.map(c => <option key={c} value={c}>{c}</option>)}
    </select>
  )
}

export const NumberField = ({ value, onChange, placeholder, unit }: {
  value: number | undefined; onChange: (value: number | undefined) => void; placeholder?: string; unit?: string
}) => (
  <span className="relative block">
    <NumericInput value={value} onChange={onChange} placeholder={placeholder} className={clsx(control, unit && 'pr-8')} />
    {unit && <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none">{unit}</span>}
  </span>
)

// ── Colours ──

const PALETTE = [
  '#3b82f6', '#6366f1', '#7c3aed', '#ec4899', '#ef4444', '#f97316', '#f59e0b',
  '#84cc16', '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#64748b', '#94a3b8',
  '#dbeafe', '#e0e7ff', '#fce7f3', '#fee2e2', '#fef3c7', '#dcfce7', '#f1f5f9',
]
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i
const fullHex = (hex: string) => hex.length === 4 ? `#${[...hex.slice(1)].map(c => c + c).join('')}` : hex

/** A colour swatch that opens the palette. Without a value the `fallback` colour is in use. */
export function ColorButton({ value, fallback = '#94a3b8', onChange, label }: {
  value: string | undefined; fallback?: string; onChange: (color: string | undefined) => void; label?: string
}) {
  const { t } = useTranslation()
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const shown = value || fallback
  const set = (color: string) => { setText(color); onChange(color.toLowerCase()) }
  return (
    <>
      <button
        ref={anchor} type="button" title={value || t('designer.color_auto')} aria-label={label ?? t('designer.button_color')} aria-expanded={open}
        onClick={() => { setText(value ?? ''); setOpen(!open) }}
        className="relative w-7 h-7 shrink-0 rounded-md border border-surface-300 dark:border-dark-surface-200 p-0.5 hover:border-brand-400"
      >
        <span className={clsx('block w-full h-full rounded-[4px]', !value && 'opacity-40')} style={{ backgroundColor: shown }} />
      </button>
      {open && (
        <Floating anchorRef={anchor} onClose={() => setOpen(false)} minWidth={224} align="end">
          <div className="p-3 space-y-3">
            <div className="grid grid-cols-7 gap-1.5">
              {PALETTE.map(c => (
                <button
                  key={c} type="button" title={c} aria-label={c} onClick={() => { set(c); setOpen(false) }} style={{ backgroundColor: c }}
                  className={clsx('w-6 h-6 rounded-md border border-black/10', value?.toLowerCase() === c && 'ring-2 ring-offset-1 ring-brand-500')}
                />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input type="color" value={HEX.test(shown) ? fullHex(shown) : '#94a3b8'} onChange={e => set(e.target.value)} aria-label={t('designer.color_custom')} title={t('designer.color_custom')} className="w-8 h-8 shrink-0 rounded-md bg-transparent cursor-pointer" />
              <input
                type="text" value={text} placeholder="#3b82f6" maxLength={7} spellCheck={false} aria-label="HEX" className={clsx(control, 'font-mono')}
                onChange={e => { const v = e.target.value.trim(); setText(v); if (HEX.test(v)) onChange(v.toLowerCase()) }}
              />
              <button type="button" title={t('designer.color_auto')} aria-label={t('designer.color_auto')} disabled={!value} onClick={() => { onChange(undefined); setOpen(false) }} className={iconButton}>
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>
        </Floating>
      )}
    </>
  )
}

export interface ColorStop { at: number; color: string }

/** Steps: each colour is for the values up to its number, the last one also for all above. A gradient blends the colours between the numbers. */
export function ColorStops({ stops = [], onChange, gradient = false, unit }: {
  stops: ColorStop[] | undefined; onChange: (stops: ColorStop[] | undefined) => void; gradient?: boolean; unit?: string
}) {
  const { t } = useTranslation()
  const change = (next: ColorStop[]) => onChange(next.length > 0 ? next : undefined)
  const patch = (i: number, p: Partial<ColorStop>) => change(stops.map((s, j) => j === i ? { ...s, ...p } : s))
  return (
    <div className="space-y-1.5">
      {stops.map((stop, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <ColorButton value={stop.color} onChange={color => patch(i, { color: color ?? '#94a3b8' })} />
          <span className="shrink-0 w-4 text-center text-xs text-slate-400">{gradient ? '=' : '<='}</span>
          <div className="flex-1 min-w-0"><NumberField value={stop.at} onChange={at => patch(i, { at: at ?? 0 })} unit={unit} /></div>
          <button type="button" onClick={() => change(stops.filter((_, j) => j !== i))} title={t('common.delete')} aria-label={t('common.delete')} className={iconButton}><X className="w-4 h-4" /></button>
        </div>
      ))}
      <AddButton label={t('designer.kpi_add_stop')} onClick={() => change([...stops, { at: stops.length ? stops[stops.length - 1].at + 1 : 0, color: PALETTE[(stops.length * 4 + 4) % 14] }])} />
    </div>
  )
}

/** Colours by the values of a column: the values of the sample, those already set, and any typed one. `palette` colours the values in their order when no colour is set. */
export function ValueColors({ values, colors = {}, palette, onChange }: {
  values: string[]; colors: Record<string, string> | undefined; palette?: readonly string[]; onChange: (colors: Record<string, string>) => void
}) {
  const { t } = useTranslation()
  const [typed, setTyped] = useState('')
  const all = [...new Set([...values, ...Object.keys(colors)])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const set = (value: string, color: string | undefined) => {
    const next = { ...colors }
    if (color) next[value] = color
    else delete next[value]
    onChange(next)
  }
  const add = () => {
    const value = typed.trim()
    if (value && !(value in colors)) set(value, PALETTE[Object.keys(colors).length % 14])
    setTyped('')
  }
  return (
    <div className="rounded-lg border border-surface-200 dark:border-dark-surface-100">
      <div className="max-h-56 overflow-y-auto py-1">
        {all.map(value => (
          <div key={value} className="flex items-center gap-2 px-2 py-0.5">
            <ColorButton value={colors[value]} fallback={palette && values.includes(value) ? palette[values.indexOf(value) % palette.length] : '#ffffff'} onChange={color => set(value, color)} label={value} />
            <span className="flex-1 min-w-0 truncate text-xs text-slate-600 dark:text-slate-300" title={value}>{value}</span>
          </div>
        ))}
        {all.length === 0 && <p className="px-2 py-1 text-xs text-slate-400">{t('designer.row_color_preview_needed')}</p>}
      </div>
      <div className="flex items-center gap-1 p-1.5 border-t border-surface-200 dark:border-dark-surface-100">
        <input value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} placeholder={t('designer.row_color_add_value')} className={control} />
        <button type="button" onClick={add} disabled={!typed.trim()} title={t('designer.add')} aria-label={t('designer.add')} className={iconButton}><Plus className="w-4 h-4" /></button>
      </div>
    </div>
  )
}

// ── Lists ──

export const AddButton = ({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" onClick={onClick} disabled={disabled} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 dark:text-brand-400 hover:text-brand-800 dark:hover:text-brand-300 disabled:opacity-40">
    <Plus className="w-3.5 h-3.5" /> {label}
  </button>
)

/** A list whose rows are dragged by the handle, or moved with Alt and the arrows when the handle has the focus */
export function SortableList<T>({ items, keyOf, onReorder, children, className }: {
  items: T[]; keyOf: (item: T) => string; onReorder: (items: T[]) => void
  children: (item: T, handle: ReactNode, index: number) => ReactNode; className?: string
}) {
  const { t } = useTranslation()
  const [dragged, setDragged] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const move = (from: number, to: number) => {
    if (from < 0 || to < 0 || to >= items.length || from === to) return
    const next = [...items]
    next.splice(to, 0, ...next.splice(from, 1))
    onReorder(next)
  }
  const indexOf = (key: string | null) => items.findIndex(i => keyOf(i) === key)
  return (
    <div className={className}>
      {items.map((item, index) => {
        const key = keyOf(item)
        const down = over === key && indexOf(dragged) < index
        return (
          <div
            key={key}
            onDragOver={e => { if (dragged === null) return; e.preventDefault(); setOver(key) }}
            onDrop={e => { if (dragged === null) return; e.preventDefault(); e.stopPropagation(); move(indexOf(dragged), index); setDragged(null); setOver(null) }}
            className={clsx(
              'relative', dragged === key && 'opacity-40',
              over === key && dragged !== key && (down ? 'shadow-[0_2px_0_var(--color-brand-500)]' : 'shadow-[0_-2px_0_var(--color-brand-500)]'),
            )}
          >
            {children(item, (
              <span
                draggable role="button" tabIndex={0} title={t('designer.drag_to_reorder')} aria-label={t('designer.drag_to_reorder')}
                onDragStart={e => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', key)
                  const row = e.currentTarget.parentElement
                  if (row) e.dataTransfer.setDragImage(row, 8, 12)
                  setDragged(key)
                }}
                onDragEnd={() => { setDragged(null); setOver(null) }}
                onKeyDown={e => {
                  if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
                  e.preventDefault()
                  move(index, index + (e.key === 'ArrowUp' ? -1 : 1))
                }}
                className="shrink-0 p-0.5 rounded-sm cursor-grab active:cursor-grabbing text-slate-300 dark:text-slate-600 hover:text-slate-500 dark:hover:text-slate-300"
              >
                <GripVertical className="w-4 h-4" />
              </span>
            ), index)}
          </div>
        )
      })}
    </div>
  )
}

export const PanelMessage = ({ children }: { children: ReactNode }) => (
  <p className="px-4 py-8 text-center text-sm text-slate-400 dark:text-slate-500">{children}</p>
)
