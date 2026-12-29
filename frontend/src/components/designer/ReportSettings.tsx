import { useTranslation } from 'react-i18next'
import { PanelBottom, PanelLeft, PanelRight, PanelTop } from 'lucide-react'
import { useDesignerStore } from '@/store/useDesignerStore'
import { Row, Segmented, Toggle } from './ui'

/** Settings of the report itself */
export default function ReportSettings() {
  const { t } = useTranslation()
  const description = useDesignerStore(s => s.reportDescription)
  const status = useDesignerStore(s => s.reportStatus)
  const filterPanel = useDesignerStore(s => s.filterPanel)
  const { setReportMeta, setFilterPanel } = useDesignerStore.getState()
  return (
    <div className="p-3 space-y-4">
      <Row label={t('designer.description_label')} stacked>
        <textarea
          value={description} onChange={e => setReportMeta({ reportDescription: e.target.value })} rows={4}
          placeholder={t('designer.report_desc_placeholder')} aria-label={t('designer.description_label')} className="input text-[13px] resize-y"
        />
      </Row>
      <Row label={t('designer.status_label')}>
        <span className="text-[13px] text-slate-700 dark:text-slate-200">{t(`common.status.${status.toLowerCase()}`)}</span>
      </Row>
      <Row label={t('designer.filter_panel_position')} stacked>
        <Segmented
          label={t('designer.filter_panel_position')} value={filterPanel.position} onChange={position => setFilterPanel({ position })}
          choices={[
            { value: 'top', label: t('designer.filter_panel_position.top'), icon: PanelTop },
            { value: 'left', label: t('designer.filter_panel_position.left'), icon: PanelLeft },
            { value: 'right', label: t('designer.filter_panel_position.right'), icon: PanelRight },
            { value: 'bottom', label: t('designer.filter_panel_position.bottom'), icon: PanelBottom },
          ]}
        />
      </Row>
      <Toggle label={t('designer.filter_panel_collapsed_default')} checked={filterPanel.collapsed} onChange={collapsed => setFilterPanel({ collapsed })} />
    </div>
  )
}
