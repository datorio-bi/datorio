import { useTranslation } from 'react-i18next'
import type { ImportLog } from '@/api/import'

const STYLES: Record<ImportLog['status'], string> = {
  validating: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300',
  valid: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
  importing: 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300',
  success: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
  error: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
}

export default function ImportStatusBadge({ status }: { status: ImportLog['status'] }) {
  const { t } = useTranslation()
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${STYLES[status]}`}>{t(`import.status.${status}`)}</span>
}
