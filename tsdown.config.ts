/**
 * 根 tsdown 构建配置：一次构建所有浏览器插件和共享模块（npm run build:plugins）。
 *
 * 这里只负责「扫描目录、找出入口」，真正的构建选项在 scripts/tsdown-presets.ts 的
 * browserBuild 里；每个包自己的 tsdown.config.ts 也调用同一个 browserBuild，
 * 所以根构建和单包构建（pnpm --filter <包名> run build）的产物完全一致。
 *
 * 扫描规则（对齐 DSH 的包目录布局）：
 *   - packages/client/<包>/src/client/index.tsx 或 index.ts → lib/client.js
 *   - packages/client/ui-slots/src/client/store.ts           → lib/store.js
 *   - 没有浏览器半边源码的包（例如 modules、webserver）跳过
 *
 * 用法：
 *   tsdown          # 构建一次后退出（pnpm run build:plugins）
 *   tsdown --watch  # 监听变化，保存后自动重新生成（pnpm run watch:plugins）
 *
 * 注意：
 *   - 只做 TS/JSX -> JS 的语法转换；类型检查由 pnpm run typecheck 负责
 *   - /assets/* 和 /shared/* 是浏览器运行时地址（磁盘上没有这些目录），标记为外部依赖，
 *     import '/shared/store.js' 会原样保留在 lib/client.js 里，由浏览器运行时向 Host 请求；
 *     Host 再把这些 URL 映射到 lib/ 或 dist/ 里的构建产物
 *   - 监听模式下新增插件目录需要重启一次监听
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type UserConfig } from 'tsdown'
import { browserBuild } from './scripts/tsdown-presets.ts'

// 插件包所在目录，对应 DSH 的 packages/client 和 packages/host
const packageRoots = [
  join(import.meta.dirname, 'packages/client'),
  join(import.meta.dirname, 'packages/host'),
]
// 一个插件包里只取第一个存在的浏览器半边入口
const SOURCE_FILES = ['src/client/index.tsx', 'src/client/index.ts']
// 共享模块：槽位系统实现 store.ts。
// 磁盘上没有 /shared/store.js 这个文件：tsdown 把 store.ts 编译成
// packages/client/ui-slots/lib/store.js，host-webserver 收到 /shared/store.js 请求时读取它返回。
const STORE_SOURCE = 'src/client/store.ts'

/** 扫描插件包目录，为每个有浏览器半边的包生成一份 tsdown 配置 */
function findPluginConfigs(): UserConfig[] {
  const configs: UserConfig[] = []

  for (const root of packageRoots) {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue

      const packageDir = join(root, entry.name)
      const source = SOURCE_FILES.find((name) => existsSync(join(packageDir, name)))
      // 没有浏览器半边源码的包（例如 modules、webserver）不用构建
      if (!source) continue

      configs.push(browserBuild({
        name: `client-${entry.name}`,
        packageDir,
        source,
        entryName: 'client',
      }))

      // ui-slots 还有一份共享实现 store.ts，需要额外编译成 lib/store.js
      if (existsSync(join(packageDir, STORE_SOURCE))) {
        configs.push(browserBuild({
          name: `shared-${entry.name}-store`,
          packageDir,
          source: STORE_SOURCE,
          entryName: 'store',
        }))
      }
    }
  }

  return configs
}

export default defineConfig(findPluginConfigs())
