import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, Radio, RotateCw, WifiOff } from 'lucide-react'
import clsx from 'clsx'
import { formatRelative } from '@/components/common/dates'
import type { LiveStatus } from '@/hooks/useLiveData'

interface LiveIndicatorProps {
  status: LiveStatus
  lastUpdate: number | null
  enabled: boolean
  onToggle: (enabled: boolean) => void
  onReconnect: () => void
}

const STATUS: Record<LiveStatus, { labelKey: string; icon: typeof Radio; tone: string }> = {
  connected:    { labelKey: 'live.connected',    icon: Radio,   tone: 'bg-emerald-50 dark:bg-emerald-900 text-emerald-700 dark:text-emerald-200 ring-1 ring-emerald-200 dark:ring-emerald-700' },
  connecting:   { labelKey: 'live.connecting',   icon: Loader2, tone: 'bg-amber-50 dark:bg-amber-900 text-amber-700 dark:text-amber-200 ring-1 ring-amber-200 dark:ring-amber-700' },
  disconnected: { labelKey: 'live.disconnected', icon: WifiOff, tone: 'bg-surface-200 dark:bg-dark-surface-100 text-slate-600 dark:text-slate-300' },
  error:        { labelKey: 'live.error',        icon: WifiOff, tone: 'bg-red-50 dark:bg-red-900 text-red-700 dark:text-red-200 ring-1 ring-red-200 dark:ring-red-700' },
}

export default function LiveIndicator({ status, lastUpdate, enabled, onToggle, onReconnect }: LiveIndicatorProps) {
  const { t } = useTranslation()
  const { labelKey, icon, tone } = STATUS[status]
  const Icon = enabled ? icon : Radio

  // "5 minutes ago" grows old on the screen
  const [, tick] = useState(0)
  useEffect(() => {
    if (!enabled || !lastUpdate) return
    const id = setInterval(() => tick(n => n + 1), 30_000)
    return () => clearInterval(id)
  }, [enabled, lastUpdate])

  const updated = enabled && lastUpdate ? t('live.last_update', { time: formatRelative(lastUpdate) }) : undefined
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => onToggle(!enabled)}
        aria-pressed={enabled}
        className={clsx('h-8 flex items-center gap-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors',
          enabled ? tone : 'bg-surface-200 dark:bg-dark-surface-100 text-slate-700 dark:text-slate-200 hover:bg-surface-300 dark:hover:bg-dark-surface-200')}
        title={[t(enabled ? 'live.disable' : 'live.enable'), updated].filter(Boolean).join('. ')}
      >
        <Icon className={clsx('w-3.5 h-3.5', enabled && status === 'connecting' && 'animate-spin', enabled && status === 'connected' && 'animate-pulse')} />
        <span className={clsx(!enabled && 'max-lg:sr-only')}>{enabled ? t(labelKey) : t('live.mode')}</span>
      </button>
      {enabled && status === 'error' && (
        <button type="button" onClick={onReconnect} className="btn-ghost h-8 px-2" title={t('live.reconnect')} aria-label={t('live.reconnect')}>
          <RotateCw className="w-3.5 h-3.5" />
        </button>
      )}
      {updated && <span className="text-xs text-slate-500 dark:text-slate-400 max-lg:hidden">{updated}</span>}
    </div>
  )
}
