import { useEffect, useRef } from 'react'
import { EditorView, keymap } from '@codemirror/view'
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state'
import { defaultHighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { indentWithTab } from '@codemirror/commands'
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark'
import { basicSetup } from 'codemirror'
import { useThemeStore } from '@/store/themeStore'

const KEYWORDS = /^(?:break|case|catch|class|const|continue|default|delete|do|else|false|finally|for|function|if|in|instanceof|let|new|null|of|return|switch|this|throw|true|try|typeof|undefined|var|void|while)\b/

// Enough of JavaScript for colours; the full grammar would be one more dependency
const javascript = StreamLanguage.define<{ block: boolean; template: boolean }>({
  startState: () => ({ block: false, template: false }),
  token(stream, state) {
    if (state.block) {
      if (stream.skipTo('*/')) { stream.match('*/'); state.block = false } else stream.skipToEnd()
      return 'comment'
    }
    if (state.template || stream.peek() === '`') {
      if (!state.template) stream.next()
      state.template = true
      for (let ch = stream.next(); ch; ch = stream.next()) {
        if (ch === '\\') stream.next()
        else if (ch === '`') { state.template = false; break }
      }
      return 'string'
    }
    if (stream.eatSpace()) return null
    if (stream.match('//')) { stream.skipToEnd(); return 'comment' }
    if (stream.match('/*')) { state.block = true; return 'comment' }
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'(?:[^'\\]|\\.)*'?/)) return 'string'
    if (stream.match(/^\d[\d.]*(?:e[+-]?\d+)?/i)) return 'number'
    if (stream.match(KEYWORDS)) return 'keyword'
    if (stream.match(/^[\w$]+/)) return 'variableName'
    stream.next()
    return null
  },
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } }, closeBrackets: { brackets: ['(', '[', '{', '"', "'", '`'] } },
})

function theme(dark: boolean): Extension {
  const line = dark ? '#334155' : '#e2e8f0'
  const panel = dark ? '#1e293b' : '#f8fafc'
  const text = dark ? '#e2e8f0' : '#0f172a'
  return [
    EditorView.theme({
      '&': { fontSize: '13px', height: '100%', color: text, backgroundColor: dark ? '#0f172a' : '#ffffff' },
      '&.cm-focused': { outline: 'none' },
      '.cm-scroller': { overflow: 'auto', fontFamily: "'Cascadia Code', 'Fira Code', Consolas, monospace", lineHeight: '1.55' },
      '.cm-content': { caretColor: text, padding: '8px 0' },
      '.cm-cursor': { borderLeftColor: text },
      '.cm-gutters': { backgroundColor: panel, color: dark ? '#64748b' : '#94a3b8', borderRight: `1px solid ${line}` },
      '.cm-activeLineGutter': { backgroundColor: line, color: text },
      '.cm-activeLine': { backgroundColor: dark ? '#1e293b80' : '#f1f5f980' },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: dark ? '#3b82f655' : '#bfdbfe' },
      '.cm-panels, .cm-tooltip': { backgroundColor: panel, color: text, borderColor: line },
    }, { dark }),
    syntaxHighlighting(dark ? oneDarkHighlightStyle : defaultHighlightStyle),
  ]
}

interface Props {
  value: string
  onChange: (value: string) => void
  onRun: () => void
  label: string
}

export default function JsCodeEditor({ value, onChange, onRun, label }: Props) {
  const dark = useThemeStore(s => s.isDark)
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const themeRef = useRef(new Compartment())
  const callbacks = useRef({ onChange, onRun })
  useEffect(() => { callbacks.current = { onChange, onRun } })
  const initial = useRef({ value, dark, label })

  useEffect(() => {
    const view = new EditorView({
      parent: hostRef.current!,
      state: EditorState.create({
        doc: initial.current.value,
        extensions: [
          Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => { callbacks.current.onRun(); return true } }])),
          basicSetup, keymap.of([indentWithTab]), javascript, themeRef.current.of(theme(initial.current.dark)),
          EditorView.contentAttributes.of({ 'aria-label': initial.current.label }),
          EditorView.updateListener.of(u => { if (u.docChanged) callbacks.current.onChange(u.state.doc.toString()) }),
        ],
      }),
    })
    viewRef.current = view
    return () => view.destroy()
  }, [])

  useEffect(() => { viewRef.current?.dispatch({ effects: themeRef.current.reconfigure(theme(dark)) }) }, [dark])
  useEffect(() => {
    const view = viewRef.current
    if (view && view.state.doc.toString() !== value) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } })
  }, [value])

  return <div ref={hostRef} className="h-full overflow-hidden rounded-lg border border-surface-300 dark:border-dark-surface-200 focus-within:ring-2 focus-within:ring-brand-500" />
}
