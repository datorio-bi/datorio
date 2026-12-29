import { useTranslation } from 'react-i18next'
import { Layers, ListCollapse, PanelsTopLeft, Trash2, X } from 'lucide-react'
import { useDesignerStore } from '@/store/useDesignerStore'
import { confirmDialog } from '@/components/common/confirmStore'
import SearchSelect from '@/components/common/SearchSelect'
import { newId, placeOf, type DesignerContainer } from './model'
import { AddButton, Segmented, SortableList, control, iconButton } from './ui'
import { widgetIcon, widgetName } from './widgetTypes'

/** Groups of tabs and accordions of the report */
export default function ContainerDesigner() {
  const { t } = useTranslation()
  const widgets = useDesignerStore(s => s.widgets)
  const containers = useDesignerStore(s => s.containers)
  const activeTabs = useDesignerStore(s => s.activeTabs)
  const { setContainers, placeWidget, selectWidget, showTab } = useDesignerStore.getState()

  const update = (clientId: string, patch: Partial<DesignerContainer>, step?: string) =>
    setContainers(containers.map(c => c.clientId === clientId ? { ...c, ...patch } : c), step && `container:${clientId}:${step}`)

  const add = (containerType: string) => {
    const clientId = newId('c')
    setContainers([...containers, {
      clientId, containerType, name: t('designer.tabs.group_name_default'),
      tabNames: [1, 2].map(n => t('designer.tabs.tab_name_default', { n })), tabGroups: [[], []],
      activeTab: 0, autoDistribute: false, config: {},
    }])
  }

  const remove = async (c: DesignerContainer) => {
    if (c.tabGroups.flat().length > 0 && !await confirmDialog({
      title: t('designer.tabs.remove_group_title', { name: c.name }), message: t('designer.tabs.remove_message'), confirmText: t('common.delete'), danger: true,
    })) return
    setContainers(useDesignerStore.getState().containers.filter(x => x.clientId !== c.clientId))
  }

  /** Tabs are kept in several lists by index: they change together */
  const setTabs = (c: DesignerContainer, order: number[]) => {
    const shown = order.indexOf(activeTabs[c.clientId] ?? c.activeTab)
    update(c.clientId, {
      tabNames: order.map(i => c.tabNames[i]), tabGroups: order.map(i => c.tabGroups[i] ?? []),
      activeTab: Math.max(0, order.indexOf(c.activeTab)),
    })
    showTab(c.clientId, Math.max(0, shown))
  }

  const removeTab = async (c: DesignerContainer, tab: number) => {
    if ((c.tabGroups[tab] ?? []).length > 0 && !await confirmDialog({
      title: t('designer.tabs.remove_tab_title', { name: c.tabNames[tab] }), message: t('designer.tabs.remove_message'), confirmText: t('common.delete'), danger: true,
    })) return
    setTabs(c, c.tabNames.map((_, i) => i).filter(i => i !== tab))
  }

  return (
    <div className="p-3 space-y-3">
      {containers.length === 0 && (
        <div className="py-4 text-center">
          <Layers className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('designer.tabs.empty_hint')}</p>
        </div>
      )}
      {containers.map(c => (
        <div key={c.clientId} className="rounded-lg border border-surface-200 dark:border-dark-surface-100 bg-white dark:bg-dark-surface-50">
          <div className="p-2 space-y-2 border-b border-surface-200 dark:border-dark-surface-100">
            <div className="flex items-center gap-1">
              <input
                value={c.name} onChange={e => update(c.clientId, { name: e.target.value }, 'name')}
                placeholder={t('designer.tabs.group_name_default')} aria-label={t('common.name')} className={`${control} font-semibold`}
              />
              <button type="button" onClick={() => void remove(c)} title={t('common.delete')} aria-label={t('common.delete')} className={iconButton}><Trash2 className="w-4 h-4" /></button>
            </div>
            {(c.containerType === 'TABS' || c.containerType === 'ACCORDION') && (
              <Segmented
                label={t('designer.tabs.container_type')} value={c.containerType} onChange={containerType => update(c.clientId, { containerType })}
                choices={[{ value: 'TABS', label: t('designer.tabs.type.tabs') }, { value: 'ACCORDION', label: t('designer.tabs.type.accordion') }]}
              />
            )}
          </div>
          <SortableList items={c.tabNames.map((_, i) => i)} keyOf={String} onReorder={order => setTabs(c, order)}>
            {(tab, handle) => {
              const ids = c.tabGroups[tab] ?? []
              const others = widgets.filter(w => !ids.includes(w.id))
              return (
                <div className="p-2 border-b border-surface-100 dark:border-dark-surface-100">
                  <div className="flex items-center gap-1">
                    {handle}
                    <input
                      value={c.tabNames[tab]} onFocus={() => showTab(c.clientId, tab)}
                      onChange={e => update(c.clientId, { tabNames: c.tabNames.map((n, i) => i === tab ? e.target.value : n) }, `tab${tab}`)}
                      placeholder={t('designer.tabs.tab_name_default', { n: tab + 1 })} aria-label={t('designer.tabs.tab_name_placeholder')} className={control}
                    />
                    <button type="button" onClick={() => void removeTab(c, tab)} disabled={c.tabNames.length < 2} title={t('common.delete')} aria-label={t('common.delete')} className={iconButton}><X className="w-4 h-4" /></button>
                  </div>
                  <div className="pl-6 pt-1">
                    {widgets.filter(w => ids.includes(w.id)).map(w => {
                      const Icon = widgetIcon(w)
                      return (
                        <div key={w.id} className="group flex items-center">
                          <button type="button" onClick={() => selectWidget(w.id)} className="flex-1 min-w-0 flex items-center gap-1.5 py-1 text-left text-xs text-slate-600 dark:text-slate-300 hover:text-brand-600 dark:hover:text-brand-400">
                            <Icon className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{widgetName(w, t)}</span>
                          </button>
                          <button
                            type="button" onClick={() => placeWidget(w.id, null)} title={t('designer.tabs.move_to_page')} aria-label={t('designer.tabs.move_to_page')}
                            className={`${iconButton} w-6 h-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )
                    })}
                    {others.length > 0 && (
                      <SearchSelect
                        value={null} className="h-7 px-2 py-0 mt-1 text-xs" placeholder={t('designer.tabs.move_here')} onChange={id => placeWidget(id, { clientId: c.clientId, tab })}
                        options={others.map(w => {
                          const place = placeOf(containers, w.id)
                          return { value: w.id, label: widgetName(w, t), hint: place ? place.container.tabNames[place.tab] : t('designer.page') }
                        })}
                      />
                    )}
                  </div>
                </div>
              )
            }}
          </SortableList>
          <div className="px-3 py-2">
            <AddButton
              label={t('designer.tabs.new_tab')}
              onClick={() => update(c.clientId, { tabNames: [...c.tabNames, t('designer.tabs.tab_name_default', { n: c.tabNames.length + 1 })], tabGroups: [...c.tabNames.map((_, i) => c.tabGroups[i] ?? []), []] })}
            />
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => add('TABS')} className="btn-secondary flex-1 text-xs"><PanelsTopLeft className="w-4 h-4" /> {t('designer.tabs.add_group')}</button>
        <button type="button" onClick={() => add('ACCORDION')} className="btn-secondary flex-1 text-xs"><ListCollapse className="w-4 h-4" /> {t('designer.tabs.add_accordion')}</button>
      </div>
    </div>
  )
}
