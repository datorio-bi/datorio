import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Code, Copy, FileSpreadsheet, FileText, MoreVertical, Table } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import type { WidgetData } from '@/types'
import { usePermissions } from '@/components/auth/usePermissions'
import Modal from '@/components/common/Modal'
import { formatNumber } from '@/components/common/dates'
import SqlWorkbenchDialog from '@/components/sql/SqlWorkbenchDialog'
import ResultGrid from '@/components/sql/ResultGrid'
import { copyRows, downloadCsv, downloadXlsx } from '@/utils/exportRows'

interface Props {
  rawSql?: string
  datasourceId?: number
  data?: WidgetData
  title?: string
  parameters?: Record<string, unknown>
}

const MENU_WIDTH = 224

export default function WidgetContextMenu({ rawSql, datasourceId, data, title, parameters }: Props) {
  const { t } = useTranslation()
  const can = usePermissions()
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null)
  const [dialog, setDialog] = useState<'query' | 'table' | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!place) return
    menu.current?.querySelector('button')?.focus()
    const close = () => setPlace(null)
    const onDown = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close(); button.current?.focus() }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const items = [...(menu.current?.querySelectorAll('button') ?? [])]
      const index = items.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1)
      items[(index + items.length) % items.length]?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [place])

  // The values of the filters go to the server as they are, so the query runs by the same rules as in the report
  const values = useMemo(() => Object.entries(parameters ?? {}).map(([name, value]) => ({
    name, value: value === null || value === undefined ? '' : Array.isArray(value) ? value.join(',') : String(value),
  })), [parameters])

  const hasQuery = !!rawSql && !!datasourceId && can('QUERY_EXECUTE')
  const hasData = !!data && data.columns.length > 0
  if (!hasQuery && !hasData) return null

  const toggle = () => {
    if (place) { setPlace(null); return }
    const rect = button.current!.getBoundingClientRect()
    setPlace({ top: Math.min(rect.bottom + 4, window.innerHeight - 220), left: Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8)) })
  }
  const copy = async () => {
    if (data && await copyRows(data)) toast.success(t('common.copied'), { id: 'copied' })
    else toast.error(t('common.operation_failed'))
  }
  const item = (Icon: LucideIcon, color: string, label: string, action: () => void) => (
    <button
      type="button" role="menuitem" onClick={() => { setPlace(null); action() }}
      className="w-full flex items-center gap-3 px-4 py-2 text-sm text-left text-slate-700 dark:text-slate-300 hover:bg-surface-100 dark:hover:bg-dark-surface-100 focus:bg-surface-100 dark:focus:bg-dark-surface-100 outline-hidden"
    >
      <Icon className={`w-4 h-4 ${color}`} /> {label}
    </button>
  )

  return (
    <>
      <button
        ref={button} type="button" onClick={toggle} aria-haspopup="menu" aria-expanded={!!place} title={t('widget_menu.title')} aria-label={t('widget_menu.title')}
        className="p-1 rounded-sm hover:bg-surface-100 dark:hover:bg-dark-surface-100 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
      >
        <MoreVertical className="w-4 h-4" />
      </button>

      {/* Outside the card, which cuts what does not fit into it */}
      {place && createPortal(
        <div ref={menu} role="menu" style={{ position: 'fixed', ...place, width: MENU_WIDTH }}
          className="z-50 py-1 rounded-xl shadow-xl border border-surface-200 dark:border-dark-surface-100 bg-white dark:bg-dark-surface-50">
          {hasQuery && item(Code, 'text-blue-500', t('widget_menu.view_query'), () => setDialog('query'))}
          {hasData && (
            <>
              {item(Table, 'text-emerald-500', t('widget_menu.view_as_table'), () => setDialog('table'))}
              {item(Copy, 'text-slate-400', t('sql.copy_rows'), () => void copy())}
              {item(FileText, 'text-slate-400', t('common.export_csv'), () => downloadCsv(data, title))}
              {item(FileSpreadsheet, 'text-slate-400', t('common.export_excel'), () => downloadXlsx([{ ...data, title }], title))}
            </>
          )}
        </div>,
        document.body,
      )}

      {dialog === 'query' && hasQuery && (
        <SqlWorkbenchDialog title={title || t('widget_menu.view_query')} sql={rawSql} datasourceId={datasourceId} parameters={values} onClose={() => setDialog(null)} />
      )}
      {dialog === 'table' && hasData && createPortal(
        <Modal
          title={title || t('widget_menu.view_as_table')} size="xl" onClose={() => setDialog(null)}
          footer={
            <>
              <span className="me-auto text-xs text-slate-400">{t('sql.rows_ms', { count: data.rows.length, rows: formatNumber(data.rows.length, 0), ms: formatNumber(data.executionMs, 0) })}</span>
              <button type="button" onClick={() => void copy()} className="btn-secondary"><Copy className="w-4 h-4" /> {t('sql.copy_rows')}</button>
              <button type="button" onClick={() => downloadCsv(data, title)} className="btn-secondary"><FileText className="w-4 h-4" /> CSV</button>
              <button type="button" onClick={() => downloadXlsx([{ ...data, title }], title)} className="btn-secondary"><FileSpreadsheet className="w-4 h-4" /> Excel</button>
            </>
          }
        >
          <div className="h-[62vh] rounded-lg border border-surface-200 dark:border-dark-surface-100 overflow-hidden">
            <ResultGrid columns={data.columns.map(name => ({ name, type: '', nullable: true }))} rows={data.rows} />
          </div>
        </Modal>,
        document.body,
      )}
    </>
  )
}
