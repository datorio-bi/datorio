import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, KeyRound, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { apiKeyApi, type ApiKey, type ApiKeyCreated } from '@/api/apikeys'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import Field from '@/components/common/Field'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { formatDate, formatDateTime } from '@/components/common/dates'
import { copyText } from '@/utils/clipboard'

const pad = (n: number) => String(n).padStart(2, '0')
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

export default function ApiKeysTab() {
  const { t } = useTranslation()
  const [keys, setKeys] = useState<ApiKey[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [expiry, setExpiry] = useState('')
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<ApiKeyCreated | null>(null)

  const load = useCallback(() => {
    setError(null)
    apiKeyApi.list().then(setKeys).catch(e => setError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [t])
  useEffect(load, [load])

  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || creating) return
    setCreating(true)
    try {
      // The server takes a moment in time: the key works until the end of the chosen day
      setCreated(await apiKeyApi.create(name.trim(), expiry ? new Date(`${expiry}T23:59:59`).toISOString() : undefined))
      setName('')
      setExpiry('')
      load()
    } catch (err) {
      toastApiError(err, t('common.operation_failed'))
    } finally {
      setCreating(false)
    }
  }

  const copy = async (key: string) => {
    if (await copyText(key)) toast.success(t('common.copied'))
    else toast.error(t('common.copy_failed'))
  }

  const revoke = async (key: ApiKey) => {
    if (!await confirmDialog({
      title: t('import.apikeys.revoke_title', { name: key.name }), message: t('import.apikeys.revoke_message'), confirmText: t('import.apikeys.revoke'), danger: true,
    })) return
    try {
      await apiKeyApi.revoke(key.id)
      setKeys(prev => (prev ?? []).filter(k => k.id !== key.id))
      if (created?.id === key.id) setCreated(null)
      toast.success(t('import.apikeys.revoked'))
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }

  return (
    <div className="space-y-6">
      {created && (
        <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20" role="status">
          <p className="mb-2 text-sm font-medium text-emerald-800 dark:text-emerald-300">{t('import.apikeys.created_notice')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 min-w-64 px-3 py-2 rounded-lg font-mono text-xs select-all break-all bg-white dark:bg-dark-surface-50 border border-surface-200 dark:border-dark-surface-100 text-slate-800 dark:text-slate-100">{created.key}</code>
            <button type="button" onClick={() => copy(created.key)} className="btn-primary"><Copy className="w-4 h-4" /> {t('common.copy')}</button>
            <button type="button" onClick={() => setCreated(null)} className="btn-secondary">{t('import.apikeys.dismiss')}</button>
          </div>
        </div>
      )}

      <form onSubmit={create} className="card p-4 flex flex-wrap items-start gap-4">
        <Field className="flex-1 min-w-56" label={t('import.apikeys.name')} hint={t('import.apikeys.name_hint')}>
          <input className="input" value={name} onChange={e => setName(e.target.value)} />
        </Field>
        <Field label={t('import.apikeys.valid_until')} hint={t('import.apikeys.no_expiry')}>
          <input type="date" className="input dark:[color-scheme:dark]" min={today()} value={expiry} onChange={e => setExpiry(e.target.value)} />
        </Field>
        <button type="submit" disabled={creating || !name.trim()} className="btn-primary mt-[26px]">{creating ? t('common.saving') : t('import.apikeys.generate')}</button>
      </form>

      {error ? <ErrorState message={error} onRetry={load} /> : !keys ? <LoadingSpinner /> : keys.length === 0 ? (
        <EmptyState icon={<KeyRound className="w-12 h-12" />} title={t('import.apikeys.empty')} />
      ) : (
        <div className="space-y-2">
          {keys.map(k => {
            const expired = !!k.expiresAt && new Date(k.expiresAt) < new Date()
            return (
              <div key={k.id} className="card p-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800 dark:text-white break-words">
                    {k.name} <code className="ml-1 text-xs font-normal text-slate-500 dark:text-slate-400">{k.keyPrefix}...</code>
                  </p>
                  <p className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-slate-500 dark:text-slate-400">
                    <span className={expired ? 'text-red-600 dark:text-red-400' : undefined}>
                      {!k.expiresAt ? t('import.apikeys.unlimited') : t(expired ? 'import.apikeys.expired' : 'import.apikeys.until', { date: formatDate(k.expiresAt) })}
                    </span>
                    <span>{k.lastUsedAt ? t('import.apikeys.used', { date: formatDateTime(k.lastUsedAt) }) : t('import.apikeys.never_used')}</span>
                  </p>
                </div>
                <button type="button" onClick={() => revoke(k)} className="btn-ghost p-2 text-red-500! dark:text-red-400! shrink-0" title={t('import.apikeys.revoke')} aria-label={t('import.apikeys.revoke')}><Trash2 className="w-4 h-4" /></button>
              </div>
            )
          })}
        </div>
      )}

      <div className="card p-4">
        <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-300">{t('import.apikeys.usage_title')}</p>
        <pre className="overflow-x-auto text-xs font-mono text-slate-700 dark:text-slate-300">{`curl -X POST ${window.location.origin}/api/import/sources/{source_id}/upload \\
  -H "Authorization: Bearer dat_YOUR_API_KEY" \\
  -F "file=@/path/to/file.zip"`}</pre>
      </div>
    </div>
  )
}
