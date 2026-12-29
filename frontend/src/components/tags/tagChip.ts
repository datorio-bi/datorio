import type { CSSProperties } from 'react'

export const DEFAULT_TAG_COLOR = '#64748b'

// Any stored colour stays readable in both themes: the text is mixed towards black or white
export const TAG_CHIP = 'rounded-full bg-[color-mix(in_srgb,var(--tag)_15%,transparent)] dark:bg-[color-mix(in_srgb,var(--tag)_25%,transparent)] '
  + 'text-[color-mix(in_srgb,var(--tag)_60%,black)] dark:text-[color-mix(in_srgb,var(--tag)_50%,white)]'

export const tagChipStyle = (color?: string | null) => ({ '--tag': color || DEFAULT_TAG_COLOR }) as CSSProperties
