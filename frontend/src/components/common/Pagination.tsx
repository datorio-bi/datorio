import { useTranslation } from 'react-i18next'

interface Props {
  /** From zero */
  page: number
  pages: number
  disabled?: boolean
  onChange: (page: number) => void
}

export default function Pagination({ page, pages, disabled, onChange }: Props) {
  const { t } = useTranslation()
  if (pages <= 1) return null
  return (
    <nav className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
      <button type="button" className="btn-secondary text-xs!" disabled={disabled || page === 0} onClick={() => onChange(page - 1)}>{t('common.pagination.prev')}</button>
      <span>{t('common.pagination.page_of', { current: page + 1, total: pages })}</span>
      <button type="button" className="btn-secondary text-xs!" disabled={disabled || page >= pages - 1} onClick={() => onChange(page + 1)}>{t('common.pagination.next')}</button>
    </nav>
  )
}
