/**
 * 迷你补丁引擎：对应 DSH 的 cordis.patch.yml 语义。
 *
 * 补丁文件最外层是一个数组，常见两种写法：
 *   1. { insert: [...] }  往插件行列表里追加新行
 *   2. { id: 'xxx', config: {...}, disabled: true }
 *      按 id 找到已有行，覆盖指定字段（注意：config 是整块替换，不是逐字段合并）
 *
 * 实际项目里这个算法在 vendor/include/src/patch.ts，这里只保留最常用的能力。
 */

/**
 * 依次应用一批补丁。
 * @param {Array<object>} rows 当前的插件行列表（会被直接修改）
 * @param {Array<object>} patches 补丁列表
 * @param {(message: string) => void} warn 警告输出
 * @returns {Array<object>} rows
 */
export function applyPatches(rows, patches, warn = (message) => console.warn(message)) {
  for (const patch of patches) {
    // 写法一：insert 追加一批新行
    if (Array.isArray(patch.insert)) {
      rows.push(...structuredClone(patch.insert))
      continue
    }

    // 写法二：按 id 覆盖已有行
    if (!patch.id) {
      warn('非 insert 补丁必须写 id')
      continue
    }
    const target = rows.find((row) => row.id === patch.id)
    if (!target) {
      warn(`找不到 id 为 "${patch.id}" 的插件行，跳过`)
      continue
    }
    // name 在这里起「校验」作用：对不上就说明改错行了
    if (patch.name && patch.name !== target.name) {
      warn(`id "${patch.id}" 的 name 不匹配：期望 ${target.name}，拿到 ${patch.name}`)
      continue
    }
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'id' || key === 'name' || key === 'insert') continue
      target[key] = structuredClone(value)
    }
  }
  return rows
}
