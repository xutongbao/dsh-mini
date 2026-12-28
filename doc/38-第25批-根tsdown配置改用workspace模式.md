# 第 25 批：根 tsdown 配置改用 DSH 的 workspace 模式

这一批把 mini 的 tsdown 构建配置改成和 DSH 一样的组织方式：

- 根目录只保留一份 `tsdown.config.ts`；
- 根配置用 tsdown 的 `workspace: [...]` 模式一次驱动所有包；
- 每个包自己的 `tsdown.config.ts` 决定这个包要构建哪些产物；
- 用 `--env.DSH_BUILD_FACE host|client` 区分「构建 Host 半边」和「构建浏览器半边」。

注意：这里的「tsdown workspace 模式」是 tsdown 构建工具的配置项，和前面 [doc/37-pnpm-workspace协议新手教程.md](37-pnpm-workspace协议新手教程.md) 里的 pnpm `workspace:` 协议是两回事，只是名字里都有 workspace。

## 一、改之前是什么样

之前 mini 的根目录有两份构建配置：

- `tsdown.config.ts`：手写 `findPluginConfigs()` 扫描 `packages/client` 和 `packages/host`，给每个有浏览器入口的包生成一份 `browserBuild` 配置；
- `tsdown.host.config.ts`：手写一长串列表，给每个 Host 入口调用一次 `hostBuild`。

每个包自己也有一份 `tsdown.config.ts`，直接导出 `hostBuild(...)`、`browserBuild(...)` 或它们的数组。

这样能用，但和 DSH 不一样：DSH 的根配置不扫描、也不逐个列入口，而是声明「workspace 里有哪些包」，剩下的事交给包级配置。

## 二、DSH 的 workspace 模式怎么工作

DSH 根目录 `tsdown.config.ts` 的实际写法（省略无关行）：

```ts
export default defineConfig(({ env }) => {
  const client = env?.DSH_BUILD_FACE === 'client'
  const packages = workspacePackageGlobs(globSync(
    ['vendor/*/package.json', 'vendor/im/*/package.json', 'packages/*/*/package.json'],
    { cwd: import.meta.dirname },
  ))
  return {
    workspace: [...packages, 'apps/cli', ...(client ? [] : ['apps/desktop-host'])],
    entry: client ? '' : ['lib/types/{index,startup}.js'],
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    fixedExtension: false,
    dts: false,
    clean: false,
  }
})
```

也就是说，DSH 也不是手写包目录列表，而是用 `globSync` + `workspacePackageGlobs` 算出包目录，再显式补上 `apps/cli` 和 `apps/desktop-host`。

tsdown 拿到 `workspace` 列表后：

1. 逐个进入列出的包目录；
2. 找这个包自己的 `tsdown.config.ts`，读出它导出的配置；
3. 把「根默认配置」和「包级配置」合并；
4. 如果包没有自己的配置，就只用根默认配置（如果根配置的 `entry` 是空字符串，这个包会被跳过）。

DSH 还用环境变量 `--env.DSH_BUILD_FACE` 控制这次构建哪一面：

- `host`：根配置的默认 `entry` 是 `lib/types/{index,startup}.js`；
- `client`：根配置的默认 `entry` 是空字符串，没有包级配置的包会被跳过，浏览器插件包通过包级配置产出；
- 包级配置里根据 `env.DSH_BUILD_FACE` 返回不同配置，例如浏览器包在 host 阶段返回 `SKIP_WORKSPACE_BUILD` 跳过自己。

## 三、mini 现在怎么写

### 1. 根 `tsdown.config.ts`

```ts
const packages = workspacePackageGlobs(globSync(
  [
    'vendor/*/package.json',
    'packages/*/*/package.json',
  ],
  { cwd: import.meta.dirname },
))

return {
  workspace: [...packages, 'apps/cli'],
  entry: '',
  outDir: 'lib',
  format: ['esm'],
  fixedExtension: false,
  dts: false,
  clean: false,
}
```

- `scripts/workspace-package-globs.ts` 把 `packages\client\ui-sidebar\package.json` 这样的路径转成 `packages/client/ui-sidebar`，和 DSH 的同名脚本作用一样；
- 包的查找方式也和 DSH 一样：glob `vendor/*` 与 `packages/*/*`，再显式加上 `apps/cli`；mini 没有 `desktop-host`，所以不需要 DSH 那一项；
- `packages/client/web` 没有自己的 `tsdown.config.ts`，会合并根默认值；因为 `entry: ''`，tsdown 会把它跳过；
- 和 DSH 的差别在于根配置不读取 `DSH_BUILD_FACE` 来切换默认 `entry`：mini 的所有构建任务都写在包级 `tsdown.config.ts` 里，由 `packageBuild` 按 `DSH_BUILD_FACE` 选择；根默认 `entry` 始终为空；
- 根目录不再需要 `tsdown.host.config.ts`，已经删除。

