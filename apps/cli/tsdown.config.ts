/**
 * apps/cli（Host 启动入口）的包级构建配置。
 * 输出 lib/main.js。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh run build
 */
import { hostBuild } from '../../scripts/tsdown-presets.ts'

export default hostBuild({
  name: 'host-cli',
  packageDir: import.meta.dirname,
  source: 'src/main.ts',
  entryName: 'main',
})
