import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Lock } from 'lucide-react'
import EmptyState from '@/components/common/EmptyState'
import { usePermissions } from './usePermissions'

interface PermissionRouteProps {
  /** One permission, or several when any of them opens the page */
  permission: string | string[]
  children: ReactElement
}

export default function PermissionRoute({ permission, children }: PermissionRouteProps) {
  const { t } = useTranslation()
  const can = usePermissions()
  if (can(permission)) return children
  return (
    <EmptyState
      icon={<Lock className="w-12 h-12" />}
      title={t('auth.no_access')}
      description={t('auth.no_access_desc')}
      action={<Link to="/" className="btn-secondary">{t('nav.home')}</Link>}
    />
  )
}
