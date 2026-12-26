/**
 * client-modules 的包级构建配置：只有 Host 半边。
 * 输出 lib/index.js。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-client-modules run build
 */
import { hostBuild } from '../../../scripts/tsdown-presets.ts'

export default hostBuild({
  name: 'host-client-modules',
  packageDir: import.meta.dirname,
  source: 'src/index.ts',
  entryName: 'index',
})