### 2. 包级 `tsdown.config.ts`

每个包用 `packageBuild` 包住原来的一半或两半配置：

```ts
import { browserBuild, hostBuild, packageBuild } from '../../../scripts/tsdown-presets.ts'

export default packageBuild({
  host: hostBuild({
    name: 'host-ui-sidebar',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
  client: browserBuild({
    packageDir: import.meta.dirname,
    source: 'src/client/index.tsx',
  }),
})
```

只有 Host 半边的包（如 `packages/host/webserver`）只写 `host`；只有浏览器半边的任务写在 `client`；`ui-slots` 的 `client` 是一个数组，放 `client.js` 和 `store.js` 两个任务；`cordis` 的 `host` 是一个数组，放 `index.js` 和 `loader.js` 两个任务。

`packageBuild` 根据 `env.DSH_BUILD_FACE` 返回：

| `--env.DSH_BUILD_FACE` | 返回的构建任务 |
| --- | --- |
| `host` | 只有 `host` 里的任务 |
| `client` | 只有 `client` 里的任务 |
| 不传 | `host` + `client` 全部任务（单包构建用） |

### 3. 命令和 `dev.ts`

`package.json`：

| 脚本 | 命令 |
| --- | --- |
| `build:plugins` | `tsdown --env.DSH_BUILD_FACE client` |
| `build:host` | `tsdown --env.DSH_BUILD_FACE host` |
| `watch:plugins` | `tsdown --env.DSH_BUILD_FACE client --watch` |

`scripts/dev.ts` 里：

- 浏览器首次构建 / 监听：`tsdown --env.DSH_BUILD_FACE client [--watch]`；
- Host 首次构建 / 监听：`tsdown --env.DSH_BUILD_FACE host [--watch]`。

单独构建某个包时（`pnpm --filter <包名> run build`）运行的是该包目录下的 `tsdown`，不会带 `--env.DSH_BUILD_FACE`，所以 `packageBuild` 会返回全部任务，产物和根构建一致。

## 四、改动的文件

| 文件 | 变化 |
| --- | --- |
| `tsdown.config.ts` | 改为 DSH 风格的 `workspace: [...]` 根配置，删除手写扫描函数 |
| `scripts/workspace-package-globs.ts` | 新增，把 package.json 路径转成包目录列表 |
| `scripts/tsdown-presets.ts` | 新增 `packageBuild`，文档注释说明 workspace 模式和 `DSH_BUILD_FACE` |
| 14 个包级 `tsdown.config.ts` | 外层包上 `packageBuild({ host, client })` |
| `tsdown.host.config.ts` | 删除，Host 构建改由 `--env.DSH_BUILD_FACE host` 选择 |
| `package.json`、`scripts/dev.ts` | 构建命令改用 `--env.DSH_BUILD_FACE` |
| `tsconfig.json`、`README.md`、`packages/README.md` | 去掉旧配置引用，补充新说明 |

## 五、验证

```bash
pnpm run typecheck

# Host 半边：tsdown 会进入每个有 tsdown.config.ts 的包，
# 但 packageBuild 在 host 阶段只返回 Host 任务
pnpm run build:host

# 浏览器半边
pnpm run build:plugins

# 单包构建（不传 face，Host + 浏览器任务都会执行）
pnpm --filter @dsh-mini/dsh-client-ui-slots run build
```

构建日志里能看到 tsdown 依次读到了每个包的 `tsdown.config.ts`，以及每个包的任务名（如 `host-ui-sidebar`、`client-ui-sidebar`、`shared-ui-slots-store`），产物位置和改之前完全一致。

## 六、和 DSH 的对照

| | DSH | dsh-mini |
| --- | --- | --- |
| 根配置 | `workspace: [...]` 一次驱动所有包 | 同样用 `workspace: [...]` |
| 包级配置 | 各包 `tsdown.config.ts` 调用 `clientBundle(...)` 或使用根默认值 | 各包 `tsdown.config.ts` 调用 `packageBuild({ host, client })` |
| Host / Client 阶段 | `--env.DSH_BUILD_FACE host|client` | 同样的环境变量名和取值 |
| 跳过不需要构建的包 | 返回 `SKIP_WORKSPACE_BUILD`（`entry: ''`） | 根默认 `entry: ''`，没有对应半边的包返回空数组后被跳过 |
| 构建输入 | 先由 tsc 输出 `lib/types/*.js` 再打包 | 仍直接从 `src/*.ts` 打包（mini 的保留简化） |
