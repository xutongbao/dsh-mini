/**
 * ============================================================================
 * tsdown 共享构建预设（webpack 新手视角）
 * ============================================================================
 *
 * 这个文件不直接参与构建，它是一组「生成 tsdown 配置对象的函数」。
 *
 * 为什么要把配置写成函数？
 * ----------------------------------------------------------------------------
 * 如果你写过 webpack，可能会写一个共享的 webpack 配置对象，然后每个包
 * `module.exports = { ...sharedConfig, entry: '...' }`。tsdown 这里也是一样：
 * 每个包的 tsdown.config.ts 只写「我有哪些入口」，公共选项（输出目录、格式、
 * 外部依赖、JSX 转换等）统一调用这里的 browserBuild / hostBuild 生成，避免复制粘贴。
 *
 * 三个导出：
 *   - browserBuild：生成浏览器半边的配置，把 src/client/index.ts(x) 转成 lib/client.js
 *                   （ui-slots 的 src/client/store.ts 转成 lib/store.js）。
 *   - hostBuild：生成 Host 半边的配置，把 src/index.ts 转成 lib/index.js
 *               （apps/cli/src/main.ts → lib/main.js，vendor/cordis/src/loader.ts → lib/loader.js）。
 *   - packageBuild：把上面两类任务包成 tsdown 能调用的「配置函数」，
 *                   根据命令行 --env.DSH_BUILD_FACE 决定这次返回哪一半。
 *
 * 在整个构建流程里的位置：
 * ----------------------------------------------------------------------------
 *   终端执行 tsdown（根目录，可能带 --env.DSH_BUILD_FACE）
 *     → 根 tsdown.config.ts 的 workspace 列表告诉 tsdown 去哪些包目录
 *     → tsdown 进入每个包，读取该包的 tsdown.config.ts
 *     → 包配置里写的是 `export default packageBuild({ host: hostBuild(...), client: browserBuild(...) })`
 *     → packageBuild 返回的配置数组被 tsdown 执行，Rolldown 按 entry 输出 JS 文件
 *
 * 包级配置里的 packageDir 一般传 `import.meta.dirname`：
 *   它是「当前这个包级 tsdown.config.ts 所在目录」的绝对路径，
 *   相当于 CommonJS 的 __dirname。这样无论从根目录还是包目录执行命令，
 *   入口路径和输出目录都指向正确的包。
 *
 * 对应 DSH：DSH 根配置同样用 workspace 模式驱动所有包；浏览器插件包共用
 * packages/client/tsdown.client.ts 里的 clientBundle(...) 预设；根构建同样用
 * --env.DSH_BUILD_FACE host|client 区分两个阶段，包级配置按这个值选择返回哪些任务。
 */
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { UserConfig } from 'tsdown'

// 当前文件在 scripts/ 下，向上两级就是项目根目录。
// （这里是 CommonJS 写法对应的兼容方式；等价的现代写法是 import.meta.dirname。）
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 浏览器半边配置的可选项 */
export interface BrowserBuildOptions {
  /** 包目录（一般传 import.meta.dirname，即当前包 tsdown.config.ts 所在目录） */
  packageDir: string
  /** 相对包目录的入口源码，默认 'src/client/index.tsx' */
  source?: string
  /** 输出文件名（不带 .js），默认 'client'（相当于 webpack output.filename 的主名） */
  entryName?: string
  /** 构建日志里显示的任务名，默认 client-<包目录名>（只用于终端日志区分任务） */
  name?: string
}

/**
 * 生成一份「浏览器半边」的 tsdown 配置对象。
 * 输出：<包目录>/lib/<entryName>.js
 *
 * 浏览器半边不是像普通 SPA 那样把依赖全部打进一个 bundle，而是只做语法转换：
 * 保留 import 语句，让浏览器运行时自己按 URL 加载其他插件和共享模块。
 * 所以下面会看到 unbundle: true 和 neverBundle（类似 webpack 的 externals）。
 */
