import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle2, MailCheck, XCircle } from 'lucide-react'
import { alertApi } from '@/api/advanced'
import type { AlertEvent, DataAlert } from '@/types'
import Modal from '@/components/common/Modal'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ErrorState from '@/components/common/ErrorState'
import { apiErrorMessage } from '@/components/common/apiError'
import { formatDateTime, formatNumber } from '@/components/common/dates'

const PAGE = 20
const EVENTS: Record<string, { icon: typeof CheckCircle2; className: string }> = {
  TRIGGERED: { icon: AlertTriangle, className: 'text-red-500' },
  RESOLVED: { icon: CheckCircle2, className: 'text-emerald-500' },
  ERROR: { icon: XCircle, className: 'text-amber-500' },
}

export default function AlertHistoryDialog({ alert, onClose }: { alert: DataAlert; onClose: () => void }) {
  const { t } = useTranslation()
  const [events, setEvents] = useState<AlertEvent[]>([])
  const [state, setState] = useState<{ loading: boolean; error?: string; more: boolean }>({ loading: true, more: false })

  const load = useCallback((page: number) => {
    setState(prev => ({ ...prev, loading: true, error: undefined }))
    alertApi.getEvents(alert.id, page, PAGE)
      .then(next => {
        setEvents(prev => (page === 0 ? next : [...prev, ...next.filter(e => !prev.some(p => p.id === e.id))]))
        setState({ loading: false, more: next.length === PAGE })
      })
      .catch(e => setState({ loading: false, error: apiErrorMessage(e, t('common.failed_to_load')), more: false }))
  }, [alert.id, t])
  useEffect(() => load(0), [load])

  return (
    <Modal title={t('alerts.history_of', { name: alert.name })} size="lg" onClose={onClose}
      footer={<button type="button" className="btn-secondary" onClick={onClose}>{t('common.close')}</button>}>
      {events.length === 0 && !state.loading && !state.error && <p className="py-6 text-sm text-center text-slate-500 dark:text-slate-400">{t('alerts.no_events')}</p>}
      <ul className="divide-y divide-surface-200 dark:divide-dark-surface-100">
        {events.map(e => {
          const { icon: Icon, className } = EVENTS[e.eventType] ?? EVENTS.ERROR
          return (
            <li key={e.id} className="flex items-start gap-3 py-2.5">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${className}`} />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-slate-700 dark:text-slate-200">
                  {t(`alerts.event.${EVENTS[e.eventType] ? e.eventType : 'ERROR'}`)}
                  {e.fieldValue !== null && <span className="text-slate-500 dark:text-slate-400"> ({t('alerts.value', { value: formatNumber(e.fieldValue, 6) })})</span>}
                </p>
                {e.eventType === 'ERROR' && e.message && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 break-words">{e.message.replace(/^Error: /, '')}</p>}
              </div>
              {e.notified && (
                <span className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  <MailCheck className="w-3.5 h-3.5" /> {t('alerts.sent')}
                </span>
              )}
              <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateTime(e.createdAt)}</span>
            </li>
          )
        })}
      </ul>
      {state.error ? <ErrorState message={state.error} onRetry={() => load(0)} />
        : state.loading ? <LoadingSpinner />
          : state.more && (
            <div className="py-2 text-center">
              <button type="button" className="btn-ghost" onClick={() => load(Math.floor(events.length / PAGE))}>{t('common.load_more')}</button>
            </div>
          )}
    </Modal>
  )
}
