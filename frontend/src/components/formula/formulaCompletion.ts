import type { Completion, CompletionSource } from '@codemirror/autocomplete'
import type { EditorView } from '@codemirror/view'
import type { FormulaFunction } from '@/api/calculatedFields'
import { functionText } from './formulaMessages'
import { columnRef, partAt } from './formulaText'

export interface FormulaNames {
  columns: Array<{ name: string; kind?: string }>
  /** Names offered after a colon, with their labels */
  filters: Array<{ name: string; label: string }>
  functions: FormulaFunction[]
}

export const KEYWORDS = ['AND', 'OR', 'NOT', 'IN', 'BETWEEN', 'IS', 'NULL', 'TRUE', 'FALSE', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'BY']

/** Without arguments and groups there is nothing to write in the brackets */
const WITHOUT_ARGUMENTS = new Set(['TODAY', 'NOW'])

/** Puts a function in place of the text from-to with the cursor between its brackets; `inside` goes there too */
export function insertFunction(view: EditorView, name: string, from: number, to: number, inside = '') {
  const open = view.state.sliceDoc(to, to + 1) === '('
  const insert = open ? name : `${name}(${inside})`
  const end = from + insert.length
  view.dispatch({
    changes: { from, to, insert }, userEvent: 'input.complete', scrollIntoView: true,
    selection: { anchor: open ? end + 1 : WITHOUT_ARGUMENTS.has(name) || inside ? end : end - 1 },
  })
}

function insertColumn(view: EditorView, name: string, from: number, to: number) {
  const insert = columnRef(name)
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.complete', scrollIntoView: true })
}

/** Columns after [, filters after :, and everything in other places except inside a text */
export function formulaCompletions({ columns, filters, functions }: FormulaNames): CompletionSource {
  const columnOptions = (start: number): Completion[] => columns.map(c => ({
    label: c.name, type: 'property', detail: c.kind, boost: 2,
    apply: (view, _completion, from, to) => {
      // The rest of a name that is being changed, with its bracket
      const rest = start > 0 ? /^[^[\]\n]*\]/.exec(view.state.sliceDoc(to))?.[0].length ?? 0 : 0
      insertColumn(view, c.name, from - start, to + rest)
    },
  }))
  const filterOptions: Completion[] = filters.map(f => ({ label: `:${f.name}`, type: 'variable', detail: f.label !== f.name ? f.label : undefined }))
  const others: Completion[] = [
    ...functions.map((f): Completion => ({
      label: f.name, type: 'function', detail: f.signature.slice(f.name.length), info: () => description(f), boost: 1,
      apply: (view, _completion, from, to) => insertFunction(view, f.name, from, to),
    })),
    ...KEYWORDS.map(label => ({ label, type: 'keyword' })),
  ]

  return context => {
    const part = partAt(context.state.sliceDoc(0, context.pos))
    if (part.kind === 'text') return null
    if (part.kind === 'column') return { from: part.from + 1, options: columnOptions(1), validFor: /^[^\]]*$/ }
    const filter = context.matchBefore(/:[\p{L}\p{N}_]*/u)
    if (filter) return filterOptions.length > 0 ? { from: filter.from, options: filterOptions, validFor: /^:[\p{L}\p{N}_]*$/u } : null
    const word = context.matchBefore(/[\p{L}_][\p{L}\p{N}_]*/u)
    if (!word && !context.explicit) return null
    return { from: word?.from ?? context.pos, options: [...columnOptions(0), ...others, ...filterOptions], validFor: /^[\p{L}\p{N}_]*$/u }
  }
}

function description(f: FormulaFunction): HTMLElement {
  const box = document.createElement('div')
  box.style.maxWidth = '280px'
  box.append(functionText(f.name))
  const example = document.createElement('div')
  example.style.cssText = 'margin-top:4px;opacity:.75;font-family:monospace'
  example.textContent = f.example
  box.append(example)
  return box
}
