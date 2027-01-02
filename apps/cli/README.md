# @dsh-mini/dsh（apps/cli）

Host 进程的启动入口：读取 YAML 补丁得到最终插件行，再用迷你 Cordis 和迷你 Loader 按包名启动所有插件。

## 职责

1. 从 dsh-mini home（`DSH_MINI_HOME` 或默认 `~/.dsh-mini`）下的 `profiles/<名字>/` 读取 `package.json` 的 `dsh.profile.bundles`，按顺序加载各组合包的 `cordis.patch.yml`（`@dsh-mini/dsh-base` → `@dsh-mini/dsh-web-app` → 已安装的第三方组合包），再应用 profile 自己的 `cordis.patch.yml` 用户层（`insert` 插入行、按 `id` 覆盖配置、`disabled` 禁用）；首次启动 `web` 时如果 profile 不存在，会按模板自动初始化；
2. 通过工作区包 `@dsh-mini/dsh-app-boot` 使用迷你补丁算法（`packages/boot/app-boot/src/patch.ts`）和 profile 加载器（`packages/boot/app-boot/src/profile.ts`）；
3. 创建 `ctx` 和迷你 Loader（`createLoader`，来自 `@dsh-mini/cordis/loader`）：
   - 解析基准 `baseUrls` 为 `[profile 的 package.json, bundles/web-app/package.json]`：先找 profile `node_modules` 里安装的第三方包，再找 `bundles/web-app` 依赖的仓库内置插件；
   - 提供 `loader` 服务，再 `await loader.load(rows)` 按包名加载每个插件包；
   - Host 插件执行自己的 Host 半边；只有浏览器半边的插件加载空的 Host 入口（`apply` 什么也不做）。
4. `client-modules` 从 `loader.entries()` 读取已加载插件和 `package.json`，生成浏览器名单交给 `host-webserver`。
5. 提供统一命令行入口（对应 DSH 的 `apps/cli/src/bin.ts` + `args.ts` + `profile-boot.ts`）：
   - `dsh-mini --profile web` / `dsh-mini web`：启动 Host；
   - `dsh-mini plugin --profile web add/remove ...`：在 profile 目录（默认 `~/.dsh-mini/profiles/web/`）里调用 pnpm，并同步 `dsh.profile.bundles`；新 profile 会先按模板初始化。

## 源码文件

| 文件 | 职责 |
| --- | --- |
| `src/bin.ts` | 统一命令行入口：第一行有 Shebang，导出 `runCli()`，只有 `import.meta.main`（被直接执行）时才自动运行；根据 `args.ts` 解析出的模式调用 `runProfile()` 或 `runPluginCommand()` |
| `src/args.ts` | 参数解析（使用 commander，和 DSH 一样）：支持 `--profile <名字>`、简写 `<名字>`、`plugin --profile <名字> <pnpm 参数...>`、`--help`、`--version`；`--profile` 必须写在 pnpm 参数前面 |
| `src/profile-boot.ts` | `runProfile(options)`：读取 profile、应用补丁、创建 ctx/Loader、加载所有 Host 插件并处理 Ctrl+C 清理 |
| `src/plugin.ts` | `runPluginCommand()`：在 profile 目录里执行 pnpm，并同步 `dsh.profile.bundles` |

## 入口与产物

和 DSH 一样，CLI 只有 `bin.ts` / `lib/bin.js` 这一个入口，不再保留 `main.ts` / `lib/main.js` 兼容入口。

- `bin`：`apps/cli/package.json` 的 `"bin": { "dsh-mini": "lib/bin.js" }`，由 `src/bin.ts` 构建（生产模式 `node apps/cli/lib/bin.js --profile web`，安装包后会生成名为 `dsh-mini` 的命令）；`exports["./bin"]` 也指向它，方便其他程序 `import { runCli } from '@dsh-mini/dsh/bin'`；
- 开发模式不运行产物，而是用 tsx 直接运行源码：`node --import tsx/esm apps/cli/src/bin.ts web`；迷你 Loader 通过 tsx + `tsconfig.base.json` 的 `paths`（根 `tsconfig.json` 通过 `extends` 继承）把内置插件包名解析到各包的 `src/index.ts`，第三方插件不在 `paths` 里时会回退到按 `node_modules` 加载其 `lib/index.js`；
- `pnpm dsh-mini ...` 由根脚本 `"dsh-mini": "tsx apps/cli/src/bin.ts"` 启动。

常用命令示例：

```bash
pnpm dsh-mini web
pnpm dsh-mini --profile web
pnpm dsh-mini --help
pnpm dsh-mini --version
pnpm dsh-mini plugin --profile web add ./examples/third-party-panel
pnpm dsh-mini plugin --profile web remove dsh-mini-example-panel
```

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh run build
```

## 依赖

- `dependencies`：`@dsh-mini/cordis`（`workspace:~`，和 DSH 一样把 vendor 包当成独立版本节奏，发布时会改写成 `~0.1.0` 这样的范围）、`@dsh-mini/dsh-app-boot`（`workspace:*`，发布时改写成精确版本）、`commander`（和 DSH 一样用它解析命令行参数）、`yaml`；`@dsh-mini/cordis/loader` 属于 `@dsh-mini/cordis` 包的子路径导出；workspace 协议详见 [doc/37-pnpm-workspace协议新手教程.md](../../doc/37-pnpm-workspace协议新手教程.md)；
- Node 内置模块：`node:fs`、`node:path`、`node:url`。

## 已知限制

- 还没有 `--patch` 额外补丁文件、`--dump-config` 等启动参数；
- 还没有改造运行时路径解析，发布后的包暂时仍按仓库目录假设寻找内置 bundle 和前端资源；
- 安装/卸载第三方插件后需要重启 Host，运行中不会自动重读 profile；
- 用入口扩展名（`.ts` / `.js`）判断源码模式还是产物模式，DSH 是通过 tsx/profile-resolution 的模块解析钩子统一处理的。
