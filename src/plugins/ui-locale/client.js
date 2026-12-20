/**
 * ui-locale：浏览器端极简多语言服务 ctx.locale。
 * 对应 DSH 的 packages/client/locale。
 *
 * 每个插件调用 locale.register('自己的命名空间', { zh: {...}, en: {...} }) 注册文案，
 * 再通过 locale.bind(命名空间) 拿到翻译函数 t。
 */
export const inject = []

export function apply(ctx) {
  /** @type {Map<string, Record<string, Record<string, string>>>} 命名空间 → 语言 → 词典 */
  const dicts = new Map()
  const listeners = new Set()
  let active = 'zh'

  function lookup(ns, key) {
    const dictionaries = dicts.get(ns)
    return dictionaries?.[active]?.[key] ?? dictionaries?.en?.[key] ?? key
  }

  const locale = {
    /** 当前语言 */
    get active() {
      return active
    },

    /** 注册一个命名空间的词典，返回注销函数 */
    register(ns, byLocale) {
      dicts.set(ns, byLocale)
      return () => dicts.delete(ns)
    },

    /**
     * 绑定命名空间，返回翻译函数 t(key, params)。
     * 支持 {name} 形式的占位符替换。
     */
    bind(ns) {
      return (key, params) => {
        let text = lookup(ns, key)
        if (params) {
          text = text.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
        }
        return text
      }
    },

    /** 切换语言并通知订阅者重绘 */
    setActive(next) {
      if (next === active) return
      active = next
      for (const listener of [...listeners]) listener()
    },

    /** 订阅语言变化 */
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }

  ctx.provide('locale', locale)
}
