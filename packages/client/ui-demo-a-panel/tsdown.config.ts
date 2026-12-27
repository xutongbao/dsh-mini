/**
 * ui-demo-a-panel 的包级构建配置：Host 空入口 + 浏览器半边。
 *   - src/index.ts        → lib/index.js（Host 半边：空的 apply，让 Loader 按包名加载）
 *   - src/client/index.tsx → lib/client.js
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-client-ui-demo-a-panel run build
 */
import { browserBuild, hostBuild } from '../../../scripts/tsdown-presets.ts'

export default [
  hostBuild({
    name: 'host-ui-demo-a-panel',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
  browserBuild({
    packageDir: import.meta.dirname,
    source: 'src/client/index.tsx',
  }),
]
