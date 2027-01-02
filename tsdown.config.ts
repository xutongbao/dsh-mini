/**
 * ============================================================================
 * tsdown 构建入门：写给习惯 webpack 的新手
 * ============================================================================
 * 更完整的教程、命令速查和 DSH 对照见 doc/39-tsdown新手教程（webpack视角）.md。
 *
 * 一、tsdown 是什么？
 * ----------------------------------------------------------------------------
 * 在普通 SPA 项目里，我们通常用 webpack：
 *   源码 import 一堆模块 → webpack 从 entry 开始顺着依赖找到一个图 →
 *   经过 loader / plugin 转换 → 打包成 dist/bundle.js，浏览器加载这一个文件。
 *
 * tsdown 也是「读配置 → 从入口转换代码 → 写出 JS 文件」的构建工具，
 * 底层用 Rolldown（可以理解成和 webpack 同类的打包器，但配置更简单）。
 *
 * 注意：tsdown 只负责把 TypeScript / TSX 转换成 JS 并写出文件，
 * 它不做完整的类型检查。类型检查由 tsc 单独完成（pnpm run typecheck），
 * 类型声明 .d.ts 也由各包的 tsconfig.json 生成，不是 tsdown 生成的。
 * 可以类比 webpack 项目里：webpack/loader 负责打包，另外再跑 tsc --noEmit 做类型检查。
 * 在这个项目里，tsdown 不负责把整个前端打成一个 bundle，而是按包分别做两类任务：
 *
 *   1. Host 半边（运行在 Node 里）：
 *        packages/host/webserver/src/index.ts  → packages/host/webserver/lib/index.js
 *        apps/cli/src/bin.ts                   → apps/cli/lib/bin.js（统一命令行入口）
 *   2. 浏览器半边（在浏览器里单独加载的插件脚本）：
 *        packages/client/ui-sidebar/src/client/index.tsx → packages/client/ui-sidebar/lib/client.js
 *        packages/client/ui-slots/src/client/store.ts    → packages/client/ui-slots/lib/store.js
 *
 * 具体「从哪个入口、输出什么格式、哪些依赖不打包」写在 scripts/tsdown-presets.ts 的
 * browserBuild / hostBuild 里；这个文件只负责「一次驱动所有包」。
 *
 * 二、webpack 概念对照
 * ----------------------------------------------------------------------------
 *   webpack 写法                          tsdown / 本项目写法
 *   ------------------------------------  --------------------------------------
 *   webpack.config.js                     tsdown.config.ts（每个包也可以有一份）
 *   module.exports = config               export default defineConfig(...)
 *   module.exports = [配置1, 配置2]       一个配置数组（或用 workspace 模式自动收集）
 *   entry                                 entry（本项目每个包一个入口）
 *   output.path / output.filename         outDir + entry 的 key
 *   target: 'web' / 'node'                platform: 'browser' / 'node'
 *   externals                              deps.neverBundle
 *   ts-loader / babel-loader（转 TS/JSX）  tsdown 内置 Rolldown 转换 + inputOptions.transform.jsx
 *   BannerPlugin                          banner.js（在文件开头加注释横幅）
 *   webpack --env.X 与 config(env)        tsdown --env.X 与 config({ env })
 *   多包项目手写循环 / 配置数组            根配置的 workspace: [包目录...]（会自动读每个包自己的配置）
 *
 * 注意：这里的 workspace 是 **tsdown 构建工具的「多包构建模式」**，
 * 和 pnpm 依赖协议里的 `workspace:*` / `workspace:~` 不是一回事，只是名字相同。
 * pnpm workspace 协议见 doc/37-pnpm-workspace协议新手教程.md。
 *
 * 三、为什么需要「根配置 + 包配置」两层？
 * ----------------------------------------------------------------------------
 * mini 有十几个包，每个包的入口不止一个（有的只有 Host，有的 Host + 浏览器两份，
 * ui-slots 还有 store.ts，cordis 有 index.ts 和 loader.ts）。
 *
 * 如果像以前一样只在根目录写一个大配置，就必须在根配置里扫描目录、手动列每个入口；
 * 每加一个包都要改根配置。DSH 的做法是：
 *
 *   - 根配置只写「workspace 里有哪些包目录」和公共默认值；
 *   - 每个包自己的 tsdown.config.ts 说明「我有哪些入口、输出哪几份文件」；
 *   - tsdown 的 workspace 模式会自动进入每个包目录，加载该包的 tsdown.config.ts，
 *     把「根默认值 + 包配置」合并后执行。
 *
 * 可以理解为：根配置是「总调度表」，包配置是「每个包自己的构建说明书」。
 *
 * 四、一次根构建的完整流程（以 pnpm run build:plugins 为例）
 * ----------------------------------------------------------------------------
 *   1. 在项目根目录执行：
 *        tsdown --env.DSH_BUILD_FACE client
 *
 *   2. tsdown 找到并执行根 tsdown.config.ts 里的 defineConfig 函数，
 *      得到一份根配置：
 *        {
 *          workspace: ['vendor/cordis', 'packages/client/ui-sidebar', ..., 'apps/cli'],
 *          entry: '', outDir: 'lib', format: ['esm'], ...
 *        }
 *
 *   3. 因为配置里有 workspace，tsdown 不是只构建一个项目，而是对列表里的每个包目录：
 *        a. 进入这个目录，找它自己的 tsdown.config.ts；
 *        b. 导入包配置的默认导出。本项目的包配置导出的是 packageBuild(...) 返回的函数；
 *        c. 调用这个函数，把命令行选项对象传进去（其中 env.DSH_BUILD_FACE = 'client'）；
 *           packageBuild 根据 face 只返回「浏览器半边」的构建任务；
 *        d. 把根配置的默认值和包配置合并（包配置覆盖根默认值）；
 *        e. Rolldown 从 entry 读取源码，输出到 lib/client.js（或 lib/store.js）。
 *
 *   4. 有些包目录（例如 packages/client/web）没有自己的 tsdown.config.ts：
 *      它只能使用根默认配置，而根默认 entry 是空字符串 ''，
 *      tsdown 会把 entry 为空的配置过滤掉，所以这个包不会产生 JS 产物。
 *      （packages/client/web 只由 tsc 生成类型声明；apps/web 由 Vite 构建；
 *        bundles/web-app 只是 YAML 和依赖声明，不在这份 workspace 列表里。）
 *
 *   5. 换成 pnpm run build:host 时，命令行参数变为 --env.DSH_BUILD_FACE host：
 *      同一个流程跑一遍，但 packageBuild 只返回 Host 半边任务，
 *      于是产出 lib/index.js、vendor/cordis/lib/loader.js、apps/cli/lib/bin.js。
 *
 *   6. 单独构建某个包时（例如 pnpm --filter @dsh-mini/dsh-client-ui-slots run build）：
 *      pnpm 会进入这个包的目录执行它 package.json 里的 `tsdown`，
 *      tsdown 只读取这个包自己的 tsdown.config.ts（不会走根配置的 workspace 模式），
 *      而且命令行没有传 --env.DSH_BUILD_FACE，
 *      所以 packageBuild 会同时返回 Host 和浏览器两份任务，一次产出这个包的所有文件。
 *
 * 五、这个文件逐行在做什么
 * ----------------------------------------------------------------------------
 * - globSync：Node.js 自带的文件查找函数（Node 22+）。
 *   它按通配符找出所有包的 package.json 文件，返回相对路径。
 *   这里查两个位置（和 DSH 相同）：
 *     vendor/<包名>/package.json
 *     packages/<分类>/<包名>/package.json
 *   找不到 apps/cli，所以下面在 workspace 列表里显式加上 'apps/cli'。
 *
 * - { cwd: import.meta.dirname }：
 *   import.meta.dirname 是 ESM 里的「当前文件所在目录」的绝对路径，
 *   相当于 CommonJS 里的 __dirname。把它作为 cwd（查找起点），
 *   保证无论终端当前在哪个目录，glob 都从本配置文件所在的项目根目录开始查。
 *
 * - workspacePackageGlobs(...)：
 *   把 globSync 返回的 `packages\client\ui-sidebar\package.json` 这样的路径，
 *   转成 tsdown workspace 需要的包目录路径 `packages/client/ui-sidebar`，
 *   并把 Windows 反斜杠统一成正斜杠。实现见 scripts/workspace-package-globs.ts。
 *
 * - defineConfig((): UserConfig => { ... })：
 *   defineConfig 只是给 TypeScript 提供类型提示的辅助函数（webpack 里没有对应物）。
 *   这里传给它一个函数，tsdown 加载配置时会调用这个函数，把返回的对象当作配置；
 *   也可以用 `({ env }) => ...` 读取命令行传进来的 --env.* 环境变量。
 *
 * - workspace: [...packages, 'apps/cli']：
 *   告诉 tsdown 的 workspace 模式要去哪些包目录里找子配置。这就是整个多包构建的入口。
 *
 * - entry: ''：
 *   根默认入口设为空，表示「没有包级配置的包什么都不用构建」。
 *   如果这里不写空，tsdown 会把根配置当成一个真实构建任务，尝试找不存在的入口而报错。
 *
 * - outDir / format / fixedExtension / dts / clean：
 *   这些是根默认值，给没有包级配置的包兜底；真正参与构建的包都会在自己的
 *   browserBuild / hostBuild 配置里显式覆盖它们：
 *     outDir: 'lib'         输出到 lib 目录（类似 webpack output.path）
 *     format: ['esm']       输出 ES Module 语法（类似 webpack output.module）
 *     fixedExtension: false 输出保持 .js，不强制改成 .mjs
 *     dts: false            这里不生成 .d.ts；类型声明由各包 tsconfig.json 生成（pnpm run build:types）
 *     clean: false           不先清空 lib/；同一个包 lib/ 里可能有 client.js 和 index.js 两份产物，
 *                            清空会把另一半的产物删掉
 */
