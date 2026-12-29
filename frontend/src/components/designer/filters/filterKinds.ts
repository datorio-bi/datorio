import {
  Calendar, CalendarRange, CheckSquare, ChevronDownSquare, Hash, ListChecks, RectangleEllipsis, SlidersHorizontal, TextCursorInput, type LucideIcon,
} from 'lucide-react'
import { parseParamConfig } from '@/utils/paramConfig'
import { rangeNames } from '@/utils/reportParams'
import { newId, type DesignerParameter, type FilterControl } from '../model'

/** How a filter looks to the reader of the report; the server keeps it as a parameter type and a control type */
export type FilterKind = 'text' | 'number' | 'slider' | 'dropdown' | 'buttons' | 'multi' | 'date' | 'period' | 'flag'

export const FILTER_KINDS: ReadonlyArray<{ kind: FilterKind; icon: LucideIcon }> = [
  { kind: 'dropdown', icon: ChevronDownSquare },
  { kind: 'multi', icon: ListChecks },
  { kind: 'buttons', icon: RectangleEllipsis },
  { kind: 'date', icon: Calendar },
  { kind: 'period', icon: CalendarRange },
  { kind: 'text', icon: TextCursorInput },
  { kind: 'number', icon: Hash },
  { kind: 'slider', icon: SlidersHorizontal },
  { kind: 'flag', icon: CheckSquare },
]

const LISTS: ReadonlySet<FilterKind> = new Set<FilterKind>(['dropdown', 'buttons', 'multi'])
export const hasOptions = (kind: FilterKind) => LISTS.has(kind)

/** The same order of rules as on the filter panel of the viewer */
export function kindOf({ paramType, control }: DesignerParameter): FilterKind {
  const type = control?.controlType
  if (type === 'CHECKBOX' || (paramType === 'BOOLEAN' && !type)) return 'flag'
  if (paramType === 'MULTI_SELECT' || type === 'MULTI_CHECKBOX') return 'multi'
  if (type === 'SLIDER') return 'slider'
  if (type === 'RADIO') return 'buttons'
  if (type === 'DROPDOWN' || paramType === 'SELECT') return 'dropdown'
  if (paramType === 'DATE_RANGE') return 'period'
  if (paramType === 'DATE' || type === 'DATE_PICKER') return 'date'
  return paramType === 'NUMBER' ? 'number' : 'text'
}

const EMPTY_CONTROL: FilterControl = {
  controlType: 'INPUT', datasourceId: null, optionsQuery: '', sliderMin: null, sliderMax: null, sliderStep: null, config: {},
}

/** Turns a filter into another kind; the list of values stays while both kinds have one */
export function withKind(p: DesignerParameter, kind: FilterKind): Partial<DesignerParameter> {
  const before = kindOf(p)
  if (before === kind) return {}
  const base = p.control ?? EMPTY_CONTROL
  const list = (controlType: string): FilterControl => ({ ...base, controlType, sliderMin: null, sliderMax: null, sliderStep: null })
  // A default of another kind makes no sense, except between texts and lists
  const textual = (k: FilterKind) => k === 'text' || k === 'dropdown' || k === 'buttons'
  const keepsDefault = (textual(before) && (textual(kind) || kind === 'multi')) || (before === 'number' && kind === 'slider') || (before === 'slider' && kind === 'number')
  const patch: Partial<DesignerParameter> = keepsDefault ? {} : { defaultValue: '' }
  switch (kind) {
    case 'text': return { ...patch, paramType: 'STRING', control: null }
    case 'number': return { ...patch, paramType: 'NUMBER', control: null }
    case 'slider': return { ...patch, paramType: 'NUMBER', control: { ...EMPTY_CONTROL, controlType: 'SLIDER', sliderMin: 0, sliderMax: 100, sliderStep: 1 } }
    case 'dropdown': return { ...patch, paramType: 'SELECT', control: list('DROPDOWN') }
    case 'buttons': return { ...patch, paramType: 'SELECT', control: list('RADIO') }
    case 'multi': return { ...patch, paramType: 'MULTI_SELECT', control: list('MULTI_CHECKBOX') }
    case 'date': return { ...patch, paramType: 'DATE', control: null }
    case 'period': return { ...patch, paramType: 'DATE_RANGE', control: null }
    case 'flag': return { ...patch, paramType: 'BOOLEAN', control: { ...EMPTY_CONTROL, controlType: 'CHECKBOX' } }
  }
}

export function newFilter(name: string, kind: FilterKind): DesignerParameter {
  const plain: DesignerParameter = { key: newId('p'), name, label: '', paramType: 'STRING', defaultValue: '', isRequired: false, config: '{}', control: null }
  return { ...plain, ...withKind(plain, kind) }
}

/** The kind that a name of a query parameter suggests */
export const guessKind = (name: string): FilterKind =>
  /(^|_)(date|day|dt|from|to|since|until)(_|$)/i.test(name) || /^(start|end)_?(date|day)?$/i.test(name) ? 'date' : 'text'

export function freeName(base: string, taken: string[]): string {
  let name = base
  for (let i = 2; taken.includes(name); i++) name = `${base}_${i}`
  return name
}

/** How the filter is written in queries */
export const placeholders = (p: DesignerParameter): string[] => {
  const name = p.name.trim()
  if (!name) return []
  return p.paramType === 'DATE_RANGE' ? [`:${rangeNames(name).from}`, `:${rangeNames(name).to}`] : [`:${name}`]
}

/** Values typed in the settings of a filter, for one without a query */
export function typedOptions(config: unknown): string[] {
  const { options } = parseParamConfig(config)
  if (Array.isArray(options)) return options.map(String)
  return typeof options === 'string' ? options.split(',').map(s => s.trim()).filter(Boolean) : []
}

export function withTypedOptions(config: unknown, options: string[]): string {
  const next = { ...parseParamConfig(config) }
  if (options.length > 0) next.options = options
  else delete next.options
  return JSON.stringify(next)
}
