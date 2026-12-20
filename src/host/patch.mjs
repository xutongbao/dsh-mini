/**
 * 迷你补丁引擎：insert 追加插件行；按 id 覆盖已有行。
 * 注意：config 是整块替换，不是逐字段合并（和 DSH 一致）。
 */
export function applyPatches(rows, patches, warn = console.warn) {
  for (const patch of patches) {
    if (patch.insert) {
      rows.push(...structuredClone(patch.insert))
      continue
    }
    if (!patch.id) {
      warn('补丁缺少 id')
      continue
    }
    const target = rows.find((row) => row.id === patch.id)
    if (!target) {
      warn(`找不到 id="${patch.id}" 的行`)
      continue
    }
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'id' || key === 'name' || key === 'insert') continue
      target[key] = structuredClone(value)
    }
  }
  return rows
}
