/**
 * ui-react 的包级构建配置：只有浏览器半边。
 * 输出 lib/client.js（提供共享 React 服务的插件）。
 *
 * 注意：共享 React 本体（/assets/react.js）由 apps/web 的 Vite 构建
 * 从同包的 src/react-entry.ts 打包，不在这里产出。
 *
 * 单独构建：pnpm --filter @dsh-mini/dsh-client-ui-react run build
 */
import { browserBuild } from '../../../scripts/tsdown-presets.ts'

export default browserBuild({
  packageDir: import.meta.dirname,
  source: 'src/client/index.ts',
})
