import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Columns3, FileSearch, Plus, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { importApi, type ImportSourceForm, type ImportSourceMappingForm } from '@/api/import'
import { datasourceApi, type SchemaInfo } from '@/api/datasources'
import type { DataSource } from '@/types'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import Switch from '@/components/common/Switch'
import ListInput from '@/components/common/ListInput'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { DATA_TYPES, dataTypeOf, emptyMapping, ENCODINGS, LOAD_MODES, SOURCE_FORMATS, toRequest, usedMappings } from './importForms'

interface Props {
  datasources: DataSource[]
  /** Why the list of data sources is empty, if it could not be loaded */
  datasourcesError?: string
  initial: ImportSourceForm
  editingId: number | null
  onClose: () => void
  onSaved: () => void
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="pt-4 first:pt-0 border-t first:border-t-0 border-surface-200 dark:border-dark-surface-100">
      <h3 className="mb-3 text-sm font-semibold text-slate-800 dark:text-white">{title}</h3>
      {children}
    </section>
  )
}

export default function SourceFormDialog({ datasources, datasourcesError, initial, editingId, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const [form, setForm] = useState(initial)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const [schema, setSchema] = useState<SchemaInfo | null>(null)
  const [schemaError, setSchemaError] = useState<string | null>(null)
  const [fileColumns, setFileColumns] = useState<string[]>([])
  const [readingFile, setReadingFile] = useState(false)
  const sampleRef = useRef<HTMLInputElement>(null)

  const set = (patch: Partial<ImportSourceForm>) => setForm(prev => ({ ...prev, ...patch }))
  const setMapping = (index: number, patch: Partial<ImportSourceMappingForm>) =>
    setForm(prev => ({ ...prev, mappings: prev.mappings.map((m, i) => (i === index ? { ...m, ...patch } : m)) }))

  // Tables and columns are suggestions only: a name can be typed if the database does not answer
  useEffect(() => {
    if (!form.datasourceId) return
    let stale = false
    setSchema(null)
    setSchemaError(null)
    datasourceApi.fullSchema(form.datasourceId)
      .then(s => { if (!stale) setSchema(s) })
      .catch(e => { if (!stale) setSchemaError(apiErrorMessage(e, t('common.failed_to_load'))) })
    return () => { stale = true }
  }, [form.datasourceId, t])

  const schemas = useMemo(() => [...new Set((schema?.tables ?? []).map(x => x.schema).filter((s): s is string => !!s))].sort(), [schema])
  const tables = useMemo(() => (schema?.tables ?? []).filter(x => !x.schema || x.schema === form.targetSchema), [schema, form.targetSchema])
  const tableColumns = tables.find(x => x.name === form.targetTable)?.columns ?? []

  const { sourceFormat } = form
  const byApi = sourceFormat === 'api'
  const clickhouse = datasources.find(d => d.id === form.datasourceId)?.type === 'CLICKHOUSE'
  const hasEncoding = !byApi && sourceFormat !== 'xlsx'
  const upsert = form.loadMode === 'upsert'

  const used = usedMappings(form)
  const targets = used.map(m => m.targetColumn.trim())
  const keys = form.keyColumns ?? []
  const required = t('common.field_required')
  const errors: Record<string, string | undefined> = {
    name: form.name.trim() ? undefined : required,
    datasource: form.datasourceId ? undefined : datasourcesError ?? required,
    schema: form.targetSchema.trim() ? undefined : required,
    table: form.targetTable.trim() ? undefined : required,
    // ClickHouse removes repeated rows by the engine of the table, not by these keys
    keys: !upsert || clickhouse ? undefined : keys.length === 0 ? required
      : keys.find(k => !targets.includes(k)) ? t('import.key_not_mapped', { name: keys.find(k => !targets.includes(k)) }) : undefined,
    mappings: used.length === 0 ? t('import.no_mappings')
      : targets.includes('') ? t('import.target_missing')
        : new Set(targets).size < targets.length ? t('import.target_twice', { name: targets.find((x, i) => targets.indexOf(x) !== i) }) : undefined,
  }
  const shown = (key: string) => (tried ? errors[key] : undefined)

  const addMappings = (added: ImportSourceMappingForm[]) =>
    setForm(prev => ({ ...prev, mappings: [...usedMappings(prev), ...added] }))

  const missingColumns = tableColumns.filter(c => !targets.includes(c.name))
  const fillFromTable = () => addMappings(missingColumns.map(c => {
    const same = fileColumns.find(f => f.toLowerCase() === c.name.toLowerCase())
    return { ...emptyMapping(), sourceColumn: same ?? c.name, targetColumn: c.name, dataType: dataTypeOf(c.type), nullable: c.nullable }
  }))

  const readSample = async (file: File) => {
    if (!editingId) return
    setReadingFile(true)
    try {
      const { columns } = await importApi.preview(editingId, file)
      setFileColumns(columns)
      if (columns.length === 0) toast.error(t('import.preview_empty'))
    } catch (e) {
      toastApiError(e, t('common.failed_to_load'))
    } finally {
      setReadingFile(false)
    }
  }
  const unusedFileColumns = fileColumns.filter(c => !used.some(m => m.sourceColumn === c || m.targetColumn === c))

  const save = async () => {
    setTried(true)
    if (Object.values(errors).some(Boolean) || saving) return
    setSaving(true)
    try {
      if (editingId) await importApi.updateSource(editingId, toRequest(form))
      else await importApi.createSource(toRequest(form))
      toast.success(t(editingId ? 'import.updated' : 'import.created'))
      onSaved()
      onClose()
    } catch (e) {
      toastApiError(e, t(editingId ? 'import.failed_update' : 'import.failed_create'))
      setSaving(false)
    }
  }

  const cell = 'input py-1.5! px-2! text-xs!'
  return (
    <Modal
      title={t(editingId ? 'import.edit_source' : 'import.new_source')} size="xl" onClose={onClose} onSubmit={save}
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      footer={
        <>
          {tried && Object.values(errors).some(Boolean) && <p className="me-auto text-sm text-red-600 dark:text-red-400">{t('import.check_fields')}</p>}
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t(editingId ? 'common.save' : 'common.create')}</button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label={t('common.name')} required error={shown('name')}>
            <input className="input" value={form.name} onChange={e => set({ name: e.target.value })} />
          </Field>
          <Field label={t('common.description')}>
            <input className="input" value={form.description ?? ''} onChange={e => set({ description: e.target.value })} />
          </Field>
        </div>

        <Section title={t('import.section_file')}>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Field className={byApi ? 'col-span-2 lg:col-span-4' : ''} label={t('import.source_format')} hint={byApi ? t('import.api_hint') : undefined}>
              <select className="input" value={sourceFormat} onChange={e => {
                const format = e.target.value as ImportSourceForm['sourceFormat']
                set({ sourceFormat: format, ...(format === 'api' ? { headerRow: 1, skipRows: 0 } : {}) })
              }}>
                {SOURCE_FORMATS.map(f => <option key={f} value={f}>{f === 'api' ? 'API (JSON)' : f.toUpperCase()}</option>)}
              </select>
            </Field>
            {(sourceFormat === 'xlsx' || sourceFormat === 'zip') && (
              <Field label={t('import.sheet_name')} hint={t('import.sheet_hint')}>
                <input className="input" value={form.sheetName ?? ''} onChange={e => set({ sheetName: e.target.value })} />
              </Field>
            )}
            {hasEncoding && (
              <Field label={t('import.file_encoding')}>
                <input className="input" list="import-encodings" value={form.fileEncoding} onChange={e => set({ fileEncoding: e.target.value })} />
                <datalist id="import-encodings">{ENCODINGS.map(x => <option key={x} value={x} />)}</datalist>
              </Field>
            )}
            {!byApi && (
              <>
                <Field label={t('import.header_row')}>
                  <input className="input" type="number" min={1} value={form.headerRow || ''} onChange={e => set({ headerRow: Number(e.target.value) })} onBlur={() => set({ headerRow: Math.max(1, form.headerRow) })} />
                </Field>
                <Field label={t('import.skip_rows')} hint={t('import.skip_hint')}>
                  <input className="input" type="number" min={0} value={form.skipRows} onChange={e => set({ skipRows: Math.max(0, Number(e.target.value)) })} />
                </Field>
              </>
            )}
            {sourceFormat === 'zip' && (
              <Field label={t('import.filename_pattern')} hint={t('import.filename_hint')}>
                <input className="input" value={form.filenamePattern ?? ''} placeholder="*.xlsx" onChange={e => set({ filenamePattern: e.target.value })} />
              </Field>
            )}
            {(sourceFormat === 'json' || sourceFormat === 'zip') && (
              <Field className="col-span-2 lg:col-span-4" label={t('import.json_array_path')} hint={t('import.json_array_path_hint')}>
                <input className="input font-mono" value={form.jsonArrayPath ?? ''} onChange={e => set({ jsonArrayPath: e.target.value })} />
              </Field>
            )}
          </div>
        </Section>

        <Section title={t('import.section_target')}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label={t('import.datasource')} required error={shown('datasource') ?? datasourcesError}>
              <select className="input" value={form.datasourceId} onChange={e => {
                const ds = datasources.find(d => d.id === Number(e.target.value))
                if (ds) set({ datasourceId: ds.id, targetSchema: ds.type === 'CLICKHOUSE' ? ds.databaseName : 'public' })
              }}>
                <option value={0} disabled>{t('common.choose')}</option>
                {datasources.map(ds => <option key={ds.id} value={ds.id}>{ds.name}</option>)}
                {form.datasourceId > 0 && !datasources.some(d => d.id === form.datasourceId) && <option value={form.datasourceId}>#{form.datasourceId}</option>}
              </select>
            </Field>
            <Field label={t('import.target_schema')} required error={shown('schema')}>
              <input className="input" list="import-schemas" value={form.targetSchema} onChange={e => set({ targetSchema: e.target.value })} />
              <datalist id="import-schemas">{schemas.map(s => <option key={s} value={s} />)}</datalist>
            </Field>
            <Field label={t('import.target_table')} required error={shown('table')}
              hint={schemaError ? <span className="text-amber-600 dark:text-amber-400">{t('import.schema_failed', { error: schemaError })}</span>
                : schema && form.targetTable && tableColumns.length === 0 ? t('import.table_unknown') : undefined}>
              <input className="input" list="import-tables" value={form.targetTable} onChange={e => set({ targetTable: e.target.value })} />
              <datalist id="import-tables">{tables.map(x => <option key={x.name} value={x.name} />)}</datalist>
            </Field>
            <Field className={upsert ? '' : 'sm:col-span-3'} label={t('import.load_mode')} hint={t(`import.load_mode_hint.${form.loadMode}`)}>
              <select className="input" value={form.loadMode} onChange={e => set({ loadMode: e.target.value as ImportSourceForm['loadMode'] })}>
                {LOAD_MODES.map(m => <option key={m} value={m}>{t(`import.load_mode.${m}`)}</option>)}
              </select>
            </Field>
            {upsert && (
              <Field className="sm:col-span-2" label={t('import.key_columns')} required={!clickhouse} error={shown('keys')} hint={t(clickhouse ? 'import.key_hint_clickhouse' : 'import.key_hint')}>
                <ListInput value={keys} placeholder="id, code" onChange={v => set({ keyColumns: v })} />
              </Field>
            )}
          </div>
        </Section>

        <Section title={t('import.mappings')}>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <button type="button" className="btn-secondary" onClick={() => setForm(prev => ({ ...prev, mappings: [...prev.mappings, emptyMapping()] }))}>
              <Plus className="w-4 h-4" /> {t('import.add_mapping')}
            </button>
            {missingColumns.length > 0 && (
              <button type="button" className="btn-secondary" onClick={fillFromTable}>
                <Columns3 className="w-4 h-4" /> {t('import.fill_from_table', { count: missingColumns.length })}
              </button>
            )}
            {!byApi && (
              <>
                <input ref={sampleRef} type="file" className="hidden" onChange={e => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void readSample(file)
                }} />
                <button type="button" className="btn-secondary" disabled={!editingId || readingFile} onClick={() => sampleRef.current?.click()}
                  title={t(editingId ? 'import.discover_columns_hint' : 'import.discover_after_save')}>
                  <FileSearch className="w-4 h-4" /> {readingFile ? t('common.loading') : t('import.discover_columns')}
                </button>
              </>
            )}
          </div>
          {fileColumns.length > 0 && (
            <div className="mb-3 p-3 rounded-lg bg-surface-50 dark:bg-dark-surface-100 text-xs text-slate-600 dark:text-slate-300">
              {unusedFileColumns.length === 0 ? t('import.all_columns_used') : (
                <>
                  <p className="mb-1.5">{t('import.available_columns')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {unusedFileColumns.map(c => (
                      <button key={c} type="button" onClick={() => addMappings([{ ...emptyMapping(), sourceColumn: c, targetColumn: tableColumns.find(x => x.name.toLowerCase() === c.toLowerCase())?.name ?? '' }])}
                        className="flex items-center gap-1 px-2 py-0.5 rounded-sm font-mono bg-surface-200 dark:bg-dark-surface-200 text-slate-700 dark:text-slate-200 hover:bg-brand-100 dark:hover:bg-brand-900/40">
                        <Plus className="w-3 h-3" /> {c}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {shown('mappings') && <p data-field-error className="mb-2 text-sm text-red-600 dark:text-red-400">{errors.mappings}</p>}

          <datalist id="import-source-columns">{fileColumns.map(c => <option key={c} value={c} />)}</datalist>
          <datalist id="import-target-columns">{tableColumns.map(c => <option key={c.name} value={c.name}>{c.type}</option>)}</datalist>
          <div className="overflow-x-auto pb-1">
            <table className="w-full min-w-[720px] text-xs">
              <thead className="text-left text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="pb-1.5 pr-2 font-medium">{t('import.mapping.source_column')}</th>
                  <th className="pb-1.5 pr-2 font-medium" title={t('import.mapping.const_hint')}>{t('import.mapping.const_value')}</th>
                  <th className="pb-1.5 pr-2 font-medium">{t('import.mapping.target_column')}</th>
                  <th className="pb-1.5 pr-2 font-medium w-32">{t('import.mapping.data_type')}</th>
                  <th className="pb-1.5 pr-2 font-medium w-36">{t('import.mapping.date_format')}</th>
                  <th className="pb-1.5 pr-2 font-medium w-24 text-center">{t('import.mapping.nullable')}</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {form.mappings.map((m, i) => {
                  const dated = m.dataType === 'date' || m.dataType === 'datetime'
                  return (
                    <tr key={i}>
                      <td className="pr-2 pb-1.5"><input className={cell} list="import-source-columns" aria-label={t('import.mapping.source_column')} value={m.sourceColumn ?? ''} disabled={!!m.constValue}
                        placeholder={m.constValue ? '' : m.targetColumn} onChange={e => setMapping(i, { sourceColumn: e.target.value })} /></td>
                      <td className="pr-2 pb-1.5"><input className={cell} aria-label={t('import.mapping.const_value')} value={m.constValue ?? ''} onChange={e => setMapping(i, { constValue: e.target.value })} /></td>
                      <td className="pr-2 pb-1.5"><input className={cell} list="import-target-columns" aria-label={t('import.mapping.target_column')} value={m.targetColumn} onChange={e => {
                        const column = tableColumns.find(c => c.name === e.target.value)
                        setMapping(i, { targetColumn: e.target.value, ...(column ? { dataType: dataTypeOf(column.type), nullable: column.nullable } : {}) })
                      }} /></td>
                      <td className="pr-2 pb-1.5">
                        <select className={cell} aria-label={t('import.mapping.data_type')} value={m.dataType} onChange={e => setMapping(i, { dataType: e.target.value as ImportSourceMappingForm['dataType'] })}>
                          {DATA_TYPES.map(d => <option key={d} value={d}>{t(`import.data_type.${d}`)}</option>)}
                        </select>
                      </td>
                      <td className="pr-2 pb-1.5"><input className={`${cell} disabled:opacity-40`} aria-label={t('import.mapping.date_format')} disabled={!dated} value={dated ? m.dateFormat ?? '' : ''}
                        placeholder={m.dataType === 'date' ? 'yyyy-MM-dd' : m.dataType === 'datetime' ? 'yyyy-MM-dd HH:mm:ss' : ''} onChange={e => setMapping(i, { dateFormat: e.target.value })} /></td>
                      <td className="pr-2 pb-1.5 text-center"><input type="checkbox" className="w-4 h-4" aria-label={t('import.mapping.nullable')} checked={m.nullable} onChange={e => setMapping(i, { nullable: e.target.checked })} /></td>
                      <td className="pb-1.5">
                        <button type="button" className="btn-ghost p-1" title={t('common.remove')} aria-label={t('common.remove')} onClick={() => set({ mappings: form.mappings.filter((_, j) => j !== i) })}><X className="w-4 h-4" /></button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('import.mapping.const_hint')}</p>
        </Section>

        <Section title={t('import.section_checks')}>
          <div className="space-y-3">
            <Switch checked={form.strictColumns} onChange={v => set({ strictColumns: v })} label={t('import.strict_columns')} />
            <Field label={t('import.forbidden_columns')} hint={t('import.forbidden_columns_hint')}>
              <ListInput value={form.forbiddenColumns ?? []} onChange={v => set({ forbiddenColumns: v })} />
            </Field>
          </div>
        </Section>
      </div>
    </Modal>
  )
}
