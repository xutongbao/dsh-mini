/**
 * 迷你补丁处理函数（对应 DSH 的 cordis.patch.yml 叠加规则）。
 *
 * rows 是插件配置数组，每一项形如：
 *   { id: 'host-webserver', name: 'host-webserver', config: { port: 3100, title: '...' } }
 *
 * patches 是 YAML 文件解析出来的数组，每个补丁有两种：
 *
 *   1) 追加新配置（insert）：
 *        - insert:
 *            - id: ui-sidebar
 *              name: ui-sidebar
 *      效果：把 insert 数组里的每一条复制一份，追加到 rows 后面。
 *
 *   2) 修改已有配置（按 id 找）：
 *        - id: host-webserver
 *          config:
 *            port: 3200
 *            title: 新标题
 *      效果：在 rows 里找到 id 相同的那一条，把补丁里的字段逐个覆盖过去。
 *      注意：config 是整块替换，不是把新字段合并进旧 config（和 DSH 一样），
 *      所以补丁里要把 config 写完整。
 *
 * 如果写了 id 但在 rows 里找不到，会调用 warn 函数输出警告并跳过。
 */
export function applyPatches(rows, patches, warn = console.warn) {
  for (const patch of patches) {
    // ── 情况 1：insert 追加配置 ─────────────────────────────────────────
    if (patch.insert) {
      // structuredClone 会复制出一个全新的对象；
      // 以后修改 patch 里的原对象，也不会影响已经放进 rows 的这一份
      rows.push(...structuredClone(patch.insert))
      continue // 这一条补丁处理完了，继续处理下一条
    }

    // ── 情况 2：按 id 修改已有配置 ──────────────────────────────────────
    if (!patch.id) {
      // 既没有 insert 也没有 id，不知道要改谁
      warn('补丁缺少 id')
      continue
    }

    const target = rows.find((row) => row.id === patch.id)
    if (!target) {
      // rows 里没有这个 id，无法修改
      warn(`找不到 id="${patch.id}" 的行`)
      continue
    }

    // 把补丁里的字段写到 target 上
    // id 不能覆盖（它是查找依据），name 和 insert 也跳过不处理
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'id' || key === 'name' || key === 'insert') continue
      // 整体替换这个字段（例如 config 直接换成新的对象），同样先复制一份再保存
      target[key] = structuredClone(value)
    }
  }
  return rows
}
