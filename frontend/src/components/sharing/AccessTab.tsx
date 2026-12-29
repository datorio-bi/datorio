import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Shield, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { sharingApi, type ShareCandidate, type ShareEntry } from '@/api/sharing'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ErrorState from '@/components/common/ErrorState'
import SearchSelect, { type SelectOption } from '@/components/common/SearchSelect'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { ACCESS_COLORS, ACCESS_HINTS, ACCESS_LABELS, ACCESS_LEVELS } from './accessLevels'

interface Props {
  objectType: string
  objectId: number
}

// The picker holds users and roles together, so an id carries its kind: "user:5", "role:2"
const target = (key: string) => {
  const [kind, id] = key.split(':')
  return kind === 'user' ? { userId: Number(id) } : { roleId: Number(id) }
}

export default function AccessTab({ objectType, objectId }: Props) {
  const { t } = useTranslation()
  const [shares, setShares] = useState<ShareEntry[] | null>(null)
  const [candidates, setCandidates] = useState<{ users: ShareCandidate[]; roles: ShareCandidate[] }>({ users: [], roles: [] })
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [level, setLevel] = useState('VIEW')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    setError(null)
    Promise.all([sharingApi.getShares(objectType, objectId), sharingApi.candidates()])
      .then(([entries, people]) => { setShares(entries); setCandidates(people) })
      .catch(e => setError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [objectType, objectId, t])
  useEffect(load, [load])

  const options = useMemo<SelectOption<string>[]>(() => [
    ...candidates.roles.filter(r => !shares?.some(s => s.roleId === r.id))
      .map(r => ({ value: `role:${r.id}`, label: r.name, group: t('sharing.roles') })),
    ...candidates.users.filter(u => !shares?.some(s => s.userId === u.id))
      .map(u => ({ value: `user:${u.id}`, label: u.displayName || u.name, hint: u.displayName ? u.name : undefined, group: t('sharing.users') })),
  ], [candidates, shares, t])

  const run = async (action: () => Promise<void>, failed: string) => {
    setBusy(true)
    try {
      await action()
    } catch (e) {
      toastApiError(e, failed)
    } finally {
      setBusy(false)
    }
  }

  const grant = () => selected && run(async () => {
    const entry = await sharingApi.grant({ objectType, objectId, ...target(selected), accessLevel: level })
    setShares(prev => [...(prev ?? []).filter(s => s.id !== entry.id), entry])
    setSelected(null)
    toast.success(t('sharing.share_added'))
  }, t('sharing.failed_share'))

  const change = (share: ShareEntry, accessLevel: string) => run(async () => {
    const updated = await sharingApi.grant({
      objectType, objectId, userId: share.userId ?? undefined, roleId: share.roleId ?? undefined, accessLevel,
    })
    setShares(prev => (prev ?? []).map(s => (s.id === share.id ? updated : s)))
    toast.success(t('sharing.level_changed'))
  }, t('common.operation_failed'))

  const revoke = (share: ShareEntry) => run(async () => {
    await sharingApi.revoke({ objectType, objectId, userId: share.userId ?? undefined, roleId: share.roleId ?? undefined })
    setShares(prev => (prev ?? []).filter(s => s.id !== share.id))
    toast.success(t('sharing.share_removed'))
  }, t('common.operation_failed'))

  if (error) return <ErrorState message={error} onRetry={load} />
  if (!shares) return <LoadingSpinner />

  return (
    <div className="space-y-5">
      <div>
        <div className="flex flex-wrap gap-2">
          <SearchSelect className="flex-1 min-w-48 w-auto!" value={selected} options={options} onChange={setSelected}
            placeholder={t('sharing.add_user_or_role')} ariaLabel={t('sharing.add_user_or_role')} emptyText={t('sharing.all_added')} />
          <select value={level} onChange={e => setLevel(e.target.value)} className="input w-auto!" aria-label={t('sharing.access_level')}>
            {ACCESS_LEVELS.map(l => <option key={l} value={l}>{t(ACCESS_LABELS[l])}</option>)}
          </select>
          <button type="button" onClick={grant} disabled={!selected || busy} className="btn-primary">{t('sharing.grant')}</button>
        </div>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{t(ACCESS_LABELS[level])}: {t(ACCESS_HINTS[level])}</p>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-medium text-slate-500 dark:text-slate-400">{t('sharing.who_has_access')}</h3>
        {shares.length === 0 ? (
          <p className="py-4 text-sm text-slate-400">{t('sharing.no_shares')}</p>
        ) : (
          <ul className="divide-y divide-surface-200 dark:divide-dark-surface-100">
            {shares.map(share => {
              const name = (share.userId ? share.userDisplayName || share.username : share.roleName) || '?'
              return (
                <li key={share.id} className="flex items-center gap-3 py-2">
                  <span className={clsx('w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-sm font-medium',
                    share.userId
                      ? 'bg-brand-100 text-brand-700 dark:bg-brand-900/40 dark:text-brand-400'
                      : 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-400')}>
                    {share.userId ? name[0].toUpperCase() : <Shield className="w-4 h-4" />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-700 dark:text-slate-200">{name}</span>
                    <span className="block truncate text-xs text-slate-400">
                      {share.userId ? (share.userDisplayName ? share.username : t('common.user')) : t('sharing.role')}
                    </span>
                  </span>
                  <select value={share.accessLevel} disabled={busy} onChange={e => change(share, e.target.value)}
                    aria-label={t('sharing.access_level')}
                    className={clsx('px-2 py-1 text-xs font-medium rounded-md border-0 cursor-pointer', ACCESS_COLORS[share.accessLevel] ?? ACCESS_COLORS.VIEW)}>
                    {ACCESS_LEVELS.map(l => (
                      <option key={l} value={l} className="bg-white dark:bg-dark-surface-50 text-slate-700 dark:text-slate-200">{t(ACCESS_LABELS[l])}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => revoke(share)} disabled={busy} title={t('sharing.revoke')} aria-label={t('sharing.revoke')}
                    className="p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
