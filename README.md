# Life OS

> 一套为本人长期演进、低精力时也能使用的个人生命操作系统。
>
> **它不是印尼语学习软件。印尼语只是第一个功能模块。**

现有仓库不追求短期功能数量，先把“模块、计划、会话、证据、数据、迁移”这些不会随 UI 和算法变化的底座做稳。

## 当前状态

已建立并测试：

- 领域无关的内核：模块注册、低精力计划器、可中断/可恢复的活动会话。
- 数据层：`DocumentStore` 端口、Dexie/IndexedDB 适配器、localStorage 兜底、开放 JSON 备份格式、迁移执行器。
- 学习领域：内容校验、答题判定、课程状态机、证据模型、FSRS 适配器、掌握度、自适应复习选题、对话场景状态机、音频优先的听力课程契约。
- 第一个学习模块：默认印尼语听力片 10+1 集，静态语音、自动连播、可恢复听力会话；听完至少两集后出现可选的开口支线（跟读、回应、自由表达，不录音、不评分，每组只用已听过的内容）；旧 1–10 课降级为可选的读写练习，保留到期复习与证据。
- 最小可用界面：今日计划与体力选择、默认“躺听”、暂停/继续/重听/下一段、可选开口、可选读写课、数据导出/导入。
- 已通过 390px 移动视口的自动化浏览器验收：默认听力、自动推进、暂停/刷新恢复、可选开口、可选读写路径、导出到新浏览器恢复。旧 10 课流程仍由单元测试和可选路径覆盖。
- 表现层：定义了可替换的界面、交互组件、动画和 2D/3D 场景渲染端口；当前界面是直接消费视图契约的轻量 DOM 实现，尚未做 3D 或完整场景渲染器。

公网站点：`https://xwdeshenghuo.github.io/lifeos/`（GitHub Pages，独立仓库 `xwdeshenghuo/lifeos`）。旧站 `https://xwdeshenghuo.github.io/lifelong-learning/` 未被覆盖，仍可访问。部署链路见 [docs/09-deployment.md](docs/09-deployment.md)。

## 包结构

| 包 | 职责 | 不负责 |
| --- | --- | --- |
| `@lifeos/kernel` | 记录、存储端口、模块契约、活动会话、下一步计划器、AI 端口 | 不认识印尼语、课程、React、Dexie |
| `@lifeos/data` | IndexedDB/localStorage 适配器、开放 bundle、迁移执行器 | 不包含课程规则 |
| `@lifeos/learning` | 内容 schema、课程/复习/场景引擎、证据、掌握度 | 不依赖具体语言，不依赖 UI |
| `@lifeos/srs-fsrs` | `SrsAlgorithm` 端口的 FSRS 实现 | 不保存证据、不决定出题 |
| `@lifeos/language-id` | 印尼语规范化、数字解析、轻量语法标注 | 不保存学习状态 |
| `@lifeos/module-indonesian` | 第一个模块：内容、计划候选、活动提供器、数据分区 | 不拥有内核或用户档案 |
| `@lifeos/presentation` | 可替换的表面/交互/场景/动效端口 | 不实现教学逻辑或证据 |
| `apps/web` | 轻量 DOM 界面：计划、听力、可选课程、复习、数据面板 | 不拥有内核、课程或用户数据格式 |

依赖方向是：`module → learning/language → kernel`，数据适配器只实现内核端口。内核没有对任何功能模块的反向依赖。

## 快速开始

要求 Node.js 24+。

```bash
npm install
npm run typecheck
npm test
npm run validate:content
npm run demo
```

`npm run demo` 是不依赖 UI、网络或账号的 headless 流程：听完前两听、模拟中断与恢复、出现可选开口、保留可选读写与到期复习、导出并恢复开放数据包。

本地界面：

```bash
npm run dev
npm run build:web
npm run preview:web
```

`npm run dev` 默认在 `http://127.0.0.1:4173/`。浏览器验收脚本需要先用 `npm run dev` 启动本地服务，并设置可用的 Chrome 路径：

```bash
npm run test:browser
```

`npm run test:browser` 使用全新的浏览器上下文，验证默认听力、自动推进、暂停/刷新恢复、可选开口、可选读写路径、导出，再把导出包导入另一个全新浏览器上下文。

## 最重要的设计约束

- **低精力优先**：计划只在需要时计算，不积累“过期任务”；休息不是失败；中断的会话保留，丢弃不产生债务。
- **生产证据优先**：选择题答对不等于掌握；稳定度、产出和迁移证据共同决定掌握层。
- **数据可携带**：个人数据按分区保存为 JSON，导出包不绑定 IndexedDB；导入默认 merge，未知分区原样保留；replace 是显式破坏性操作，必须先备份。
- **算法可替换**：证据是长期的，FSRS 状态只是带算法 id/版本的可替换投影。
- **界面可替换**：UI、动画、2D/3D 场景通过视图/端口契约替换，不能反向修改教学内容或历史数据；当前轻量 DOM 界面直接消费课程视图契约，尚未抽成独立适配器。
- **开放优先**：优先成熟开源库；不引入 GPL/AGPL 源码；保留后续对外发布的权利。

## 文档

- [Life OS 最高纲领](docs/03-life-os-charter.md)
- [架构与模块边界](docs/04-architecture.md)
- [开放数据格式](docs/05-data-format.md)
- [开源依赖与许可](docs/06-research-and-licenses.md)
- [演进路线与阶段门槛](docs/07-roadmap.md)
- [关键架构决策](docs/08-decisions.md)
- [独立部署](docs/09-deployment.md)
- [教学机制重审：从做题回到“先听见”](docs/10-teaching-redesign.md)
- [语音方案比较与静态音频](docs/11-audio-voice.md)
- 旧版审查、印尼语教学与视觉资料见 `docs/00-audit.md`、`docs/01-pedagogy.md`、`docs/02-design-system.md`；它们是**第一个学习模块**的资料，不是平台级规范。

第三方依赖见 [THIRD_PARTY.md](THIRD_PARTY.md)。
