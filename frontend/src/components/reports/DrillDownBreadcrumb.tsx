import { ChevronRight, Home } from 'lucide-react'

export interface BreadcrumbEntry {
  reportId: number
  reportName: string
  parameters: Record<string, unknown>
  label: string
  /** Where the page was left, px */
  scrollTop?: number
}

interface Props {
  stack: BreadcrumbEntry[]
  onNavigate: (index: number) => void
}

export default function DrillDownBreadcrumb({ stack, onNavigate }: Props) {
  if (stack.length <= 1) return null

  return (
    <nav className="flex flex-wrap items-center gap-1 mb-3 px-1 text-sm">
      {stack.map((entry, idx) => (
        <span key={idx} className="flex items-center gap-1 min-w-0">
          {idx > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" />}
          {idx === stack.length - 1 ? (
            <span aria-current="page" className="font-medium text-slate-800 dark:text-slate-200 break-words">{entry.label}</span>
          ) : (
            <button type="button" onClick={() => onNavigate(idx)}
              className="flex items-center gap-1 min-w-0 text-brand-600 dark:text-brand-400 hover:underline">
              {idx === 0 && <Home className="w-3.5 h-3.5 shrink-0" />}
              <span className="break-words text-start">{entry.label}</span>
            </button>
          )}
        </span>
      ))}
    </nav>
  )
}
