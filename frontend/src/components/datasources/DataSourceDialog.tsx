import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, XCircle, Zap } from 'lucide-react'
import toast from 'react-hot-toast'
import { datasourceApi } from '@/api/datasources'
import type { DataSource, DataSourceForm } from '@/types'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'

interface Props {
  /** The data source to change; a new one without it */
  source?: DataSource
  onClose: () => void
  onSaved: () => void
}

const PORTS: Record<DataSourceForm['type'], number> = { POSTGRESQL: 5432, CLICKHOUSE: 8123 }

const toForm = (ds?: DataSource): DataSourceForm => ({
  name: ds?.name ?? '', description: ds?.description ?? '', type: ds?.type ?? 'POSTGRESQL',
  host: ds?.host ?? '', port: ds?.port ?? PORTS.POSTGRESQL, databaseName: ds?.databaseName ?? '',
  username: ds?.username ?? '', password: '',
})

export default function DataSourceDialog({ source, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  // A new data source becomes a saved one when its connection is tested
  const [saved, setSaved] = useState({ id: source?.id ?? null as number | null, form: toForm(source) })
  const [form, setForm] = useState(saved.form)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState<'save' | 'test' | null>(null)
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null)
  const set = (patch: Partial<DataSourceForm>) => { setForm(prev => ({ ...prev, ...patch })); setResult(null) }

  const dirty = JSON.stringify(form) !== JSON.stringify(saved.form)
  const required = t('common.field_required')
  const errors = {
    name: form.name.trim() ? undefined : required,
    host: form.host.trim() ? undefined : required,
    port: form.port >= 1 && form.port <= 65535 ? undefined : t('datasources.bad_port'),
    database: form.databaseName.trim() || form.type === 'CLICKHOUSE' ? undefined : required,
  }
  const shown = (key: keyof typeof errors) => (tried ? errors[key] : undefined)

  /** Returns the id of the saved data source, null if it was not saved */
  const store = async (): Promise<number | null> => {
    setTried(true)
    if (Object.values(errors).some(Boolean)) return null
    if (saved.id && !dirty) return saved.id
    try {
      const data = { ...form, name: form.name.trim(), description: form.description?.trim() || undefined, password: form.password || undefined }
      const { id } = saved.id ? await datasourceApi.update(saved.id, data) : await datasourceApi.create(data)
      const next = { ...form, password: '' }
      setForm(next)
      setSaved({ id, form: next })
      onSaved()
      return id
    } catch (e) {
      toastApiError(e, t(saved.id ? 'common.failed_to_update' : 'common.failed_to_create'))
      return null
    }
  }

  const save = async () => {
    if (busy) return
    setBusy('save')
    const id = await store()
    setBusy(null)
    if (id === null) return
    toast.success(t(source ? 'datasources.updated' : 'datasources.created'))
    onClose()
  }

  const test = async () => {
    setBusy('test')
    setResult(null)
    const id = await store()
    if (id !== null) {
      try {
        setResult(await datasourceApi.test(id))
      } catch (e) {
        setResult({ success: false, message: apiErrorMessage(e, t('datasources.connection_test_failed')) })
      }
    }
    setBusy(null)
  }

  return (
    <Modal
      title={t(source ? 'datasources.edit_datasource' : 'datasources.new_datasource')} size="lg" onClose={onClose} onSubmit={save} dirty={dirty}
      footer={
        <>
          <button type="button" className="btn-secondary me-auto" onClick={test} disabled={busy !== null}>
            <Zap className="w-4 h-4" /> {busy === 'test' ? t('datasources.testing') : t(saved.id && !dirty ? 'datasources.test' : 'datasources.save_and_test')}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose}>{t(saved.id && !dirty ? 'common.close' : 'common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={busy !== null}>{busy === 'save' ? t('common.saving') : t(saved.id ? 'common.save' : 'common.create')}</button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
        <Field className="sm:col-span-4" label={t('common.name')} required error={shown('name')}>
          <input className="input" value={form.name} onChange={e => set({ name: e.target.value })} />
        </Field>
        <Field className="sm:col-span-2" label={t('common.type')}>
          <select className="input" value={form.type} onChange={e => {
            const type = e.target.value as DataSourceForm['type']
            // A port typed by hand stays
            set({ type, port: form.port === PORTS[form.type] ? PORTS[type] : form.port })
          }}>
            <option value="POSTGRESQL">PostgreSQL</option>
            <option value="CLICKHOUSE">ClickHouse</option>
          </select>
        </Field>
        <Field className="sm:col-span-6" label={t('common.description')}>
          <input className="input" value={form.description ?? ''} onChange={e => set({ description: e.target.value })} />
        </Field>
        <Field className="sm:col-span-4" label={t('datasources.host')} required error={shown('host')} hint={t('datasources.host_hint')}>
          <input className="input" value={form.host} spellCheck={false} onChange={e => set({ host: e.target.value })} />
        </Field>
        <Field className="sm:col-span-2" label={t('datasources.port')} required error={shown('port')} hint={form.type === 'CLICKHOUSE' ? t('datasources.port_hint') : undefined}>
          <input className="input" type="number" min={1} max={65535} value={form.port || ''} onChange={e => set({ port: Number(e.target.value) })} />
        </Field>
        <Field className="sm:col-span-6" label={t('datasources.database_name')} required={form.type !== 'CLICKHOUSE'} error={shown('database')}>
          <input className="input" value={form.databaseName} spellCheck={false} onChange={e => set({ databaseName: e.target.value })} />
        </Field>
        <Field className="sm:col-span-3" label={t('datasources.username')} hint={t('datasources.username_hint')}>
          <input className="input" value={form.username ?? ''} autoComplete="off" spellCheck={false} onChange={e => set({ username: e.target.value })} />
        </Field>
        <Field className="sm:col-span-3" label={t('datasources.password')} hint={saved.id ? t('datasources.password_keep') : undefined}>
          <input className="input" type="password" value={form.password ?? ''} autoComplete="new-password" onChange={e => set({ password: e.target.value })} />
        </Field>
        {result && (
          <p role="status" className={`sm:col-span-6 flex items-start gap-2 p-3 rounded-lg text-sm break-words ${result.success
            ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300' : 'bg-red-50 text-red-800 dark:bg-red-900/20 dark:text-red-300'}`}>
            {result.success ? <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" /> : <XCircle className="w-4 h-4 mt-0.5 shrink-0" />}
            <span className="min-w-0">{result.success ? t('datasources.connection_success') : t('datasources.connection_failed', { message: result.message })}</span>
          </p>
        )}
      </div>
    </Modal>
  )
}
