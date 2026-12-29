import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ScrollText, ShieldCheck, Users } from 'lucide-react'
import { usePermissions } from '@/components/auth/usePermissions'
import PageHeader from '@/components/common/PageHeader'
import Tabs, { type TabItem } from '@/components/common/Tabs'
import UserManagement from './UserManagement'
import RoleManagement from './RoleManagement'
import AuditLog from './AuditLog'

type Tab = 'users' | 'roles' | 'audit'

export default function AdminPage() {
  const { t } = useTranslation()
  const can = usePermissions()
  const [params, setParams] = useSearchParams()
  const tabs: TabItem<Tab>[] = [
    ...(can('USER_MANAGE') ? [
      { id: 'users' as const, label: t('admin.users_tab'), icon: Users },
      { id: 'roles' as const, label: t('admin.roles_tab'), icon: ShieldCheck },
    ] : []),
    ...(can('SYSTEM_ADMIN') ? [{ id: 'audit' as const, label: t('admin.audit_tab'), icon: ScrollText }] : []),
  ]
  const tab = tabs.find(x => x.id === params.get('tab'))?.id ?? tabs[0]?.id

  return (
    <div className="max-w-[1200px] mx-auto">
      <PageHeader title={t('nav.admin')} />
      {tab && <Tabs tabs={tabs} value={tab} onChange={id => setParams({ tab: id }, { replace: true })} />}
      {tab === 'users' && <UserManagement />}
      {tab === 'roles' && <RoleManagement />}
      {tab === 'audit' && <AuditLog />}
    </div>
  )
}
