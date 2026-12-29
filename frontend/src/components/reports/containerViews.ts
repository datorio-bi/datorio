import type { TFunction } from 'i18next'
import type { ContainerItem } from '@/api/visualization'
import type { RenderedWidget } from '@/types'

/** A container with the widgets it shows now */
export interface ContainerView {
  container: ContainerItem
  /** Tabs that have something to show; the index is the one of the stored group, also when a group before it is hidden */
  groups: Array<{ index: number; label: string; widgets: RenderedWidget[] }>
  active: number
}

export function containerViews(
  containers: ContainerItem[], widgets: RenderedWidget[], isHidden: (id: number) => boolean, activeTabs: Record<number, number>, t: TFunction,
): ContainerView[] {
  const byId = new Map(widgets.map(w => [w.widgetId, w]))
  return containers.map(container => {
    const groups = container.childWidgetIds
      .map((ids, index) => ({
        index,
        label: container.tabNames[index] || t('interactive.tab_default', { number: index + 1 }),
        widgets: ids.flatMap(id => byId.get(id) ?? []).filter(w => !isHidden(w.widgetId)),
      }))
      .filter(g => g.widgets.length > 0)
    const wanted = activeTabs[container.id] ?? 0
    return { container, groups, active: groups.some(g => g.index === wanted) ? wanted : groups[0]?.index ?? 0 }
  }).filter(c => c.groups.length > 0)
}

/** Widgets of the containers that are on the screen now: the hidden tabs are left out */
export const shownInContainers = (views: ContainerView[]): RenderedWidget[] =>
  views.flatMap(({ container, groups, active }) =>
    groups.filter(g => container.containerType !== 'TABS' || g.index === active).flatMap(g => g.widgets))

export const initialTabs = (containers: ContainerItem[]): Record<number, number> =>
  Object.fromEntries(containers.map(c => [c.id, c.activeTab || 0]))
