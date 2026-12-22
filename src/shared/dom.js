/**
 * 极简 DOM 工具：h('div', { className: 'x', onClick }, ...children)
 *
 * 作用相当于 React 的 createElement / JSX，但没有引入 React：
 * 直接调用浏览器自带的 document.createElement 创建 DOM 元素。
 *
 * 用法示例：
 *   h('div', { className: 'page' },
 *     h('h1', {}, '标题'),
 *     h('button', { onClick: () => console.log('点了') }, '点我'),
 *   )
 * 和 JSX 写出来是一样的效果：
 *   <div className="page"><h1>标题</h1><button onClick={...}>点我</button></div>
 *
 * @param {string} tag 标签名，例如 'div'、'button'、'h1'
 * @param {object} attrs 属性对象：
 *        - className：会写成元素的 class 属性
 *        - onClick / onInput 等以 on 开头的属性：会被注册成事件监听函数
 *        - 其他属性：用 setAttribute 设置到元素上
 * @param {...any} children 子节点，可以是文字、DOM 元素、数组；null/false 会被忽略
 * @returns {HTMLElement} 创建好的 DOM 元素
 */
export function h(tag, attrs = {}, ...children) {
  // 1. 创建一个新的元素
  const el = document.createElement(tag)

  // 2. 设置属性或事件
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'className') {
      // JSX 里写的是 className，HTML 属性名实际叫 class
      el.setAttribute('class', value)
    } else if (key.startsWith('on')) {
      // onClick → 'click'；onInput → 'input'；onMouseDown → 'mousedown'
      el.addEventListener(key.slice(2).toLowerCase(), value)
    } else {
      // 其他属性直接转成字符串后设置，例如 id、type、title
      el.setAttribute(key, String(value))
    }
  }

  // 3. 添加子节点
  // children.flat() 把嵌套数组展开，因此可以直接传 [...list.map(...)]
  for (const child of children.flat()) {
    // null / undefined / false 表示“这里没有内容”，跳过即可
    if (child != null && child !== false) {
      // 已经是 DOM 节点就直接添加；普通文字则转成字符串添加
      el.append(child instanceof Node ? child : String(child))
    }
  }

  // 4. 返回创建好的元素，让调用方决定把它放到哪里
  return el
}
