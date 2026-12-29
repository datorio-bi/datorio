import { AlertTriangle, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

interface Props {
  message?: string
  onRetry?: () => void
}

/** A page or a block that failed to load, with a way to try again */
export default function ErrorState({ message, onRetry }: Props) {
  const { t } = useTranslation()
  return (
    <div role="alert" className="flex flex-col items-center justify-center py-12 px-4 text-center">
      <AlertTriangle className="w-10 h-10 mb-3 text-amber-500" />
      <p className="text-sm font-medium text-slate-700 dark:text-slate-300 max-w-lg break-words">{message || t('common.failed_to_load')}</p>
      {onRetry && (
        <button type="button" className="btn-secondary mt-4" onClick={onRetry}>
          <RefreshCw className="w-4 h-4" /> {t('common.retry')}
        </button>
      )}
    </div>
  )
}
