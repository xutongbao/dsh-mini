/**
 * apps/cli（Host 启动入口）的包级构建配置。
 * 输出 lib/main.js。
 *
 * 根构建（tsdown workspace 模式）会进入本目录读取本配置，packageBuild 按
 * --env.DSH_BUILD_FACE 只返回 host 或 client 半边；单包构建不带 face，返回全部产物。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh run build
 */
import { hostBuild, packageBuild } from '../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: hostBuild({
    name: 'host-cli',
    packageDir: import.meta.dirname,
    source: 'src/main.ts',
    entryName: 'main',
  }),
})
