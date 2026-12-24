# 独立部署

## 当前状态

- 2026-12-24：已创建独立公开仓库并发布。
- 早期版本由 workflow run `51584343345` 发布成功；音频优先版本由 run `51595708758` 发布成功，随后按“每组开口只使用已听过的内容”收紧门控，由 run `51597789121` 再次发布成功。
- 站点 `https://xwdeshenghuo.github.io/lifeos/` 当前为“先听见”版本：默认听力片、自动连播、暂停/刷新恢复、可选开口、旧读写课程降为可选；每组开口只在它引用到的听力片听完后出现。
- 本地及公网站点均用同一套 390px 浏览器冒烟完成验收：默认听、自动连播、暂停/刷新/恢复、可选开口、可选读写、导出并导入到全新浏览器上下文。
- 旧站 `https://xwdeshenghuo.github.io/lifelong-learning/` 返回 200，未被覆盖；单独访问新站的 `audio/speaking/speak-01/sp-05-prompt.mp3` 也返回 200。

## 目标

- 仓库：`https://github.com/xwdeshenghuo/lifeos`
- 站点：`https://xwdeshenghuo.github.io/lifeos/`
- 旧站 `https://xwdeshenghuo.github.io/lifelong-learning/` 不被覆盖。

站点使用相对资源路径，部署在仓库子路径下，不要求根域名。

## 部署链路

`.github/workflows/pages.yml` 在 `main` 分支变更或手动触发时运行：

1. Node 24 安装依赖（`npm ci`）。
2. 类型检查（`npm run typecheck`）。
3. 测试（`npm test`）。
4. 生产构建（`npm run build:web`）。
5. 上传 `dist/` 并用 GitHub Pages Artifact 发布。

构建使用 GitHub Actions 的 OIDC 权限，不把任何部署令牌写入仓库或客户端代码。工作流需要连续给 `build` 和 `deploy` 两个 job；仓库的 Pages 来源应设为 **GitHub Actions**。

## 本地复验

```bash
npm ci
npm run typecheck
npm test
npm run build:web
npm run preview:web
```

浏览器验收默认连接 `http://127.0.0.1:4173/`，也可以指向本地生产预览：

```bash
LIFEOS_URL=http://127.0.0.1:4174/ npm run test:browser
```

脚本会使用独立浏览器上下文完成默认听力、自动连播、暂停/刷新恢复、可选开口、可选读写、导出和导入。

## 数据与回退

- 学习数据只保存在使用者浏览器的 IndexedDB；不可用时退回 localStorage。
- 数据面板可以导出 `lifeos.bundle` 开放 JSON，并在另一个浏览器上下文导入恢复。
- 回退旧站不需要改动旧仓库；新站与旧站使用不同的 GitHub 仓库和 URL。

## 发布前人工检查

- [ ] 打开站点首页，能看到“戴上耳机，听一小段”和听力主建议。
- [ ] 开始第 1 听后不用看、不用答题就能自动连播；暂停/刷新后能从当前句恢复。
- [ ] 听完第 2 听后，“其他可选”里出现可选开口；开口页没有输入框、麦克风或评分。
- [ ] 可选读写仍可进入，但不会压过听力主位。
- [ ] 导出文件后，在全新的浏览器上下文导入，听力/开口/读写进度都恢复。
- [ ] 页面不横向溢出，字体和中文排版正常；音频文件能从子路径加载。
- [ ] 旧站 URL 仍然可访问且内容未被修改。
