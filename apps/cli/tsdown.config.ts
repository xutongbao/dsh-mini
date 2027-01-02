/**
 * apps/cli（Host 启动入口）的包级构建配置。
 * 只输出一份 Host 产物：
 *   - src/bin.ts → lib/bin.js（package.json 的 bin.dsh-mini 指向它，也是唯一的命令行入口）
 *
 * 和 DSH 一样，CLI 不再保留 main.ts / lib/main.js 兼容入口；启动 Host 统一走
 * `dsh-mini --profile <名字>`（或简写 `dsh-mini <名字>`）。
 *
 * 根构建（tsdown workspace 模式）会进入本目录读取本配置，packageBuild 按
 * --env.DSH_BUILD_FACE 只返回 host 或 client 半边；单包构建不带 face，返回全部产物。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh run build
 */
import { hostBuild, packageBuild } from '../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: hostBuild({
    name: 'host-cli-bin',
    packageDir: import.meta.dirname,
    source: 'src/bin.ts',
    entryName: 'bin',
  }),
})
