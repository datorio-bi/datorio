import api from './client'
import type { PageResponse } from '@/types'

export interface CacheStats {
  hitCount: number
  missCount: number
  hitRate: number
  evictionCount: number
  entryCount: number
  estimatedSizeBytes: number
  enabled: boolean
}

export interface PoolStats {
  datasourceId: number
  datasourceName: string
  activeConnections: number
  idleConnections: number
  totalConnections: number
  maxPoolSize: number
  waitingThreads: number
}

export interface SystemHealth {
  cache: CacheStats
  connectionPools: PoolStats[]
  jvmHeapUsedMb: number
  jvmHeapMaxMb: number
  uptime: string
}

export interface ExplainResult {
  plan: string[]
  estimatedCost: number | null
  estimatedRows: number | null
  warnings: string[]
  suggestions: string[]
}

export type ExecutionStatus = 'SUCCESS' | 'ERROR' | 'TIMEOUT' | 'CANCELLED'

export interface QueryExecution {
  id: number
  username?: string | null
  datasourceName?: string | null
  savedQueryName?: string | null
  /** The beginning of the text */
  sqlSnippet: string
  status: ExecutionStatus
  rowCount?: number | null
  executionMs?: number | null
  errorMessage?: string | null
  createdAt: string
}

export interface QueryLogFilter {
  datasourceId?: number
  status?: ExecutionStatus
  /** ISO time */
  from?: string
  minMs?: number
  slowestFirst?: boolean
  page?: number
  size?: number
}

export const performanceApi = {
  queryLog: (params: QueryLogFilter, signal?: AbortSignal) =>
    api.get<PageResponse<QueryExecution>>('/audit/queries', { params, signal }).then(r => r.data),

  executedSql: (id: number) =>
    api.get<{ sql: string }>(`/audit/queries/${id}/sql`).then(r => r.data.sql),

  invalidateCache: () =>
    api.post('/performance/cache/invalidate').then(r => r.data),

  invalidateDatasourceCache: (id: number) =>
    api.post(`/performance/cache/invalidate/datasource/${id}`).then(r => r.data),

  toggleCache: (enabled: boolean) =>
    api.post('/performance/cache/toggle', null, { params: { enabled } }).then(r => r.data),

  getSystemHealth: () =>
    api.get<SystemHealth>('/performance/health').then(r => r.data),

  explain: (datasourceId: number, sql: string) =>
    api.post<ExplainResult>('/performance/explain', { datasourceId, sql }).then(r => r.data),
}
