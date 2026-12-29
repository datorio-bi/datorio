import { useCallback } from 'react'
import { useAuthStore } from '@/store/authStore'

const NONE: string[] = []

/** can('REPORT_EDIT') or can(['A', 'B']) for any of them */
export function usePermissions() {
  const permissions = useAuthStore(s => s.user?.permissions ?? NONE)
  return useCallback(
    (needed: string | string[]) => (Array.isArray(needed) ? needed : [needed]).some(p => permissions.includes(p)),
    [permissions],
  )
}
