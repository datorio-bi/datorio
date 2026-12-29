import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { adminUserApi, type AdminUser } from '@/api/admin'
import Modal from '@/components/common/Modal'
import Field from '@/components/common/Field'
import PasswordInput from '@/components/common/PasswordInput'
import { toastApiError } from '@/components/common/apiError'
import { MIN_PASSWORD } from './users'

export default function ResetPasswordDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const { t } = useTranslation()
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const short = password.length < MIN_PASSWORD

  const save = async () => {
    setTried(true)
    if (short || saving) return
    setSaving(true)
    try {
      await adminUserApi.resetPassword(user.id, password)
      toast.success(t('admin.password_set', { name: user.username }))
      onClose()
    } catch (e) {
      toastApiError(e, t('admin.failed_reset'))
      setSaving(false)
    }
  }

  return (
    <Modal title={t('admin.reset_password')} description={t('admin.reset_password_desc', { name: user.username })} size="sm" onClose={onClose} onSubmit={save} dirty={!!password}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t('common.save')}</button>
        </>
      }>
      <Field label={t('admin.new_password')} required error={tried && short ? t('admin.password_short', { count: MIN_PASSWORD }) : undefined} hint={t('admin.password_placeholder')}>
        <PasswordInput autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
      </Field>
    </Modal>
  )
}
