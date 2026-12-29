import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link2, Users } from 'lucide-react'
import Modal from '@/components/common/Modal'
import Tabs from '@/components/common/Tabs'
import { usePermissions } from '@/components/auth/usePermissions'
import AccessTab from './AccessTab'
import EmbedTab from './EmbedTab'

interface ShareDialogProps {
  objectType: string;
  objectId: number;
  objectName: string;
  onClose: () => void;
}

export default function ShareDialog({ objectType, objectId, objectName, onClose }: ShareDialogProps) {
  const { t } = useTranslation()
  const can = usePermissions()
  const tabs = [
    ...(can('REPORT_SHARE') ? [{ id: 'access' as const, label: t('sharing.tab_access'), icon: Users }] : []),
    ...(objectType === 'REPORT' && can('REPORT_EDIT') ? [{ id: 'embed' as const, label: t('sharing.tab_embed'), icon: Link2 }] : []),
  ]
  const [tab, setTab] = useState(tabs[0]?.id)
  const [dirty, setDirty] = useState(false)

  return (
    <Modal
      title={t('sharing.share_title', { name: objectName })}
      size="lg"
      dirty={dirty}
      onClose={onClose}
      footer={<button type="button" onClick={onClose} className="btn-secondary">{t('common.close')}</button>}
    >
      {tabs.length > 1 && <Tabs className="mb-4" tabs={tabs} value={tab} onChange={id => { setTab(id); setDirty(false) }} />}
      {tab === 'access' && <AccessTab objectType={objectType} objectId={objectId} />}
      {tab === 'embed' && <EmbedTab reportId={objectId} onDirtyChange={setDirty} />}
    </Modal>
  )
}
