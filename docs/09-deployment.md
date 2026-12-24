# 独立部署

## 当前状态

- 2026-12-24：已创建独立公开仓库并发布。
- GitHub Actions workflow run `51584343345` 成功。
- 站点 `https://xwdeshenghuo.github.io/lifeos/` 返回 200。
- 自动化浏览器验收已在公网站点完成全部 10 课、暂停/刷新/恢复、导出/导入。
- 旧站 `https://xwdeshenghuo.github.io/lifelong-learning/` 仍返回 200，未被覆盖。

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

脚本会使用独立浏览器上下文完成全部 10 课、错误重试、跳过、暂停、刷新、恢复、导出和导入。

## 数据与回退

- 学习数据只保存在使用者浏览器的 IndexedDB；不可用时退回 localStorage。
- 数据面板可以导出 `lifeos.bundle` 开放 JSON，并在另一个浏览器上下文导入恢复。
- 回退旧站不需要改动旧仓库；新站与旧站使用不同的 GitHub 仓库和 URL。

## 发布前人工检查

- [ ] 打开站点首页，能看到“今天”和主建议。
- [ ] 完成第 1 课后刷新，进度仍在。
- [ ] 暂停后返回，主建议是“继续”。
- [ ] 导出文件后，在全新的浏览器上下文导入，进度恢复。
- [ ] 页面不横向溢出，字体和中文排版正常。
- [ ] 旧站 URL 仍然可访问且内容未被修改。
