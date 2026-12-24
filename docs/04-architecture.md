# 架构与模块边界

## 1. 总览

不是微服务，也不是“所有东西都丢进一个 app”。这是一个**模块化单体**：运行时可以只有几个包，但领域边界和可替换边界必须清楚。

```text
future app shell / browser UI
        │
        ▼
@lifeos/presentation ──────────────┐
  表面 / 交互 / 场景 / 动效端口     │ 只消费 view，发回语义动作
        │                          │
        ▼                          │
@lifeos/module-indonesian          │
  内容 + 计划候选 + 活动提供器      │
        │                          │
        ├──────────────┐           │
        ▼              ▼           │
@lifeos/learning   @lifeos/language-id
  课程/复习/场景     语言规范化与数字解析
        │              │
        └──────┬───────┘
               ▼
       @lifeos/kernel
  记录 / 模块 / 会话 / 计划 / 端口
               │
               ▼
       @lifeos/data
  IndexedDB / localStorage / bundle / migrations
               │
               ▼
     @lifeos/srs-fsrs
        FSRS 适配器（实现 learning 的 SrsAlgorithm 端口）
```

依赖方向必须保持：

- `kernel` 不依赖任何其他包。
- `data` 只依赖 `kernel`（以及存储库）。
- `learning` 依赖 `kernel`；不知道具体语言。
- `language-id` 依赖 `learning` 的语言端口；不知道课程内容或 UI。
- `module-indonesian` 依赖 `kernel`、`learning`、`language-id`；不依赖 `presentation`、`data` 的 Dexie 实现或 `srs-fsrs`（运行时通过注入获得 SRS）。
- `presentation` 依赖 `learning` 的 view 类型；不反向控制内核或模块。
- `apps/web` 是当前唯一知道“把所有包装在一起”的地方；它消费模块与内核契约，不拥有数据格式。

## 2. 内核契约

### 2.1 数据与分区

内核只认识“记录”和“分区”，不认识课程。

```ts
interface DataRecord<T = JsonValue> {
  partition: string;
  id: string;
  schemaVersion: number;
  updatedAt: string;
  data: T;
}

interface DocumentStore {
  get(partition: string, id: string): Promise<JsonValue | undefined>;
  put(partition: string, id: string, data: JsonValue): Promise<void>;
  delete(partition: string, id: string): Promise<void>;
  list(partition: string): Promise<Array<{ id: string; data: JsonValue }>>;
  batch(ops: DataOperation[]): Promise<void>;
}
```

`PartitionStore` 在 `DocumentStore` 上加 schema 版本、时钟和批量操作。分区名由模块声明，例如：

- `core.sessions`、`core.journal`
- `module.indonesian.memory`
- `module.indonesian.evidence`
- `module.indonesian.progress`

分区是数据所有权边界，不是表结构的偶然结果。一个模块的分区只能由该模块或内核明确拥有。

### 2.2 模块

```ts
interface LifeOsModule {
  manifest: ModuleManifest;
  activities?: ActivityProvider[];
  plan?(context: ModulePlanContext): Promise<PlanCandidate[]>;
  migrations?: PartitionMigration[];
}
```

`ModuleRegistry` 只做注册、查找和分区描述查询。内核**不 import** 具体模块；未来新增第二个模块不需要改内核。

模块可以声明自己的活动提供器，例如：

- `lesson`：课堂会话
- `review`：到期复习会话
- 未来的 `scene`、`reading`、`engineering-check` 等

### 2.3 活动会话

`ActivitySessionService` 不关心活动内容。它只保存：

- 哪个模块、哪种活动、提供器版本；
- 活动数据快照（必须是 JSON）；
- 活动状态（active/completed）和时间。

调用方只能通过 `ActivityProvider.start`、`resume`、`dispatch`、`view` 进入活动。内核会话记录位于 `core.sessions`。

低精力行为由契约保证：

- **中断** = 不继续 dispatch，记录保留。
- **恢复** = `resume` 读回同一 JSON 快照。
- **丢弃** = `discard` 删除会话记录，不写入惩罚或待办。
- **完成** = provider 明确返回 completed；完成后不可再提交。

### 2.4 计划器

`NextStepPlanner` 每次调用只读当前状态：

1. 向所有模块要候选（模块可以读取进行中的会话、到期复习、进度）。
2. 过滤当前能量/可用时间的候选。
3. 按优先级、成本、时间排序。
4. 返回一个主建议和若干备选。
5. 没有候选时返回“休息”信息。

**计划不是实体。** 没有 `plans` 表、没有“今日任务必须清空”、没有过期债务。这是低精力原则在架构上的落点。

## 3. 学习领域

### 3.1 内容与课程

- `@lifeos/learning` 定义 `CoursePack`、`Lesson`、`Task` 的 Zod schema。
- 内容是数据，不是页面代码。课程 JSON 放在模块的 `content/` 下，不进入内核。
- `CourseCatalog` 校验重复 ID、任务引用的词条/句型是否存在，并提供稳定查找。
- `LessonEngine` 是纯状态机：`createState`、`submit`、`advance`、`skip`、`retry`、`view`。它不访问存储，也不渲染 UI。
- `LessonActivityProvider` 是模块对内核的适配器：把纯状态机挂到 `ActivitySessionService`，生成证据、写入记忆投影、记录进度。

