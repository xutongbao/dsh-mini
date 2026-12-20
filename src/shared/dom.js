/** 极简 DOM 工具：h('div', { className: 'x', onClick }, ...children)，代替 JSX */
const SVG_TAGS = new Set(['svg', 'path', 'circle'])

export function h(tag, attrs = {}, ...children) {
  const el = SVG_TAGS.has(tag)
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'className') el.setAttribute('class', value)
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value)
    else el.setAttribute(key, String(value))
  }
  for (const child of children.flat()) {
    if (child != null && child !== false) el.append(child instanceof Node ? child : String(child))
  }
  return el
}
