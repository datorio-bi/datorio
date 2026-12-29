import { useDatasourceStore } from '@/components/sql/schemaStore'
import { useDesignerStore } from '@/store/useDesignerStore'

/** Data source for a new query: the one that the report uses most, or the only one there is */
export function useSuggestedDatasource(): number | null {
  const datasources = useDatasourceStore(s => s.items)
  const widgets = useDesignerStore(s => s.widgets)
  const counts = new Map<number, number>()
  for (const { datasourceId } of widgets) if (datasourceId) counts.set(datasourceId, (counts.get(datasourceId) ?? 0) + 1)
  const [most] = [...counts].sort((a, b) => b[1] - a[1])
  return most?.[0] ?? (datasources.length === 1 ? datasources[0].id : null)
}
