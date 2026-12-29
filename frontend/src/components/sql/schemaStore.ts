import { create } from 'zustand'
import { datasourceApi, type SchemaTable } from '@/api/datasources'
import type { DataSource } from '@/types'

export interface SchemaEntry {
  tables: SchemaTable[]
  defaultSchema?: string
  loading: boolean
  error?: string
}

interface SchemaState {
  entries: Record<number, SchemaEntry>
  load: (datasourceId: number, force?: boolean) => Promise<void>
}

interface DatasourceState {
  items: DataSource[]
  loaded: boolean
  load: (force?: boolean) => Promise<void>
}

let pending: Promise<void> | null = null

/** Data sources the user may query. */
export const useDatasourceStore = create<DatasourceState>((set, get) => ({
  items: [],
  loaded: false,
  load: (force = false) => {
    if (get().loaded && !force) return Promise.resolve()
    pending ??= datasourceApi.list()
      .then(items => set({ items: items ?? [], loaded: true }))
      .catch(() => {})
      .finally(() => { pending = null })
    return pending
  },
}))

/** Tables of the data sources, read once per page load; the server keeps its own cache. */
export const useSchemaStore = create<SchemaState>((set, get) => ({
  entries: {},
  load: async (datasourceId, force = false) => {
    const current = get().entries[datasourceId]
    if (current?.loading || (current && !current.error && !force)) return
    const put = (entry: SchemaEntry) => set(s => ({ entries: { ...s.entries, [datasourceId]: entry } }))
    put({ tables: current?.tables ?? [], defaultSchema: current?.defaultSchema, loading: true })
    try {
      const info = await datasourceApi.fullSchema(datasourceId, force)
      put({ tables: info.tables, defaultSchema: info.defaultSchema, loading: false })
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      put({ tables: current?.tables ?? [], defaultSchema: current?.defaultSchema, loading: false, error: message || String((err as Error)?.message ?? err) })
    }
  },
}))
