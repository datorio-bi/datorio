import type { AdminUser } from '@/api/admin'

export const MIN_PASSWORD = 6
export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+$/.test(value.trim())

/** The server refuses to block or delete the first administrator; its name can be changed there, then its message is shown */
const SYSTEM_ADMIN = 'admin'

/** Key of the reason why the account cannot be blocked or deleted */
export function protectedReason(user: AdminUser, ownName: string | undefined): string | undefined {
  if (user.username === ownName) return 'admin.own_account'
  return user.username === SYSTEM_ADMIN ? 'admin.system_account' : undefined
}
