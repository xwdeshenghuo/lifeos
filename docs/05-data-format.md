# 开放数据格式

个人数据与实现分离不是口号：下面这些结构可以在没有 Life OS UI 的情况下被读取、备份和迁移。

## 1. 分区

数据按所有权分区：

| 分区 | 内容 | 所有者 |
| --- | --- | --- |
| `core.sessions` | 进行中/已完成的活动会话 | 内核 |
| `core.journal` | 预留的通用日志 | 内核 |
| `module.indonesian.memory` | FSRS 等算法的记忆投影 | 印尼语模块 |
| `module.indonesian.evidence` | 长期学习证据，只追加 | 印尼语模块 |
| `module.indonesian.progress` | 课程完成进度 | 印尼语模块 |

模块 manifest 声明自己的分区、schema 版本、迁移和活动提供器。未来模块使用自己的前缀，不借用其他模块的分区。

## 2. 单条记录

```json
{
  "partition": "module.indonesian.evidence",
  "id": "evidence_123",
  "schemaVersion": 1,
  "updatedAt": "2026-01-01T00:00:00.000Z",
  "data": {
    "id": "evidence_123",
    "itemIds": ["l1-saya"],
    "skill": "production",
    "outcome": "correct",
    "grade": "good",
    "at": "2026-01-01T00:00:00.000Z",
    "source": "lesson",
    "lessonId": 1,
    "taskId": "l1-prod-1",
    "attempt": 1,
    "contentVersion": "0.2.0"
  }
}
```

约定：

- `data` 必须严格是 JSON：不要 `Date`、`Map`、函数、`undefined`；日期用 ISO 8601 字符串。
- `id` 在分区内唯一，并保持稳定；不要把显示标题当 ID。
- `schemaVersion` 是分区级结构版本，不是内容版本。
- `updatedAt` 用于 merge 冲突判断；同一时刻相同则保留已有记录。
- 证据只追加，不原地重写历史。

## 3. bundle 格式

导出包是可直接保存和比较的 JSON：

```json
{
  "format": "lifeos.bundle",
  "formatVersion": 1,
  "exportedAt": "2026-01-05T00:00:00.000Z",
  "generator": { "name": "lifeos", "version": "0.2.0" },
  "partitions": [
    {
      "id": "module.indonesian.memory",
      "owner": "indonesian",
      "schemaVersion": 1,
      "records": [
        {
          "partition": "module.indonesian.memory",
          "id": "l1-saya",
          "schemaVersion": 1,
          "updatedAt": "2026-01-01T00:00:00.000Z",
          "data": {}
        }
      ]
    }
  ]
}
```

说明：

- `format` 固定为 `lifeos.bundle`，`formatVersion` 独立于单个模块的 schema 版本。
- 导出前会先应用模块迁移，导出的是当前可理解的版本。
- 导入包内的未知分区时保留原样并给出 warning；未知分区不会被静默丢弃。
- 已知分区如果本地版本低于导入版本，会拒绝而不是强行猜结构。
- `merge` 是默认模式；同一分区同一 id 冲突时，`updatedAt` 较新的记录胜出。现有未知分区保持不变。
- `replace` 模式先清空现有存储中的**全部**记录，再导入 bundle；bundle 里没有的未知分区也会被清掉。这是破坏性操作，必须由调用方显式选择并先备份。
- 无论哪种模式，bundle 内部未知分区的记录原样保留。

## 4. 证据、记忆、进度

### 证据：长期事实

`EvidenceRecord` 记录“在什么情境下，对哪些 item，获得了哪类技能证据”。它是掌握度、复盘和未来迁移的依据。切换 SRS 算法、换 UI、换语言引擎都不删除它。

### 记忆：可替换投影

`MemoryRecord` 保存：

- `algorithmId`、`algorithmVersion`；
- 不透明的算法状态（例如 FSRS 卡片的 JSON）；
- `dueAt`、`stability`、复习次数、失误次数等便于计划和展示的字段。

FSRS 状态里的日期用 `$lifeos_date` 标签编码，避免把库内部对象直接写进协议。更换算法 id/版本时，系统保留旧证据并重新建立投影。

### 进度：可重建的模块事实

课程进度记录课程 id、内容版本、完成时间。它不是全局任务清单。计划器每次从当前会话、到期记忆和进度重新计算建议，不持久化“下一步”。

## 5. 迁移

每个模块提供 `PartitionMigration`：

```ts
{
  partition: 'module.indonesian.memory',
  from: 1,
  to: 2,
  migrate(records) {
    return records.map((record) => ({ ...record, schemaVersion: 2 }));
  }
}
```

规则：

- 迁移链必须逐级连续；缺失路径或降级路径应明确失败。
- 迁移函数只处理本分区，不跨模块修改数据。
- 导入、导出时都检查迁移链。
- 迁移代码必须保留旧测试样本，不能只测试“最新版能解析”。

## 6. 内容版本

课程包和模块有独立的内容版本（当前 `INDONESIAN_CONTENT_VERSION = '0.2.0'`）。活动会话保存启动时的内容版本：

- 内容变化导致当前任务无法安全继续时，模块显式报错，不静默替换任务。
- 内容升级不会自动清空证据、进度或记忆。
- 未来内容版本迁移应与数据迁移分开，因为课程内容是发布物，不是个人数据。

## 7. 备份与恢复

当前实现是本地优先，没有账号与云同步：

- 用户主动导出 bundle 即得到一份完整可读备份。
- 导入到空存储即可恢复。
- 恢复后，模块应从证据/进度重建计划；计划器本身不产出需要备份的“任务清单”。
- 在 `replace` 导入前，调用方应有二次确认；当前 UI 尚未实现，因此该模式只存在于数据服务和测试中。

## 8. 未来兼容

- 删除旧版本迁移代码前，要确认没有任何现存备份或用户数据依赖它；十年目标意味着迁移链应可长期保留。
- 未知分区是“未来模块的数据”，不是垃圾。
- 新存储实现（OPFS、SQLite、文件系统）只需实现 `DocumentStore`，bundle 格式不变。
