/**
 * ui-sidebar 的包级构建配置：Host 空入口 + 浏览器半边。
 *   - src/index.ts        → lib/index.js（Host 半边：空的 apply，让 Loader 按包名加载）
 *   - src/client/index.tsx → lib/client.js
 *
 * 这个文件什么时候被用到？
 * ----------------------------------------------------------------------------
 * 1. 根目录执行 pnpm run build:host / build:plugins 时：
 *    根 tsdown.config.ts 用 workspace 模式进入本目录，加载这个文件。
 *    本文件默认导出的是 packageBuild(...) 返回的函数，tsdown 会调用它并传入
 *    { env: { DSH_BUILD_FACE: 'host' 或 'client' } }，于是只执行其中一半任务。
 * 2. 单独构建：pnpm --filter @dsh-mini/dsh-client-ui-sidebar run build
 *    这时没有 --env.DSH_BUILD_FACE，packageBuild 会同时返回 host 和 client 两份任务。
 *
 * packageDir 传 import.meta.dirname（当前配置文件所在目录的绝对路径，类似 __dirname），
 * 这样入口和输出路径都固定指向 ui-sidebar 包自己，不受终端当前目录影响。
 * 具体的输出格式、外部依赖、JSX 转换等选项在 scripts/tsdown-presets.ts 里。
 */
import { browserBuild, hostBuild, packageBuild } from '../../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: hostBuild({
    name: 'host-ui-sidebar',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
  client: browserBuild({
    packageDir: import.meta.dirname,
    source: 'src/client/index.tsx',
  }),
})
