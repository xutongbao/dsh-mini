/**
 * host-webserver 的包级构建配置：只有 Host 半边。
 * 输出 lib/index.js。
 *
 * 只有 host、没有 client 任务：
 *   - pnpm run build:host（--env.DSH_BUILD_FACE host）会执行这个 hostBuild 任务；
 *   - pnpm run build:plugins（client 阶段）这里返回空数组，合并根默认 entry: '' 后被跳过；
 *   - 单包构建 pnpm --filter @dsh-mini/dsh-host-webserver run build 不带 face，正常构建。
 */
import { hostBuild, packageBuild } from '../../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: hostBuild({
    name: 'host-webserver',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
})
