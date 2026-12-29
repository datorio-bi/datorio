import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowLeft, Camera, Clock, Link2, Pencil, RefreshCw } from 'lucide-react'
import clsx from 'clsx'
import { usePermissions } from '@/components/auth/usePermissions'
import { formatRelative } from '@/components/common/dates'
import FavoriteButton from '@/components/workspace/FavoriteButton'
import type { Report } from '@/types'

const INTERVALS_SEC = [10, 30, 60, 300]

interface Props {
  report: Report
  rendering: boolean
  renderedAt: number | null
  autoRefresh: number | null
  onAutoRefresh: (seconds: number | null) => void
  onRefresh: () => void
  onSnapshot: () => void
  snapshotBusy: boolean
  onCopyLink: () => void
  live: ReactNode
  exportMenu: ReactNode
}

const button = 'btn-secondary h-8 px-2.5 text-xs gap-1.5'

export default function ReportToolbar({
  report, rendering, renderedAt, autoRefresh, onAutoRefresh, onRefresh, onSnapshot, snapshotBusy, onCopyLink, live, exportMenu,
}: Props) {
  const { t, i18n } = useTranslation()
  const can = usePermissions()

  const intervals = useMemo(() => INTERVALS_SEC.map(sec => {
    const [value, unit] = sec < 60 ? [sec, 'second'] : [sec / 60, 'minute']
    return { sec, label: new Intl.NumberFormat(i18n.language, { style: 'unit', unit, unitDisplay: 'short' }).format(value as number) }
  }), [i18n.language])

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-3">
      <div className="flex items-center gap-2 min-w-0 max-w-full">
        <Link to="/reports" className="btn-ghost p-2 shrink-0" title={t('common.back')} aria-label={t('common.back')}>
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="min-w-0">
          {/* dir="auto": a name or description in another script keeps its punctuation in place */}
          <h1 dir="auto" className="text-lg font-bold text-slate-800 dark:text-white leading-tight break-words">{report.name}</h1>
          {report.description && (
            <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400 leading-tight line-clamp-2" title={report.description}>{report.description}</p>
          )}
        </div>
        <FavoriteButton objectType="REPORT" objectId={report.id} size={20} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {live}
        <label className="relative flex items-center" title={t('reports.auto_refresh')}>
          <Clock className={clsx('absolute start-2 w-3.5 h-3.5 pointer-events-none', autoRefresh ? 'text-brand-500' : 'text-slate-400')} />
          <select
            value={autoRefresh || ''}
            onChange={e => onAutoRefresh(e.target.value ? Number(e.target.value) : null)}
            aria-label={t('reports.auto_refresh')}
            className="input text-xs h-8 py-0 ps-7 pe-1 w-24"
          >
            <option value="">{t('common.off')}</option>
            {intervals.map(i => <option key={i.sec} value={i.sec}>{i.label}</option>)}
          </select>
        </label>
        <button type="button" onClick={onRefresh} disabled={rendering} className={button}
          title={renderedAt ? t('live.last_update', { time: formatRelative(renderedAt) }) : t('common.refresh')}>
          <RefreshCw className={clsx('w-4 h-4', rendering && 'animate-spin')} />
          <span className="max-sm:sr-only">{t('common.refresh')}</span>
        </button>
        {can('REPORT_EDIT') && (
          <button type="button" onClick={onSnapshot} disabled={snapshotBusy || rendering} className={button} title={t('reports.snapshot')}>
            <Camera className="w-4 h-4" />
            <span className="max-lg:sr-only">{t('reports.snapshot')}</span>
          </button>
        )}
        {exportMenu}
        <button type="button" onClick={onCopyLink} className="btn-ghost h-8 px-2" title={t('common.copy_link')} aria-label={t('common.copy_link')}>
          <Link2 className="w-4 h-4" />
        </button>
        {can('REPORT_EDIT') && (
          <Link to={`/reports/${report.slug}/edit`} className="btn-ghost h-8 px-2" title={t('common.edit')} aria-label={t('common.edit')}>
            <Pencil className="w-4 h-4" />
          </Link>
        )}
      </div>
    </div>
  )
}