import { globSync } from 'node:fs'
import { defineConfig, type UserConfig } from 'tsdown'
import { workspacePackageGlobs } from './scripts/workspace-package-globs.ts'

export default defineConfig((): UserConfig => {
  // 第一步：从项目根目录找出所有要参与 tsdown 构建的包（vendor 和 packages 下的包）。
  // globSync 返回的是 package.json 的路径，例如：
  //   ['vendor\\cordis\\package.json', 'packages\\client\\ui-sidebar\\package.json', ...]
  // 这里的 import.meta.dirname 就是 tsdown.config.ts 所在的目录（项目根目录）。
  const manifests = globSync(
    [
      'vendor/*/package.json',
      'packages/*/*/package.json',
    ],
    { cwd: import.meta.dirname },
  )

  // 第二步：把 package.json 路径转成包目录路径，得到：
  //   ['vendor/cordis', 'packages/client/ui-sidebar', ...]
  const packages = workspacePackageGlobs(manifests)

  // 第三步：返回根配置。
  return {
    // workspace 模式：tsdown 会依次进入这些目录，加载每个包自己的 tsdown.config.ts。
    // apps/cli 不在 packages/<分类>/<包名> 下，所以单独加进来。
    workspace: [...packages, 'apps/cli'],

    // 以下都是根默认配置，只对「没有自己 tsdown.config.ts 的包」生效。
    // entry 为空字符串时，tsdown 会把这类包当作没有构建任务并跳过（见文件开头流程第 4 步）。
    entry: '',
    outDir: 'lib',
    format: ['esm'],
    fixedExtension: false,
    dts: false,
    clean: false,
  }
})
