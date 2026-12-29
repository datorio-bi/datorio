/** HTML written by report authors and values from the data are shown only through these functions. */

const TAGS = new Set([
  'a', 'abbr', 'address', 'article', 'aside', 'b', 'bdi', 'bdo', 'big', 'blockquote', 'br', 'caption', 'center', 'cite',
  'code', 'col', 'colgroup', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'font',
  'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'main', 'mark', 'nav',
  'ol', 'p', 'picture', 'pre', 'q', 's', 'samp', 'section', 'small', 'span', 'strike', 'strong', 'sub', 'summary',
  'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'tt', 'u', 'ul', 'var', 'wbr',
  // Drawing without scripts, links and embedded documents
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs',
  'lineargradient', 'radialgradient', 'stop', 'clippath',
])

// Removed together with their content; any other unknown tag is replaced by its content
const DROPPED = new Set([
  'script', 'style', 'template', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'noscript', 'noembed',
  'noframes', 'xmp', 'plaintext', 'textarea', 'select', 'title', 'math', 'foreignobject', 'use', 'animate',
  'animatetransform', 'animatemotion', 'set', 'link', 'meta', 'base', 'audio', 'video', 'source',
])

const ATTRIBUTES = new Set([
  'class', 'style', 'title', 'dir', 'lang', 'role', 'align', 'valign', 'width', 'height', 'colspan', 'rowspan', 'span',
  'scope', 'border', 'cellpadding', 'cellspacing', 'bgcolor', 'color', 'face', 'size', 'start', 'reversed', 'type',
  'value', 'open', 'datetime', 'cite', 'alt', 'href', 'src', 'target', 'nowrap', 'loading',
  'viewbox', 'preserveaspectratio', 'xmlns', 'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx',
  'fy', 'dx', 'dy', 'points', 'transform', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width',
  'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'opacity',
  'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'offset', 'stop-color',
  'stop-opacity', 'gradientunits', 'gradienttransform', 'clip-path', 'clip-rule',
])

const LINK_SCHEMES = new Set(['http', 'https', 'mailto', 'tel'])
const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|bmp|avif|x-icon|svg\+xml)[;,]/i

/** The address without control characters, which browsers skip, and its scheme in lower case */
function splitUrl(raw: unknown): { url: string; scheme?: string } {
  // eslint-disable-next-line no-control-regex
  const url = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim()
  return { url, scheme: /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1].toLowerCase() }
}

/** An http, https, mailto, tel or relative address; undefined for anything that could run code */
export function safeUrl(raw: unknown): string | undefined {
  const { url, scheme } = splitUrl(raw)
  if (!url) return undefined
  return !scheme || LINK_SCHEMES.has(scheme) ? url : undefined
}

/** The same for the source of an image, where an embedded image is allowed too */
export function safeImageUrl(raw: unknown): string | undefined {
  const { url, scheme } = splitUrl(raw)
  if (!url) return undefined
  if (!scheme || scheme === 'http' || scheme === 'https' || scheme === 'blob') return url
  return DATA_IMAGE.test(url) ? url : undefined
}

/** A data value put into markup (a chart tooltip, a label) */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** A colour from the data or the settings for a style attribute; the fallback for anything else */
export function safeColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^[#a-z0-9(),.%\s/-]+$/i.test(value) ? value : fallback
}

// A fixed block could cover the application, a script address does not belong into a style
function safeStyle(style: string): string {
  return style.split(/;(?![^(]*\))/)
    .filter(rule => !/position\s*:\s*(fixed|sticky)|expression\s*\(|javascript:|-moz-binding|behavior\s*:/i.test(rule))
    .join(';')
}

function cleanAttributes(el: Element, tag: string) {
  for (const attr of [...el.attributes]) {
    const name = attr.name.toLowerCase()
    if (!ATTRIBUTES.has(name) && !name.startsWith('aria-')) { el.removeAttribute(attr.name); continue }
    if (name === 'href' || name === 'src' || name === 'cite') {
      const url = name === 'src' && tag === 'img' ? safeImageUrl(attr.value) : safeUrl(attr.value)
      if (url) el.setAttribute(attr.name, url)
      else el.removeAttribute(attr.name)
    } else if (name === 'style') {
      el.setAttribute('style', safeStyle(attr.value))
    }
  }
  if (tag === 'a' && el.getAttribute('target')) el.setAttribute('rel', 'noopener noreferrer')
}

function cleanChildren(parent: Node) {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) continue
    if (node.nodeType !== Node.ELEMENT_NODE) { node.remove(); continue }
    const el = node as Element
    const tag = el.localName.toLowerCase()
    if (DROPPED.has(tag)) { el.remove(); continue }
    cleanChildren(el)
    if (TAGS.has(tag)) cleanAttributes(el, tag)
    else el.replaceWith(...el.childNodes)
  }
}

/** Keeps formatting, tables, lists, images and links; drops scripts, event handlers, frames and forms */
export function sanitizeHtml(html: string): string {
  if (!html || !/[<&]/.test(html)) return html || ''
  const doc = new DOMParser().parseFromString(html, 'text/html')
  cleanChildren(doc.body)
  return doc.body.innerHTML
}

/** ECharts options written by the author: tooltips are markup there, a title is a link */
export function safeOption(option: unknown): Record<string, unknown> {
  const clean = (value: unknown, key: string, inMarkup: boolean): unknown => {
    if (typeof value === 'string') {
      if (key === 'link' || key === 'sublink') return safeUrl(value) ?? ''
      return key === 'tooltip' || inMarkup ? sanitizeHtml(value) : value
    }
    if (Array.isArray(value)) return value.map(item => clean(item, key, inMarkup))
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value).map(([k, v]) =>
      [k, clean(v, k, inMarkup || k === 'tooltip' || k === 'dataView')]))
  }
  return option && typeof option === 'object' && !Array.isArray(option) ? clean(option, '', false) as Record<string, unknown> : {}
}
