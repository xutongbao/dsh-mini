/**
 * ui-slots 的包级构建配置：一个包有三份产物。
 *   - src/index.ts        → lib/index.js（Host 半边：空的 apply，让 Loader 按包名加载）
 *   - src/client/index.ts → lib/client.js（槽位服务插件）
 *   - src/client/store.ts → lib/store.js（槽位共享实现，对应浏览器地址 /shared/store.js）
 *
 * 一个包有多个浏览器产物时，client 写成一个数组：根构建进入本目录读取配置后，
 * packageBuild 会按 --env.DSH_BUILD_FACE 决定返回哪些任务：
 *   - client 阶段返回下面两个 browserBuild 任务（lib/client.js 和 lib/store.js）；
 *   - host 阶段返回上面的 hostBuild 任务（lib/index.js）；
 *   - 单包 pnpm --filter @dsh-mini/dsh-client-ui-slots run build 不带 face，三份一起构建。
 */
import { browserBuild, hostBuild, packageBuild } from '../../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: hostBuild({
    name: 'host-ui-slots',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
  client: [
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
  ],
})
