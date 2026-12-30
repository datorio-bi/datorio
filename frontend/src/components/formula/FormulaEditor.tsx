import { useEffect, useImperativeHandle, useRef } from 'react'
import type { Ref } from 'react'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { Decoration, EditorView, MatchDecorator, ViewPlugin, keymap, placeholder as cmPlaceholder } from '@codemirror/view'
import type { DecorationSet, ViewUpdate } from '@codemirror/view'
import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, closeCompletion, completionKeymap } from '@codemirror/autocomplete'
import { bracketMatching } from '@codemirror/language'
import { minimalSetup } from 'codemirror'
import clsx from 'clsx'
import { editorTheme, errorField, setErrorRange } from '@/components/common/codeEditor'
import { useThemeStore } from '@/store/themeStore'
import { KEYWORDS, formulaCompletions, insertFunction, type FormulaNames } from './formulaCompletion'
import { columnRef } from './formulaText'

export interface FormulaEditorHandle {
  focus: () => void
  insertColumn: (name: string) => void
  insertFilter: (name: string) => void
  /** Puts NAME() at the cursor, around the selected text when there is some */
  insertFunction: (name: string) => void
}

interface Props {
  ref?: Ref<FormulaEditorHandle>
  value: string
  onChange: (value: string) => void
  onCursor?: (position: number) => void
  onSubmit?: () => void
  names: FormulaNames
  errorRange?: { from: number; to: number } | null
  placeholder: string
  label: string
  autoFocus?: boolean
  className?: string
}

// ── Colours of the parts of a formula ──

const WORDS = new Set(KEYWORDS)
const PART = /(?<text>'(?:[^']|'')*'?|"(?:[^"]|"")*"?)|(?<column>\[(?:[^\]]|\]\])*\]?)|(?<filter>:[\p{L}_][\p{L}\p{N}_]*)|(?<number>(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|(?<word>[\p{L}_][\p{L}\p{N}_]*)/gu
const marks = Object.fromEntries(['text', 'column', 'filter', 'number', 'function', 'keyword'].map(kind => [kind, Decoration.mark({ class: `cm-formula-${kind}` })]))

const decorator = new MatchDecorator({
  regexp: PART,
  decoration: (match, view, pos) => {
    const { word, ...others } = match.groups ?? {}
    if (word === undefined) return marks[Object.keys(others).find(k => others[k] !== undefined)!]
    if (WORDS.has(word.toUpperCase())) return marks.keyword
    return /^\s*\(/.test(view.state.sliceDoc(pos + word.length, pos + word.length + 10)) ? marks.function : null
  },
})

const colours = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = decorator.createDeco(view) }
  update(update: ViewUpdate) { this.decorations = decorator.updateDeco(update, this.decorations) }
}, { decorations: plugin => plugin.decorations })

const theme = (dark: boolean): Extension => [
  editorTheme(dark),
  EditorView.theme({
    '.cm-content': { padding: '8px' },
    '.cm-formula-text': { color: dark ? '#86efac' : '#15803d' },
    '.cm-formula-column': { color: dark ? '#93c5fd' : '#1d4ed8', backgroundColor: dark ? 'rgba(59,130,246,0.18)' : 'rgba(59,130,246,0.10)', borderRadius: '3px' },
    '.cm-formula-filter': { color: dark ? '#fcd34d' : '#b45309' },
    '.cm-formula-number': { color: dark ? '#fda4af' : '#be123c' },
    '.cm-formula-function': { color: dark ? '#c4b5fd' : '#6d28d9', fontWeight: '600' },
    '.cm-formula-keyword': { color: dark ? '#f0abfc' : '#a21caf', fontWeight: '600' },
  }, { dark }),
]

const completion = (names: FormulaNames) => autocompletion({ override: [formulaCompletions(names)], maxRenderedOptions: 80 })

/** The text of a formula: colours, completion of columns, filters and functions, a mark under an error */
export default function FormulaEditor({ ref, value, onChange, onCursor, onSubmit, names, errorRange, placeholder, label, autoFocus, className }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const isDark = useThemeStore(s => s.isDark)
  const handlers = useRef({ onChange, onCursor, onSubmit })
  useEffect(() => { handlers.current = { onChange, onCursor, onSubmit } })
  const parts = useRef({ theme: new Compartment(), completion: new Compartment() })

  useImperativeHandle(ref, () => {
    const insert = (text: string) => {
      const view = viewRef.current
      if (!view) return
      view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input' })
      view.focus()
    }
    return {
      focus: () => viewRef.current?.focus(),
      insertColumn: name => insert(columnRef(name)),
      insertFilter: name => insert(`:${name}`),
      insertFunction: name => {
        const view = viewRef.current
        if (!view) return
        const { from, to } = view.state.selection.main
        insertFunction(view, name, from, to, view.state.sliceDoc(from, to))
        view.focus()
      },
    }
  }, [])

  useEffect(() => {
    if (!containerRef.current) return
    const view = new EditorView({
      parent: containerRef.current,
      state: EditorState.create({
        doc: value,
        selection: { anchor: value.length },
        extensions: [
          Prec.highest(keymap.of([
            { key: 'Mod-Enter', run: view => { closeCompletion(view); handlers.current.onSubmit?.(); return true } },
            { key: 'Tab', run: acceptCompletion },
          ])),
          keymap.of([...closeBracketsKeymap, ...completionKeymap]),
          minimalSetup,
          closeBrackets(),
          bracketMatching(),
          colours,
          parts.current.theme.of(theme(isDark)),
          parts.current.completion.of(completion(names)),
          cmPlaceholder(placeholder),
          errorField,
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': label }),
          EditorView.updateListener.of(update => {
            if (update.docChanged) handlers.current.onChange(update.state.doc.toString())
            if (update.selectionSet || update.docChanged) handlers.current.onCursor?.(update.state.selection.main.head)
          }),
        ],
      }),
    })
    viewRef.current = view
    if (autoFocus) view.focus()
    return () => { view.destroy(); viewRef.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    viewRef.current?.dispatch({ effects: parts.current.theme.reconfigure(theme(isDark)) })
  }, [isDark])

  useEffect(() => {
    viewRef.current?.dispatch({ effects: parts.current.completion.reconfigure(completion(names)) })
  }, [names])

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setErrorRange.of(errorRange ?? null) })
  }, [errorRange])

  return (
    <div
      ref={containerRef} dir="ltr"
      className={clsx('overflow-hidden rounded-lg border border-surface-300 dark:border-dark-surface-200 focus-within:border-brand-500', className)}
    />
  )
}
