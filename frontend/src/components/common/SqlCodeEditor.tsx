import { useEffect, useImperativeHandle, useRef } from 'react'
import type { Ref } from 'react'
import { Decoration, EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import { Compartment, EditorState, Prec, StateEffect, StateField } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { keywordCompletionSource, schemaCompletionSource, sql } from '@codemirror/lang-sql'
import type { SQLNamespace } from '@codemirror/lang-sql'
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark'
import { indentWithTab } from '@codemirror/commands'
import { defaultHighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { acceptCompletion, autocompletion, closeCompletion } from '@codemirror/autocomplete'
import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete'
import { basicSetup } from 'codemirror'
import { useThemeStore } from '@/store/themeStore'
import { functionCompletions, sqlDialect } from '@/components/sql/dialects'
import { extractSqlParams, referencedTables } from '@/components/sql/sqlText'
import type { SchemaTable } from '@/api/datasources'

export interface SqlEditorHandle {
  focus: () => void
  /** Puts the text in place of the selection. */
  insert: (text: string) => void
  /** Replaces the whole text as one undoable step. */
  replaceAll: (text: string) => void
  selection: () => { text: string; from: number }
  select: (from: number, to: number) => void
}

interface Props {
  ref?: Ref<SqlEditorHandle>
  value: string
  onChange?: (value: string) => void
  onExecute?: () => void
  readOnly?: boolean
  placeholder?: string
  className?: string
  dialect?: string
  tables?: SchemaTable[]
  defaultSchema?: string
  /** Names offered after a colon. */
  parameters?: string[]
  errorRange?: { from: number; to: number } | null
  onSelectionChange?: (hasSelection: boolean) => void
  autoFocus?: boolean
}

const PLAIN_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/

const setErrorRange = StateEffect.define<{ from: number; to: number } | null>()
const errorField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    let next = tr.docChanged ? Decoration.none : marks
    for (const effect of tr.effects) {
      if (!effect.is(setErrorRange)) continue
      const range = effect.value
      const to = range ? Math.min(range.to, tr.newDoc.length) : 0
      next = range && range.from < to ? Decoration.set([Decoration.mark({ class: 'cm-sql-error' }).range(range.from, to)]) : Decoration.none
    }
    return next
  },
  provide: field => EditorView.decorations.from(field),
})

function editorTheme(dark: boolean): Extension {
  const line = dark ? '#334155' : '#e2e8f0'
  const panel = dark ? '#1e293b' : '#f8fafc'
  const text = dark ? '#e2e8f0' : '#0f172a'
  const muted = dark ? '#64748b' : '#94a3b8'
  return [
    EditorView.theme({
      '&': { fontSize: '13px', height: '100%', color: text, backgroundColor: dark ? '#0f172a' : '#ffffff' },
      '&.cm-focused': { outline: 'none' },
      '.cm-scroller': { overflow: 'auto', fontFamily: "'Cascadia Code', 'Fira Code', Consolas, monospace", fontVariantLigatures: 'none', lineHeight: '1.55' },
      '.cm-content': { caretColor: dark ? '#f8fafc' : '#0f172a', padding: '8px 0' },
      '.cm-cursor': { borderLeftColor: dark ? '#f8fafc' : '#0f172a' },
      '.cm-gutters': { backgroundColor: panel, color: muted, borderRight: `1px solid ${line}` },
      '.cm-activeLineGutter': { backgroundColor: line, color: text },
      '.cm-activeLine': { backgroundColor: dark ? '#1e293b80' : '#f1f5f980' },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
        { backgroundColor: dark ? '#3b82f655' : '#bfdbfe' },
      '.cm-selectionMatch': { backgroundColor: dark ? '#3b82f633' : '#dbeafe' },
      '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: dark ? '#475569' : '#cbd5e1', color: 'inherit' },
      '.cm-foldPlaceholder': { backgroundColor: line, border: 'none', color: muted, padding: '0 6px' },
      '.cm-tooltip': { backgroundColor: dark ? '#1e293b' : '#ffffff', border: `1px solid ${line}`, borderRadius: '8px', color: text, overflow: 'hidden' },
      '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'inherit', maxHeight: '16em' },
      '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '3px 10px 3px 6px' },
      '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: '#2563eb', color: '#ffffff' },
      '.cm-completionDetail': { color: muted, fontStyle: 'normal', marginLeft: '1em' },
      'li[aria-selected] .cm-completionDetail': { color: '#dbeafe' },
      '.cm-completionInfo': { padding: '6px 10px', maxWidth: '320px' },
      '.cm-panels': { backgroundColor: panel, color: text, borderColor: line },
      '.cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-gotoLine input': {
        backgroundColor: dark ? '#0f172a' : '#ffffff', backgroundImage: 'none', color: text, border: `1px solid ${line}`, borderRadius: '6px', padding: '3px 8px',
      },
      '.cm-panel.cm-search [name=close]': { color: text, border: 'none', backgroundColor: 'transparent' },
      '.cm-sql-error': { textDecoration: 'underline wavy #ef4444', textUnderlineOffset: '3px', backgroundColor: '#ef444422' },
    }, { dark }),
    syntaxHighlighting(dark ? oneDarkHighlightStyle : defaultHighlightStyle),
  ]
}

