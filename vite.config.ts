/**
 * Web 外壳的 Vite 配置（对应 DSH apps/web/vite.config.ts 的简化版）。
 *
 * 只负责构建 src/web/index.html + boot.ts + styles.css，产物放到 dist/web。
 * 插件 bundle 不经过 Vite，而是由 tsdown 单独打包成 lib/client.js，运行时再加载。
 * 和真实 DSH 一样，这个外壳本身不 import React。
 */
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'src/web',
  base: '/',
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
    target: 'es2022',
  },
})
