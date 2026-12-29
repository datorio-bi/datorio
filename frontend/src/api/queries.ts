import api from './client'
import type { SavedQuery, SavedQueryListItem, QueryResult, QueryVersion, PageResponse } from '@/types'

const PAGE = 200

export const queryApi = {
  list: (params?: { datasourceId?: number; page?: number; size?: number }) =>
    api.get<PageResponse<SavedQueryListItem>>('/queries', { params }).then(r => r.data),

  // Every saved query, page by page
  listAll: async (): Promise<SavedQueryListItem[]> => {
    const items: SavedQueryListItem[] = []
    for (let page = 0; ; page++) {
      const next = await queryApi.list({ page, size: PAGE })
      items.push(...next.content)
      if (page + 1 >= next.totalPages) return items
    }
  },

  get: (id: number) =>
    api.get<SavedQuery>(`/queries/${id}`).then(r => r.data),

  create: (data: { name: string; datasourceId: number; sqlText: string; description?: string }) =>
    api.post<SavedQuery>('/queries', { ...data, queryMode: 'RAW' }).then(r => r.data),

  // An empty description clears it; a changed SQL text makes a new version
  update: (id: number, data: { name?: string; sqlText?: string; description?: string; queryMode?: 'RAW' }) =>
    api.put<SavedQuery>(`/queries/${id}`, data).then(r => r.data),

  delete: (id: number) =>
    api.delete(`/queries/${id}`).then(r => r.data),

  toggleFavorite: (id: number) =>
    api.post<{ isFavorite: boolean }>(`/queries/${id}/favorite`).then(r => r.data),

  versions: (id: number) =>
    api.get<QueryVersion[]>(`/queries/${id}/versions`).then(r => r.data),

  restoreVersion: (id: number, versionId: number) =>
    api.post<SavedQuery>(`/queries/${id}/versions/${versionId}/restore`).then(r => r.data),

  execute: (id: number, parameters?: Record<string, unknown>, limit?: number, signal?: AbortSignal) =>
    api.post<QueryResult>(`/queries/${id}/execute`, parameters ?? {}, { params: limit ? { limit } : undefined, signal }).then(r => r.data),

  executeAdHoc: (data: { datasourceId: number; sql: string; parameters?: Record<string, unknown>; limit?: number }, signal?: AbortSignal) =>
    api.post<QueryResult>('/query/execute', data, { signal }).then(r => r.data),
}
