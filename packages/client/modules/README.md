# @dsh-mini/dsh-client-modules

Host 半边插件：从迷你 Loader 已加载的插件里生成浏览器插件名单（对应 DSH `@deepseek-ai/dsh-client-modules` 的 Node 半边）。

## 职责

1. 读取迷你 Loader 的插件条目（`loader` 服务，对应 DSH 的 `ctx.loader.entries()`）；
2. 每个条目里已经有 Loader 解析模块时找到的包目录和 `package.json`；
3. 筛出声明了 `dsh.client` 且 `platform: 'web'` 的包，整理成浏览器名单；
4. 提供 `browserManifest` 服务，交给 `host-webserver` 写进页面。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`（由 `src/index.ts` 构建，只有 Host 半边）。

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

- `@dsh-mini/cordis`：`peerDependencies` + `devDependencies`，类型上用到 `PluginScope`，类型上还用到同包的 `@dsh-mini/cordis/loader` 子路径（`Loader`、`PackageJson`）；
- `node:path`。

## 实现要点

- `inject = ['loader']`，`loader` 由 CLI 在加载插件前提供；
- Loader 会跳过 `disabled: true` 的行和加载失败的行，所以 `loader.entries()` 里只有可用插件；
- 按插件包 `dsh.client` 字段生成浏览器名单，`entry.packageJson` 和 `entry.packageDir` 直接来自 Loader，不再重新找包；
- `mini.toggleable` 标记决定插件是否允许在「插件」页面启停；
- 浏览器入口读 `exports["./client"]`（兼容旧的 `dsh.client.entry`），拼出磁盘上的 `lib/client.js` 路径。

## 已知限制

- 依赖 Loader 已经解析好每个插件包；如果以后要支持运行时动态加载/卸载插件，需要让 `client-modules` 监听 Loader 条目变化并重新生成名单。
- Loader 的解析基准目前是 profile 的 `package.json`（位于 dsh-mini home 下，默认 `~/.dsh-mini/profiles/<名字>/`，可用 `DSH_MINI_HOME` 覆盖）和 `bundles/web-app/package.json`（内置插件）；内置组合包和前端资源的安装锚点解析还没改造。
