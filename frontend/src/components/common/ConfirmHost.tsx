import { useTranslation } from 'react-i18next'
import Modal from './Modal'
import { useConfirmStore } from './confirmStore'

/** Shows the question of confirmDialog; mounted once in the application */
export default function ConfirmHost() {
  const { t } = useTranslation()
  const request = useConfirmStore(s => s.request)
  if (!request) return null
  return (
    <Modal
      title={request.title}
      size="sm"
      onClose={() => request.resolve(false)}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={() => request.resolve(false)}>{t('common.cancel')}</button>
          <button type="button" data-autofocus className={request.danger ? 'btn-danger' : 'btn-primary'} onClick={() => request.resolve(true)}>
            {request.confirmText ?? t('common.yes')}
          </button>
        </>
      }
    >
      {request.message && <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line break-words">{request.message}</p>}
    </Modal>
  )
}
