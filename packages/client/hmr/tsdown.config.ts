/**
 * client-hmr 的包级构建配置：一个包同时有 Host 半边和浏览器半边。
 * 输出 lib/index.js（Host）和 lib/client.js（浏览器）。
 *
 * 根构建（tsdown workspace 模式）会进入本目录读取本配置，packageBuild 按
 * --env.DSH_BUILD_FACE 只返回 host 或 client 半边；单包构建不带 face，返回全部产物。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-client-hmr run build
 */
import { browserBuild, hostBuild, packageBuild } from '../../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: hostBuild({
    name: 'host-client-hmr',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
  client: browserBuild({
    name: 'client-hmr',
    packageDir: import.meta.dirname,
    source: 'src/client/index.ts',
    entryName: 'client',
  }),
})
