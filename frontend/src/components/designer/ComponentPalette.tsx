import { useTranslation } from 'react-i18next'
import { useDesignerStore } from '@/store/useDesignerStore'
import { DRAG_WIDGET, WIDGET_TYPES } from './widgetTypes'

/** Components of the page: a click adds one under the others, a drag puts it where it is dropped */
export default function ComponentPalette() {
  const { t } = useTranslation()
  const addWidget = useDesignerStore(s => s.addWidget)
  return (
    <div className="p-2">
      <p className="px-2 pt-1 pb-2 text-xs text-slate-500 dark:text-slate-400">{t('designer.palette_hint')}</p>
      {WIDGET_TYPES.map(({ type, icon: Icon }) => (
        <button
          key={type} type="button" draggable
          onDragStart={e => { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData(DRAG_WIDGET, type) }}
          onClick={() => addWidget(type)}
          className="w-full flex items-center gap-3 px-2 py-2 rounded-lg text-left cursor-grab active:cursor-grabbing hover:bg-surface-200/70 dark:hover:bg-dark-surface-100"
        >
          <span className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400">
            <Icon className="w-4 h-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">{t(`widgets.type.${type.toLowerCase()}`)}</span>
            <span className="block text-xs leading-4 text-slate-500 dark:text-slate-400">{t(`widgets.desc.${type.toLowerCase()}`)}</span>
          </span>
        </button>
      ))}
    </div>
  )
}
