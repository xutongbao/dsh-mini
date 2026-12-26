/**
 * 根 tsdown Host 构建配置：一次构建所有在 Node 里运行的 Host 半边（pnpm run build:host）。
 *
 * 对应 DSH 的 Host 构建流程：DSH 先用 tsc 把 Host 源码编译到 lib/types/*.js，
 * 再用根目录的 tsdown 配置把 lib/types 里的入口打包成各包的 lib/index.js，Node 最后运行这些 JS。
 * mini 省略了中间的 lib/types，直接用 tsdown 从 src/*.ts 打包成 lib/*.js：
 *   - packages/host/webserver/src/index.ts  → packages/host/webserver/lib/index.js
 *   - packages/client/modules/src/index.ts  → packages/client/modules/lib/index.js
 *   - packages/client/hmr/src/index.ts      → packages/client/hmr/lib/index.js
 *   - vendor/cordis/src/index.ts            → vendor/cordis/lib/index.js
 *   - apps/cli/src/main.ts                  → apps/cli/lib/main.js
 *
 * 这里只列出要构建的 5 个入口；具体选项在 scripts/tsdown-presets.ts 的 hostBuild 里，
 * 每个包自己的 tsdown.config.ts 也调用同一个 hostBuild，
 * 所以根构建和单包构建（pnpm --filter <包名> run build）的产物完全一致。
 *
 * 和浏览器构建的区别：
 *   - platform: 'node'：Node 环境，node: 开头的内置模块保持外部依赖
 *   - 不设置 unbundle：同一个入口引用的本地相对模块会打进同一个 lib/*.js，
 *     例如 modules 引用的 apps/cli/src/packages.ts 会被打包进 modules/lib/index.js；
 *     npm 依赖（yaml）和工作区包（@dsh-mini/*）保持外部依赖
 *   - 不处理 JSX：Host 半边不画界面
 *
 * 用法：
 *   tsdown --config tsdown.host.config.ts          # 构建一次（pnpm run build:host）
 *   tsdown --config tsdown.host.config.ts --watch  # 监听变化
 *
 * 构建后各包的 package.json 用 main: "lib/index.js" 指向产物，
 * Host 运行时只加载 JS，不再直接运行 .ts 源码。
 */
import { join } from 'node:path'
import { defineConfig } from 'tsdown'
import { hostBuild } from './scripts/tsdown-presets.ts'

const rootDir = import.meta.dirname

export default defineConfig([
  hostBuild({
    name: 'host-app-boot',
    packageDir: join(rootDir, 'packages/boot/app-boot'),
    source: 'src/index.ts',
    entryName: 'index',
  }),
  hostBuild({
    name: 'host-webserver',
    packageDir: join(rootDir, 'packages/host/webserver'),
    source: 'src/index.ts',
    entryName: 'index',
  }),
  hostBuild({
    name: 'host-client-modules',
    packageDir: join(rootDir, 'packages/client/modules'),
    source: 'src/index.ts',
    entryName: 'index',
  }),
  hostBuild({
    name: 'host-client-hmr',
    packageDir: join(rootDir, 'packages/client/hmr'),
    source: 'src/index.ts',
    entryName: 'index',
  }),
  hostBuild({
    name: 'host-cordis',
    packageDir: join(rootDir, 'vendor/cordis'),
    source: 'src/index.ts',
    entryName: 'index',
  }),
  hostBuild({
    name: 'host-cli',
    packageDir: join(rootDir, 'apps/cli'),
    source: 'src/main.ts',
    entryName: 'main',
  }),
])
