import { useState } from 'react'
import NumberInput from './NumberInput'

interface Props {
  value: number | undefined
  onChange: (value: number | undefined) => void
  placeholder?: string
  className?: string
  disabled?: boolean
}

const parse = (text: string): number | undefined => {
  const n = parseFloat(text)
  return Number.isFinite(n) ? n : undefined
}

/** A number typed as text, with a comma or a dot. An unfinished "-" or "0." stays as typed. */
export default function NumericInput({ value, onChange, ...rest }: Props) {
  const [text, setText] = useState(value === undefined ? '' : String(value))
  const [seen, setSeen] = useState(value)
  // Only a value set from outside replaces the text
  if (value !== seen) {
    setSeen(value)
    if (parse(text) !== value) setText(value === undefined ? '' : String(value))
  }
  return (
    <NumberInput
      {...rest}
      value={text}
      onChange={next => {
        setText(next)
        const n = parse(next)
        if (n !== value) onChange(n)
      }}
    />
  )
}
