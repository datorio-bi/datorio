// Text work on SQL: tokens, parameters, formatting. Everything here leaves literals and comments alone.

export type SqlTokenKind = 'space' | 'comment' | 'string' | 'name' | 'word' | 'number' | 'param' | 'op'
export interface SqlToken { kind: SqlTokenKind; text: string; from: number }

const WORD_START = /[\p{L}_]/u
const WORD = /[\p{L}\p{N}_$]/u
const LONG_OPS = ['::', '->', '>=', '<=', '<>', '!=', '||', '==', '=>']

export function tokenize(sql: string): SqlToken[] {
  const out: SqlToken[] = []
  let i = 0
  const push = (kind: SqlTokenKind, end: number) => {
    out.push({ kind, text: sql.slice(i, end), from: i })
    i = end
  }
  while (i < sql.length) {
    const c = sql[i]
    if (/\s/.test(c)) {
      let j = i + 1
      while (j < sql.length && /\s/.test(sql[j])) j++
      push('space', j)
    } else if (c === '-' && sql[i + 1] === '-') {
      const j = sql.indexOf('\n', i)
      push('comment', j < 0 ? sql.length : j)
    } else if (c === '/' && sql[i + 1] === '*') {
      const j = sql.indexOf('*/', i + 2)
      push('comment', j < 0 ? sql.length : j + 2)
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1
      // A doubled quote and, in a literal, a backslash keep the text open
      while (j < sql.length && (sql[j] !== c || sql[j + 1] === c)) j += sql[j] === c || (c === "'" && sql[j] === '\\') ? 2 : 1
      push(c === "'" ? 'string' : 'name', Math.min(j + 1, sql.length))
    } else if (c === ':' && WORD_START.test(sql[i + 1] ?? '') && !/[:\p{L}\p{N}_]/u.test(sql[i - 1] ?? ' ')) {
      let j = i + 2
      while (j < sql.length && WORD.test(sql[j])) j++
      push('param', j)
    } else if (/[0-9]/.test(c)) {
      let j = i + 1
      while (j < sql.length && /[0-9a-zA-Z_.]/.test(sql[j])) j++
      push('number', j)
    } else if (WORD_START.test(c)) {
      let j = i + 1
      while (j < sql.length && WORD.test(sql[j])) j++
      push('word', j)
    } else {
      const long = LONG_OPS.find(op => sql.startsWith(op, i))
      push('op', i + (long ? long.length : 1))
    }
  }
  return out
}

/** Names of the :parameters in the order of their first use, by the rules of the server. */
export function extractSqlParams(sql: string): string[] {
  return [...new Set(tokenize(sql).filter(t => t.kind === 'param').map(t => t.text.slice(1)))]
}

