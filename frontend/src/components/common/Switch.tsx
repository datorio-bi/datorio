import clsx from 'clsx'

interface Props {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  /** For a switch without a visible label */
  title?: string
  disabled?: boolean
}

export default function Switch({ checked, onChange, label, title, disabled }: Props) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label ?? title} title={title} disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <span className={clsx('relative w-9 h-5 rounded-full transition-colors shrink-0', checked ? 'bg-brand-600' : 'bg-surface-300 dark:bg-dark-surface-200')}>
        <span className={clsx('absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-xs transition-transform', checked && 'translate-x-4')} />
      </span>
      {label}
    </button>
  )
}
