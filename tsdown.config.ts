/**
 * 插件打包入口：运行 `npm run build:plugins`（或 tsdown）时执行。
 *
 * 扫描 src/plugins/*，找出有 client.tsx / client.ts 的浏览器插件，
 * 每个插件单独打包成 src/plugins/<id>/lib/client.js。
 * 每个插件单独一份配置，避免多个插件共享 chunk——浏览器加载插件时是一个个 <script> 加载的。
 */
import { existsSync, readdirSync } from 'node:fs'
import { defineConfig } from 'tsdown'
import { clientBundle } from './scripts/tsdown.client.ts'

const pluginIds = readdirSync('src/plugins').filter((id) =>
  existsSync(`src/plugins/${id}/client.tsx`) || existsSync(`src/plugins/${id}/client.ts`),
)

export default defineConfig(pluginIds.map((id) => clientBundle(id)))
