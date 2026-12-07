import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { scheduleApi } from '@/api/reports'
import type { Schedule } from '@/types'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import { CalendarClock, Play, ToggleLeft, ToggleRight, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { formatLocale } from '@/utils/formatLocale'

export default function ScheduleListPage() {
  const { t } = useTranslation()
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [loading, setLoading] = useState(true)

  const load = () => {
    setLoading(true)
    scheduleApi.list().then(setSchedules).catch(() => toast.error(t('common.failed_to_load'))).finally(() => setLoading(false))
  }

  useEffect(load, [])

  const handleToggle = async (id: number) => {
    try { await scheduleApi.toggle(id); load() }
    catch { toast.error(t('common.operation_failed')) }
  }

  const handleRunNow = async (id: number) => {
    try {
      const res = await scheduleApi.executeNow(id)
      toast.success(`Executed: ${res.status} (${res.executionMs}ms)`)
      load()
    } catch { toast.error(t('common.operation_failed')) }
  }

  const handleDelete = async (id: number) => {
    if (!confirm(t('schedules.delete_confirm'))) return
    try { await scheduleApi.delete(id); toast.success(t('schedules.deleted')); load() }
    catch { toast.error(t('schedules.failed_delete')) }
  }

  if (loading) return <LoadingSpinner />

  return (
    <div className="max-w-[900px] mx-auto">
      <h1 className="text-2xl font-bold text-slate-800 dark:text-white mb-6">{t('schedules.title')}</h1>

      {schedules.length === 0 ? (
        <EmptyState icon={<CalendarClock className="w-12 h-12" />} title={t('schedules.no_schedules')} description={t('schedules.description')} />
      ) : (
        <div className="space-y-3">
          {schedules.map(s => (
            <div key={s.id} className="card p-4 flex items-center justify-between">
              <div className="min-w-0">
                <p className="font-medium text-slate-800 dark:text-white">{s.reportName || `Report #${s.reportId}`}</p>
                <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 mt-1">
                  <code className="bg-surface-100 dark:bg-dark-surface-100 px-1.5 py-0.5 rounded-sm">{s.cronExpression}</code>
                  <span>{s.outputFormat}</span>
                  {s.lastRunAt && <span>{t('schedules.last_run')} {new Date(s.lastRunAt).toLocaleString(formatLocale)}</span>}
                  {s.lastStatus && (
                    <span className={s.lastStatus === 'SUCCESS' ? 'text-emerald-600' : 'text-red-600'}>{s.lastStatus}</span>
                  )}
                </div>
                {s.lastError && <p className="text-xs text-red-500 mt-1">{s.lastError}</p>}
              </div>
              <div className="flex items-center gap-1">
                <button onClick={() => handleToggle(s.id)} className="btn-ghost p-2">
                  {s.isActive ? <ToggleRight className="w-5 h-5 text-emerald-500" /> : <ToggleLeft className="w-5 h-5 text-slate-400" />}
                </button>
                <button onClick={() => handleRunNow(s.id)} className="btn-ghost p-2"><Play className="w-4 h-4" /></button>
                <button onClick={() => handleDelete(s.id)} className="btn-ghost p-2 text-red-500"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
