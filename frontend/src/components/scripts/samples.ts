import type { TFunction } from 'i18next'
import type { Script } from '@/types'

export type ScriptType = Script['scriptType']
export const SCRIPT_TYPES: ScriptType[] = ['TRANSFORM', 'FORMAT', 'EVENT', 'LIBRARY']

export const SAMPLE_INPUT = `{
  "columns": ["name", "amount", "status"],
  "rows": [
    ["Alice", 150, "OK"],
    ["Bob", 50, "ERROR"],
    ["Charlie", 1200, "OK"]
  ],
  "parameters": {}
}`

/** Example code of a new script */
export function sampleCode(type: ScriptType, t: TFunction): string {
  switch (type) {
    case 'TRANSFORM': return `// ${t('scripts.sample.data')}
// ${t('scripts.sample.output')}

var filtered = data.filter(function (row) {
  return row.amount > 100;
});

filtered.sort(function (a, b) {
  return b.amount - a.amount;
});

setOutput(filtered);
`
    case 'FORMAT': return `// ${t('scripts.sample.format')}

var styles = data.map(function (row) {
  if (row.status === 'ERROR') return { color: '#ef4444', fontWeight: 'bold' };
  if (row.amount > 1000) return { color: '#22c55e', fontWeight: 'normal' };
  return { color: null, fontWeight: 'normal' };
});

setOutput(styles);
`
    case 'EVENT': return `// ${t('scripts.sample.event')}

var event = params.event || { name: 'Alice', value: 150 };

console.log(event.name, event.value);
`
    default: return `// ${t('scripts.sample.library')}

function groupBy(rows, key) {
  return rows.reduce(function (groups, row) {
    var group = row[key] || '';
    (groups[group] = groups[group] || []).push(row);
    return groups;
  }, {});
}

function sum(rows, key) {
  return rows.reduce(function (total, row) {
    return total + (Number(row[key]) || 0);
  }, 0);
}
`
  }
}

export interface ScriptInput {
  columns: string[]
  rows: unknown[][]
  parameters: Record<string, unknown>
}

/** Returns the input, null for an empty text, or throws with the reason */
export function parseInput(text: string, wrongShape: string): ScriptInput | null {
  if (!text.trim()) return null
  const value = JSON.parse(text) as Partial<ScriptInput> | null
  const columns = value?.columns ?? []
  const rows = value?.rows ?? []
  if (!value || typeof value !== 'object' || !Array.isArray(columns) || !Array.isArray(rows) || !rows.every(Array.isArray)) throw new Error(wrongShape)
  return { columns: columns.map(String), rows, parameters: value.parameters ?? {} }
}
