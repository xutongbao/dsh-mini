/**
 * ui-plugin-manager 的包级构建配置：只有浏览器半边。
 * 输出 lib/client.js。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-client-ui-plugin-manager run build
 */
import { browserBuild } from '../../../scripts/tsdown-presets.ts'

export default browserBuild({
  packageDir: import.meta.dirname,
  source: 'src/client/index.tsx',
})
