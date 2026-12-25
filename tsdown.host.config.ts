/**
 * tsdown Host 构建配置：把在 Node 里运行的 TypeScript 源码编译成 lib/*.js。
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
 * 和浏览器构建（tsdown.config.ts）的区别：
 *   - platform: 'node'：Node 环境，node: 开头的内置模块保持外部依赖
 *   - 不设置 unbundle：同一个入口引用的本地相对模块会打进同一个 lib/*.js，
 *     例如 modules 引用的 apps/cli/src/packages.ts 会被打包进 modules/lib/index.js
 *   - 不处理 JSX：Host 半边不画界面
 *
 * 用法：
 *   tsdown --config tsdown.host.config.ts          # 构建一次（npm run build:host）
 *   tsdown --config tsdown.host.config.ts --watch  # 监听变化
 *
 * 构建后各包的 package.json 用 main: "lib/index.js" 指向产物，
 * Host 运行时只加载 JS，不再直接运行 .ts 源码。
 */
import { join } from 'node:path'
import { defineConfig, type UserConfig } from 'tsdown'

const rootDir = import.meta.dirname

// dev 脚本传 --poll 时会设置这个环境变量，让 tsdown 的监听改用轮询文件系统
// （对应 DSH dev-web 里传给 tsdown 的 inputOptions.watch.watcher.usePolling / pollInterval）
function readPollInterval(): number | undefined {
  const value = Number(process.env.DSH_MINI_POLL_INTERVAL)
  return Number.isInteger(value) && value > 0 ? value : undefined
}

const pollInterval = readPollInterval()

/** 为一个 Host 入口生成 tsdown 配置 */
function createHostConfig(
  name: string,
  sourceName: string,
  entryName: string,
  outDir: string,
): UserConfig {
  return {
    // 在构建日志里显示任务名，方便区分多个构建任务
    name,
    entry: { [entryName]: join(rootDir, sourceName) },
    outDir: join(rootDir, outDir),
    // 输出 ES Module，Node 直接运行
    format: 'esm',
    // 目标是 Node 环境
    platform: 'node',
    target: 'es2022',
    // 不自动清空输出目录，避免误删同一个 lib/ 里浏览器构建产物
    clean: false,
    // 类型检查交给 npm run typecheck，构建时不生成 .d.ts
    dts: false,
    // 输出普通 .js 后缀（而不是 .mjs）
    fixedExtension: false,
    // npm 依赖和工作区包保持外部依赖：Node 运行时从 node_modules 加载，不打进构建产物
    deps: {
      neverBundle: ['yaml', /^@dsh-mini\//],
    },
    // 在输出文件顶部加一行提示，避免以后误改构建产物
    banner: {
      js: `// 此文件由 tsdown 根据 ${sourceName} 自动生成，请不要直接修改它`,
    },
    // --poll 时改用轮询监听，适合收不到文件系统事件的网络盘
    ...(pollInterval === undefined
      ? {}
      : { inputOptions: { watch: { watcher: { usePolling: true, pollInterval } } } }),
  }
}

export default defineConfig([
  createHostConfig(
    'host-webserver',
    'packages/host/webserver/src/index.ts',
    'index',
    'packages/host/webserver/lib',
  ),
  createHostConfig(
    'host-client-modules',
    'packages/client/modules/src/index.ts',
    'index',
    'packages/client/modules/lib',
  ),
  createHostConfig(
    'host-client-hmr',
    'packages/client/hmr/src/index.ts',
    'index',
    'packages/client/hmr/lib',
  ),
  createHostConfig(
    'host-cordis',
    'vendor/cordis/src/index.ts',
    'index',
    'vendor/cordis/lib',
  ),
  createHostConfig(
    'host-cli',
    'apps/cli/src/main.ts',
    'main',
    'apps/cli/lib',
  ),
])
