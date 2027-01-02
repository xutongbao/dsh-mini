# 第 31 批：profile 家目录与初始化模板

对应计划：[48-对齐DSH发布能力分批计划.md](48-对齐DSH发布能力分批计划.md) 第 31 批。

这一批把 profile 从「放在 dsh-mini 仓库里的 `profiles/` 目录」改成和 DSH 一样的
「用户家目录下的 profile」：

```text
DSH：      $DSH_HOME/profiles/<名字>/        （默认 ~/.dsh/profiles/web/）
dsh-mini： <home>/profiles/<名字>/           （默认 ~/.dsh-mini/profiles/web/）
                                           home 可由 DSH_MINI_HOME 覆盖
```

同时补上首次运行自动初始化模板：第一次启动 `web` 时，如果 profile 目录还不存在，
会自动创建 `package.json`、`cordis.patch.yml`、`pnpm-workspace.yaml` 三个配置文件。
mini 只读写自己的 `~/.dsh-mini`（或 `DSH_MINI_HOME`），绝不读写真实 DSH 的 `~/.dsh`。

---

## 一、为什么要改 profile 目录

改造前 mini 的 profile 放在仓库 `profiles/web/` 下，开发时能用，但有两个问题：

1. **发布后不能这样用**：别人安装 npm 包后，`node_modules/@dsh-mini/dsh` 是只读的安装目录，
   不应该往安装包里写用户的 profile；用户自己的配置应该放在用户目录。
2. **和 DSH 的规则不一致**：DSH 把 profile 放在 `$DSH_HOME/profiles/<名字>/`，
   首次运行时根据内置模板自动初始化，用户不需要手动创建目录和文件。

所以这一批把「profile 在哪里」和「首次怎么创建」都对齐 DSH，只是命名换成 mini 专用：

| 概念 | DSH | dsh-mini |
| --- | --- | --- |
| 家目录环境变量 | `DSH_HOME` | `DSH_MINI_HOME` |
| 默认家目录 | `~/.dsh` | `~/.dsh-mini` |
| profile 目录 | `$DSH_HOME/profiles/<名字>` | `$DSH_MINI_HOME` 或 `~/.dsh-mini` 下的 `profiles/<名字>` |
| 解析函数 | `resolveDshHome` / `resolveProfileDir` | `resolveDshMiniHome` / `resolveProfileDir` |
| 初始化函数 | `initProfile` | `initProfile` |
| 默认 web 模板 | `@deepseek-ai/dsh-base` + `@deepseek-ai/dsh-web-app` | `@dsh-mini/dsh-base` + `@dsh-mini/dsh-web-app` |

---

## 二、home 目录怎么算：`resolveDshMiniHome()`

实现位置：`packages/boot/app-boot/src/profile.ts`。

优先级从高到低（和 DSH 的 `resolveDshHome` 一样）：

1. 调用方显式传入的 `configured` 参数（测试或嵌入调用用）；
2. 环境变量 `DSH_MINI_HOME`（空字符串或全是空格时当作没设置）；
3. 默认 `~/.dsh-mini`（Windows 例如 `C:\Users\86136\.dsh-mini`）。

返回值会经过 `resolve()` 规范成绝对路径，并支持 `~`、`~/xxx`、`~\xxx` 写法。
这个函数**只计算路径，不创建目录**。

```ts
export function resolveDshMiniHome(
  configured?: string,
  env: Record<string, string | undefined> = process.env,
): string
```

几个真实例子：

| configured | env.DSH_MINI_HOME | 返回 |
| --- | --- | --- |
| 不传 | 不设置 | `C:\Users\86136\.dsh-mini` |
| 不传 | `D:/tmp/dsh-mini-home` | `D:\tmp\dsh-mini-home` |
| `D:/configured` | `D:/tmp/dsh-mini-home` | `D:\configured` |
| 不传 | `~/mini-home` | `C:\Users\86136\mini-home` |

> 测试和临时演练时都通过 `DSH_MINI_HOME` 指向临时目录，避免污染用户的 `~/.dsh-mini`；
> 真实默认运行（不设置环境变量）才使用 `~/.dsh-mini`。

---

## 三、`resolveProfileDir()`：名字校验 + 拼目录

```ts
export function resolveProfileDir(name: string, home: string = resolveDshMiniHome()): string
```

做的事情很少：

1. 校验 profile 名字：不能是空字符串，不能包含 `/` 或 `\`，不能是 `.`、`..`、`node_modules`，
   防止 `../etc` 之类的名字跳出 profiles 目录；
2. 返回 `join(home, 'profiles', name)`。不检查目录是否存在，也不创建目录。

例子：

```text
resolveProfileDir("web", "C:\\Users\\86136\\.dsh-mini")
  → "C:\\Users\\86136\\.dsh-mini\\profiles\\web"

resolveProfileDir("../etc", "C:\\Users\\86136\\.dsh-mini")
  → 抛错：dsh-mini: invalid profile name "../etc"
