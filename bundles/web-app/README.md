# @dsh-mini/dsh-web-app（bundles/web-app）

Web 应用插件组合包（对应 DSH `packages/bundle/web-app` 的精简版）。

## 职责

- `cordis.patch.yml`：Web 层插件清单，覆盖基础层配置并插入 Host / 浏览器插件；`package.json` 的 `dsh.bundle.patch` 声明这个补丁文件，profile 的 `package.json`（默认 `~/.dsh-mini/profiles/web/package.json`）里的 `dsh.profile.bundles` 通过包名 `@dsh-mini/dsh-web-app` 引用它；
- `package.json` 的 `dependencies`：声明这个 Web 应用用到的所有插件包（`workspace:*`）。pnpm install 后这些包会链接到 `bundles/web-app/node_modules`，迷你 Loader（`@dsh-mini/cordis/loader`）在产物模式下从 `bundles/web-app/package.json` 出发按包名解析插件包，和 DSH 从 profile 的 `node_modules` 解析插件一致（第三方插件则由 profile 的 `package.json` 这个更靠前的解析基准提供）。

### 新手对照：这里的依赖为什么不是从 npm 下载的？

普通 SPA 的 `package.json` 里写 `"react": "^19.x"`，`pnpm install` 会去 npm 下载 react 到 `node_modules`；代码里的 `import React from 'react'` 在构建时由 Vite 解析。

这里每一项依赖都写成 `"workspace:*"`，意思是「使用同一个 pnpm workspace 里的本仓库包」。`pnpm install` 不会访问 npm 下载它们，而是在 `bundles/web-app/node_modules/@dsh-mini/...` 建一个指向 `packages/...` 的链接（符号链接）。所以迷你 Loader 按包名解析时，找到的都是本仓库自己的包目录和构建产物；DSH 里由 profile 的 `node_modules` 安装的第三方插件，在 mini 里通过 `pnpm dsh-mini plugin --profile web add <包>` 安装到 profile 的 `node_modules`（默认 `~/.dsh-mini/profiles/web/node_modules`），由更靠前的解析基准提供。

补充：`workspace:*` 在发布时会改写成精确版本（如 `"0.1.0"`）；而引用 vendor 包 `@dsh-mini/cordis` 的包写的是 `"workspace:~"`，发布时会改写成 `"~0.1.0"`。两种写法本地都是链接到本仓库包，区别只在发布后的版本范围，完整说明见 [doc/37-pnpm-workspace协议新手教程.md](../../doc/37-pnpm-workspace协议新手教程.md)。

开发模式（`pnpm run dev`）连这个链接都不经过：tsx 直接读 `tsconfig.base.json` 的 `paths`（根 `tsconfig.json` 通过 `extends` 继承它），把包名映射到各包的 `src/index.ts`。

## 使用

新增 Web 插件时：

1. 在 `cordis.patch.yml` 里加插件行；
2. 在 `package.json` 的 `dependencies` 里加上对应包名（`workspace:*`）；
3. 重新运行 `pnpm install`；
4. 开发模式（`pnpm run dev`）下，迷你 Loader 按 `tsconfig.base.json` 的 `paths` 把包名解析到 `src` 目录；在 `paths` 手写区给新包加一条根别名（例如 `"@dsh-mini/dsh-client-ui-my-panel": ["./packages/client/ui-my-panel/src"]`）。`/client` 子路径由通配符 `@dsh-mini/dsh-client-*/client` 统一覆盖；标准包名 `@dsh-mini/dsh-<目录名>` 的根别名由 `pnpm run gen:tsconfig-paths` 自动生成，`pnpm run verify:tsconfig-paths` 会检查是否有包漏写。同时记得把新包加进 `tsconfig.client.json`（或 `tsconfig.host.json`）的 `references`。

## 已知限制

- 启动时从 dsh-mini home 下的 profile（默认 `~/.dsh-mini/profiles/<名字>/`，可用 `DSH_MINI_HOME` 覆盖）读取组合包列表；首次启动 `web` 会自动初始化模板；内置组合包仍从仓库 `bundles/` 查找，安装锚点解析尚未改造。
