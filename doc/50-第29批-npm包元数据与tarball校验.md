# 第 29 批：npm 包元数据与 tarball 校验

对应计划：[48-对齐DSH发布能力分批计划.md](48-对齐DSH发布能力分批计划.md) 第 29 批。

这一批还没有改运行逻辑，也没有真正上传 npm。目标是理解：
**一个 workspace 里的本地包，要变成可以发给别人的 npm tarball，需要哪些字段、文件，以及怎么自动检查。**

---

## 一、先理解 npm tarball 是什么

平时在普通 Vite/React 项目里，你写 `npm install react`，npm 会从 registry 下载一个压缩包并解压到 `node_modules/react`。
这个压缩包就是 **npm tarball**，文件名类似：

```text
react-19.x.x.tgz
```

它里面固定有一个 `package/` 目录：

```text
package/
  package.json    ← 包清单（可能和源码里的 package.json 不完全一样）
  README.md
  LICENSE
  lib/index.js
  lib/types/index.d.ts
  ...
```

`pnpm pack` 做的事情就是：按照 `package.json` 的 `files` 等规则，把当前包目录挑出要发布的文件，打成 `.tgz` 放到本地磁盘。
**它不会联网，也不会发布**；`npm publish` 才是上传。

---

## 二、包清单里补了哪些字段

### 1. `license` 和根目录 `LICENSE`

所有 18 个工作区包和示例包都加上：

```json
"license": "MIT"
```

仓库根目录新增 `LICENSE`（MIT 许可证全文）。

有趣的现象：`pnpm pack` 给 workspace 包打包时，会**自动把仓库根目录的 `LICENSE` 放进 tarball**：

```text
package/
  LICENSE
  package.json
  README.md
  ...
```

但 `examples/third-party-panel` 不在 pnpm workspace 里，打包时不会自动继承根目录的 `LICENSE`，
所以在 `examples/third-party-panel/` 里也放了一份 `LICENSE`，保证它的 tarball 同样包含许可证文件。

### 2. `repository`

每个包补上：

```json
"repository": {
  "type": "git",
  "url": "git+https://github.com/xutongbao/dsh-mini.git",
  "directory": "packages/client/ui-slots"
}
```

- `url`：源码仓库地址；
- `directory`：这个包在仓库里的子目录。

作用是让 npm 页面能链接回源码，也方便以后 npm provenance 等工具定位源码目录；DSH 的每个包也都有这个字段。
根 `package.json` 本身是 `private: true` 的私有根包，不发布，所以没有加 `repository`。

### 3. `engines.node`

根 `package.json` 和 `apps/cli/package.json` 补上：

```json
"engines": {
  "node": ">=22.18.0"
}
```

README 里写的最低环境要求是 Node.js 22.18+，这里用机器可读的格式再声明一次。
DSH 声明的是：

```json
"node": "^24.22.3 || >=26.13.1"
```

因为 DSH 只支持较新的 Node；mini 的学习环境要求更低，因此写成 `>=22.18.0`。

### 4. `files` 显式列出 `lib/index.js`

之前 `ui-demo-panel`、`ui-slots` 等包：

```json
"files": [
  "lib/client.js",
  "lib/types/**/*.d.ts",
  "src"
]
```

它们的 `main` / `exports["."]` 指向 `lib/index.js`，但 `files` 里没写。
npm 打包时会因为「`main` 指向的文件必须包含」而隐式把 `lib/index.js` 加进去，但这是隐式行为。
这一批把所有这类包的 `files` 改成显式写法：

```json
"files": [
  "lib/index.js",
  "lib/client.js",
  "lib/store.js",
  "lib/types/**/*.d.ts",
  "src"
]
```

以后即使改了 `main` 或打包工具行为，也不会悄悄漏文件。

### 5. 示例包补齐发布字段

`examples/third-party-panel/package.json` 新增：

```json
"license": "MIT",
"repository": {
  "type": "git",
  "url": "git+https://github.com/xutongbao/dsh-mini.git",
  "directory": "examples/third-party-panel"
},
"files": [
  "lib",
  "cordis.patch.yml",
  "README.md"
],
"publishConfig": {
  "access": "public"
}
```

并新增了 [examples/third-party-panel/README.md](../examples/third-party-panel/README.md) 和 `LICENSE`。
同时 `bundles/base/README.md` 也补上了，现在所有包都有 README。

---

## 三、修复 `@dsh-mini/dsh-client-web` 的 `./services` 导出

### 问题是什么

