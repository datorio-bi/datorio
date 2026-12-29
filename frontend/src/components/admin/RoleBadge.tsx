import clsx from 'clsx'

const COLORS: Record<string, string> = {
  ADMIN: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  EDITOR: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
  VIEWER: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
}

export default function RoleBadge({ name }: { name: string }) {
  return <span className={clsx('inline-block px-2 py-0.5 rounded-full text-xs font-medium break-all', COLORS[name] ?? 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300')}>{name}</span>
}
