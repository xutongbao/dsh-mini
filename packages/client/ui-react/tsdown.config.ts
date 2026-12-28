/**
 * ui-react 的包级构建配置：一个包有两份 Host/浏览器产物。
 *   - src/index.ts       → lib/index.js（Host 半边：空的 apply，让 Loader 按包名加载）
 *   - src/client/index.ts → lib/client.js（浏览器半边：提供共享 React 服务）
 *
 * 注意：共享 React 本体（/assets/react.js）由 apps/web 的 Vite 构建
 * 从同包的 src/react-entry.ts 打包，不在这里产出。
 *
 * 根构建（tsdown workspace 模式）会进入本目录读取本配置，packageBuild 按
 * --env.DSH_BUILD_FACE 只返回 host 或 client 半边；单包构建不带 face，返回全部产物。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-client-ui-react run build
 */
import { browserBuild, hostBuild, packageBuild } from '../../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: hostBuild({
    name: 'host-ui-react',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
  client: browserBuild({
    packageDir: import.meta.dirname,
    source: 'src/client/index.ts',
  }),
})
