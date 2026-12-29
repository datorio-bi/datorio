import { useState, type InputHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff } from 'lucide-react'

export default function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'>) {
  const { t } = useTranslation()
  const [shown, setShown] = useState(false)
  const title = t(shown ? 'common.hide_password' : 'common.show_password')
  const Icon = shown ? EyeOff : Eye
  return (
    <span className="relative block">
      <input {...props} type={shown ? 'text' : 'password'} className="input pr-10" />
      <button type="button" onClick={() => setShown(s => !s)} title={title} aria-label={title} className="absolute right-1 top-1/2 -translate-y-1/2 btn-ghost p-1.5">
        <Icon className="w-4 h-4" />
      </button>
    </span>
  )
}
