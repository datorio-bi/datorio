import i18n from '@/i18n'
import type { FormulaError, FormulaNote } from '@/api/calculatedFields'

/** What is wrong with a formula, in the language of the interface */
export const formulaErrorText = ({ code, args, message }: FormulaError): string =>
  i18n.t(`formula.error.${code}`, { ...args, defaultValue: message })

export const formulaNoteText = ({ code, sample, count }: FormulaNote): string =>
  i18n.t(`formula.note.${code}`, { sample, count, defaultValue: `${code}: ${sample}` })

/** Description of a function; empty for one that the interface does not know yet */
export const functionText = (name: string): string => i18n.t(`formula.fn.${name}`, { defaultValue: '' })
