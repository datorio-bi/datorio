import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { adminRoleApi, type PermissionItem, type RoleDetail } from '@/api/admin'
import { useAuthStore } from '@/store/authStore'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import { toastApiError } from '@/components/common/apiError'
import { groupPermissions } from './permissionGroups'

interface Props {
  permissions: PermissionItem[]
  /** The role to change, or the one to take the permissions of a new role from */
  role?: RoleDetail
  copy?: boolean
  onClose: () => void
  onSaved: (id: number) => void
}

export default function RoleDialog({ permissions, role, copy, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const checkAuth = useAuthStore(s => s.checkAuth)
  const edited = copy ? undefined : role
  const [initial] = useState(() => ({
    name: edited?.name ?? '', description: edited?.description ?? '', permissionIds: role?.permissions.map(p => p.id) ?? [],
  }))
  const [form, setForm] = useState(initial)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }))
  const toggle = (ids: number[], on: boolean) => set({ permissionIds: on ? [...new Set([...form.permissionIds, ...ids])] : form.permissionIds.filter(id => !ids.includes(id)) })

  const save = async () => {
    setTried(true)
    if (!form.name.trim() || saving) return
    const values = { name: form.name.trim(), description: form.description.trim(), permissionIds: form.permissionIds }
    setSaving(true)
    try {
      const saved = edited ? await adminRoleApi.update(edited.id, values) : await adminRoleApi.create(values)
      toast.success(t(edited ? 'common.saved' : 'admin.role_created', { name: saved.name }))
      // The role may be one's own
      if (edited) void checkAuth()
      onSaved(saved.id)
      onClose()
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
      setSaving(false)
    }
  }

  return (
    <Modal title={edited ? t('admin.edit_role', { name: edited.name }) : t('admin.new_role')} description={copy && role ? t('admin.copy_role_desc', { name: role.name }) : undefined}
      size="lg" onClose={onClose} onSubmit={save} dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      footer={
        <>
          <span className="me-auto text-sm text-slate-500 dark:text-slate-400">{t('admin.permissions_chosen', { count: form.permissionIds.length })}</span>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t(edited ? 'common.save' : 'common.create')}</button>
        </>
      }>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <Field label={t('admin.role_name')} required error={tried && !form.name.trim() ? t('common.field_required') : undefined} hint={t('admin.role_name_hint')}>
          <input className="input" value={form.name} onChange={e => set({ name: e.target.value })} />
        </Field>
        <Field label={t('common.description')}>
          <input className="input" value={form.description} onChange={e => set({ description: e.target.value })} />
        </Field>
      </div>
      <div className="sm:columns-2 gap-6">
        {groupPermissions(permissions).map(([group, items]) => {
          const ids = items.map(p => p.id)
          const all = ids.every(id => form.permissionIds.includes(id))
          return (
            <fieldset key={group} className="mb-4 break-inside-avoid">
              <legend className="sr-only">{group}</legend>
              <label className="flex items-center gap-2 mb-1 text-sm font-semibold cursor-pointer text-slate-800 dark:text-white">
                <input type="checkbox" checked={all} onChange={e => toggle(ids, e.target.checked)} /> {t(`admin.permission_group.${group}`, { defaultValue: group })}
              </label>
              {items.map(p => (
                <label key={p.id} title={p.code} className="flex items-start gap-2 py-0.5 pl-5 text-sm cursor-pointer text-slate-600 dark:text-slate-300">
                  <input type="checkbox" className="mt-1" checked={form.permissionIds.includes(p.id)} onChange={e => toggle([p.id], e.target.checked)} />
                  {t(`admin.permission_description.${p.code}`, { defaultValue: p.description || p.code })}
                </label>
              ))}
            </fieldset>
          )
        })}
      </div>
    </Modal>
  )
}
