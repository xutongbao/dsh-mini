/**
 * client-hmr 的包级构建配置：一个包同时有 Host 半边和浏览器半边。
 * 输出 lib/index.js（Host）和 lib/client.js（浏览器）。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-client-hmr run build
 */
import { browserBuild, hostBuild } from '../../../scripts/tsdown-presets.ts'

export default [
  hostBuild({
    name: 'host-client-hmr',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
  browserBuild({
    name: 'client-hmr',
    packageDir: import.meta.dirname,
    source: 'src/client/index.ts',
    entryName: 'client',
  }),
]
