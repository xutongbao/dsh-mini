/**
 * 极简 DOM 创建工具。
 * DSH 用 React 写组件，这个迷你项目为了保持代码量小，用原生 DOM 代替 JSX；
 * 架构重点（插件、槽位、注册）和 DSH 是一样的。
 *
 * 用法：h('div', { className: 'page' }, h('h1', {}, '标题'))
 */

const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g'])

/**
 * 创建 DOM 元素。
 * @param {string} tag 标签名
 * @param {object} attrs 属性；onClick 这类 on* 会变成事件监听；text 设置文本
 * @param {...any} children 子节点（字符串、DOM 节点、数组都可以）
 */
export function h(tag, attrs = {}, ...children) {
  const el = SVG_TAGS.has(tag)
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag)

  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === undefined || value === null || value === false) continue
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value)
    } else if (key === 'className') {
      el.setAttribute('class', value)
    } else if (key === 'text') {
      el.textContent = String(value)
    } else if (value === true) {
      el.setAttribute(key, '')
    } else {
      el.setAttribute(key, String(value))
    }
  }

  append(el, children)
  return el
}

/** 递归追加子节点。 */
function append(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
}
