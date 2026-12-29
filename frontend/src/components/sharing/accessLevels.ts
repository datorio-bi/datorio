export const ACCESS_LEVELS = ['VIEW', 'EDIT', 'ADMIN']

export const ACCESS_LABELS: Record<string, string> = {
  VIEW: 'sharing.level.viewer',
  EDIT: 'sharing.level.editor',
  ADMIN: 'sharing.level.admin',
}

export const ACCESS_HINTS: Record<string, string> = {
  VIEW: 'sharing.level.viewer_desc',
  EDIT: 'sharing.level.editor_desc',
  ADMIN: 'sharing.level.admin_desc',
}

export const ACCESS_COLORS: Record<string, string> = {
  VIEW: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  EDIT: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  ADMIN: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
}