function columnOption(column: { name: string; type: string; comment?: string }, table: string, boost: number): Completion {
  return {
    label: column.name,
    type: 'property',
    detail: column.type,
    info: column.comment ? `${table}: ${column.comment}` : table,
    boost,
    ...(PLAIN_NAME.test(column.name) ? {} : { apply: `"${column.name.replace(/"/g, '""')}"` }),
  }
}

/** Tables with their schema, columns of the tables the query reads, functions. */
function objectSource(tables: SchemaTable[], defaultSchema: string | undefined, functions: Completion[]): CompletionSource {
  const names: Completion[] = tables.map(t => {
    const short = !t.schema || t.schema === defaultSchema
    return {
      label: short ? t.name : `${t.schema}.${t.name}`,
      type: t.type.toUpperCase().includes('VIEW') ? 'interface' : 'class',
      detail: short ? t.schema : undefined,
    }
  })
  return (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(/[\p{L}_][\p{L}\p{N}_]*/u)
    if (!word && !context.explicit) return null
    const from = word?.from ?? context.pos
    if (/[.:"`]/.test(context.state.sliceDoc(from - 1, from))) return null
    const columns: Completion[] = []
    const seen = new Set<string>()
    for (const ref of referencedTables(context.state.doc.toString())) {
      const table = tables.find(t => t.name === ref.table && (ref.schema ? t.schema === ref.schema : !t.schema || t.schema === defaultSchema))
        ?? tables.find(t => t.name === ref.table && !ref.schema)
      if (!table) continue
      for (const column of table.columns) {
        if (seen.has(column.name)) continue
        seen.add(column.name)
        columns.push(columnOption(column, table.name, 2))
      }
    }
    return { from, options: [...columns, ...names, ...functions], validFor: /^[\p{L}\p{N}_]*$/u }
  }
}

function parameterSource(known: string[]): CompletionSource {
  return context => {
    const word = context.matchBefore(/(?<!:):[\p{L}\p{N}_]*/u)
    if (!word) return null
    const typed = word.text.slice(1)
    const names = new Set([...known, ...extractSqlParams(context.state.doc.toString()).filter(p => p !== typed)])
    if (names.size === 0) return null
    return { from: word.from, options: [...names].map(name => ({ label: `:${name}`, type: 'variable' })), validFor: /^:[\p{L}\p{N}_]*$/u }
  }
}

const inText = (context: CompletionContext) =>
  /String|Comment/.test(syntaxTree(context.state).resolveInner(context.pos, -1).name)

// After a colon only parameters fit
const notInTextOrParameter = (source: CompletionSource): CompletionSource => context =>
  inText(context) || context.matchBefore(/:[\p{L}\p{N}_]*/u) ? null : source(context)

function language(doc: string, type: string | undefined, tables: SchemaTable[], defaultSchema: string | undefined, parameters: string[]): Extension {
  const dialect = sqlDialect(type)
  const schema: Record<string, SQLNamespace> = {}
  for (const table of tables) {
    const space = (schema[table.schema || defaultSchema || ''] ??= {}) as Record<string, SQLNamespace>
    space[table.name] = table.columns.map(c => columnOption(c, table.name, 0))
  }
  // Keywords are offered in the case the query is written in
  const upperCase = !/\bselect\b/.test(doc)
  const parameterNames = parameterSource(parameters)
  return [
    sql({ dialect }),
    autocompletion({
      override: [
        context => inText(context) ? null : parameterNames(context),
        notInTextOrParameter(objectSource(tables, defaultSchema, functionCompletions(type))),
        // Names after a dot: tables of a schema, columns of a table or of its alias
        notInTextOrParameter(context => context.matchBefore(/\.\s*["`]?[\p{L}\p{N}_]*/u)
          ? schemaCompletionSource({ dialect, schema, defaultSchema })(context) : null),
        notInTextOrParameter(keywordCompletionSource(dialect, upperCase)),
      ],
      maxRenderedOptions: 60,
    }),
  ]
}

const NO_TABLES: SchemaTable[] = []
const NO_NAMES: string[] = []

export default function SqlCodeEditor({
  ref, value, onChange, onExecute, readOnly = false, placeholder, className, dialect, tables = NO_TABLES, defaultSchema,
  parameters = NO_NAMES, errorRange, onSelectionChange, autoFocus,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const isDark = useThemeStore(s => s.isDark)
  const handlers = useRef({ onChange, onExecute, onSelectionChange })
  useEffect(() => { handlers.current = { onChange, onExecute, onSelectionChange } })
  // Settings change inside compartments, so the undo history and the cursor survive
  const parts = useRef({ theme: new Compartment(), language: new Compartment(), readOnly: new Compartment(), placeholder: new Compartment() })

  useImperativeHandle(ref, () => ({
    focus: () => viewRef.current?.focus(),
    insert: text => {
      const view = viewRef.current
      if (!view) return
      view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input' })
      view.focus()
    },
    replaceAll: text => {
      const view = viewRef.current
      if (!view) return
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: Math.min(view.state.selection.main.head, text.length) }, userEvent: 'input' })
      view.focus()
    },
    selection: () => {
      const view = viewRef.current
      if (!view) return { text: '', from: 0 }
      const { from, to } = view.state.selection.main
      return { text: view.state.sliceDoc(from, to), from }
    },
    select: (from, to) => {
      const view = viewRef.current
      if (!view) return
      const end = view.state.doc.length
      view.dispatch({ selection: { anchor: Math.min(from, end), head: Math.min(to, end) }, scrollIntoView: true })
      view.focus()
    },
  }), [])

  useEffect(() => {
    if (!containerRef.current) return
    const { theme, language: lang, readOnly: ro, placeholder: ph } = parts.current
    const view = new EditorView({
      parent: containerRef.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          Prec.highest(keymap.of([
            { key: 'Mod-Enter', run: view => { closeCompletion(view); handlers.current.onExecute?.(); return !!handlers.current.onExecute } },
            { key: 'Tab', run: acceptCompletion },
          ])),
          basicSetup,
          keymap.of([indentWithTab]),
          theme.of(editorTheme(isDark)),
          lang.of(language(value, dialect, tables, defaultSchema, parameters)),
          ro.of(EditorState.readOnly.of(readOnly)),
          ph.of(cmPlaceholder(placeholder || 'SELECT ...')),
          errorField,
          EditorView.lineWrapping,
          EditorView.updateListener.of(update => {
            if (update.docChanged) handlers.current.onChange?.(update.state.doc.toString())
            if (update.selectionSet || update.docChanged) handlers.current.onSelectionChange?.(!update.state.selection.main.empty)
          }),
        ],
      }),
    })
    viewRef.current = view
    if (autoFocus) view.focus()
    return () => { view.destroy(); viewRef.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    viewRef.current?.dispatch({ effects: parts.current.theme.reconfigure(editorTheme(isDark)) })
  }, [isDark])

  useEffect(() => {
    const view = viewRef.current
    view?.dispatch({ effects: parts.current.language.reconfigure(language(view.state.doc.toString(), dialect, tables, defaultSchema, parameters)) })
  }, [dialect, tables, defaultSchema, parameters])

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: [
        parts.current.readOnly.reconfigure(EditorState.readOnly.of(readOnly)),
        parts.current.placeholder.reconfigure(cmPlaceholder(placeholder || 'SELECT ...')),
      ],
    })
  }, [readOnly, placeholder])

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setErrorRange.of(errorRange ?? null) })
  }, [errorRange])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current !== value) view.dispatch({ changes: { from: 0, to: current.length, insert: value } })
  }, [value])

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className={`h-full overflow-hidden rounded-lg border border-surface-200 dark:border-dark-surface-100 focus-within:border-brand-500 ${className || ''}`}
    />
  )
}
