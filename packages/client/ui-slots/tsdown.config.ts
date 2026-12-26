/**
 * ui-slots 的包级构建配置：一个包有两份浏览器产物。
 *   - src/client/index.ts → lib/client.js（槽位服务插件）
 *   - src/client/store.ts  → lib/store.js（槽位共享实现，对应浏览器地址 /shared/store.js）
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-client-ui-slots run build
 */
import { browserBuild } from '../../../scripts/tsdown-presets.ts'

export default [
  browserBuild({
    name: 'client-ui-slots',
    packageDir: import.meta.dirname,
    source: 'src/client/index.ts',
    entryName: 'client',
  }),
  browserBuild({
    name: 'shared-ui-slots-store',
    packageDir: import.meta.dirname,
    source: 'src/client/store.ts',
    entryName: 'store',
  }),
]
