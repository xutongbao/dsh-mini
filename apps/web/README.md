# @dsh-mini/dsh-web-frontend（apps/web）

网页外壳前端工程（对应 DSH `apps/web`）。

## 职责

- `index.html`：页面骨架，包含 `{{SITE_TITLE}}` 和 `<!-- BOOT_DATA -->` 占位符（运行时由 `host-webserver` 替换为标题和 `window.__DSH_BOOT__`）；
- `vite.config.ts`：Vite 构建配置。打包两个入口：
  1. `index.html`（引用 `packages/client/web/src/boot.ts` 和 `base.css`）→ `dist/index.html`、`dist/assets/index-<hash>.js/css`；
  2. `packages/client/ui-react/src/react-entry.ts` → 固定文件名 `dist/assets/react.js`（浏览器插件通过 `/assets/react.js` 加载）。

## 入口与产物

- 没有 `main`，`exports` 只导出 `./dist/*` 和 `./package.json`；
- 构建产物都在 `apps/web/dist/`，被 `host-webserver` 静态返回；
- 浏览器插件的 `lib/client.js` 和 `ui-slots/lib/store.js` 不由这里构建（分别由 `build:plugins` 构建）。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-web-frontend run build
```

等价于根目录的 `pnpm run build:web`。

## 依赖

- Vite 在根 `devDependencies`（`vite`），本包通过 `vite build` 脚本使用；
- `index.html` 用相对路径引用 `packages/client/web` 和 `packages/client/ui-react` 的源码。

## 已知限制

- 产物文件名带 hash 的 JS/CSS 由 Host 生成的 `index.html` 引用；
- 还没有 dev server（开发和预览都走 `vite build --watch` + Host 3100 端口）。
