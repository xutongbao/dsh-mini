# dsh-mini-example-panel

第三方插件示例包：演示一个普通的 npm 包如何同时提供 Host 半边、浏览器半边和组合包补丁。

## 文件说明

| 文件 | 作用 |
| --- | --- |
| `package.json` | 包名 `dsh-mini-example-panel`；`main` / `exports` 指向 `lib/` 下的构建产物；`dsh.bundle.patch` 指向 `cordis.patch.yml`；`dsh.client.platform` 声明浏览器平台是 `web` |
| `cordis.patch.yml` | 组合包自带的补丁层：用 `insert` 插入一行 `id: third-party-panel`、`name: dsh-mini-example-panel` 的插件 |
| `lib/index.js` | Host 半边入口：导出空 `apply`，让 mini Loader 能按包名加载这个插件包 |
| `lib/client.js` | 浏览器半边入口：通过 `ctx.get('slots')` 和 `ctx.get('react')` 注册「第三方插件」页面与侧边栏入口 |

## 作为第三方插件安装

在 dsh-mini 仓库根目录执行：

```bash
# 把本目录安装到 profile 目录（默认 ~/.dsh-mini/profiles/web/node_modules），并把包名追加到 dsh.profile.bundles
pnpm dsh-mini plugin --profile web add ./examples/third-party-panel

# 重启 Host 后，侧边栏会出现「第三方插件」入口
pnpm start

# 卸载示例插件，并从 dsh.profile.bundles 移除
pnpm dsh-mini plugin --profile web remove dsh-mini-example-panel
```

`--profile` 要写在 `add` / `remove` 前面；其余参数会原样转发给在 profile 目录里执行的 pnpm。profile 位于 dsh-mini home（`DSH_MINI_HOME` 或默认 `~/.dsh-mini`）下的 `profiles/<名字>/`，首次使用时会自动初始化。

这个示例包也补齐了发布元数据（`license`、`repository`、`files`、`publishConfig.access: "public"`），
执行 `pnpm run pack:all` 时会和其他工作区包一起打进 `dist/npm/`，方便学习 npm tarball 的结构。

完整流程见 [doc/43-第27批-支持安装第三方插件.md](../../doc/43-第27批-支持安装第三方插件.md)。
