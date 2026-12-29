/** A picture of the report on A4 pages. The libraries are loaded on the first use. */

// Colours that html2canvas cannot read; browsers report them for opacity modifiers and themes
const MODERN_COLOR = /\b(?:color-mix|color|oklch|oklab|lab|lch)\(/i
const COLOR_PROPERTIES = [
  'color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'outline-color', 'text-decoration-color', 'fill', 'stroke', 'box-shadow', 'background-image', 'caret-color', 'column-rule-color',
]

let probe: CanvasRenderingContext2D | null = null

/** The colour as rgba(): a canvas draws any colour the browser knows */
function toRgba(color: string): string {
  probe ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  if (!probe) return 'transparent'
  probe.clearRect(0, 0, 1, 1)
  probe.fillStyle = 'transparent'
  probe.fillStyle = color
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
  return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`
}

/** Replaces every modern colour function inside a value, a shadow or a gradient included */
function withPlainColors(value: string): string {
  let result = value
  for (let match = MODERN_COLOR.exec(result); match; match = MODERN_COLOR.exec(result)) {
    let end = match.index
    for (let depth = 0; end < result.length; end++) {
      if (result[end] === '(') depth++
      if (result[end] === ')' && --depth === 0) { end++; break }
    }
    result = result.slice(0, match.index) + toRgba(result.slice(match.index, end)) + result.slice(end)
  }
  return result
}

function plainColors(root: Element, view: Window) {
  for (const el of [root, ...root.querySelectorAll('*')]) {
    const computed = view.getComputedStyle(el)
    for (const property of COLOR_PROPERTIES) {
      const value = computed.getPropertyValue(property)
      if (MODERN_COLOR.test(value)) (el as HTMLElement).style.setProperty(property, withPlainColors(value), 'important')
    }
  }
}

/** Where the pages end, px: between two widgets when there is such a place in the lower half of the page */
function pageEnds(node: HTMLElement, height: number, pageHeight: number): number[] {
  const { top } = node.getBoundingClientRect()
  const blocks = [...node.querySelectorAll('[data-export-block]')].map(el => {
    const rect = el.getBoundingClientRect()
    return { top: rect.top - top, bottom: rect.bottom - top }
  })
  const ends: number[] = []
  for (let start = 0; start + pageHeight < height - 1;) {
    const limit = start + pageHeight
    const between = blocks.map(b => b.top).filter(y =>
      y > start + pageHeight / 2 && y <= limit && !blocks.some(b => b.top < y - 1 && b.bottom > y + 1))
    start = between.length > 0 ? Math.max(...between) : limit
    ends.push(start)
  }
  return [...ends, height]
}

export async function exportElementAsPdf(node: HTMLElement, background: string, filename: string) {
  const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')])
  // html2canvas finds the baseline of a font with an inline picture; the block pictures of the base styles push the text down
  const probeStyle = document.createElement('style')
  probeStyle.textContent = 'body > div > img[src^="data:image/gif"] { display: inline !important }'
  document.head.appendChild(probeStyle)
  const canvas = await html2canvas(node, {
    scale: 2,
    useCORS: true,
    backgroundColor: background,
    logging: false,
    ignoreElements: el => el.hasAttribute('data-export-hidden'),
    onclone: (doc, clone) => {
      const view = doc.defaultView
      if (!view) return
      plainColors(clone, view)
      // The parents are drawn too: their colours are read for the background
      for (let el = clone.parentElement; el; el = el.parentElement) {
        for (const property of COLOR_PROPERTIES) {
          const value = view.getComputedStyle(el).getPropertyValue(property)
          if (MODERN_COLOR.test(value)) el.style.setProperty(property, withPlainColors(value), 'important')
        }
      }
    },
  }).finally(() => probeStyle.remove())

  // A4, mm: the width of the picture is the width of the page, a longer picture goes on to the next pages
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: canvas.width > canvas.height * 1.2 ? 'landscape' : 'portrait' })
  const pageW = pdf.internal.pageSize.getWidth()
  const pageH = pdf.internal.pageSize.getHeight()
  const imgH = (canvas.height * pageW) / canvas.width
  const image = canvas.toDataURL('image/jpeg', 0.92)
  const mmPerPx = pageW / node.offsetWidth
  let start = 0
  for (const end of pageEnds(node, node.offsetHeight, pageH / mmPerPx)) {
    if (start > 0) pdf.addPage()
    pdf.setFillColor(background)
    pdf.rect(0, 0, pageW, pageH, 'F')
    pdf.addImage(image, 'JPEG', 0, -start * mmPerPx, pageW, imgH)
    const shown = (end - start) * mmPerPx
    if (shown < pageH) pdf.rect(0, shown, pageW, pageH - shown, 'F')
    start = end
  }
  pdf.save(filename)
}
