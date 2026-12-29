import { useCallback, useEffect, useRef, useState, type ElementType } from 'react'
import { useTranslation } from 'react-i18next'
import { Activity, Database, HardDrive, RefreshCw, Trash2, Zap } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { performanceApi, type SystemHealth } from '@/api/performance'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ErrorState from '@/components/common/ErrorState'
import PageHeader from '@/components/common/PageHeader'
import Switch from '@/components/common/Switch'
import { apiErrorMessage, toastApiError } from '@/components/common/apiError'
import { formatNumber } from '@/components/common/dates'
import PlanCard from './PlanCard'
import QueryLogCard from './QueryLogCard'

const REFRESH_MS = 10_000

export default function MonitoringPage() {
  const { t } = useTranslation()
  const [health, setHealth] = useState<SystemHealth | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const loading = useRef(false)

  const load = useCallback(async () => {
    if (loading.current) return
    loading.current = true
    try {
      setHealth(await performanceApi.getSystemHealth())
      setError(null)
    } catch (e) {
      setError(apiErrorMessage(e, t('common.failed_to_load')))
    } finally {
      loading.current = false
    }
  }, [t])

  useEffect(() => {
    void load()
    // A tab in the background does not ask the server
    const timer = setInterval(() => { if (!document.hidden) void load() }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  const run = async (request: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await request()
      toast.success(done)
      await load()
    } catch (e) {
      toastApiError(e, t('common.operation_failed'))
    } finally {
      setBusy(false)
    }
  }

  if (!health) {
    return (
      <div className="max-w-[1200px] mx-auto">
        <PageHeader title={t('monitoring.title')} />
        {error ? <ErrorState message={error} onRetry={() => { void load() }} /> : <LoadingSpinner />}
      </div>
    )
  }

  const { cache, connectionPools } = health
  const heapPercent = Math.round((health.jvmHeapUsedMb / health.jvmHeapMaxMb) * 100)
  const requests = cache.hitCount + cache.missCount
  const [, hours, minutes] = health.uptime.match(/^(\d+)h (\d+)m$/) ?? []
  const uptime = hours === undefined ? health.uptime
    : t(Number(hours) >= 24 ? 'monitoring.uptime_days' : 'monitoring.uptime_hours', { days: Math.floor(Number(hours) / 24), hours: Number(hours) % 24, minutes })
  const size = cache.estimatedSizeBytes >= 1024 * 1024
    ? t('monitoring.mb', { value: formatNumber(cache.estimatedSizeBytes / 1024 / 1024, 1) })
    : t('monitoring.kb', { value: formatNumber(cache.estimatedSizeBytes / 1024, 0) })
  const active = connectionPools.reduce((sum, p) => sum + p.activeConnections, 0)

  return (
    <div className="max-w-[1200px] mx-auto">
      <PageHeader title={t('monitoring.title')} description={t('monitoring.page_desc', { seconds: REFRESH_MS / 1000 })} actions={
        <button type="button" onClick={() => { void load() }} className="btn-secondary"><RefreshCw className="w-4 h-4" /> {t('common.refresh')}</button>
      } />
      {error && <p className="mb-4 text-sm text-red-600 dark:text-red-400">{t('monitoring.not_refreshed', { error })}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard icon={Activity} label={t('monitoring.uptime')} value={uptime} color="text-emerald-600 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-900/30" />
        <StatCard icon={HardDrive} label={t('monitoring.memory')} value={t('monitoring.memory_value', { used: formatNumber(health.jvmHeapUsedMb), max: formatNumber(health.jvmHeapMaxMb) })}
          color={heapPercent > 80 ? 'text-red-600 bg-red-50 dark:text-red-400 dark:bg-red-900/30' : 'text-brand-600 bg-brand-50 dark:text-brand-400 dark:bg-brand-900/30'} />
        <StatCard icon={Zap} label={t('monitoring.query_cache')} value={t(cache.enabled ? 'common.status.enabled' : 'common.status.disabled')}
          color={cache.enabled ? 'text-emerald-600 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-900/30' : 'text-slate-500 bg-surface-100 dark:text-slate-400 dark:bg-dark-surface-100'} />
        <StatCard icon={Database} label={t('monitoring.running_queries')} value={formatNumber(active)} color="text-violet-600 bg-violet-50 dark:text-violet-400 dark:bg-violet-900/30" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6 items-start">
        <section className="card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-800 dark:text-white">{t('monitoring.query_cache')}</h2>
            <Switch checked={cache.enabled} disabled={busy} title={t('monitoring.toggle_cache')}
              onChange={enabled => { void run(() => performanceApi.toggleCache(enabled), t(enabled ? 'monitoring.cache_enabled' : 'monitoring.cache_disabled')) }} />
          </div>
          <p className="mt-1 mb-4 text-sm text-slate-500 dark:text-slate-400">{t('monitoring.cache_desc')}</p>
          <dl className="space-y-2">
            <Metric label={t('monitoring.metric.hit_rate')} value={requests ? t('monitoring.hit_rate_value', { percent: formatNumber(cache.hitRate * 100, 1), hits: formatNumber(cache.hitCount), requests: formatNumber(requests) }) : '-'} />
            <Metric label={t('monitoring.metric.entries')} value={formatNumber(cache.entryCount)} />
            <Metric label={t('monitoring.metric.est_size')} value={size} />
            <Metric label={t('monitoring.metric.evictions')} value={formatNumber(cache.evictionCount)} />
          </dl>
          <button type="button" className="btn-secondary mt-4" disabled={busy || cache.entryCount === 0} onClick={() => { void run(performanceApi.invalidateCache, t('monitoring.cache_cleared')) }}>
            <Trash2 className="w-4 h-4" /> {t('monitoring.clear_cache')}
          </button>
        </section>

        <section className="card p-5">
          <h2 className="font-semibold text-slate-800 dark:text-white">{t('monitoring.connection_pools')}</h2>
          <p className="mt-1 mb-4 text-sm text-slate-500 dark:text-slate-400">{t('monitoring.pools_desc')}</p>
          {connectionPools.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">{t('monitoring.no_pools')}</p> : (
            <div className="space-y-3">
              {connectionPools.map(pool => {
                const usage = pool.maxPoolSize > 0 ? Math.min(100, (pool.activeConnections / pool.maxPoolSize) * 100) : 0
                return (
                  <div key={pool.datasourceId} className="p-3 rounded-lg border border-surface-200 dark:border-dark-surface-100">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="min-w-0 text-sm font-medium break-words text-slate-700 dark:text-slate-200">{pool.datasourceName}</span>
                      {cache.entryCount > 0 && (
                        <button type="button" disabled={busy} className="btn-ghost px-2 py-1 text-xs shrink-0" onClick={() => { void run(() => performanceApi.invalidateDatasourceCache(pool.datasourceId), t('monitoring.cache_cleared')) }}>
                          <Trash2 className="w-3.5 h-3.5" /> {t('monitoring.clear_cache')}
                        </button>
                      )}
                    </div>
                    <div className="h-2 mb-2 rounded-full overflow-hidden bg-surface-100 dark:bg-dark-surface-100">
                      <div className={clsx('h-full rounded-full transition-all', usage > 80 ? 'bg-red-500' : usage > 50 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${usage}%` }} />
                    </div>
                    <div className="flex flex-wrap gap-x-4 text-xs text-slate-500 dark:text-slate-400">
                      <span>{t('monitoring.pool_active', { active: pool.activeConnections, max: pool.maxPoolSize })}</span>
                      <span>{t('monitoring.pool_idle', { count: pool.idleConnections })}</span>
                      {pool.waitingThreads > 0 && <span className="text-red-600 dark:text-red-400">{t('monitoring.pool_waiting', { count: pool.waitingThreads })}</span>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      <QueryLogCard />
      <PlanCard />
    </div>
  )
}

function StatCard({ icon: Icon, label, value, color }: { icon: ElementType; label: string; value: string; color: string }) {
  return (
    <div className="card p-4 flex items-center gap-4">
      <div className={clsx('w-10 h-10 rounded-lg flex items-center justify-center shrink-0', color)}><Icon className="w-5 h-5" /></div>
      <div className="min-w-0">
        <p className="text-lg font-bold text-slate-800 dark:text-white">{value}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      </div>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="font-medium text-right text-slate-700 dark:text-slate-200">{value}</dd>
    </div>
  )
}
