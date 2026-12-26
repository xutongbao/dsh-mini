# @dsh-mini/dsh-client-modules

Host 半边插件：扫描插件包，生成浏览器插件名单（对应 DSH `@deepseek-ai/dsh-client-modules` 的 Node 半边）。

## 职责

1. 读取最终插件配置列表（`hostRows` 服务）；
2. 按包名找到插件包并读取 `package.json`；
3. 筛出声明了 `dsh.client` 且 `platform: 'web'` 的包，整理成浏览器名单；
4. 提供 `browserManifest` 服务，交给 `host-webserver` 写进页面。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`（由 `src/index.ts` 构建，仅 Host 半边）。

`browserManifest` 的结构：

```ts
{
  plugins: [{ id, name, url, toggleable }, ...] // 写进 window.__DSH_BOOT__
  files: Map<id, 文件的绝对路径>                // host-webserver 读取 client.js 用
}
```

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-modules run build
```

## 依赖

- `@dsh-mini/cordis`：`peerDependencies` + `devDependencies`（只用到 `PluginScope` 类型）；
- `@dsh-mini/dsh-app-boot`：`dependencies`（`workspace:*`），运行时用到 `clientEntryOf`、`findPackage`，类型上用到 `PluginRow`；
- `node:path`。

## 实现要点

- `inject = ['hostRows']`，`hostRows` 由 CLI 在启动前提供；
- 跳过 `disabled: true` 的行，按插件包 `dsh.client` 字段生成浏览器名单；
- `mini.toggleable` 标记决定插件是否允许在「插件」页面启停。

## 已知限制

- 通过 `@dsh-mini/dsh-app-boot` 的 `findPackage` 从 `bundles/web-app/package.json` 声明的依赖里按包名解析插件包，和 DSH 一样走 Node 的模块解析（`node_modules` 软链接到真实包目录）。