export function browserBuild(options: BrowserBuildOptions): UserConfig {
  const { packageDir } = options
  const source = options.source ?? 'src/client/index.tsx'
  const entryName = options.entryName ?? 'client'
  const name = options.name ?? `client-${basename(packageDir)}`

  return {
    // 任务名，只显示在 tsdown 的构建日志里，方便看出是哪个包在构建
    name,
    // 类似 webpack 的 entry：
    //   entry: { client: '绝对路径/src/client/index.tsx' }
    // 对象写法里 key 决定输出文件名，所以会输出 lib/client.js
    entry: { [entryName]: join(packageDir, source) },
    // 类似 webpack output.path：输出到该包的 lib/ 目录
    outDir: join(packageDir, 'lib'),
    // 输出 ESM 语法（import/export），对应浏览器原生模块加载方式
    format: 'esm',
    // 类似 webpack 的 target: 'web'
    platform: 'browser',
    // 关键选项：不把 import 的模块合并进产物，只做 TypeScript / JSX → JS 的转换。
    // 如果写成 false，和 webpack 一样会把相对 import 的代码打进同一个文件；
    // 但浏览器插件需要保留 import '/shared/store.js'、'@dsh-mini/...' 等语句，
    // 让它们在运行时由浏览器的模块加载机制处理。
    unbundle: true,
    // 不要每次构建前清空 lib/：同一个包的 lib/ 里还有 Host 产物 index.js 等。
    // 类比 webpack 的 output.clean: false。
    clean: false,
    // 类型声明不在这里生成；改为由每个包的 tsconfig.json 输出到 lib/types/
    // （pnpm run build:types 会通过 tsconfig.host.json / tsconfig.client.json 两个聚合工程触发）。
    dts: false,
    // 不因为输出 ESM 就强制把扩展名改成 .mjs，保持 entry key 决定的 .js
    fixedExtension: false,
    // 类似 webpack 的 BannerPlugin：在每个产物文件开头加上一行说明注释
    banner: {
      js: `// 此文件由 tsdown 根据 ${source} 自动生成，请不要直接修改它`,
    },
    deps: {
      // 类似 webpack 的 externals：这些 import 路径不要尝试解析、也不要打进产物，
      // 原样保留在生成的 JS 里：
      //   /assets/react.js、/shared/store.js 是浏览器运行时请求的地址，磁盘上没有对应模块；
      //   @dsh-mini/* 是 workspace 里的包，运行时由浏览器加载其他文件提供。
      neverBundle: [/^\/assets\//, /^\/shared\//, /^@dsh-mini\//],
    },
    inputOptions: {
      transform: {
        // 类似 webpack + babel/ts-loader 里配置的 JSX 转换方式：
        // 把 <div> 转成 React.createElement('div', ...)，使用「经典 JSX 运行时」。
        // 插件代码已经通过 ctx.get('react') 拿到了 React 变量，不需要自动 import react。
        jsx: {
          runtime: 'classic',
          pragma: 'React.createElement',
          pragmaFrag: 'React.Fragment',
        },
      },
    },
  }
}

/** 包级构建配置里声明 Host 半边和浏览器半边各自有哪些构建任务 */
export interface PackageBuildOptions {
  /** Host 半边的构建任务（hostBuild），可以是一个或多个 */
  host?: UserConfig | UserConfig[]
  /** 浏览器半边的构建任务（browserBuild），可以是一个或多个 */
  client?: UserConfig | UserConfig[]
}

/**
 * 包级 tsdown.config.ts 的默认导出用这个函数包一层。包级配置一般长这样：
 *
 *   export default packageBuild({
 *     host: hostBuild({ ... }),
 *     client: browserBuild({ ... }),
 *   })
 *
 * 为什么要返回一个函数，而不是直接返回配置数组？
 * ----------------------------------------------------------------------------
 * tsdown 的配置文件可以导出：
 *   - 一个配置对象
 *   - 一个配置数组（一次执行多个构建任务）
 *   - 一个函数 ({ env }) => 配置对象或数组
 *
 * 这里导出的是第三种「函数」。webpack 里也有类似写法：
 *   module.exports = (env) => ({ ... })
 * tsdown 加载包配置时调用这个函数，并把命令行参数对象传进来。
 * 例如根命令 `tsdown --env.DSH_BUILD_FACE client` 会传：
 *   { env: { DSH_BUILD_FACE: 'client' }, ...其他命令行选项 }
 *
 * 然后根据 face 决定本次让 tsdown 执行哪些任务：
 *   - DSH_BUILD_FACE=host   → 只返回 Host 半边任务（lib/index.js 等）；
 *   - DSH_BUILD_FACE=client → 只返回浏览器半边任务（lib/client.js 等）；
 *   - 不传（单包 pnpm --filter <包名> run build）→ Host + 浏览器任务全部返回。
 *
 * 为什么两个阶段要拆开？
 *   根构建时一次要跑十几个包；dev 模式下浏览器半边和 Host 半边也各自有监听进程。
 *   通过 face 过滤，build:plugins 只产出浏览器文件，build:host 只产出 Node 文件，
 *   两边互不干扰。单包构建时不需要区分，所以不传 face 就一次全产出。
 *
 * 返回空数组会怎样？
 *   根配置的 workspace 模式下，根默认 entry 是空字符串 ''。
 *   例如 webserver 只有 Host 任务，在 client 阶段返回 []，tsdown 会得到一个空配置，
 *   合并根默认 entry: '' 后被过滤掉，即这个包在本次 client 构建中跳过。
 */
export function packageBuild(options: PackageBuildOptions) {
  const toArray = (value: UserConfig | UserConfig[] | undefined): UserConfig[] => {
    if (!value) return []
    return Array.isArray(value) ? value : [value]
  }
  const host = toArray(options.host)
  const client = toArray(options.client)

  return ({ env }: { env?: Record<string, unknown> }): UserConfig[] => {
    // env 来自命令行 --env.KEY value，例如 --env.DSH_BUILD_FACE client
    const face = env?.DSH_BUILD_FACE
    // 单包构建：没有传 face，Host + 浏览器两边都构建
    if (face === undefined) return [...host, ...client]
    if (face === 'host') return host
    if (face === 'client') return client
    // 写错值时尽早报错，避免悄悄构建出错误结果
    throw new Error(`tsdown: --env.DSH_BUILD_FACE 只能是 host 或 client，收到 ${String(face)}`)
  }
}

/** Host 半边配置的可选项 */
export interface HostBuildOptions {
  /** 构建日志里显示的任务名，例如 host-webserver */
  name: string
  /** 包目录（一般传 import.meta.dirname，即当前包 tsdown.config.ts 所在目录） */
  packageDir: string
  /** 相对包目录的入口源码，例如 'src/index.ts' 或 'src/main.ts' */
  source: string
  /** 输出文件名（不带 .js），例如 'index' 或 'main' */
  entryName: string
}

/**
 * 生成一份「Host 半边」的 tsdown 配置对象。
 * 输出：<包目录>/lib/<entryName>.js
 *
 * Host 半边运行在 Node.js 里，和浏览器半边的最大区别：
 *   - platform 是 node，不是 browser；
 *   - 没有 unbundle，默认会把同一个入口 import 的相对模块合并成一个文件；
 *   - npm 依赖（yaml）和 workspace 包（@dsh-mini/...）保持外部引用，
 *     Node 运行时从 node_modules 加载它们（类似 webpack externals）。
 */
export function hostBuild(options: HostBuildOptions): UserConfig {
  const { name, packageDir, source, entryName } = options
  const fullSource = join(packageDir, source)
  // banner 里写相对仓库根目录的路径，例如 packages/host/webserver/src/index.ts
  // replaceAll('\\', '/') 是为了在 Windows 上也显示正斜杠路径
  const sourceName = relative(rootDir, fullSource).replaceAll('\\', '/')

  return {
    // 任务名，显示在构建日志里
    name,
    // 类似 webpack entry：{ index: '绝对路径/src/index.ts' } → 输出 lib/index.js
    entry: { [entryName]: fullSource },
    // 输出到该包的 lib/ 目录
    outDir: join(packageDir, 'lib'),
    // 输出 ESM 语法，Node.js 可以直接运行 ES Module
    format: 'esm',
    // 类似 webpack target: 'node'
    platform: 'node',
    // 让输出 JS 以 Node 22 等现代 Node 支持的 ES2022 语法为目标
    target: 'es2022',
    clean: false, // 不清空 lib/，避免删掉同包的 client.js 等文件
    dts: false, // 类型声明由各包 tsconfig.json 生成（pnpm run build:types）
    fixedExtension: false, // 保持 .js 扩展名
    // 类似 webpack externals：这些模块不打包进产物，运行时再 require/import
    deps: {
      neverBundle: ['yaml', /^@dsh-mini\//],
    },
    // 文件开头加一行说明注释（类似 webpack BannerPlugin）
    banner: {
      js: `// 此文件由 tsdown 根据 ${sourceName} 自动生成，请不要直接修改它`,
    },
  }
}
