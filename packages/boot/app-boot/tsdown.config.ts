/**
 * app-boot 的包级构建配置：只有 Host 半边。
 * 输出 lib/index.js（类型声明由 tsc -b tsconfig.types.json 输出到 lib/types/）。
 *
 * 根构建（tsdown workspace 模式）会进入本目录读取本配置，packageBuild 按
 * --env.DSH_BUILD_FACE 只返回 host 或 client 半边；单包构建不带 face，返回全部产物。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-app-boot run build
 */
import { hostBuild, packageBuild } from '../../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: hostBuild({
    name: 'host-app-boot',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
})
