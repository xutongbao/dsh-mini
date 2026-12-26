/**
 * cordis（迷你 Cordis 框架）的包级构建配置。
 * 输出 lib/index.js。
 *
 * 单独构建：pnpm --filter @dsh-mini/cordis run build
 */
import { hostBuild } from '../../scripts/tsdown-presets.ts'

export default hostBuild({
  name: 'host-cordis',
  packageDir: import.meta.dirname,
  source: 'src/index.ts',
  entryName: 'index',
})
