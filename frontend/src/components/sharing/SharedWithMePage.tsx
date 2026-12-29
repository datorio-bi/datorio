import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Share2, FileBarChart, Database, LayoutDashboard, Search, Upload } from 'lucide-react'
import clsx from 'clsx'
import { sharingApi, type SharedObjectItem } from '@/api/sharing'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import { apiErrorMessage } from '@/components/common/apiError'
import { formatDate } from '@/components/common/dates'
import { ACCESS_COLORS, ACCESS_LABELS } from './accessLevels'

const TYPES: Record<string, { icon: typeof FileBarChart; one: string; many: string; path: (id: number) => string }> = {
  REPORT: { icon: FileBarChart, one: 'sharing.object.report', many: 'sharing.type.reports', path: id => `/reports/${id}` },
  DATASOURCE: { icon: Database, one: 'sharing.object.datasource', many: 'sharing.type.datasources', path: () => '/datasources' },
  DASHBOARD: { icon: LayoutDashboard, one: 'sharing.object.dashboard', many: 'sharing.type.dashboards', path: () => '/' },
  IMPORT_SOURCE: { icon: Upload, one: 'sharing.object.import_source', many: 'sharing.type.import_sources', path: () => '/import' },
}

export default function SharedWithMePage() {
  const { t } = useTranslation()
  const [items, setItems] = useState<SharedObjectItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState('')

  const load = useCallback(() => {
    setError(null)
    sharingApi.sharedWithMe()
      .then(setItems)
      .catch(e => setError(apiErrorMessage(e, t('common.failed_to_load'))))
  }, [t])
  useEffect(load, [load])

  // Only the types that are present, so the filter never leads to an empty list
  const presentTypes = Object.keys(TYPES).filter(type => items?.some(i => i.objectType === type))
  const filtered = (items ?? []).filter(item =>
    (!filterType || item.objectType === filterType)
    && (!search || item.objectName.toLowerCase().includes(search.trim().toLowerCase())))

  return (
    <div className="max-w-[1000px] mx-auto">
      <PageHeader title={t('sharing.title')} />

      {error ? <ErrorState message={error} onRetry={load} /> : !items ? <LoadingSpinner /> : items.length === 0 ? (
        <EmptyState icon={<Share2 className="w-12 h-12" />} title={t('sharing.empty')} description={t('sharing.empty_desc')} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <div className="relative flex-1 min-w-48 max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('common.search')} className="input pl-9" />
            </div>
            {presentTypes.length > 1 && (
              <select value={filterType} onChange={e => setFilterType(e.target.value)} className="input w-auto!" aria-label={t('common.type')}>
                <option value="">{t('sharing.all_types')}</option>
                {presentTypes.map(type => <option key={type} value={type}>{t(TYPES[type].many)}</option>)}
              </select>
            )}
          </div>

          {filtered.length === 0 ? <EmptyState title={t('common.no_results')} /> : (
            <div className="space-y-2">
              {filtered.map(item => {
                const type = TYPES[item.objectType] ?? TYPES.REPORT
                const Icon = type.icon
                return (
                  <Link key={`${item.objectType}-${item.objectId}`} to={type.path(item.objectId)}
                    className="card p-4 flex items-center gap-4 hover:shadow-md transition-shadow">
                    <div className="w-10 h-10 rounded-lg bg-brand-50 dark:bg-brand-900/20 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5 text-brand-600 dark:text-brand-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-800 dark:text-white truncate" title={item.objectName}>{item.objectName}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {t(type.one)}{item.sharedBy && `, ${t('sharing.shared_by', { name: item.sharedBy })}`}
                      </p>
                    </div>
                    <span className={clsx('text-xs font-medium px-2 py-1 rounded-md', ACCESS_COLORS[item.accessLevel] ?? ACCESS_COLORS.VIEW)}>
                      {t(ACCESS_LABELS[item.accessLevel] ?? ACCESS_LABELS.VIEW)}
                    </span>
                    <span className="hidden sm:block text-xs text-slate-400 whitespace-nowrap">{formatDate(item.sharedAt)}</span>
                  </Link>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
