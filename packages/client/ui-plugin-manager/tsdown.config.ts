/**
 * ui-plugin-manager 的包级构建配置：Host 空入口 + 浏览器半边。
 *   - src/index.ts        → lib/index.js（Host 半边：空的 apply，让 Loader 按包名加载）
 *   - src/client/index.tsx → lib/client.js
 *
 * 根构建（tsdown workspace 模式）会进入本目录读取本配置，packageBuild 按
 * --env.DSH_BUILD_FACE 只返回 host 或 client 半边；单包构建不带 face，返回全部产物。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-client-ui-plugin-manager run build
 */
import { browserBuild, hostBuild, packageBuild } from '../../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: hostBuild({
    name: 'host-ui-plugin-manager',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
  client: browserBuild({
    packageDir: import.meta.dirname,
    source: 'src/client/index.tsx',
  }),
})
