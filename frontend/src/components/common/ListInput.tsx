import { useState } from 'react'

interface Props {
  value: string[]
  onChange: (value: string[]) => void
  placeholder?: string
  className?: string
  disabled?: boolean
}

const parse = (text: string) => text.split(/[,;\n]/).map(s => s.trim()).filter(Boolean)

/** A list typed as text, items separated by commas. The text stays as typed, so a comma or a space is not lost. */
export default function ListInput({ value, onChange, placeholder, className = 'input', disabled }: Props) {
  const [text, setText] = useState(value.join(', '))
  const [seen, setSeen] = useState(value)
  // A value set from outside replaces the text; the value that came from this text does not
  if (value !== seen) {
    setSeen(value)
    if (parse(text).join('\n') !== value.join('\n')) setText(value.join(', '))
  }
  return (
    <input
      type="text" className={className} placeholder={placeholder} disabled={disabled} value={text}
      onChange={e => {
        const next = parse(e.target.value)
        setText(e.target.value)
        if (next.join('\n') !== value.join('\n')) onChange(next)
      }}
      onBlur={() => setText(value.join(', '))}
    />
  )
}
