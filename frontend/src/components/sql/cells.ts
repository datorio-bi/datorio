const NUMERIC = /^(u?int|integer|bigint|smallint|tinyint|float|double|decimal|numeric|real|serial|money|number)/i

/** The type without Nullable(...) and LowCardinality(...) */
const bareType = (type: string) => type.replace(/^(?:(?:nullable|lowcardinality)\()+/i, '').replace(/\)+$/, '')

export const isNumericType = (type?: string) => NUMERIC.test(bareType(type ?? ''))

/** Text of a value as the database gave it: no separators, no exponent, NULL is an empty text. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') {
    const text = String(value)
    return text.includes('e') ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }) : text
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

export function compareCells(a: unknown, b: unknown, numeric: boolean): number {
  if (numeric || (typeof a === 'number' && typeof b === 'number')) return Number(a) - Number(b)
  return cellText(a).localeCompare(cellText(b))
}
