/**
 * tsdown 构建配置：把插件包里的浏览器半边和共享模块转换成 lib/*.js。
 *
 * 目录结构对齐 DSH：每个插件是一个包，包目录下：
 *   - src/client/index.tsx / index.ts：浏览器半边源码（对应 DSH 各包的 src/client/index.ts）
 *   - src/client/store.ts：槽位系统的实现（只有 ui-slots 有，编译成 lib/store.js 供 /shared/store.js 使用）
 *   - lib/client.js / lib/store.js：构建产物
 *
 * 浏览器插件源码使用 TypeScript 和 JSX，而浏览器不认识 TypeScript 和 JSX。
 * 所以这里用 tsdown（基于 Rolldown）做语法转换。
 *
 * 用法：
 *   tsdown          # 构建一次后退出（npm run build:plugins）
 *   tsdown --watch  # 监听变化，保存后自动重新生成（npm run watch:plugins）
 *
 * 注意：
 *   - 只做 TS/JSX -> JS 的语法转换；类型检查由 npm run typecheck 负责
 *   - unbundle: true 表示不打包依赖，保留 import 语句原样
 *   - /assets/* 和 /shared/* 是浏览器运行时地址（磁盘上没有这些目录），标记为外部依赖，
 *     import '/shared/store.js' 会原样保留在 lib/client.js 里，由浏览器运行时向 Host 请求；
 *     Host 再把这些 URL 映射到 lib/ 或 dist/ 里的构建产物
 *   - ui-slots 的 src/client/store.ts 会额外编译成 packages/client/ui-slots/lib/store.js，
 *     对应的浏览器地址就是 /shared/store.js
 *   - 监听模式下新增插件目录需要重启一次监听
 *
 * 转换后 client-modules 扫描 package.json 的 exports["./client"]，
 * 把这个路径交给 host-webserver 读取。
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type UserConfig } from 'tsdown'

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

// dev 脚本传 --poll 时会设置这个环境变量，让 tsdown 的监听改用轮询文件系统
// （对应 DSH dev-web 里传给 tsdown 的 inputOptions.watch.watcher.usePolling / pollInterval）
function readPollInterval(): number | undefined {
  const value = Number(process.env.DSH_MINI_POLL_INTERVAL)
  return Number.isInteger(value) && value > 0 ? value : undefined
}

const pollInterval = readPollInterval()

/** 为一个入口生成 tsdown 配置 */
function createConfig(
  packageDir: string,
  name: string,
  entryName: string,
  sourceName: string,
): UserConfig {
  return {
    // 在构建日志里显示任务名，方便区分多个构建任务
    name,
    // 入口固定叫 client 或 store，输出文件名就是 client.js 或 store.js
    entry: { [entryName]: join(packageDir, sourceName) },
    outDir: join(packageDir, 'lib'),
    // 输出 ES Module，浏览器可以直接 import
    format: 'esm',
    // 目标是浏览器环境
    platform: 'browser',
    // 不打包依赖：保留 import 语句原样，只转换 TS/JSX 语法
    unbundle: true,
    // 不自动清空输出目录，避免误删插件 lib/ 里的其他文件
    clean: false,
    // 类型检查交给 npm run typecheck，构建时不生成 .d.ts
    dts: false,
    // 输出普通 .js 后缀（而不是 .mjs）
    fixedExtension: false,
    // 在输出文件顶部加一行提示，避免以后误改构建产物
    banner: {
      js: `// 此文件由 tsdown 根据 ${sourceName} 自动生成，请不要直接修改它`,
    },
    deps: {
      // /assets/react.js、/shared/store.js 是浏览器运行时地址，不是磁盘模块；
      // @dsh-mini/* 是工作区包，保持外部引用，不打包进插件的 lib/client.js
      neverBundle: [/^\/assets\//, /^\/shared\//, /^@dsh-mini\//],
    },
    inputOptions: {
      // --poll 时改用轮询监听，适合收不到文件系统事件的网络盘
      ...(pollInterval === undefined
        ? {}
        : { watch: { watcher: { usePolling: true, pollInterval } } }),
      transform: {
        // 使用经典 JSX 转换：<div> 变成 React.createElement('div', ...)
        // 插件代码里已经通过 ctx.get('react') 拿到了 React 变量
        jsx: {
          runtime: 'classic',
          pragma: 'React.createElement',
          pragmaFrag: 'React.Fragment',
        },
      },
    },
  }
}

/** 扫描插件包目录，为每个有浏览器半边的包生成一份 tsdown 配置 */
function findPluginConfigs(): UserConfig[] {
  const configs: UserConfig[] = []

  for (const root of packageRoots) {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue

      const packageDir = join(root, entry.name)
      const sourceName = SOURCE_FILES.find((name) => existsSync(join(packageDir, name)))
      // 没有浏览器半边源码的包（例如 modules、webserver）不用构建
      if (!sourceName) continue

      configs.push(createConfig(packageDir, `client-${entry.name}`, 'client', sourceName))

      // ui-slots 还有一份共享实现 store.ts，需要额外编译成 lib/store.js
      if (existsSync(join(packageDir, STORE_SOURCE))) {
        configs.push(createConfig(packageDir, `shared-${entry.name}-store`, 'store', STORE_SOURCE))
      }
    }
  }

  return configs
}

export default defineConfig(findPluginConfigs())
