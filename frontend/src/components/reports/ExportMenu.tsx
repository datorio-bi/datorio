import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Download, FileDown, FileSpreadsheet, FileText, Loader2, Mail } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import { exportApi } from '@/api/export'
import { toastApiError } from '@/components/common/apiError'
import Modal from '@/components/common/Modal'
import Popover from './Popover'

interface Props {
  reportId: number
  /** Applied values: the letter carries the same data as the page */
  parameters: Record<string, unknown>
  onExport: (format: string) => Promise<void>
}

const FORMATS: Array<{ format: string; label: string; icon: LucideIcon; color: string }> = [
  { format: 'EXCEL', label: 'export.excel', icon: FileSpreadsheet, color: 'text-green-600' },
  { format: 'CSV', label: 'export.csv', icon: FileText, color: 'text-emerald-500' },
  { format: 'PDF', label: 'export.pdf', icon: FileDown, color: 'text-red-500' },
]

export default function ExportMenu({ reportId, parameters, onExport }: Props) {
  const { t } = useTranslation()
  const anchorRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [showEmail, setShowEmail] = useState(false)

  const run = async (format: string) => {
    setOpen(false)
    setBusy(true)
    try { await onExport(format) } finally { setBusy(false) }
  }

  const item = 'w-full flex items-center gap-3 px-4 py-2.5 text-sm text-start text-slate-700 dark:text-slate-300 hover:bg-surface-50 dark:hover:bg-dark-surface-100'
  return (
    <>
      <button ref={anchorRef} type="button" onClick={() => setOpen(v => !v)} disabled={busy} aria-haspopup="menu" aria-expanded={open}
        title={t('export.title')} className="btn-secondary h-8 px-2.5 text-xs gap-1.5">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
        <span className="max-sm:sr-only">{t('export.title')}</span>
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
      {open && (
        <Popover anchor={anchorRef.current} onClose={() => setOpen(false)} minWidth={230} className="py-1">
          {FORMATS.map(({ format, label, icon: Icon, color }) => (
            <button key={format} type="button" className={item} onClick={() => run(format)}>
              <Icon className={`w-4 h-4 ${color}`} /> {t(label)}
            </button>
          ))}
          <div className="border-t border-surface-200 dark:border-dark-surface-100 my-1" />
          <button type="button" className={item} onClick={() => { setOpen(false); setShowEmail(true) }}>
            <Mail className="w-4 h-4 text-brand-500" /> {t('export.email_report')}
          </button>
        </Popover>
      )}
      {showEmail && <EmailDialog reportId={reportId} parameters={parameters} onClose={() => setShowEmail(false)} />}
    </>
  )
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function EmailDialog({ reportId, parameters, onClose }: { reportId: number; parameters: Record<string, unknown>; onClose: () => void }) {
  const { t } = useTranslation()
  const [recipients, setRecipients] = useState('')
  const [format, setFormat] = useState('EXCEL')
  const [sending, setSending] = useState(false)

  const send = async () => {
    const list = recipients.split(/[,;\s]+/).filter(Boolean)
    if (list.length === 0) { toast.error(t('export.enter_email')); return }
    const wrong = list.filter(r => !EMAIL.test(r))
    if (wrong.length > 0) { toast.error(t('export.wrong_email', { list: wrong.join(', ') })); return }
    setSending(true)
    try {
      const result = await exportApi.emailReport(reportId, { recipients: list, format, parameters })
      if (result.success) {
        toast.success(t('export.email_sent', { list: list.join(', ') }))
        onClose()
      } else {
        toast.error(result.message || t('export.email_failed'), { duration: 6000 })
      }
    } catch (err) {
      toastApiError(err, t('export.email_failed'))
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal title={t('export.email_title')} description={t('export.email_hint')} size="sm" onClose={onClose} onSubmit={send} dirty={recipients.trim() !== ''}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-secondary">{t('common.cancel')}</button>
          <button type="submit" disabled={sending} className="btn-primary">
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
            {sending ? t('export.sending') : t('export.send')}
          </button>
        </>
      }>
      <div className="space-y-3">
        <label className="block">
          <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t('export.recipients')}</span>
          <textarea value={recipients} onChange={e => setRecipients(e.target.value)} placeholder="user@example.com, team@example.com"
            className="input h-20 resize-none" />
        </label>
        <label className="block">
          <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t('export.format')}</span>
          <select value={format} onChange={e => setFormat(e.target.value)} className="input">
            <option value="EXCEL">{t('export.excel')}</option>
            <option value="CSV">{t('export.csv')}</option>
          </select>
        </label>
      </div>
    </Modal>
  )
}
