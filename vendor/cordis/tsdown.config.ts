/**
 * cordis（迷你 Cordis 框架）的包级构建配置：两个 Host 入口。
 *   - src/index.ts  → lib/index.js（createContext，Host 和浏览器共用）
 *   - src/loader.ts → lib/loader.js（迷你 Loader，只给 Host 用）
 *
 * loader.ts 单独作为一个入口、不放在 src/index.ts 里重新导出：
 * 浏览器打包 boot.ts 时只引入 lib/index.js，不会把 Node 的 fs/module/path 带进浏览器。
 *
 * 单独构建：pnpm --filter @dsh-mini/cordis run build
 */
import { hostBuild } from '../../scripts/tsdown-presets.ts'

export default [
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
]
