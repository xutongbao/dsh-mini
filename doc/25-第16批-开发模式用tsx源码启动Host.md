# 25 - 第 16 批：开发模式用 tsx 源码启动 Host

> 注：本文里「mini 的 dev 只监听浏览器插件和网页外壳、Host 源码改动需重跑 dev」的不足在下一批已补齐：加入 tsc watch、tsdown Host watch、vite watch、`--poll[=ms]` / `--no-serve`，并在 Host 源码变化时自动重启 Host，见 `26-第17批-开发监听补齐tsc与tsdown和poll参数.md`。

## 为什么要改？

上一批把 Host 改成「先构建成 `lib/index.js` 再运行」，运行时和 DSH 一致了，但开发模式也一起改成运行 `apps/cli/lib/main.js`。

DSH 实际分两条路：

- **生产（`npm start` / 打包后的 CLI）**：运行构建产物 `lib/index.js`、`apps/cli/lib/bin.js`；
- **开发（`dev:web`）**：用 `tsx` 直接运行 Host 的 TypeScript 源码，方便调试。DSH 的 `scripts/dev-web.ts` 启动 Host 的方式是：

  ```bash
  node --import tsx/esm apps/cli/src/bin.ts web
  ```

  自己写的 `dev` 脚本本身也用 tsx 运行：`"dev:web": "tsx scripts/dev-web.ts --poll"`。

所以 mini 也应该分开：

| 命令 | Host 入口 | Host 插件入口 | 谁把 TS 变成 JS |
| --- | --- | --- | --- |
| `npm run dev` | `apps/cli/src/main.ts` | 各包 `src/index.ts` | tsx（运行前即时转译） |
| `npm start` | `apps/cli/lib/main.js` | 各包 `lib/index.js` | tsdown（先构建一次） |

浏览器半边在两种模式下都还是构建后的 `lib/client.js`，由 tsdown 监听重建，不受影响。

## 这次改了什么

### 1. 安装 `tsx`

在 `devDependencies` 里加入 `tsx`（和 DSH 使用的同一个工具，版本范围 `^4.23.13`）。

### 2. `dev` 脚本改用 tsx 启动自己

```json
{
  "scripts": {
    "dev": "tsx scripts/dev.ts"
  }
}
```

和 DSH 的 `tsx scripts/dev-web.ts` 一致。

### 3. `scripts/dev.ts` 用 tsx 启动 Host

首次构建只构建浏览器需要的部分：

1. `build:plugins`：浏览器插件 `src/client/index.ts(x)` → `lib/client.js`，`store.ts` → `lib/store.js`；
2. `build:web`：`apps/web/index.html` + `packages/client/web/src/*` → `apps/web/dist/`。

**不再执行 `build:host`**，因为 Host 直接运行源码。然后启动的三个常驻进程是：

- 插件监听：`tsdown --watch`；
- 网页外壳监听：`vite build --config apps/web/vite.config.ts --watch`；
- Host：`node --import tsx/esm apps/cli/src/main.ts`。

最后这个启动参数和 DSH `dev-web.ts` 里的 `--import tsx/esm apps/cli/src/bin.ts` 是同一个写法。

### 4. 源码模式下 Host 插件也加载源码

正常情况下 `main.ts` 按插件 `package.json` 的 `main` 加载 `lib/index.js`。但开发时如果 Host 入口是源码、插件却加载旧 `lib/index.js`，改插件源码就不生效，也调试不了。

DSH 的源码启动靠 tsx + `tsconfig` 的 `paths`，把工作区包名解析到 `packages/*/src/index.ts`。mini 是单包 + 扫描目录，所以在 `apps/cli/src/packages.ts` 里加了一个对应的辅助函数：

```ts
export function hostEntryOf(pkg: PackageJson, fromSource: boolean): string | undefined {
  if (!pkg.main) return undefined
  if (!fromSource) return pkg.main
  return pkg.main.replace(/^lib\//, 'src/').replace(/\.js$/, '.ts')
}
```

`apps/cli/src/main.ts` 根据入口扩展名判断当前是不是源码模式：

```ts
const fromSource = import.meta.url.endsWith('.ts')
console.log(`[host] 运行模式：${fromSource ? '源码（tsx 运行 src/*.ts）' : '构建产物（Node 运行 lib/*.js）'}`)
```

- 用 tsx 运行 `apps/cli/src/main.ts` 时，`import.meta.url` 是 `.ts` 结尾 → 加载各包的 `src/index.ts`；
- 用 Node 运行构建后的 `apps/cli/lib/main.js` 时，`import.meta.url` 是 `.js` 结尾 → 加载各包的 `lib/index.js`。

如果某个包没有源码入口，会退回 `package.json` 的 `main`。启动日志里的「运行模式」一行可以直接区分当前走的是哪条路。

## 验证

先删掉 Host 构建产物（`apps/cli/lib/main.js`、各 Host 包的 `lib/index.js`、`vendor/cordis/lib/index.js`），然后再启动开发模式：

```bash
npm run dev -- --skip-build
```

日志出现：

```
[host] 运行模式：源码（tsx 运行 src/*.ts）
[host-webserver] 已启动：http://127.0.0.1:3100
```

访问 `/`、`/plugins/ui-slots/client.js`、`/shared/store.js` 都返回 200。即使 `lib/index.js` 已经被删掉，Host 依然能启动，证明它确实在加载 `src/index.ts` 源码。

再运行生产路径：

```bash
npm start
```

日志出现：

```
[host] 运行模式：构建产物（Node 运行 lib/*.js）
```

同样访问以上地址均返回 200，并且重新生成了 `apps/cli/lib/main.js` 和各 Host 包的 `lib/index.js`。

`npm run typecheck` 也通过。

## 还剩的差异

- mini 的 tsx 源码启动用 `hostEntryOf` 把 `lib/index.js` 还原成 `src/index.ts`，DSH 用 tsx + `tsconfig` 的 `paths` 自动解析；做法更简单，效果一致；
- DSH 的 `dev:web` 还会监听 Host 源码相关编译（tsc watch、tsdown watch）并带 `--poll` 等参数；mini 的 `dev` 只监听浏览器插件和网页外壳，Host 源码改动后仍需重新运行 `npm run dev`；
- DSH 的 Host 构建多了 tsc 生成 `lib/types` 和 `.d.ts` 的步骤，mini 直接用 tsdown 从 `src/*.ts` 打包；
- 仍是单仓单包，没有 pnpm workspace、每个包独立的 `tsconfig.json` / `tsdown.config.ts`。
