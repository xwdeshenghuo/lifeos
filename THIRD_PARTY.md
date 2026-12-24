# 第三方依赖与素材

本文件列出当前仓库使用或保留的第三方内容。发现新的依赖或素材时，应同时更新此文件。

## 运行时依赖

| 名称 | 版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| `ts-fsrs` | 6.0.1 | MIT | FSRS 调度与卡片状态 |
| `dexie` | 4.4.7 | Apache-2.0 | IndexedDB 文档存储适配器 |
| `zod` | 4.6.7 | MIT | 内容与 bundle schema 校验 |

`ts-fsrs` 的传递依赖 `@open-spaced-repetition/srs-kit` 1.0.1 使用 BSD-3-Clause。

## 开发/测试依赖

| 名称 | 许可证 | 用途 |
| --- | --- | --- |
| `typescript` | Apache-2.0 | 类型检查 |
| `vitest` | MIT | 测试 |
| `tsx` | MIT | 运行 TypeScript 脚本 |
| `@types/node` | MIT | Node 类型 |
| `fake-indexeddb` | Apache-2.0 | IndexedDB 适配器测试 |
| `playwright-core` | Apache-2.0 | 浏览器验收 |
| `vite` | MIT | 前端开发与构建 |

完整传递依赖与许可证文本在安装后的 `node_modules` 中。若将来打包发布，应随产物保留适用的许可证与版权声明。

## 字体与视觉素材

当前 UI 使用的字体文件（`apps/web/src/assets/fonts/`）：

- Plus Jakarta Sans — SIL Open Font License 1.1
- Fraunces — SIL Open Font License 1.1

许可证全文随 `apps/web/src/assets/fonts/OFL.txt` 保留，并在构建产物中复制为 `OFL.txt`。对外分发前应继续核对字体版本与许可证。当前没有 AI 生成图片、购买的插画或复制的课程素材。

## 语音素材

- `apps/web/public/audio/listening/` 与 `apps/web/public/audio/lessons/` 下的 MP3 由 Edge TTS 7.4.2 生成（`id-ID-GadisNeural`、`id-ID-ArdiNeural`、`zh-CN-XiaoxiaoNeural`）。生成工具不在运行时加载；音频是静态文件。**微软语音服务的生成内容再分发条款需要另行确认，这里不把它声明为开源素材。**
- `apps/web/public/audio-samples/` 保留了 Piper 1.9.2（MIT 运行时）与 `rhasspy/piper-voices` 的 `id_ID-news_tts-medium`（MIT）样本，用于试听比较；当前生产音频未使用 Piper。
- 曾比较 Meta MMS TTS `facebook/mms-tts-ind`（CC-BY-NC 4.0），未采用、未打包。
- 具体比较、试听入口和重新生成脚本见 `docs/11-audio-voice.md`。正式对外发布前应重新核对语音服务条款或改用许可明确的本地方案。

## 研究与设计参考

以下项目只用于理解产品机制，未复制代码、界面、课程内容或音频：

- [Anki](https://github.com/ankitects/anki)（AGPL-3.0+）
- [Lute v3](https://github.com/LuteOrg/lute-v3)（MIT）
- [LinguaCafe](https://github.com/simjanos-dev/LinguaCafe)（GPL-3.0）
- [H5P](https://h5p.org/)（PHP 库等为 GPL-3.0）
- [FSRS / ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)（MIT）
- 以及 `docs/06-research-and-licenses.md` 中列出的渲染、动效和状态管理候选。

本文件是工程清单，不构成法律意见。正式对外发布前请复核依赖、许可证和素材来源。
