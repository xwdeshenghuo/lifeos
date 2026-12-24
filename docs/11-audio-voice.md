# 语音方案比较与静态音频

## 1. 这次要解决什么

默认流程改成“先听见”之后，语音不再是附属按钮，而是课程主线。要求是：

- 自然、清晰、准确；宁可换方案，也不为了免费接受明显机械音。
- 零基础阶段能自动连续播放，用户只需开始一次。
- 运行时只读静态文件，不依赖在线 TTS；以后换声音、换引擎、换界面都不改课程状态机。
- 保留以后公开这个项目的可能，所以授权来源必须写清楚。

## 2. 实际比较过的方案

| 方案 | 印尼语声线 | 运行方式 | 授权/边界 | 实测 |
|---|---|---|---|---|
| Piper 1.9.2 + `rhasspy/piper-voices` 的 `id_ID-news_tts-medium` | 1 个女声 | 本地离线 | Piper 运行时 MIT；声音仓库 MIT | 可离线生成；2023 年的旧 Windows 二进制因 `aɪ` 多码位音素报错，换 Python 1.9.2 后正常 |
| Edge TTS 7.4.2（`edge-tts` Python 包） | `id-ID-GadisNeural` 女声、`id-ID-ArdiNeural` 男声 | 生成时在线，产物是静态 MP3 | 微软语音服务条款；生成音频的再分发边界不是 MIT，需要单独确认 | 生成稳定；两个声线可做对话；样本可被 ASR 正确识别 |
| Meta MMS TTS `facebook/mms-tts-ind` | 多声线能力 | 本地 | **CC-BY-NC 4.0**，限制商用 | 没有选；NC 条款会缩窄以后公开发布的选择 |

补充事实：

- 对比用的同一句是 `Selamat pagi, Pak. Saya mau air.`。
- 三份样本（Piper、Edge 女声、Edge 男声）都能被 `faster-whisper small` 识别为目标句；标点和大小写属于 ASR 输出差异。
- 试听页在 `apps/web/public/audio-samples/`，主站数据页有入口。**这里无法代替真人的听感判断**；请戴耳机听实际样本后再决定长期使用哪一种。
- 本项目当前采用 Edge 静态音频，原因是一男一女两条声线、自然度更高，适合对话和“躺着听”。这不是“Edge 比 Piper 一定更好”的结论，而是当前版本的取舍。
- 如果以后要严格按 MIT/开放格式发布，可以改用 Piper 重新生成；播放器只认相对路径，课程状态、进度和数据格式都不变。授权边界未确认前，不把 Edge 音频描述成开源素材。

## 3. 实际产物

- 听力课：`apps/web/public/audio/listening/<episode>/<cue>.mp3`，共 183 段；核心词另生成 34 个 `audio/listening/core/<id>.mp3`。
- 可选开口：`apps/web/public/audio/speaking/<episode>/<item>-prompt.mp3`，共 3 条中文情境提示；其余步骤复用听力课音频。
- 可选读写课：`apps/web/public/audio/lessons/<voice>/<hash>.mp3`，共 713 段；其中包含 10 课实验室的全部 154 个拼句组合，映射在 `apps/web/src/lesson-audio-manifest.json`。
- 听力播放器：`apps/web/src/listening-player.ts`，按“播放 → 间隔 → 重复 → 自动下一段”推进。
- 生成脚本：
  - `scripts/generate-audio.py --core-items`：听力课静态音频。
  - `scripts/generate-speaking-audio.py`：可选开口的中文情境提示。
  - `scripts/generate-lesson-audio.py`：可选读写课的静态音频和 manifest。
  - `scripts/validate-audio.py --language id`：用本地 ASR 做技术核对，报告写到 `artifacts/audio-asr-report.txt`。

## 4. 校验记录

- 183 个听力 cue 都有独立音频文件，34 个核心词文件也存在，3 条可选开口中文提示文件也存在。
- `faster-whisper small` 对 138 个印尼语 cue 做了转写。初版报告有 35 条“不匹配”，其中多数是 ASR 把 `lima ribu` 写成 `5.000`、把 `di mana` 写成 `dimana`、或词间空格合并；去空格和数字归一化后，剩余 12 条转写变体（例如 `koper`→`kopar/kopal`、`ojek`→`Night Object`、`taksi`→`taxi`）。这些结果不能直接当作发音错误。
- 对剩余词做了单独复核：`faster-whisper medium` 在没有提示时仍会把 `Naik ojek.` 听成 `Nike or Jet`，但加上包含课程词汇的印尼语提示后，`ojek`、`air`、`koper`、`tolong`、`stasiun` 都能正确转写。说明更像 ASR 的词汇/语言偏置，而不是文件缺失或静音；但仍不能替代真人试听。
- 更严格的 ASR 复核和人工试听都应继续保留。ASR 只能发现静音、文件缺失、明显错句，不能证明“听起来自然”。

## 5. 已知限制

- ASR 不等于人耳。当前模型无法主观判断音色是否自然，所以提供了可直接试听的样本，而不是用“已比较”代替试听。
- 两个声线在句间/短句上的表现未必一致；如果以后发现某个词在固定声线下不稳定，可以只重生成对应音频，或对那一句换声线。课程内容不需要改。
- Edge 的授权边界和长期可用性不是 MIT；Piper 是可离线、MIT 的退路，但声线较少、自然度需要你试听判断。
- 可选读写课保留了任务型流程，但这是主动选择的“读写练习”，不再是默认入口。它的音频按钮也改为静态语音；默认听力课不依赖这些按钮。
- 可选开口不录音、不评分，因此“语音识别是否听懂学习者”不属于当前验收范围；它只检验提供的提示和模型音频是否清晰、是否留出了足够停顿。以后若增加录音/反馈，应作为独立可选能力，不改变默认听力路径。
