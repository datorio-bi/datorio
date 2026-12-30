import api from './client'

/** A column that a widget calculates from the rows of its query, kept in chartConfig.calculatedFields */
export interface CalculatedField { name: string; formula: string }

export interface FormulaError { code: string; message: string; args: Record<string, string>; from: number; to: number }
/** Data a formula could not use: the result is empty there */
export interface FormulaNote { code: string; sample: string; count: number }

export interface EvaluatedField {
  name: string
  /** By row; not given when the formula has an error */
  values?: Array<string | null>
  total?: string
  /** The sum of the values is the total too: not so for a share or an average */
  additive: boolean
  notes: FormulaNote[]
  error?: FormulaError
}

export type FunctionGroup = 'LOGIC' | 'MATH' | 'TEXT' | 'DATE' | 'TOTAL' | 'ROWS'
export interface FormulaFunction { name: string; group: FunctionGroup; signature: string; example: string }

export interface EvaluateRequest {
  columns: Array<{ name: string; type?: string }>
  rows: unknown[][]
  fields: CalculatedField[]
  parameters: Record<string, unknown>
}

let functions: Promise<FormulaFunction[]> | null = null

export const calculatedFieldApi = {
  evaluate: (data: EvaluateRequest, signal?: AbortSignal) =>
    api.post<EvaluatedField[]>('/calculated-fields/evaluate', data, { signal }).then(r => r.data),

  // The list is a part of the server, so it is read once
  functions: () => {
    functions ??= api.get<FormulaFunction[]>('/calculated-fields/functions').then(r => r.data)
      .catch((e: unknown) => { functions = null; throw e })
    return functions
  },
}
