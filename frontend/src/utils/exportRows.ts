import * as XLSX from 'xlsx'
import { copyText } from './clipboard'
import { toFiniteNumber } from './toFiniteNumber'

export interface ExportTable {
  columns: string[]
  rows: Record<string, unknown>[]
}

// As in the server export: a text that a spreadsheet would run as a formula is written as text
const FORMULA = /^(=|[+\-@].*([A-Za-z]\(|\|))/

function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString()
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

const safeText = (value: unknown) => {
  const text = cellText(value)
  return FORMULA.test(text) ? `'${text}` : text
}

function quote(text: string, separator: string): string {
  return text.includes(separator) || /["\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function toDelimited({ columns, rows }: ExportTable, separator: string): string {
  const line = (cells: unknown[]) => cells.map(c => quote(safeText(c), separator)).join(separator)
  return [line(columns), ...rows.map(row => line(columns.map(c => row[c])))].join('\r\n')
}

/** Values as the database returned them, without the number format of the screen */
export const toCsv = (table: ExportTable): string => toDelimited(table, ',')

/** Text for the clipboard that spreadsheets paste into cells */
export const toTsv = (table: ExportTable): string => toDelimited(table, '\t')

/** Resolves to false when the browser refused to copy */
export const copyRows = (table: ExportTable): Promise<boolean> => copyText(toTsv(table))

/** A file name without the characters that file systems forbid */
export function safeFileName(name: string | undefined, fallback = 'data'): string {
  // eslint-disable-next-line no-control-regex
  const clean = (name || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[.\s]+$/, '').trim()
  return clean.slice(0, 150) || fallback
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  // The browser may still be reading the address right after the click
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function downloadCsv(table: ExportTable, name?: string) {
  saveBlob(new Blob(['\ufeff', toCsv(table)], { type: 'text/csv;charset=utf-8' }), `${safeFileName(name)}.csv`)
}

// Numbers sent as text become numbers; codes with leading zeros and long identifiers stay text
function xlsxCell(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value
  // A cell of the format holds at most 32767 characters
  return toFiniteNumber(value) ?? cellText(value).slice(0, 32767)
}

const SHEET_NAME_MAX = 31

function sheetName(title: string | undefined, index: number, used: Set<string>): string {
  const base = (title || `Data ${index + 1}`).replace(/[[\]:*?/\\']/g, ' ').trim().slice(0, SHEET_NAME_MAX) || `Data ${index + 1}`
  let name = base
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, SHEET_NAME_MAX - 4)} (${n})`
  used.add(name.toLowerCase())
  return name
}

/** One sheet per table */
export function downloadXlsx(tables: Array<ExportTable & { title?: string }>, name?: string) {
  const book = XLSX.utils.book_new()
  const used = new Set<string>()
  tables.forEach((table, i) => {
    const sheet = XLSX.utils.aoa_to_sheet([
      table.columns,
      ...table.rows.map(row => table.columns.map(c => xlsxCell(row[c]))),
    ])
    XLSX.utils.book_append_sheet(book, sheet, sheetName(table.title, i, used))
  })
  XLSX.writeFile(book, `${safeFileName(name)}.xlsx`)
}
