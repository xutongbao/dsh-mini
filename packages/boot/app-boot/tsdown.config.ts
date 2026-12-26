/**
 * app-boot 的包级构建配置：只有 Host 半边。
 * 输出 lib/index.js（类型声明由 tsc -b tsconfig.types.json 输出到 lib/types/）。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-app-boot run build
 */
import { hostBuild } from '../../../scripts/tsdown-presets.ts'

export default hostBuild({
  name: 'host-app-boot',
  packageDir: import.meta.dirname,
  source: 'src/index.ts',
  entryName: 'index',
})
