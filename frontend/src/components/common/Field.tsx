import type { ReactNode } from 'react'

interface Props {
  label: ReactNode
  hint?: ReactNode
  error?: string
  required?: boolean
  className?: string
  children: ReactNode
}

/** A field of a form: label, control, then the error or the hint */
export default function Field({ label, hint, error, required, className = '', children }: Props) {
  return (
    <label className={`block ${className}`}>
      <span className="block mb-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
        {label}{required && <span className="text-red-500"> *</span>}
      </span>
      {children}
      {error
        ? <span data-field-error className="block mt-1 text-xs text-red-600 dark:text-red-400">{error}</span>
        : hint && <span className="block mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
    </label>
  )
}
