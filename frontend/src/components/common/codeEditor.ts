import { Decoration, EditorView } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import { StateEffect, StateField } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'

/** Parts shared by the editors of SQL and of formulas */

export const setErrorRange = StateEffect.define<{ from: number; to: number } | null>()
export const errorField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    let next = tr.docChanged ? Decoration.none : marks
    for (const effect of tr.effects) {
      if (!effect.is(setErrorRange)) continue
      const range = effect.value
      const to = range ? Math.min(range.to, tr.newDoc.length) : 0
      next = range && range.from < to ? Decoration.set([Decoration.mark({ class: 'cm-error-range' }).range(range.from, to)]) : Decoration.none
    }
    return next
  },
  provide: field => EditorView.decorations.from(field),
})

export function editorTheme(dark: boolean): Extension {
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
      '.cm-error-range': { textDecoration: 'underline wavy #ef4444', textUnderlineOffset: '3px', backgroundColor: '#ef444422' },
    }, { dark }),
    syntaxHighlighting(dark ? oneDarkHighlightStyle : defaultHighlightStyle),
  ]
}