`packages/client/web/src/services.ts` 里只有接口和 `declare module '@dsh-mini/cordis'` 类型增强：

```ts
export interface PluginInfo { ... }
export interface PluginControlService { ... }
declare module '@dsh-mini/cordis' {
  interface ServiceMap {
    pluginControl: PluginControlService
    appRuntime: AppRuntimeService
  }
}
```

它**没有任何运行时代码**。但原来的 `package.json` 写的是：

```json
"./services": {
  "types": "./lib/types/services.d.ts",
  "default": "./src/services.ts"
}
```

- TypeScript 做 `import type` 时读 `types` 条件，没问题；
- 但如果运行时真的 `import '@dsh-mini/dsh-client-web/services'`，Node 会去找 `default`，拿到 `src/services.ts` 这个 TypeScript 源文件，普通 Node 不能直接执行它。

### 这一批怎么改

只保留 `types` 条件：

```json
"./services": {
  "types": "./lib/types/services.d.ts"
}
```

这样：
- `import type { PluginInfo } from '@dsh-mini/dsh-client-web/services'` 照常工作；
- 运行时解析这个子路径会明确失败（因为它本来就没有运行时内容）。

在临时消费工程里用 `moduleResolution: "NodeNext"`、`skipLibCheck: false` 做了类型检查，确认类型导入正常。

---

## 四、新增的三个脚本

### 1. `pnpm run clean`

文件：[scripts/clean.ts](../scripts/clean.ts)

清理构建产物，避免旧文件混进 tarball。删除：

1. 所有 workspace 包的 `lib/`（例如 `packages/client/ui-slots/lib`、`apps/cli/lib`）；
2. `apps/web/dist/`（Vite 输出）；
3. 根目录 `dist/`（`pack:all` 的输出目录）；
4. 仓库里所有 `*.tsbuildinfo`（TypeScript 增量缓存）。

不会删除：

- `node_modules/`（包括 `profiles/web/node_modules` 里安装的第三方插件）；
- `examples/third-party-panel/lib/`（示例包直接提交的产物），因为它不是 workspace 包。

执行示例：

```text
$ pnpm run clean
[clean] 已删除 18 项：
  - apps/cli/lib
  - apps/web/dist
  - packages/boot/app-boot/lib
  ...
  - tsconfig.client.tsbuildinfo
  - tsconfig.host.tsbuildinfo
  - vendor/cordis/lib
[clean] 完成；下一步可以运行 pnpm run build 重新构建
```

### 2. `pnpm run pack:all`

文件：[scripts/pack-all.ts](../scripts/pack-all.ts)

做的事情：

1. 检查构建产物是否存在（例如各包 `main` 指向的文件、`apps/web/dist/index.html`），没构建就提示先运行 `pnpm run build`；
2. 清空并创建 `dist/npm/`；
3. 用一条 pnpm 命令递归打包所有 workspace 包：

   ```bash
   pnpm pack --recursive --workspace-concurrency=1 \
     --filter=./apps/cli --filter=./apps/web ... \
     --pack-destination dist/npm
   ```

4. 再单独在 `examples/third-party-panel/` 里执行 `pnpm pack`；
5. 检查 19 个期望的 tarball 是否都生成（18 个工作区包 + 1 个示例包）。

执行后 `dist/npm/` 里有：

```text
dsh-mini-cordis-0.1.0.tgz
dsh-mini-dsh-0.1.0.tgz
dsh-mini-dsh-app-boot-0.1.0.tgz
dsh-mini-dsh-base-0.1.0.tgz
dsh-mini-dsh-client-hmr-0.1.0.tgz
dsh-mini-dsh-client-modules-0.1.0.tgz
dsh-mini-dsh-client-ui-demo-a-panel-0.1.0.tgz
dsh-mini-dsh-client-ui-demo-panel-0.1.0.tgz
dsh-mini-dsh-client-ui-layout-0.1.0.tgz
dsh-mini-dsh-client-ui-plugin-manager-0.1.0.tgz
dsh-mini-dsh-client-ui-react-0.1.0.tgz
dsh-mini-dsh-client-ui-renderer-0.1.0.tgz
dsh-mini-dsh-client-ui-sidebar-0.1.0.tgz
dsh-mini-dsh-client-ui-slots-0.1.0.tgz
dsh-mini-dsh-client-web-0.1.0.tgz
dsh-mini-dsh-host-webserver-0.1.0.tgz
dsh-mini-dsh-web-app-0.1.0.tgz
dsh-mini-dsh-web-frontend-0.1.0.tgz
dsh-mini-example-panel-0.1.0.tgz
```

