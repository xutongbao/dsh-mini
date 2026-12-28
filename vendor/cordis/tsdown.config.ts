/**
 * cordis（迷你 Cordis 框架）的包级构建配置：两个 Host 入口。
 *   - src/index.ts  → lib/index.js（createContext，Host 和浏览器共用）
 *   - src/loader.ts → lib/loader.js（迷你 Loader，只给 Host 用）
 *
 * loader.ts 单独作为一个入口、不放在 src/index.ts 里重新导出：
 * 浏览器打包 boot.ts 时只引入 lib/index.js，不会把 Node 的 fs/module/path 带进浏览器。
 *
 * 一个包有多个 Host 产物时，host 写成一个数组：根构建的 --env.DSH_BUILD_FACE host
 * 阶段会返回这两个 hostBuild 任务；client 阶段没有浏览器任务，这个包会被跳过。
 * 单独构建 pnpm --filter @dsh-mini/cordis run build 没有 face，同样构建这两份。
 */
import { hostBuild, packageBuild } from '../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: [
    hostBuild({
      name: 'host-cordis',
      packageDir: import.meta.dirname,
      source: 'src/index.ts',
      entryName: 'index',
    }),
    hostBuild({
      name: 'host-cordis-loader',
      packageDir: import.meta.dirname,
      source: 'src/loader.ts',
      entryName: 'loader',
    }),
  ],
})
