import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Code2, Copy, ExternalLink, Plus, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { embedApi } from '@/api/export'
import { reportApi } from '@/api/reports'
import type { EmbedToken, ReportParameter } from '@/types'
import { copyText } from '@/utils/clipboard'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ErrorState from '@/components/common/ErrorState'
import Field from '@/components/common/Field'
import ListInput from '@/components/common/ListInput'
import ReportParameterFields from '@/components/common/ReportParameterFields'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { formatDate } from '@/components/common/dates'

interface Props {
  reportId: number
  onDirtyChange: (dirty: boolean) => void
}

const EXPIRY_DAYS = [7, 30, 90, 365]

// The server gives a path when its public address is not configured
const absoluteUrl = (link: EmbedToken) => new URL(link.embedUrl, window.location.origin).href
const iframeCode = (link: EmbedToken) =>
  `<iframe src="${absoluteUrl(link)}" width="100%" height="800" style="border:0" allowfullscreen></iframe>`

export default function EmbedTab({ reportId, onDirtyChange }: Props) {
  const { t } = useTranslation()
  const [links, setLinks] = useState<EmbedToken[] | null>(null)
  const [parameters, setParameters] = useState<ReportParameter[]>([])
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)

  const [label, setLabel] = useState('')
  const [days, setDays] = useState('')
  const [sites, setSites] = useState<string[]>([])
  const [values, setValues] = useState<Record<string, string>>({})

  const dirty = creating && (label !== '' || days !== '' || sites.length > 0 || Object.keys(values).length > 0)
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])

  const load = useCallback(() => {
    setError(null)
    Promise.all([embedApi.listForReport(reportId), reportApi.get(reportId)])
      .then(([tokens, report]) => { setLinks(tokens); setParameters(report.parameters) })
      .catch(e => setError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [reportId, t])
  useEffect(load, [load])

  const reset = () => { setCreating(false); setLabel(''); setDays(''); setSites([]); setValues({}) }

  const create = async () => {
    setBusy(true)
    try {
      const link = await embedApi.create({
        reportId,
        label: label.trim() || undefined,
        expiresInDays: days ? Number(days) : undefined,
        allowedDomains: sites.length > 0 ? sites.join(',') : undefined,
        parameters: values,
      })
      setLinks(prev => [link, ...(prev ?? [])])
      reset()
      toast.success(t('sharing.embed.created'))
    } catch (e) {
      toastApiError(e, t('common.failed_to_create'))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (link: EmbedToken) => {
    if (!await confirmDialog({
      title: t('sharing.embed.revoke_title'), message: t('sharing.embed.revoke_message'),
      confirmText: t('sharing.embed.revoke'), danger: true,
    })) return
    try {
      await embedApi.revoke(link.id)
      setLinks(prev => (prev ?? []).filter(l => l.id !== link.id))
      toast.success(t('sharing.embed.revoked'))
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
    }
  }

  const copy = async (text: string) => {
    if (await copyText(text)) toast.success(t('common.copied'))
    else toast.error(t('common.copy_failed'))
  }

  if (error) return <ErrorState message={error} onRetry={load} />
  if (!links) return <LoadingSpinner />

  const iconButton = 'p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-surface-100 dark:hover:bg-dark-surface-100'

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500 dark:text-slate-400">{t('sharing.embed.intro')}</p>

      {creating ? (
        <div className="p-4 space-y-3 rounded-lg border border-surface-200 dark:border-dark-surface-100 bg-surface-50 dark:bg-dark-surface-0/40">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={t('common.name')} hint={t('sharing.embed.label_hint')}>
              <input autoFocus className="input" value={label} onChange={e => setLabel(e.target.value)} />
            </Field>
            <Field label={t('sharing.embed.expiry')}>
              <select className="input" value={days} onChange={e => setDays(e.target.value)}>
                <option value="">{t('sharing.embed.no_expiry')}</option>
                {EXPIRY_DAYS.map(d => <option key={d} value={d}>{t('sharing.embed.days', { count: d })}</option>)}
              </select>
            </Field>
          </div>
          <Field label={t('sharing.embed.sites')} hint={t('sharing.embed.sites_hint')}>
            <ListInput value={sites} onChange={setSites} placeholder="example.com, portal.example.com" />
          </Field>
          {parameters.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-slate-700 dark:text-slate-300">{t('sharing.embed.parameters')}</summary>
              <p className="mt-1 mb-3 text-xs text-slate-500 dark:text-slate-400">{t('sharing.embed.parameters_hint')}</p>
              <ReportParameterFields reportId={reportId} parameters={parameters} values={values} onChange={setValues} />
            </details>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={reset}>{t('common.cancel')}</button>
            <button type="button" className="btn-primary" onClick={create} disabled={busy}>{t('sharing.embed.create')}</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setCreating(true)}>
          <Plus className="w-4 h-4" /> {t('sharing.embed.new')}
        </button>
      )}

      {links.length === 0 && !creating && <p className="py-4 text-sm text-slate-400">{t('sharing.embed.empty')}</p>}
      <ul className="space-y-2">
        {links.map(link => {
          const expired = !!link.expiresAt && new Date(link.expiresAt) < new Date()
          const fixed = Object.entries(link.parameters ?? {})
          return (
            <li key={link.id} className="p-3 rounded-lg border border-surface-200 dark:border-dark-surface-100">
              <div className="flex items-center gap-1">
                <span className="flex-1 min-w-0 truncate text-sm font-medium text-slate-700 dark:text-slate-200">
                  {link.label || t('sharing.embed.unnamed')}
                </span>
                <button type="button" className={iconButton} onClick={() => copy(absoluteUrl(link))} title={t('common.copy_link')} aria-label={t('common.copy_link')}>
                  <Copy className="w-4 h-4" />
                </button>
                <button type="button" className={iconButton} onClick={() => copy(iframeCode(link))} title={t('sharing.embed.copy_code')} aria-label={t('sharing.embed.copy_code')}>
                  <Code2 className="w-4 h-4" />
                </button>
                <a className={iconButton} href={absoluteUrl(link)} target="_blank" rel="noopener noreferrer" title={t('common.view')} aria-label={t('common.view')}>
                  <ExternalLink className="w-4 h-4" />
                </a>
                <button type="button" onClick={() => revoke(link)} title={t('sharing.embed.revoke')} aria-label={t('sharing.embed.revoke')}
                  className="p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 break-words">
                {t('sharing.embed.created_on', { date: formatDate(link.createdAt) })}
                {'; '}
                <span className={expired ? 'text-red-600 dark:text-red-400' : undefined}>
                  {!link.expiresAt ? t('sharing.embed.no_expiry_short')
                    : t(expired ? 'sharing.embed.expired_on' : 'sharing.embed.expires_on', { date: formatDate(link.expiresAt) })}
                </span>
                {'; '}
                {link.allowedDomains ? t('sharing.embed.only_sites', { sites: link.allowedDomains.split(',').join(', ') }) : t('sharing.embed.any_site')}
                {fixed.length > 0 && <>; {fixed.map(([k, v]) => `${k} = ${v}`).join(', ')}</>}
              </div>
              <code className="block mt-2 p-2 rounded-md bg-surface-100 dark:bg-dark-surface-0 text-xs text-slate-600 dark:text-slate-300 break-all select-all">
                {iframeCode(link)}
              </code>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
