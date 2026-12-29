import { create } from 'zustand'

export interface QueryRun {
  sql: string
  datasourceId: number
  at: number
  rows?: number
  ms?: number
  failed?: boolean
}

const KEPT = 50

/** Queries run since the page was opened, the newest first. Not stored: a query may hold data. */
export const useQueryHistory = create<{ runs: QueryRun[]; add: (run: QueryRun) => void }>(set => ({
  runs: [],
  add: run => set(s => ({
    runs: [run, ...s.runs.filter(r => r.sql !== run.sql || r.datasourceId !== run.datasourceId)].slice(0, KEPT),
  })),
}))
