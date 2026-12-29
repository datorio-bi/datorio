import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { adminUserApi, type AdminUser, type RoleListItem } from '@/api/admin'
import { useAuthStore } from '@/store/authStore'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import Switch from '@/components/common/Switch'
import PasswordInput from '@/components/common/PasswordInput'
import { toastApiError } from '@/components/common/apiError'
import { isEmail, MIN_PASSWORD, protectedReason } from './users'
import RoleBadge from './RoleBadge'

interface Props {
  user?: AdminUser
  roles: RoleListItem[]
  rolesError?: string
  onClose: () => void
  onSaved: () => void
}

export default function UserDialog({ user, roles, rolesError, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const me = useAuthStore(s => s.user)
  const checkAuth = useAuthStore(s => s.checkAuth)
  const [initial] = useState(() => ({
    username: user?.username ?? '', email: user?.email ?? '', password: '', displayName: user?.displayName ?? '',
    roleIds: user?.roles.map(r => r.id) ?? [], isActive: user?.isActive ?? true,
  }))
  const [form, setForm] = useState(initial)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }))
  const required = t('common.field_required')
  const locked = user && protectedReason(user, me?.username)

  const errors = {
    username: form.username.trim() ? undefined : required,
    email: !form.email.trim() ? required : isEmail(form.email) ? undefined : t('admin.bad_email'),
    password: user || form.password.length >= MIN_PASSWORD ? undefined : t('admin.password_short', { count: MIN_PASSWORD }),
  }

  const save = async () => {
    setTried(true)
    if (saving || Object.values(errors).some(Boolean)) return
    const values = { email: form.email.trim(), displayName: form.displayName.trim(), roleIds: form.roleIds, isActive: form.isActive }
    setSaving(true)
    try {
      if (user) await adminUserApi.update(user.id, values)
      else await adminUserApi.create({ ...values, username: form.username.trim(), password: form.password })
      toast.success(t(user ? 'common.saved' : 'admin.user_created'))
      // New roles of one's own account change what the menu shows
      if (user && user.username === me?.username) void checkAuth()
      onSaved()
      onClose()
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
      setSaving(false)
    }
  }

  return (
    <Modal title={user ? t('admin.edit_user', { name: user.username }) : t('admin.new_user')} size="lg" onClose={onClose} onSubmit={save}
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t(user ? 'common.save' : 'common.create')}</button>
        </>
      }>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t('admin.field.username')} required={!user} error={tried ? errors.username : undefined} hint={user ? t('admin.username_fixed') : undefined}>
          <input className="input" autoComplete="off" disabled={!!user} value={form.username} onChange={e => set({ username: e.target.value })} />
        </Field>
        <Field label={t('admin.field.display_name')}>
          <input className="input" autoComplete="off" value={form.displayName} onChange={e => set({ displayName: e.target.value })} />
        </Field>
        <Field label={t('admin.field.email')} required error={tried ? errors.email : undefined}>
          <input type="email" className="input" autoComplete="off" value={form.email} onChange={e => set({ email: e.target.value })} />
        </Field>
        {!user && (
          <Field label={t('admin.field.password')} required error={tried ? errors.password : undefined} hint={t('admin.password_placeholder')}>
            <PasswordInput autoComplete="new-password" value={form.password} onChange={e => set({ password: e.target.value })} />
          </Field>
        )}
      </div>
      <fieldset className="mt-4">
        <legend className="mb-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">{t('admin.field.roles')}</legend>
        {rolesError && <p className="text-sm text-red-600 dark:text-red-400">{rolesError}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          {roles.map(role => (
            <label key={role.id} className="flex items-start gap-2 py-1.5 cursor-pointer">
              <input type="checkbox" className="mt-1" checked={form.roleIds.includes(role.id)}
                onChange={e => set({ roleIds: e.target.checked ? [...form.roleIds, role.id] : form.roleIds.filter(id => id !== role.id) })} />
              <span className="min-w-0">
                <RoleBadge name={role.name} />
                <span className="block text-xs text-slate-500 dark:text-slate-400">{t(`admin.role_description.${role.name}`, { defaultValue: role.description ?? '' })}</span>
              </span>
            </label>
          ))}
        </div>
        {form.roleIds.length === 0 && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t(user ? 'admin.no_roles_warning' : 'admin.no_roles_new')}</p>}
      </fieldset>
      <div className="mt-4">
        <Switch checked={form.isActive} disabled={!!locked && form.isActive} title={locked && t(locked)} onChange={isActive => set({ isActive })} label={t('admin.may_sign_in')} />
        {locked && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t(locked)}</p>}
      </div>
    </Modal>
  )
}
