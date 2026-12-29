import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { adminRoleApi, type PermissionItem, type RoleDetail, type RoleListItem } from '@/api/admin'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ErrorState from '@/components/common/ErrorState'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import { groupPermissions } from './permissionGroups'
import RoleBadge from './RoleBadge'
import RoleDialog from './RoleDialog'

export default function RoleManagement() {
  const { t } = useTranslation()
  const [roles, setRoles] = useState<RoleListItem[] | null>(null)
  const [permissions, setPermissions] = useState<PermissionItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [detail, setDetail] = useState<RoleDetail | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ role?: RoleDetail; copy?: boolean } | null>(null)

  const load = useCallback((select?: number) => {
    setError(null)
    Promise.all([adminRoleApi.list(), adminRoleApi.permissions()]).then(([list, all]) => {
      setRoles(list)
      setPermissions(all)
      setSelectedId(prev => select ?? (list.some(r => r.id === prev) ? prev : list[0]?.id ?? null))
    }).catch(e => setError(apiErrorMessage(e, t('admin.failed_load_roles'))))
  }, [t])
  useEffect(() => load(), [load])

  // Read again with every new list: the role may have been changed
  const loadDetail = useCallback(() => {
    if (selectedId === null) return
    let stale = false
    setDetailError(null)
    adminRoleApi.get(selectedId)
      .then(r => { if (!stale) setDetail(r) })
      .catch(e => { if (!stale) setDetailError(apiErrorMessage(e, t('common.failed_to_load'))) })
    return () => { stale = true }
  }, [selectedId, t])
  useEffect(loadDetail, [loadDetail, roles])

  const remove = async (role: RoleDetail) => {
    if (!await confirmDialog({ title: t('admin.delete_role_title', { name: role.name }), message: t('admin.delete_role_message'), confirmText: t('common.delete'), danger: true })) return
    try {
      await adminRoleApi.delete(role.id)
      toast.success(t('common.deleted'))
      load()
    } catch (e) {
      toastApiError(e, t('common.failed_to_delete'))
    }
  }

  const describe = (role: RoleListItem | RoleDetail) => t(`admin.role_description.${role.name}`, { defaultValue: role.description || t('admin.no_description') })

  if (error) return <ErrorState message={error} onRetry={() => load()} />
  if (!roles) return <LoadingSpinner />
  const shown = detail?.id === selectedId ? detail : null

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="text-sm text-slate-500 dark:text-slate-400">{t('admin.roles_desc')}</p>
        <button type="button" className="btn-primary" onClick={() => setDialog({})}><Plus className="w-4 h-4" /> {t('admin.new_role')}</button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-[280px_minmax(0,1fr)] gap-4 items-start">
        <div className="space-y-2">
          {roles.map(role => (
            <button key={role.id} type="button" aria-pressed={role.id === selectedId} onClick={() => setSelectedId(role.id)}
              className={clsx('card block w-full p-3 text-left', role.id === selectedId ? 'ring-2 ring-brand-500' : 'hover:border-brand-300 dark:hover:border-brand-700')}>
              <span className="flex items-center justify-between gap-2">
                <RoleBadge name={role.name} />
                {role.isSystem && <span className="text-xs text-slate-500 dark:text-slate-400">{t('admin.system_badge')}</span>}
              </span>
              <span className="block mt-1.5 text-sm text-slate-600 dark:text-slate-300">{describe(role)}</span>
              <span className="block mt-1 text-xs text-slate-500 dark:text-slate-400">{t('admin.permissions_count', { count: role.permissionCount })}</span>
            </button>
          ))}
        </div>

        <div className="card p-5 min-w-0">
          {detailError ? <ErrorState message={detailError} onRetry={loadDetail} /> : !shown ? <LoadingSpinner /> : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold break-all text-slate-800 dark:text-white">{shown.name}</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">{describe(shown)}</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">{t('admin.users_assigned', { count: shown.userCount })}</p>
                  {shown.isSystem && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('admin.system_role_hint')}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary" onClick={() => setDialog({ role: shown, copy: true })}><Copy className="w-4 h-4" /> {t('admin.copy_role')}</button>
                  {!shown.isSystem && (
                    <>
                      <button type="button" className="btn-secondary" onClick={() => setDialog({ role: shown })}><Pencil className="w-4 h-4" /> {t('common.edit')}</button>
                      <span title={shown.userCount > 0 ? t('admin.role_in_use') : undefined}>
                        <button type="button" className="btn-danger" disabled={shown.userCount > 0} onClick={() => { void remove(shown) }}><Trash2 className="w-4 h-4" /> {t('common.delete')}</button>
                      </span>
                    </>
                  )}
                </div>
              </div>
              {shown.permissions.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">{t('admin.role_without_permissions')}</p> : (
                <div className="sm:columns-2 gap-6">
                  {groupPermissions(shown.permissions).map(([group, items]) => (
                    <div key={group} className="mb-4 break-inside-avoid">
                      <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-white">{t(`admin.permission_group.${group}`, { defaultValue: group })}</h3>
                      <ul className="space-y-0.5 text-sm text-slate-600 dark:text-slate-300">
                        {items.map(p => <li key={p.id} title={p.code}>{t(`admin.permission_description.${p.code}`, { defaultValue: p.description || p.code })}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {dialog && <RoleDialog permissions={permissions} role={dialog.role} copy={dialog.copy} onClose={() => setDialog(null)} onSaved={load} />}
    </div>
  )
}