```

---

## 四、`initProfile()`：只在文件不存在时创建三个配置文件

```ts
export function initProfile(dir: string, bundles: readonly string[]): void
```

初始化目录时会补齐以下三个文件，**每个文件都先检查 `existsSync`，已存在的不覆盖**，
所以重复调用是安全的，不会重置用户改过的配置：

### 1. `package.json`

```json
{
  "name": "dsh-profile-web",
  "private": true,
  "dependencies": {},
  "dsh": {
    "profile": {
      "bundles": [
        "@dsh-mini/dsh-base",
        "@dsh-mini/dsh-web-app"
      ]
    }
  }
}
```

### 2. `cordis.patch.yml`

```yaml
# 这个 profile 的用户补丁层（在组合包补丁之后应用，优先级最高）。
# 顶层必须是 YAML 数组，可以写按 id 覆盖配置、disabled 禁用或 insert 插入插件行。
[]
```

### 3. `pnpm-workspace.yaml`

```yaml
# profile 是一个独立的小 pnpm 项目：
# 执行 pnpm dsh-mini plugin --profile <名字> add <包> 时，pnpm 会把包装进本目录的 node_modules。
packages:
  - .

nodeLinker: hoisted
autoInstallPeers: false
```

这个文件和 DSH 的 profile 模板一致：让 pnpm 把 profile 当成独立项目，使用平铺的
`node_modules`，不自动安装 peer 依赖。`pnpm dsh-mini plugin` 的安装命令需要它。

---

## 五、默认模板 `PROFILE_TEMPLATES` 与 `DEFAULT_PROFILE_BUNDLES`

`profile.ts` 里新增两个常量（对应 DSH 的 `PROFILE_TEMPLATES` 和 `DEFAULT_PROFILE_BUNDLES`）：

```ts
export const PROFILE_TEMPLATES: Readonly<Record<string, ProfileTemplate>> = {
  web: {
    bundles: ['@dsh-mini/dsh-base', '@dsh-mini/dsh-web-app'],
  },
}

export const DEFAULT_PROFILE_BUNDLES: readonly string[] = ['@dsh-mini/dsh-base']
```

- `web` 内置模板：首次启动 `web` profile 时自动用这两个组合包初始化，
  和以前仓库 `profiles/web` 的默认内容一致（额外安装的第三方组合包除外）；
- 自定义 profile（例如 `demo`）：没有内置模板，用 `plugin` 命令初始化时默认只启用
  `@dsh-mini/dsh-base`，之后 `add` 别的组合包会自动追加到 `dsh.profile.bundles`。

---

## 六、`loadProfile()` 的自动初始化

`loadProfile(profileName, rootDir, options)` 的第三个参数现在支持 `home`：

```ts
export interface LoadProfileOptions {
  userLayer?: boolean
  home?: string
}

