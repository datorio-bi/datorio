import { NavLink } from 'react-router-dom'
import { FileBarChart, Database, Code2, Braces, CalendarClock, ChevronLeft, ChevronRight, Bell, Activity, Settings, KeyRound, Share2, Home, Boxes, LayoutTemplate, Upload, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { usePermissions } from '@/components/auth/usePermissions'
import Logo from '@/components/common/Logo'

interface NavItem {
  to: string
  icon: LucideIcon
  i18nKey: string
  /** Any of these opens the section */
  permission?: string | string[]
}

const navItems: NavItem[] = [
  { to: '/', icon: Home, i18nKey: 'nav.home' },
  { to: '/reports', icon: FileBarChart, i18nKey: 'nav.reports', permission: 'REPORT_VIEW' },
  { to: '/queries', icon: Code2, i18nKey: 'nav.queries', permission: 'QUERY_EXECUTE' },
  { to: '/scripts', icon: Braces, i18nKey: 'nav.scripts', permission: 'SCRIPT_MANAGE' },
  { to: '/datasources', icon: Database, i18nKey: 'nav.datasources', permission: 'DATASOURCE_VIEW' },
  { to: '/import', icon: Upload, i18nKey: 'nav.import', permission: ['IMPORT_UPLOAD', 'IMPORT_MANAGE'] },
  // Models and templates open for every reader by a link, but only these users can do something with them
  { to: '/models', icon: Boxes, i18nKey: 'nav.models', permission: ['REPORT_EDIT', 'QUERY_EXECUTE'] },
  { to: '/templates', icon: LayoutTemplate, i18nKey: 'nav.templates', permission: 'REPORT_EDIT' },
  { to: '/schedules', icon: CalendarClock, i18nKey: 'nav.schedules', permission: 'SCHEDULE_MANAGE' },
  { to: '/alerts', icon: Bell, i18nKey: 'nav.alerts', permission: 'REPORT_VIEW' },
  { to: '/monitoring', icon: Activity, i18nKey: 'nav.monitoring', permission: 'SYSTEM_ADMIN' },
  { to: '/shared', icon: Share2, i18nKey: 'nav.shared', permission: 'REPORT_VIEW' },
  { to: '/admin', icon: Settings, i18nKey: 'nav.admin', permission: ['USER_MANAGE', 'SYSTEM_ADMIN'] },
  { to: '/profile/password', icon: KeyRound, i18nKey: 'nav.password' },
]

const SIDEBAR_COLLAPSED_KEY = 'sidebar_collapsed'

function getInitialCollapsed(): boolean {
  const stored = localStorage.getItem(SIDEBAR_COLLAPSED_KEY)
  // Default: collapsed on first visit. Any saved value wins; if the key is
  // missing the sidebar starts folded. Users toggle via the button at the
  // bottom; the new state persists automatically.
  if (stored === null) return true
  return stored === 'true'
}

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState<boolean>(getInitialCollapsed)
  const { t } = useTranslation()
  const can = usePermissions()
  const visibleNavItems = navItems.filter(item => !item.permission || can(item.permission))

  const toggleCollapsed = () => {
    setCollapsed(prev => {
      const next = !prev
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next))
      return next
    })
  }

  return (
    <aside className={clsx(
      'flex flex-col h-screen shrink-0 bg-white dark:bg-dark-surface-50 border-r border-surface-200 dark:border-dark-surface-100 transition-all duration-200',
      collapsed ? 'w-16' : 'w-56'
    )}>
      {/* Logo */}
      <div className="flex items-center h-14 px-4 border-b border-surface-200 dark:border-dark-surface-100">
        <Logo className="w-8 h-8 shrink-0" />
        {!collapsed && <span className="ml-3 font-semibold text-slate-800 dark:text-slate-100">Datorio</span>}
      </div>

      {/* Nav */}
      <nav className="flex-1 py-3 space-y-1 px-2 overflow-y-auto">
        {visibleNavItems.map(({ to, icon: Icon, i18nKey }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            title={collapsed ? t(i18nKey) : undefined}
            className={({ isActive }) => clsx(
              'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
              isActive
                ? 'bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400'
                : 'text-slate-600 dark:text-slate-400 hover:bg-surface-100 dark:hover:bg-dark-surface-100'
            )}
          >
            <Icon className="w-5 h-5 shrink-0" />
            {!collapsed && <span className="truncate">{t(i18nKey)}</span>}
          </NavLink>
        ))}
      </nav>

      {/* Collapse toggle */}
      <button
        onClick={toggleCollapsed}
        title={t(collapsed ? 'nav.expand' : 'nav.collapse')}
        aria-label={t(collapsed ? 'nav.expand' : 'nav.collapse')}
        className="flex items-center justify-center h-10 border-t border-surface-200 dark:border-dark-surface-100
                   text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
      >
        {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
      </button>
    </aside>
  )
}
