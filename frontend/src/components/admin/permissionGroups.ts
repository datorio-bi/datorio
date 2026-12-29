import type { PermissionItem } from '@/api/admin'

const ORDER = ['REPORT', 'DASHBOARD', 'QUERY', 'DATASOURCE', 'IMPORT', 'SCHEDULE', 'SCRIPT', 'ADMIN']
const ADMIN = ['SYSTEM_ADMIN', 'USER_MANAGE']

/** Permissions by what they are for; an unknown one makes a group of its prefix */
export function groupPermissions(permissions: PermissionItem[]): Array<[group: string, items: PermissionItem[]]> {
  const groups = new Map<string, PermissionItem[]>()
  for (const p of permissions) {
    const group = ADMIN.includes(p.code) ? 'ADMIN' : p.code.split('_')[0]
    groups.set(group, [...(groups.get(group) ?? []), p])
  }
  const place = (group: string) => (ORDER.includes(group) ? ORDER.indexOf(group) : ORDER.length)
  return [...groups].sort(([a], [b]) => place(a) - place(b))
}
