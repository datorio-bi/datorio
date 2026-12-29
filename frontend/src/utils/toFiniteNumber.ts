/** Numbers of query results: databases send decimals and big integers as text, and null is not zero. */

const PLAIN_NUMBER = /^\s*-?(0|[1-9]\d*)?(\.\d+)?([eE][-+]?\d+)?\s*$/
// More digits than a number holds exactly: a long identifier or a big integer
const MAX_SAFE_DIGITS = 15

/** The number of a value, null when there is none: an empty cell, text, a flag */
export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'bigint') return Number(value)
  if (typeof value !== 'string' || value.trim() === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

/** The same, but a code with leading zeros (00123) and an identifier too long for a number stay text */
export function toFiniteNumber(value: unknown): number | null {
  if (typeof value !== 'string') return toNumber(value)
  if (!PLAIN_NUMBER.test(value) || isLongInteger(value)) return null
  return toNumber(value)
}

export function isLongInteger(value: string): boolean {
  const digits = value.trim().replace(/^-/, '')
  return digits.length > MAX_SAFE_DIGITS && /^[1-9]\d*$/.test(digits)
}

/** A sum without the tail of binary fractions: 0.1 + 0.2 is 0.3 */
export function sumNumbers(values: number[]): number {
  return Number(values.reduce((a, b) => a + b, 0).toPrecision(15))
}
