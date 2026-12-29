// The server writes its notes on a query plan in English; the known ones are shown in the language of the UI
const NOTES: Array<[start: string, key: string]> = [
  ['Sequential scan detected', 'seq_scan'],
  ['Consider adding an index on columns used in WHERE', 'add_index'],
  ['Sort operation without index', 'sort'],
  ['Add an index on ORDER BY', 'sort_index'],
  ['Nested loop join', 'nested_loop'],
  ['Consider rewriting as a hash join', 'nested_loop_index'],
  ['Large result set without filtering', 'large_result'],
  ['Add WHERE conditions or LIMIT', 'add_filter'],
  ['High estimated cost', 'high_cost'],
  ['Leading wildcard in LIKE', 'like'],
  ['Use explicit column list', 'select_all'],
  ['DISTINCT on large result sets', 'distinct'],
  ['Query plan looks efficient', 'good'],
]

/** Key of the translated note, or undefined for an unknown one */
export function planNoteKey(text: string): string | undefined {
  const key = NOTES.find(([start]) => text.startsWith(start))?.[1]
  return key && `monitoring.note.${key}`
}