`dist/` 已加入 `.gitignore`，不会被提交。

### 3. `pnpm run verify:packs`

文件：[scripts/verify-packs.ts](../scripts/verify-packs.ts)

读取 `dist/npm/` 中的每个 `.tgz`（不是读源码目录），检查：

1. `package/package.json` 里有 `name`、`version`，`license` 是 `MIT`；
2. tarball 内有 `package/package.json`、`package/README.md`、`package/LICENSE`；
3. `main`、`types`、`bin`、`exports` 里声明的每个目标文件都真实存在：
   - 普通路径精确匹配，例如 `exports["."].default: "./lib/index.js"` 要求存在 `package/lib/index.js`；
   - 通配路径（如 `./src/*`、`./dist/*`）只要 tarball 里有任意匹配文件即可；
4. `package.json` 里不再残留 `workspace:`（打包时 pnpm 应已改写成 `0.1.0` / `~0.1.0`）；
5. tarball 里没有 `node_modules/` 和 `*.tsbuildinfo`。

脚本用系统的 `tar` 命令读 tarball：

- `tar -tzf <文件>` 列出包内文件；
- `tar -xOzf <文件> package/package.json` 直接打印包内清单。

Windows 上盘符路径 `D:\...` 里的冒号会被 tar 当成远程主机，所以脚本先 `cwd` 切到 tarball 所在目录，只传文件名。

执行结果示例：

```text
[verify:packs] OK   dsh-mini-cordis-0.1.0.tgz  (@dsh-mini/cordis@0.1.0)
[verify:packs] OK   dsh-mini-dsh-0.1.0.tgz  (@dsh-mini/dsh@0.1.0)
...
[verify:packs] OK   dsh-mini-example-panel-0.1.0.tgz  (dsh-mini-example-panel@0.1.0)
[verify:packs] 全部通过：共检查 19 个 tarball
```

---

## 五、共用包目录扫描

新增 [scripts/workspace-packages.ts](../scripts/workspace-packages.ts)，按 `pnpm-workspace.yaml` 的规则扫描：

- `packages/<分类>/<包名>/package.json`
- `apps/<包名>/package.json`
- `vendor/<包名>/package.json`
- `bundles/<包名>/package.json`

`check-versions.ts`、`clean.ts`、`pack-all.ts` 共用这个扫描结果，避免以后新增目录类型时漏改。

---

## 六、验收结果

| 检查 | 结果 |
| --- | --- |
| `pnpm run clean && pnpm run build && pnpm run check:versions` | 通过，18 个包版本都是 `0.1.0` |
| `pnpm run pack:all` | 生成 19 个 tarball 到 `dist/npm/` |
| `pnpm run verify:packs` | 19 个 tarball 全部通过 |
| `pnpm run typecheck` | 通过 |
| 临时消费工程 `npm install` 若干 tarball | 成功 |
| 临时工程运行时 `import` | `cordis`、`cordis/loader`、`dsh-app-boot`、`dsh-client-ui-slots`、`dsh-client-ui-sidebar`、`dsh-host-webserver`、示例包及其 `/client` 均正常；`@dsh-mini/dsh-client-ui-slots/client` 解析到 `lib/client.js` |
| 临时工程 TypeScript（`NodeNext`，`skipLibCheck: false`） | 通过，`@dsh-mini/dsh-client-web/services` 的 `import type` 正常 |
| 生产模式启动冒烟（`node apps/cli/lib/main.js`） | `/`、`/plugins/ui-slots/client.js`、`/shared/store.js` 均返回 200；本批未改运行逻辑，`pnpm run dev` 启动路径也保持不变 |

说明：本批**没有执行 `npm publish`**，`dist/npm/` 里的 tarball 只留在本地。

---

## 七、这一批没做的内容

- **sourcemap**（`lib/**/*.js.map`、`lib/types/**/*.d.ts.map`）：计划里是可选项，本批暂不开启；
- **`bin` 可执行入口、`--profile` 参数**：第 30 批；
- **profile 家目录与自动初始化**：第 31 批；
- **发布后从 tarball 启动完整 Host**：需要等第 30–32 批完成。

## 八、下一批

第 30 批：统一 `bin` 入口与 `--profile` 参数（`bin.ts`、`args.ts`、`profile-boot.ts`，`apps/cli/package.json` 增加 `"bin": { "dsh-mini": "lib/bin.js" }`）。