### 3.2 证据与记忆

- `EvidenceRecord` 是长期事实：哪个 item、哪种技能、答对/答错、评级、时间、来源。
- `MemoryRecord` 是调度投影：算法 id/版本、状态、到期时间、稳定度、复习次数、失误次数。
- 更换 FSRS 版本只重建 `MemoryRecord`，不删除 `EvidenceRecord`。
- 掌握度是证据形状，不是单一分数。

### 3.3 复习与自适应

- `MemoryReviewService` 负责把证据投影为记忆状态。
- `AdaptiveEngine` 从到期项和证据缺口选题，偏好缺少产出/听辨/迁移/拼写的项；只有选择题识别证据不算掌握。
- 复习会话同样是 `ActivityProvider`，因此取消、恢复、导出和普通课程一致。

### 3.4 场景

`SceneEngine` 独立于课程引擎，处理“在场景中选物件、说句子、处理数字”等步骤，输出 `SceneView`。未来 2D 或 3D 渲染器只实现 `SceneRendererAdapter`，不重新实现判断规则。

## 4. 表现层端口

`@lifeos/presentation` 目前仍只提供契约；第一个轻量 DOM 界面在 `apps/web` 中直接消费 `LessonSessionView`，尚未实现可替换的 `LessonSurfaceAdapter` 或场景渲染器。保持 view 数据与 UI 分离，后续可以把 DOM 表面抽成独立适配器而不改课程引擎。

- `LessonSurfaceAdapter`：接收 `LessonSessionView`，发回语义动作。
- `TeachingInteractionAdapter`：按任务形状替换选择、输入、拼块等组件。
- `SceneRendererAdapter`：2D 或 3D 场景渲染器；接收 `SceneView`，发回 `SceneResponse`。
- `MotionDirectorAdapter`：可选动效策略；`applyMotionPreferences` 保证减少动效是数据规则。
- `ThemeTokens`：设计 token 数据，不是课程逻辑。

渲染器不能直接改证据、进度或调度。它只调用动作端口，这些动作最终进入内核会话和模块适配器。

正式 UI 的开发顺序应是：先做一个最小课程表面和一个交互组件，验证正常流程、减弱动效、静音、手机尺寸；再决定是否值得做 2D 场景和 3D。**底座阶段不先做 3D 展厅。**

## 5. 数据与存储

- `DocumentStore` 是唯一存储端口。
- `DexieDocumentStore` 是浏览器的 IndexedDB 适配器；`LocalStorageDocumentStore` 是兜底。
- `BundleService` 通过模块注册表获得分区描述和迁移，导出/导入开放 JSON。
- 导入默认 merge，replace 必须显式；merge 下现有未知分区保持不变，bundle 内未知分区保留并发出警告；已知分区的新版本数据拒绝降级。replace 会清空现有存储，因此必须先备份。
- 迁移是逐级的 `migrate(records) → records`，不是“最新版解析器猜旧数据”。

详见 [05-data-format.md](05-data-format.md)。

## 6. 可选 AI

内核暴露 `AiProvider` 端口，但当前没有运行时依赖。AI 只能作为可替换能力接入：

- 可以有本地规则、模板、离线模型或远端模型实现。
- 没有 AI 时，课程、复习、计划、数据都必须正常工作。
- AI 的输出不能直接成为证据，必须经过与人工相同的判定和证据记录路径。

## 7. 关键取舍

| 决策 | 原因 | 代价 |
| --- | --- | --- |
| 模块化 monorepo，不做微服务 | 个人系统不需要网络分布式复杂度；数据和事务在本地更简单 | 包边界必须靠代码审查和测试维护 |
| 不采用 XState | 其可序列化状态和库特定生命周期会削弱数据可携带性 | 需要自己维护纯状态机和测试 |
| Dexie 只做适配器 | 浏览器存储可替换，测试可用内存存储 | 需要维护一层薄适配器 |
| FSRS 状态不进入证据模型 | 算法可替换，历史事实不能随算法丢失 | 需要额外记忆投影和维护迁移 |
| 课程内容是 JSON | 教学可以独立演进而不用重写页面 | 内容质量要自己把关 |
| AI 只是端口 | 无网络也能用，模型可替换 | 暂时没有高级生成能力 |
| 先做底座，不做正式 UI/3D | 避免视觉复杂度绑死教学和数据 | 早期无法“看”到完整产品 |

## 8. 测试地图

- 内核：JSON 边界、记录存储、计划排序、低精力过滤、会话状态。
- 数据：分区读写、Dexie/localStorage、bundle 格式、迁移链、未知分区、merge/replace。
- 学习：答题判定、课程状态机、证据、掌握度、自适应选题、场景状态机。
- 语言：规范化、数字解析、角色标注。
- FSRS：状态 JSON、首轮调度、再次复习、版本切换。
- 模块：真实第 1 课完成、断点恢复、丢弃无债务、到期复习、导出恢复。
- 内容：ID 唯一、任务引用、可接受答案、数字解析、已知错别字。
