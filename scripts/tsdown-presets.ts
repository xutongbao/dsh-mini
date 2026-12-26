/**
 * tsdown 共享构建预设：根构建配置（tsdown.config.ts、tsdown.host.config.ts）和
 * 每个包的 tsdown.config.ts 都调用这里的函数，避免把同样的选项复制几十份。
 *
 * 两种预设：
 *   - browserBuild：浏览器插件/共享模块（platform: 'browser'、unbundle、经典 JSX）
 *       把 src/client/index.ts(x) 转成 lib/client.js；
 *       把 src/client/store.ts 转成 lib/store.js（ui-slots）。
 *   - hostBuild：Host 半边（platform: 'node'、esm）
 *       把 src/index.ts 转成 lib/index.js，把 apps/cli/src/main.ts 转成 lib/main.js。
 *
 * 对应 DSH：浏览器侧有 packages/client/tsdown.client.ts 共享 preset，
 * Host 侧由根 tsdown 配置用 workspace 模式统一驱动；mini 没有用 workspace 模式，
 * 而是让每个包调用同一组预设函数。
 */
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { UserConfig } from 'tsdown'

// 当前文件在 scripts/ 下，向上两级就是项目根目录
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 浏览器构建配置 */
export interface BrowserBuildOptions {
  /** 包目录（一般传 import.meta.dirname） */
  packageDir: string
  /** 相对包目录的入口源码，默认 'src/client/index.tsx' */
  source?: string
  /** 输出文件名（不带 .js），默认 'client' */
  entryName?: string
  /** 构建日志里显示的任务名，默认 client-<包目录名> */
  name?: string
}

/** 生成一份浏览器构建配置（输出到 <包目录>/lib/<entryName>.js） */
export function browserBuild(options: BrowserBuildOptions): UserConfig {
  const { packageDir } = options
  const source = options.source ?? 'src/client/index.tsx'
  const entryName = options.entryName ?? 'client'
  const name = options.name ?? `client-${basename(packageDir)}`

  return {
    name,
    entry: { [entryName]: join(packageDir, source) },
    outDir: join(packageDir, 'lib'),
    format: 'esm',
    platform: 'browser',
    // 不打包依赖：保留 import 语句原样，只转换 TS/JSX 语法
    unbundle: true,
    clean: false,
    dts: false,
    fixedExtension: false,
    banner: {
      js: `// 此文件由 tsdown 根据 ${source} 自动生成，请不要直接修改它`,
    },
    deps: {
      // /assets/react.js、/shared/store.js 是浏览器运行时地址，不是磁盘模块；
      // @dsh-mini/* 是工作区包，保持外部引用，不打包进产物
      neverBundle: [/^\/assets\//, /^\/shared\//, /^@dsh-mini\//],
    },
    inputOptions: {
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

/** Host 构建配置 */
export interface HostBuildOptions {
  /** 构建日志里显示的任务名，例如 host-webserver */
  name: string
  /** 包目录（一般传 import.meta.dirname） */
  packageDir: string
  /** 相对包目录的入口源码，例如 'src/index.ts' 或 'src/main.ts' */
  source: string
  /** 输出文件名（不带 .js），例如 'index' 或 'main' */
  entryName: string
}

/** 生成一份 Host 构建配置（输出到 <包目录>/lib/<entryName>.js） */
export function hostBuild(options: HostBuildOptions): UserConfig {
  const { name, packageDir, source, entryName } = options
  const fullSource = join(packageDir, source)
  // banner 里写相对仓库根目录的路径，例如 packages/host/webserver/src/index.ts
  const sourceName = relative(rootDir, fullSource).replaceAll('\\', '/')

  return {
    name,
    entry: { [entryName]: fullSource },
    outDir: join(packageDir, 'lib'),
    format: 'esm',
    platform: 'node',
    target: 'es2022',
    clean: false,
    dts: false,
    fixedExtension: false,
    // npm 依赖和工作区包保持外部依赖：Node 运行时从 node_modules 加载，不打进产物
    deps: {
      neverBundle: ['yaml', /^@dsh-mini\//],
    },
    banner: {
      js: `// 此文件由 tsdown 根据 ${sourceName} 自动生成，请不要直接修改它`,
    },
  }
}