/** Tables named after FROM and JOIN, with their aliases. */
export function referencedTables(sql: string): Array<{ schema?: string; table: string; alias?: string }> {
  const tokens = tokenize(sql).filter(t => t.kind !== 'space' && t.kind !== 'comment')
  const plain = (t?: SqlToken) => t && (t.kind === 'word' || t.kind === 'name') ? t.text.replace(/^["`]|["`]$/g, '') : undefined
  const out: Array<{ schema?: string; table: string; alias?: string }> = []
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].kind !== 'word' || !/^(from|join)$/i.test(tokens[i].text)) continue
    const first = plain(tokens[i + 1])
    if (!first) continue
    const qualified = tokens[i + 2]?.text === '.' ? plain(tokens[i + 3]) : undefined
    let next = i + (qualified ? 4 : 2)
    if (/^final$/i.test(tokens[next]?.text ?? '')) next++
    if (/^as$/i.test(tokens[next]?.text ?? '')) next++
    const alias = plain(tokens[next])
    out.push({
      schema: qualified ? first : undefined,
      table: qualified ?? first,
      alias: alias && !RESERVED_AFTER_TABLE.test(alias) ? alias : undefined,
    })
  }
  return out
}

const RESERVED_AFTER_TABLE = /^(where|prewhere|on|using|join|left|right|inner|full|cross|any|all|asof|global|array|group|order|having|limit|union|except|intersect|settings|format|window|sample|final|lateral)$/i

// Clauses that start a line; the longest phrase wins
const CLAUSES = [
  'with recursive', 'with totals', 'with rollup', 'with cube', 'with', 'select distinct', 'select', 'from', 'prewhere', 'where',
  'group by', 'having', 'order by', 'limit', 'offset', 'fetch', 'window', 'union all', 'union distinct', 'union',
  'except', 'intersect', 'settings', 'format', 'insert into', 'values',
]
const JOIN = /^((global|any|all|asof|semi|anti|left|right|inner|full|cross|outer|array|natural)\s+)*join$/i
const JOIN_WORDS = /^(global|any|all|asof|semi|anti|left|right|inner|full|cross|outer|array|natural)$/i
// Their lists put every item on its own line
const LIST_CLAUSES = new Set(['select', 'select distinct', 'with', 'with recursive', 'group by', 'order by'])
const SUBQUERY_WORDS = /^(select|with)$/i

const INDENT = '    '

/**
 * Lays a query out over lines. Only the blanks between tokens change: names, case, literals and comments stay
 * as typed, and a text that does not survive this check is returned as it was.
 */
export function formatSql(sql: string): string {
  const source = tokenize(sql)
  const tokens = source.filter(t => t.kind !== 'space')
  if (tokens.length === 0) return sql
  // A comment that stood at the end of a line stays there
  const ownLine = new Set<SqlToken>()
  source.forEach((t, i) => {
    if (t.kind === 'comment' && (i === 0 || (source[i - 1].kind === 'space' && source[i - 1].text.includes('\n')))) ownLine.add(t)
  })

  let out = ''
  let line = ''
  const stack: Array<{ query: boolean; indent: number; close: number; clause: string }> = [{ query: true, indent: 0, close: 0, clause: '' }]
  const top = () => stack[stack.length - 1]
  const breakTo = (indent: number) => {
    if (line.trim()) out += line.trimEnd() + '\n'
    line = INDENT.repeat(indent)
  }
  const newLine = (extra = 0) => breakTo(top().indent + extra)
  const words = (i: number, count: number) => tokens.slice(i, i + count)
  const clauseAt = (i: number) => {
    const word = tokens[i].text.toLowerCase()
    const next = tokens[i + 1]
    const prev = tokens[i - 1]
    if (prev && (/^as$/i.test(prev.text) || (word === 'except' && prev.text === '*'))) return undefined
    if (word === 'with' && /^(fill|ties)$/i.test(next?.text ?? '')) return undefined
    if (/^(format|values|window|offset)$/.test(word) && (!next || next.text === ',' || (next.text === '(' && next.from === tokens[i].from + word.length))) return undefined
    return CLAUSES.find(c => {
      const parts = c.split(' ')
      const have = words(i, parts.length)
      return have.length === parts.length && have.every((t, k) => t.kind === 'word' && t.text.toLowerCase() === parts[k])
    })
  }
  const joinAt = (i: number): number => {
    let n = 0
    while (tokens[i + n]?.kind === 'word' && JOIN_WORDS.test(tokens[i + n].text)) n++
    const phrase = words(i, n + 1)
    return phrase.length === n + 1 && phrase.every(t => t.kind === 'word') && JOIN.test(phrase.map(t => t.text).join(' ')) ? n + 1 : 0
  }
  const append = (i: number) => {
    if (line.trim() && needsSpace(tokens, i)) line += ' '
    line += tokens[i].text
  }

  let between = false
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    const prev = tokens[i - 1]
    const inQuery = top().query
    if (t.kind === 'comment') {
      if (ownLine.has(t)) newLine(top().clause && LIST_CLAUSES.has(top().clause) ? 1 : 0)
      else if (line.trim()) line += ' '
      line += t.text
      if (t.text.startsWith('--') || ownLine.has(t)) newLine(top().clause ? 1 : 0)
      continue
    }
    if (inQuery && t.kind === 'word' && prev?.text !== '.') {
      const join = joinAt(i)
      const clause = join ? undefined : clauseAt(i)
      if (join || clause) {
        const count = join || clause!.split(' ').length
        newLine()
        line += words(i, count).map(w => w.text).join(' ')
        i += count - 1
        top().clause = clause ?? 'join'
        between = false
        if (clause && LIST_CLAUSES.has(clause) && !isShortList(tokens, i + 1)) newLine(1)
        continue
      }
      if (/^between$/i.test(t.text)) between = true
      if (/^(and|or)$/i.test(t.text)) {
        if (between && /^and$/i.test(t.text)) between = false
        else if (['where', 'prewhere', 'having', 'join'].includes(top().clause)) {
          newLine(1)
          line += t.text
          continue
        }
      }
    }
    if (t.text === '(' && t.kind === 'op') {
      append(i)
      const query = SUBQUERY_WORDS.test(tokens.slice(i + 1).find(x => x.kind !== 'comment')?.text ?? '')
      const current = Math.floor(line.search(/\S/) / INDENT.length)
      stack.push({ query, indent: query ? current + 1 : top().indent, close: current, clause: '' })
      if (query) newLine()
      continue
    }
    if (t.text === ')' && t.kind === 'op') {
      const closed = stack.length > 1 ? stack.pop()! : top()
      if (closed.query) breakTo(closed.close)
      append(i)
      continue
    }
    append(i)
    if (t.text === ',' && inQuery && LIST_CLAUSES.has(top().clause)) {
      const note = tokens[i + 1]
      if (note?.kind === 'comment' && !ownLine.has(note)) {
        line += ' ' + note.text
        i++
      }
      newLine(1)
    }
    if (t.text === ';') newLine()
  }
  out += line.trimEnd()
  const result = out.replace(/\n{2,}/g, '\n').trim()
  return sameTokens(tokens, result) ? result : sql
}

/** A list of one short item stays on the line of its clause. */
function isShortList(tokens: SqlToken[], from: number): boolean {
  let depth = 0
  let length = 0
  for (let i = from; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.text === '(') depth++
    if (t.text === ')') { depth--; if (depth < 0) break }
    if (t.kind === 'comment') return false
    if (depth === 0) {
      if (t.text === ',') return false
      if (t.kind === 'word' && /^(from|where|prewhere|group|order|having|limit|union|settings|format)$/i.test(t.text)) break
    }
    if (depth > 0 && t.kind === 'word' && /^select$/i.test(t.text)) return false
    length += t.text.length + 1
  }
  return length <= 60
}

const BINARY = new Set(['=', '==', '!=', '<>', '<', '>', '<=', '>=', '+', '-', '*', '/', '%', '||', '->', '=>'])
// After these words a sign or a star starts a value
const BEFORE_VALUE = /^(select|distinct|and|or|not|when|then|else|by|between|in|like|ilike|limit|offset|where|having|on|as|case)$/i

const isOperator = (tokens: SqlToken[], i: number): boolean => {
  const t = tokens[i]
  if (!t || t.kind !== 'op' || !BINARY.has(t.text)) return false
  const prev = tokens[i - 1]
  if (!prev) return false
  if (prev.kind === 'op') return prev.text === ')' || prev.text === ']'
  return !(prev.kind === 'word' && BEFORE_VALUE.test(prev.text))
}

// Blanks may appear only around operators, commas and brackets; elsewhere they stay where they were typed
function needsSpace(tokens: SqlToken[], i: number): boolean {
  const t = tokens[i]
  const prev = tokens[i - 1]
  if (!prev) return false
  const a = prev.kind === 'op' ? prev.text : ''
  const b = t.kind === 'op' ? t.text : ''
  const adjacent = prev.from + prev.text.length === t.from
  if ([',', ')', ']', ';', '.', '::'].includes(b)) return false
  if (['(', '[', '.', '::'].includes(a)) return false
  if (a === ',' || isOperator(tokens, i) || isOperator(tokens, i - 1)) return true
  if (a === '-' || a === '+') return false
  return !adjacent
}

function sameTokens(before: SqlToken[], after: string): boolean {
  const next = tokenize(after).filter(t => t.kind !== 'space')
  return next.length === before.length && next.every((t, i) => t.text === before[i].text && t.kind === before[i].kind)
}

/**
 * The place an error message of the database points to, as offsets in the query. The server puts the values of the
 * parameters into the text before it runs, so a position in the message is only the start of the search.
 */
export function locateSqlError(sql: string, message: string): { from: number; to: number } | null {
  const tokens = tokenize(sql).filter(t => t.kind !== 'space' && t.kind !== 'comment')
  const range = (t: SqlToken) => ({ from: t.from, to: t.from + t.text.length })
  const bare = (text: string) => text.replace(/["`]/g, '').toLowerCase()

  const at = message.match(/line (\d+), col(?:umn)? (\d+)/i)
  if (at) {
    const lines = sql.split('\n')
    const row = Math.min(Number(at[1]), lines.length) - 1
    const start = lines.slice(0, row).reduce((n, l) => n + l.length + 1, 0) + Math.min(Number(at[2]) - 1, lines[row].length)
    const word = message.match(/failed at position \d+ \(\W{0,2}([\p{L}\p{N}_]+)/iu)?.[1]?.toLowerCase()
    const same = word ? tokens.filter(t => bare(t.text) === word) : []
    const nearest = same.length > 0
      ? same.reduce((a, b) => (Math.abs(b.from - start) < Math.abs(a.from - start) ? b : a))
      : tokens.find(t => t.from + t.text.length > start) ?? tokens[tokens.length - 1]
    return nearest ? range(nearest) : null
  }
  // PostgreSQL ends the message with "Position: 50" in the language of the server
  const position = message.match(/^\s*[\p{L}]+:\s*(\d+)\s*$/mu)
  // "... at or near "x"", "column "x" does not exist", "Unknown expression identifier `x`", "Unknown function x"
  const name = message.match(/(?:near|column|relation|function|table|identifier|identifiers?:?)\s+["'`]?([\p{L}_][\p{L}\p{N}_.]*)/iu)?.[1]
    ?? message.match(/["`']([^"`'\n]{1,80})["`']/)?.[1]
  const wanted = name && bare(name.split('.').pop()!)
  const same = wanted ? tokens.filter(t => t.kind !== 'string' && bare(t.text) === wanted) : []
  if (!position) return same[0] ? range(same[0]) : null
  const start = Number(position[1]) - 1
  const token = same.length > 0
    ? same.reduce((a, b) => (Math.abs(b.from - start) < Math.abs(a.from - start) ? b : a))
    : tokens.some(t => t.kind === 'param' && t.from < start) ? undefined
      : tokens.find(t => t.from + t.text.length > start) ?? tokens[tokens.length - 1]
  return token ? range(token) : null
}
