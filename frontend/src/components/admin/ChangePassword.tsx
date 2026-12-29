import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { profileApi } from '@/api/admin'
import PageHeader from '@/components/common/PageHeader'
import Field from '@/components/common/Field'
import PasswordInput from '@/components/common/PasswordInput'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { MIN_PASSWORD } from './users'

const EMPTY = { current: '', next: '', repeat: '' }

export default function ChangePassword() {
  const { t } = useTranslation()
  const [form, setForm] = useState(EMPTY)
  const [tried, setTried] = useState(false)
  const [wrongCurrent, setWrongCurrent] = useState(false)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }))

  const errors = {
    current: !form.current ? t('common.field_required') : wrongCurrent ? t('auth.wrong_current_password') : undefined,
    next: form.next.length < MIN_PASSWORD ? t('auth.password_min_length') : undefined,
    repeat: form.next !== form.repeat ? t('auth.passwords_no_match') : undefined,
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (saving || !form.current || errors.next || errors.repeat) return
    setSaving(true)
    try {
      await profileApi.changePassword(form.current, form.next)
      toast.success(t('auth.password_changed'))
      setForm(EMPTY)
      setTried(false)
    } catch (err) {
      if (apiErrorMessage(err, '').startsWith('Current password')) setWrongCurrent(true)
      else toastApiError(err, t('auth.password_change_failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-md mx-auto">
      <PageHeader title={t('auth.change_password')} />
      <form noValidate onSubmit={save} className="card p-6 space-y-4">
        <Field label={t('auth.current_password')} required error={tried ? errors.current : undefined}>
          <PasswordInput autoComplete="current-password" value={form.current} onChange={e => { setWrongCurrent(false); set({ current: e.target.value }) }} />
        </Field>
        <Field label={t('auth.new_password')} required error={tried ? errors.next : undefined} hint={t('admin.password_placeholder')}>
          <PasswordInput autoComplete="new-password" value={form.next} onChange={e => set({ next: e.target.value })} />
        </Field>
        <Field label={t('auth.confirm_password')} required error={tried ? errors.repeat : undefined}>
          <PasswordInput autoComplete="new-password" value={form.repeat} onChange={e => set({ repeat: e.target.value })} />
        </Field>
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('auth.changing') : t('auth.change_password')}</button>
      </form>
    </div>
  )
}