export function loadProfile(
  profileName: string,
  rootDir: string,
  options: LoadProfileOptions = {},
): Profile
```

执行流程：

1. `home = options.home ?? resolveDshMiniHome()`；
2. `dir = resolveProfileDir(profileName, home)` 得到 `<home>/profiles/<名字>`；
3. 如果 `dir/package.json` 不存在：
   - profile 有内置模板（目前只有 `web`）→ 调用 `initProfile(dir, template.bundles)` 自动创建三个文件；
   - 没有内置模板（例如 `demo`）→ 抛错，并提示先运行
     `pnpm dsh-mini plugin --profile demo add <包名>` 初始化它；
4. 读取 `package.json` 的 `dsh.profile.bundles`，按顺序加载组合包补丁（组合包仍先找仓库
   `bundles/*`，再找 profile 的 `node_modules`）；
5. 最后读取 `<profile目录>/cordis.patch.yml` 用户层。

注意：

- `rootDir` 仍然保留，用来在仓库内置 `bundles/*` 中查找组合包（以及后续 `bundles/web-app/package.json`）；
  profile 目录本身已经不在 `rootDir` 下；
- 已存在的 profile 不会被覆盖：第二次启动只读取已有文件；
- 自动初始化只在 `package.json` 不存在时触发。

`loadProfile` 的参数和返回值完整示例已写在 `packages/boot/app-boot/src/profile.ts` 的注释里。

---

## 七、`plugin` 子命令：定位 home profile，新 profile 自动初始化

`apps/cli/src/plugin.ts` 的 `runPluginCommand(profile, args, rootDir, home?)` 不再拼
`rootDir/profiles/<profile>`，而是：

1. `home = home ?? resolveDshMiniHome()`；
2. `profileDir = resolveProfileDir(profile, home)`；
3. 如果 `profileDir/package.json` 不存在，按模板自动初始化：
   - `web` → `PROFILE_TEMPLATES.web.bundles`；
   - 其他名字 → `DEFAULT_PROFILE_BUNDLES`；
   并打印 `[plugin] 已初始化 profile "<名字>"：<目录>`；
4. 确认 `pnpm-workspace.yaml` 存在，读取安装前的 `package.json`；
5. 在 profile 目录里执行 pnpm（例如 `pnpm add <包>`），成功后同步 `dsh.profile.bundles`。

因此新 profile 不需要手动创建目录，直接：

```bash
# 使用临时 home 演练，不污染 ~/.dsh-mini
DSH_MINI_HOME=D:/tmp/dsh-mini-home pnpm dsh-mini plugin --profile demo add ./examples/third-party-panel
```

会自动创建 `D:/tmp/dsh-mini-home/profiles/demo/` 三个文件，安装示例包，并把
`dsh-mini-example-panel` 追加到 `dsh.profile.bundles`。

---

## 八、CLI 启动链路的变化

`apps/cli/src/profile-boot.ts`：

- `RunProfileOptions` 增加可选 `home` 字段（不传时由 `loadProfile` 按 `DSH_MINI_HOME` / `~/.dsh-mini` 解析）；
- 调用 `loadProfile(profileName, rootDir, { home: options.home })`；
- 日志新增 `[host] profile 目录：<绝对路径>`，方便确认实际读取的是哪个目录；
- 用户层补丁警告标签改用 `profile.patchPath`（绝对路径）；
- `rootDir` 仍用于查找仓库内置 `bundles/*` 和 `bundles/web-app/package.json`，安装锚点解析放到第 32 批。

`apps/cli/src/args.ts` 的帮助文案也改成：

```text
--profile <name>  the profile under $DSH_MINI_HOME/profiles/ to boot
```

---

## 九、仓库里的旧 `profiles/` 目录

- 代码不再默认读取仓库 `profiles/`；启动、`plugin` 命令都走 dsh-mini home；
- 仓库里原有的旧 `profiles/` 目录是早期开发夹具，不参与默认运行，已经从仓库中删除；
- 想在仓库内放一个本地 home 演练时，可设置 `DSH_MINI_HOME=.dsh-mini`，
  `.gitignore` 已忽略 `.dsh-mini/`；
- 测试统一使用临时 `DSH_MINI_HOME` 目录，不写用户的 `~/.dsh-mini`，更不会碰 `~/.dsh`。

---

## 十、验收结果

| 检查 | 结果 |
| --- | --- |
| 临时 `DSH_MINI_HOME` 源码启动 `dsh-mini --profile web` | Host 启动，`/` 返回 200；自动创建 `profiles/web/package.json`、`cordis.patch.yml`、`pnpm-workspace.yaml` |
| 临时 `DSH_MINI_HOME` 构建产物 `node apps/cli/lib/bin.js --profile web` | `/`、`/plugins/ui-slots/client.js` 返回 200，日志打印 `[host] profile 目录：...` |
| 自动生成的 `web/package.json` | `bundles` 为 `@dsh-mini/dsh-base`、`@dsh-mini/dsh-web-app`，`private: true`，`dependencies: {}` |
| 已有 profile 再次加载 | 自定义的 `cordis.patch.yml` 和 `package.json` 内容保持不变；`initProfile` 不覆盖已有文件 |
| 未知 profile（无模板）启动 | 抛错提示先运行 `plugin --profile <名字> add <包>`，且不会创建该目录 |
| 临时 home 执行 `plugin --profile demo add ./examples/third-party-panel` | 自动初始化 `demo`（默认 bundles 为 `@dsh-mini/dsh-base`），安装后 bundles 变为 base + `dsh-mini-example-panel`；`remove` 后恢复为 base |
| home 解析 | 默认返回 `C:\Users\86136\.dsh-mini`；`DSH_MINI_HOME` 优先于默认；空白环境变量被忽略；显式 `configured` 优先于环境变量；支持 `~` 展开 |
| `resolveProfileDir("../etc", home)` | 抛 `dsh-mini: invalid profile name "../etc"` |
| `pnpm run typecheck` | 通过 |
| `pnpm run clean && pnpm run build && pnpm run check:versions` | 通过，18 个包版本 `0.1.0` |
| `pnpm run pack:all && pnpm run verify:packs` | 19 个 tarball 全部通过 |

没有执行任何 `npm publish`。

---

## 十一、和 DSH 仍有差别、本批没做的内容

- 内置组合包仍从仓库 `rootDir/bundles/*` 查找，`bundles/web-app/package.json` 也仍按仓库路径传入 Loader；
  安装后的安装锚点解析、内置 bundle 依赖、前端静态资源定位在第 32 批；
- 还没有 `--from-default-profile <模板>` 重置 profile 或 `--dump-config` 等参数（第 33 批）；
- 没有 DSH 的 profile 版本兼容检查、`bundle.platforms` 平台检查、文件锁和原子写；
- `loadProfile` 目前只有 `web` 一个内置模板，未来可以按需增加其他模板。

## 十二、下一批

第 32 批：安装锚点与运行时路径（按安装位置解析内置 bundle、插件依赖、前端静态资源和 `/shared/store.js`）。
