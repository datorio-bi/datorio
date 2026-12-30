import type { CalculatedField, EvaluateRequest } from '@/api/calculatedFields'
import type { DesignerWidget } from '@/components/designer/model'
import type { ChartLayerItem, WidgetData } from '@/types'

/** Texts, [columns] and :filters of a formula; a closing character is written twice inside its name */
const PARTS = /'(?:[^']|'')*'|"(?:[^"]|"")*"|\[((?:[^\]]|\]\])*)\]|:([\p{L}_][\p{L}\p{N}_]*)/gu

export const columnRef = (name: string) => `[${name.replace(/]/g, ']]')}]`

const unique = (names: Array<string | undefined>) => [...new Set(names.filter((n): n is string => n !== undefined))]
export const columnsIn = (formula: string) => unique([...formula.matchAll(PARTS)].map(m => m[1]?.replace(/]]/g, ']')))
export const filtersIn = (formula: string) => unique([...formula.matchAll(PARTS)].map(m => m[2]))

type Config = Record<string, unknown>

export const calculatedFieldsOf = (config: Config | undefined): CalculatedField[] =>
  Array.isArray(config?.calculatedFields)
    ? (config.calculatedFields as unknown[]).flatMap(f => f && typeof f === 'object' && typeof (f as CalculatedField).name === 'string'
      ? [{ name: (f as CalculatedField).name, formula: String((f as CalculatedField).formula ?? '') }] : [])
    : []

/** Values of the columns that the formulas name come first; of the others the server gets only the names, to check the formulas */
export function evaluationTable(data: WidgetData, types: Record<string, string>, formulas: string[]): Pick<EvaluateRequest, 'columns' | 'rows'> {
  const used = new Set(formulas.flatMap(columnsIn))
  const sent = data.columns.filter(c => used.has(c))
  const columns = [...sent, ...data.columns.filter(c => !used.has(c))]
  return { columns: columns.map(name => ({ name, type: types[name] })), rows: data.rows.map(row => sent.map(c => row[c] ?? null)) }
}

/** What the text ends in: an open text, an open [column, or neither of them */
export function partAt(before: string): { kind: 'text' | 'column' | 'code'; from: number } {
  for (let i = 0; i < before.length;) {
    const char = before[i]
    const close = char === '[' ? ']' : char === "'" || char === '"' ? char : ''
    const from = i++
    while (close) {
      const end = before.indexOf(close, i)
      if (end < 0) return { kind: close === ']' ? 'column' : 'text', from }
      // A closing character written twice is a part of the text
      i = end + 1
      if (before[i] !== close) break
      i++
    }
  }
  return { kind: 'code', from: before.length }
}

/** The fields that the formulas use, directly or through each other */
export function fieldsUsedBy(formulas: string[], fields: CalculatedField[]): CalculatedField[] {
  const used = new Set<CalculatedField>()
  const add = (formula: string) => {
    for (const name of columnsIn(formula)) {
      const field = fields.find(f => f.name === name)
      if (field && !used.has(field)) { used.add(field); add(field.formula) }
    }
  }
  formulas.forEach(add)
  return fields.filter(f => used.has(f))
}

/** The function the cursor is in, for the hint under the editor */
export function functionAt(formula: string, cursor: number): string | null {
  // Brackets inside texts and column names do not count
  const text = formula.replace(PARTS, part => ' '.repeat(part.length))
  const word = /[\p{L}_][\p{L}\p{N}_]*$/u.exec(text.slice(0, cursor))
  if (word) {
    const name = /^[\p{L}\p{N}_]*/u.exec(text.slice(word.index))![0]
    if (/^\s*\(/.test(text.slice(word.index + name.length))) return name.toUpperCase()
  }
  for (let i = cursor - 1, depth = 0; i >= 0; i--) {
    if (text[i] === ')') depth++
    else if (text[i] === '(' && depth-- === 0) {
      const name = /([\p{L}_][\p{L}\p{N}_]*)\s*$/u.exec(text.slice(0, i))
      if (name) return name[1].toUpperCase()
      depth = 0
    }
  }
  return null
}

// ── A new name of a field ──

const NAME_KEY = /(Field|Column)$|^(rowColorBy|colorBy|series|field|column)$/
const NAME_LISTS = new Set(['valueFields', 'visibleColumns'])
const BY_NAME = new Set(['columnFormatters', 'columnNumberFormats', 'totalsPerColumn'])

const renamedInFormula = (formula: string, from: string, to: string) =>
  formula.replace(PARTS, (part, column?: string) => column?.replace(/]]/g, ']') === from ? columnRef(to) : part)

const renamedInText = (text: string, from: string, to: string) =>
  text.split(`{${from}}`).join(`{${to}}`).split(`{${from}:`).join(`{${to}:`)

/** Settings that hold names of columns, with the new name in place of the old one */
function renamedInConfig(value: unknown, from: string, to: string, key = ''): unknown {
  if (typeof value === 'string') return NAME_KEY.test(key) && value === from ? to : value
  if (Array.isArray(value)) return value.map(v => NAME_LISTS.has(key) ? (v === from ? to : v) : renamedInConfig(v, from, to))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [BY_NAME.has(key) && k === from ? to : k, renamedInConfig(v, from, to, k)]))
}

/** The widget and its series after a field got another name: its settings, texts and the other formulas follow */
export function renameField(widget: DesignerWidget, layers: ChartLayerItem[] | undefined, from: string, to: string) {
  const { calculatedFields: _fields, ...config } = widget.chartConfig
  const chartConfig: Config = {
    ...renamedInConfig(config, from, to) as Config,
    calculatedFields: calculatedFieldsOf(widget.chartConfig).map(f => ({ name: f.name === from ? to : f.name, formula: renamedInFormula(f.formula, from, to) })),
  }
  return {
    widget: { ...widget, title: renamedInText(widget.title, from, to), body: renamedInText(widget.body, from, to), chartConfig },
    layers: layers?.map(l => l.datasourceId || l.queryId ? l : renamedInConfig(l, from, to) as ChartLayerItem),
  }
}

/** The settings without a deleted field; a role it had, such as the value of a card, stays to be chosen anew */
export function configWithoutField(config: Config, name: string): Config {
  const next = { ...config, calculatedFields: calculatedFieldsOf(config).filter(f => f.name !== name) } as Config
  if ((next.calculatedFields as unknown[]).length === 0) delete next.calculatedFields
  for (const key of NAME_LISTS) if (Array.isArray(next[key])) next[key] = (next[key] as unknown[]).filter(v => v !== name)
  for (const key of BY_NAME) {
    const all = next[key] as Config | undefined
    if (!all || !(name in all)) continue
    const { [name]: _removed, ...rest } = all
    if (Object.keys(rest).length > 0) next[key] = rest
    else delete next[key]
  }
  return next
}
