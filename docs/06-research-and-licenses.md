# 开源依赖、研究与许可边界

目标不是“用了开源所以安全”，而是确保：**可以直接复用成熟库，可以不复制高传染性源码，同时保留未来对外发布个人系统的权利。**

## 1. 当前直接依赖

| 依赖 | 用途 | 版本 | 许可证 |
| --- | --- | --- | --- |
| `ts-fsrs` | FSRS 调度与卡片状态 | `^6.0.1`（安装 6.0.1） | MIT |
| `dexie` | 浏览器 IndexedDB 适配器 | `^4.4.7` | Apache-2.0 |
| `zod` | 内容与 bundle schema 校验 | `^4.6.7` | MIT |

运行时依赖均为宽松许可。`ts-fsrs` 引入的 `@open-spaced-repetition/srs-kit`（安装 1.0.1）为 BSD-3-Clause。

## 2. 开发依赖

| 依赖 | 用途 | 许可证 |
| --- | --- | --- |
| `typescript` | 类型检查 | Apache-2.0 |
| `vitest` | 测试 | MIT |
| `tsx` | 运行 TypeScript 脚本 | MIT |
| `@types/node` | Node 类型 | MIT |
| `fake-indexeddb` | 无浏览器测试 IndexedDB 适配器 | Apache-2.0 |
| `playwright-core` | 未来的浏览器验收（当前底座阶段未依赖它跑 UI） | Apache-2.0 |

安装后的完整传递依赖树以 `node_modules/*/package.json` 与 lockfile 为准；发布二进制或打包产物时应一并保留必要的许可证文本。

## 3. 研究过的项目与结论

2026-12-24 对以下 GitHub 项目做了元数据/README 研究；没有复制它们的代码、课程或界面素材。

| 项目 | 许可证 | 借鉴的机制 | 是否复用源码 |
| --- | --- | --- | --- |
| [Anki](https://github.com/ankitects/anki) | AGPL-3.0+（GitHub 元数据为 NOASSERTION） | 卡片复习、间隔调度、备份意识 | 否 |
| [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) | MIT | 通过 npm 使用 FSRS 调度 | 是（作为依赖） |
| [FSRS-RS](https://github.com/open-spaced-repetition/fsrs-rs) | BSD-3-Clause | 算法参考与版本意识 | 否 |
| [Lute v3](https://github.com/LuteOrg/lute-v3) | MIT | 文本中心的学习组织方式 | 否 |
| [LinguaCafe](https://github.com/simjanos-dev/LinguaCafe) | GPL-3.0 | 自托管语言学习的产品组织方式 | 否 |
| [H5P](https://h5p.org/) | PHP 库等为 GPL-3.0 | 可嵌入交互练习的思路 | 否 |
| [Three.js](https://github.com/mrdoob/three.js) | MIT | 未来 3D 渲染候选 | 否（当前未用） |
| [React Three Fiber](https://github.com/pmndrs/react-three-fiber) | MIT | 未来 3D React 渲染候选 | 否（当前未用） |
| [Motion](https://github.com/motiondivision/motion) | MIT | 未来动效候选 | 否（当前未用） |
| [shadcn/ui](https://github.com/shadcn-ui/ui) | MIT | 未来可复制进项目的 UI 组件思路 | 否（当前未用） |
| [XState](https://github.com/statelyai/xstate) | MIT | 状态机纪律 | 否 |
| [TinyBase](https://github.com/tinyplex/tinybase) | MIT | 响应式本地数据候选 | 否 |
| [Zustand](https://github.com/pmndrs/zustand) | MIT | 未来 UI 状态候选 | 否 |
| [Dexie](https://github.com/dexie/Dexie.js) | Apache-2.0 | 通过 npm 使用 IndexedDB 包装 | 是（作为依赖） |
| [Playwright](https://github.com/microsoft/playwright) | Apache-2.0 | 未来真实浏览器验收 | 是（作为开发依赖） |
| [Zod](https://github.com/colinhacks/zod) | MIT | 通过 npm 使用运行时 schema 校验 | 是（作为依赖） |

研究资料保存在工作区的 `语言学习/_review/tools/`（GitHub 元数据与 README 抓取结果），不进入产品运行路径。

## 4. 明确不复制的东西

- **Anki、LinguaCafe、H5P 等强 copyleft 项目的源代码。** 可以阅读并理解其产品机制，但不把代码、样式、翻译或课程内容拷进本仓库。
- 现有产品的课程文本、词表、题目、插画、音频和界面截图。印尼语课程内容是在本项目中重新编写的。
- 任何需要署名但未保留署名的素材。

## 5. 字体现状

`src/assets/fonts/` 保留了早期设计探索的两个字体文件：

- Plus Jakarta Sans
- Fraunces

两者均为 SIL Open Font License 1.1 系列字体。当前没有正式 UI 使用它们；在对外分发前应补齐对应字体许可证文本，并重新确认版本与来源。

## 6. 对外发布权

- 项目自身代码当前没有声明公开许可证；是否开源、采用何种许可证是未来的单独决定。
- 直接运行依赖均为 MIT、Apache-2.0 或 BSD-3-Clause 等宽松许可；没有引入 GPL/AGPL 源码。
- 因此，未来可以选择开源、保留私有，或将模块单独发布；不需要为了替换某个 GPL 依赖而重写核心代码。
- 本文件是工程记录，不是法律意见；正式发布前应复核依赖版本、许可证文本和内容素材来源。

## 7. 为什么没有现在引入 Three.js / React / Motion

不是因为它们不好，而是当前阶段的目标是验证：

- 数据能否带走；
- 课程/复习/证据能否在没有 UI 时运行；
- 模块能否被替换；
- 低精力计划是否真实成立。

先把这些证明，再评估 2D 场景和 3D 是否真的改善学习。表现层端口已经预留了替换空间，推迟不会造成架构返工。
