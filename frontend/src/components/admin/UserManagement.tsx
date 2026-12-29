import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { KeyRound, Pencil, Plus, Search, Trash2, UserCheck, UserX } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { adminRoleApi, adminUserApi, type AdminUser, type PageResponse, type RoleListItem } from '@/api/admin'
import { useAuthStore } from '@/store/authStore'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ErrorState from '@/components/common/ErrorState'
import ActionMenu from '@/components/common/ActionMenu'
import Pagination from '@/components/common/Pagination'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { formatDate } from '@/components/common/dates'
import { protectedReason } from './users'
import RoleBadge from './RoleBadge'
import UserDialog from './UserDialog'
import ResetPasswordDialog from './ResetPasswordDialog'

const PAGE_SIZE = 20

export default function UserManagement() {
  const { t } = useTranslation()
  const ownName = useAuthStore(s => s.user?.username)
  const [data, setData] = useState<PageResponse<AdminUser> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [request, setRequest] = useState({ page: 0, search: '', attempt: 0 })
  const [roles, setRoles] = useState<RoleListItem[]>([])
  const [rolesError, setRolesError] = useState<string>()
  const [dialog, setDialog] = useState<{ type: 'user' | 'password'; user?: AdminUser } | null>(null)

  const reload = () => setRequest(prev => ({ ...prev, attempt: prev.attempt + 1 }))

  useEffect(() => {
    let stale = false
    // Typing in the search does not send a request per letter
    const timer = setTimeout(() => {
      setLoading(true)
      setError(null)
      adminUserApi.list(request.page, PAGE_SIZE, request.search.trim() || undefined)
        .then(r => {
          if (stale) return
          setData(r)
          // The last user of the last page was deleted
          if (r.content.length === 0 && request.page > 0) setRequest(prev => ({ ...prev, page: Math.max(0, r.totalPages - 1) }))
        })
        .catch(e => { if (!stale) setError(apiErrorMessage(e, t('admin.failed_load_users'))) })
        .finally(() => { if (!stale) setLoading(false) })
    }, request.search ? 250 : 0)
    return () => { stale = true; clearTimeout(timer) }
  }, [request, t])

  useEffect(() => {
    adminRoleApi.list().then(setRoles).catch(e => setRolesError(apiErrorMessage(e, t('admin.failed_load_roles'))))
  }, [t])

  const toggleActive = async (user: AdminUser) => {
    if (user.isActive && !await confirmDialog({
      title: t('admin.deactivate_title', { name: user.username }), message: t('admin.deactivate_message'), confirmText: t('admin.deactivate'), danger: true,
    })) return
    try {
      await adminUserApi.toggleActive(user.id)
      toast.success(t(user.isActive ? 'admin.deactivated' : 'admin.activated', { name: user.username }))
      reload()
    } catch (e) {
      toastApiError(e, t('admin.failed_toggle'))
    }
  }

  const remove = async (user: AdminUser) => {
    if (!await confirmDialog({
      title: t('admin.delete_user_title', { name: user.username }), message: t('admin.delete_user_message'), confirmText: t('common.delete'), danger: true,
    })) return
    try {
      await adminUserApi.delete(user.id)
      toast.success(t('common.deleted'))
      reload()
    } catch (e) {
      toastApiError(e, t('admin.failed_delete'))
    }
  }

  const users = data?.content ?? []
  const cell = 'px-3 py-2.5'

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input className="input pl-9" value={request.search} placeholder={t('admin.search_users')} aria-label={t('admin.search_users')}
            onChange={e => setRequest(prev => ({ ...prev, page: 0, search: e.target.value }))} />
        </div>
        <button type="button" className="btn-primary" onClick={() => setDialog({ type: 'user' })}><Plus className="w-4 h-4" /> {t('admin.new_user')}</button>
      </div>

      {error && <ErrorState message={error} onRetry={reload} />}
      {!data ? !error && <LoadingSpinner /> : !error && (
        <div className={clsx(loading && 'opacity-60 transition-opacity')}>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm text-slate-600 dark:text-slate-300">
              <thead className="text-left text-xs text-slate-500 dark:text-slate-400 bg-surface-50 dark:bg-dark-surface-100">
                <tr>
                  {['username', 'email', 'roles', 'status', 'created'].map(c => <th key={c} className={`${cell} font-medium`}>{t(`admin.col.${c}`)}</th>)}
                  <th className="w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100 dark:divide-dark-surface-100">
                {users.map(user => {
                  const reason = protectedReason(user, ownName)
                  return (
                    <tr key={user.id}>
                      <td className={cell}>
                        <span className="font-medium text-slate-800 dark:text-white break-all">{user.username}</span>
                        {user.username === ownName && <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">({t('admin.you')})</span>}
                        {user.displayName && <span className="block text-xs text-slate-500 dark:text-slate-400">{user.displayName}</span>}
                      </td>
                      <td className={`${cell} break-all`}>{user.email}</td>
                      <td className={cell}>
                        <span className="flex flex-wrap gap-1">
                          {user.roles.length ? user.roles.map(r => <RoleBadge key={r.id} name={r.name} />) : <span className="text-xs text-slate-500 dark:text-slate-400">{t('common.no_roles')}</span>}
                        </span>
                      </td>
                      <td className={`${cell} whitespace-nowrap`}>
                        <span className={clsx('inline-block w-2 h-2 mr-1.5 rounded-full', user.isActive ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-500')} />
                        {t(user.isActive ? 'common.status.active' : 'common.status.disabled')}
                      </td>
                      <td className={`${cell} whitespace-nowrap`}>{formatDate(user.createdAt)}</td>
                      <td className="pr-2 text-right">
                        <ActionMenu actions={[
                          { label: t('common.edit'), icon: Pencil, onClick: () => setDialog({ type: 'user', user }) },
                          { label: t('admin.reset_password'), icon: KeyRound, onClick: () => setDialog({ type: 'password', user }) },
                          user.isActive
                            ? { label: t('admin.deactivate'), icon: UserX, disabled: !!reason, title: reason && t(reason), onClick: () => { void toggleActive(user) } }
                            : { label: t('admin.activate'), icon: UserCheck, onClick: () => { void toggleActive(user) } },
                          { label: t('common.delete'), icon: Trash2, danger: true, disabled: !!reason, title: reason && t(reason), onClick: () => { void remove(user) } },
                        ]} />
                      </td>
                    </tr>
                  )
                })}
                {users.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">{t('admin.no_users')}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{t('admin.users_total', { count: data.totalElements })}</span>
            <Pagination page={request.page} pages={data.totalPages} disabled={loading} onChange={page => setRequest(prev => ({ ...prev, page }))} />
          </div>
        </div>
      )}

      {dialog?.type === 'user' && <UserDialog user={dialog.user} roles={roles} rolesError={rolesError} onClose={() => setDialog(null)} onSaved={reload} />}
      {dialog?.type === 'password' && dialog.user && <ResetPasswordDialog user={dialog.user} onClose={() => setDialog(null)} />}
    </div>
  )
}
