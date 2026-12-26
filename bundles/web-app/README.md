# @dsh-mini/dsh-web-app（bundles/web-app）

Web 应用插件组合包（对应 DSH `packages/bundle/web-app` 的精简版）。

## 职责

- `cordis.patch.yml`：Web 层插件清单，覆盖基础层配置并插入 Host / 浏览器插件；
- `package.json` 的 `dependencies`：声明这个 Web 应用用到的所有插件包（`workspace:*`）。pnpm install 后这些包会链接到 `bundles/web-app/node_modules`，`@dsh-mini/dsh-app-boot` 的 `findPackage` 就从这里按包名解析插件包，和 DSH 从 profile 的 `node_modules` 解析插件一致。

## 使用

新增 Web 插件时：

1. 在 `cordis.patch.yml` 里加插件行；
2. 在 `package.json` 的 `dependencies` 里加上对应包名（`workspace:*`）；
3. 重新运行 `pnpm install`。

## 已知限制

- 还没有 DSH 的 `dsh.bundle.patch` 声明和 profile 组合机制，YAML 路径仍由 `apps/cli/src/main.ts` 直接列出。
