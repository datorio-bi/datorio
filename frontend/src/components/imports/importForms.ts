import type { ImportErrorDetail, ImportSource, ImportSourceForm, ImportSourceMappingForm } from '@/api/import'

export const DATA_TYPES: ImportSourceMappingForm['dataType'][] = ['string', 'integer', 'float', 'date', 'datetime', 'boolean']
export const LOAD_MODES: ImportSourceForm['loadMode'][] = ['append', 'replace', 'upsert']
export const SOURCE_FORMATS: ImportSourceForm['sourceFormat'][] = ['xlsx', 'csv', 'tsv', 'json', 'zip', 'api']
export const ENCODINGS = ['UTF-8', 'UTF-16', 'windows-1251', 'windows-1252', 'ISO-8859-1', 'KOI8-R']
export const FILE_TYPES: Record<string, string> = { xlsx: '.xlsx', csv: '.csv,.txt', tsv: '.tsv,.txt', json: '.json', zip: '.zip' }

export const emptyMapping = (): ImportSourceMappingForm => ({ sourceColumn: '', targetColumn: '', dataType: 'string', nullable: true, constValue: '' })

export const emptyForm = (): ImportSourceForm => ({
  name: '', description: '', datasourceId: 0,
  sourceFormat: 'xlsx', sheetName: '', headerRow: 1, skipRows: 0,
  targetSchema: 'public', targetTable: '',
  loadMode: 'append', keyColumns: [],
  filenamePattern: '', strictColumns: false, forbiddenColumns: [], fileEncoding: 'UTF-8', jsonArrayPath: '',
  mappings: [emptyMapping()],
})

export function sourceToForm(src: ImportSource): ImportSourceForm {
  const api = src.sourceFormat === 'api'
  return {
    name: src.name, description: src.description ?? '', datasourceId: src.datasourceId,
    sourceFormat: src.sourceFormat,
    sheetName: api ? '' : src.sheetName ?? '', headerRow: api ? 1 : src.headerRow, skipRows: api ? 0 : src.skipRows,
    targetSchema: src.targetSchema, targetTable: src.targetTable,
    loadMode: src.loadMode, keyColumns: src.keyColumns ?? [],
    filenamePattern: src.filenamePattern ?? '', strictColumns: src.strictColumns, forbiddenColumns: src.forbiddenColumns ?? [],
    fileEncoding: api ? 'UTF-8' : src.fileEncoding, jsonArrayPath: src.jsonArrayPath ?? '',
    mappings: src.mappings.map(({ sourceColumn, targetColumn, dataType, nullable, dateFormat, constValue }) => (
      { sourceColumn: sourceColumn ?? '', targetColumn, dataType, nullable, dateFormat: dateFormat ?? '', constValue: constValue ?? '' }
    )),
  }
}

const isBlank = (m: ImportSourceMappingForm) => !m.targetColumn.trim() && !m.sourceColumn?.trim() && !m.constValue?.trim()
export const usedMappings = (form: ImportSourceForm) => form.mappings.filter(m => !isBlank(m))

/** Blank texts are left out: the server takes an empty date format or column name literally */
export function toRequest(form: ImportSourceForm): ImportSourceForm {
  const text = (value: string | undefined) => value?.trim() || undefined
  return {
    ...form,
    name: form.name.trim(), description: text(form.description),
    sheetName: text(form.sheetName), filenamePattern: text(form.filenamePattern), jsonArrayPath: text(form.jsonArrayPath),
    targetSchema: form.targetSchema.trim(), targetTable: form.targetTable.trim(),
    keyColumns: form.loadMode === 'upsert' ? form.keyColumns : [],
    mappings: usedMappings(form).map(m => ({
      ...m, sourceColumn: text(m.sourceColumn), targetColumn: m.targetColumn.trim(), constValue: text(m.constValue),
      dateFormat: m.dataType === 'date' || m.dataType === 'datetime' ? text(m.dateFormat) : undefined,
    })),
  }
}

/** The type of a mapping for a column of the target table */
export function dataTypeOf(dbType: string): ImportSourceMappingForm['dataType'] {
  const type = dbType.toLowerCase()
  if (/bool/.test(type)) return 'boolean'
  if (/timestamp|datetime/.test(type)) return 'datetime'
  if (/date/.test(type)) return 'date'
  if (/numeric|decimal|real|double|float|money/.test(type)) return 'float'
  if (/int|serial/.test(type) && !/interval|point/.test(type)) return 'integer'
  return 'string'
}

/** Errors of the whole file come with row 0 */
export const fileErrors = (errors: ImportErrorDetail[]) => errors.filter(e => e.rowNumber <= 0)
export const rowErrors = (errors: ImportErrorDetail[]) => errors.filter(e => e.rowNumber > 0)
