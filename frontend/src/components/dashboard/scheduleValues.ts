export const FORMATS = ['EXCEL', 'CSV']

export function parseRecipients(json: string | undefined): string[] {
  try {
    const value: unknown = JSON.parse(json || '[]')
    return Array.isArray(value) ? value.map(String) : []
  } catch {
    return []
  }
}

export function parseParameters(json: string | undefined): Record<string, string> {
  try {
    const value: unknown = JSON.parse(json || '{}')
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v)]))
  } catch {
    return {}
  }
}
