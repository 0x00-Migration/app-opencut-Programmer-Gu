# OpenCut 迁移到 Dopame 的记录

本仓库是开源视频编辑器 OpenCut 的网页端，迁移成 Dopame 的窗口应用（用 acdev 构建，在 acde 运行时里运行）。工作约定见 [AGENTS.md](AGENTS.md)。

## 来源

- 上游：[opencut-app/opencut-classic](https://github.com/opencut-app/opencut-classic) 的 `apps/web`，提交 `cf5e79e`（2026-05-17），MIT 许可，见 `LICENSE`。opencut.app 现在跑的就是这一版。
- **为什么不是 [opencut-app/opencut](https://github.com/opencut-app/opencut)**：那个仓库在从零重写，还没有编辑器。桌面端是 GPUI（Rust 原生界面），网页端的 `/editor` 只有一行 “Coming soon”。它从来不是 Tauri 写的：两个仓库的全部历史（1,567 + 1,731 个提交）里都没有出现过 tauri、src-tauri 或 electron。
- 依赖版本全部钉在上游 `bun.lock` 解析出的版本上。如果重新解析，better-auth 会升级，并多出 4 个类型错误。

## 现状（2026-11-29）

运行时为 libacde-next `7122fb1` + acdev-next `093ccee`（11-27 的各行）或 `0b590d6`（11-28、11-29 新增的各行），都是 GitHub main，宿主机为 macOS arm64。下表每一行都由 `e2e/` 里的测试在完整应用中点出来，并在 Chrome 158 里用同一构建对照（`e2e/chrome-baseline.ts` 或同样的 CDP 脚本）。

| 功能 | 结果 | 怎么验证的 |
|---|---|---|
| 首页、项目页、新建项目、打开编辑器 | 可以 | `full` |
| 导入视频（H.264/AAC MP4）、图片；拖入 104 MB 的视频到素材面板或时间线 | 可以 | `full`、`drop` |
| 导入 MP3、VP9/Opus WebM、SRT 字幕 | 可以 | `sweep`：两种媒体都能加到时间线；SRT 生成两条字幕 |
| 分割、撤销、重做 | 可以 | `sweep`：1 → 2 段，撤销回 1，重做回 2。快捷键是 ⌘Z / ⌘⇧Z 而不是 Ctrl：页面看到的 `navigator.platform` 是 `MacIntel`，OpenCut 据此把 “ctrl” 映射成 ⌘（宿主为 macOS 时的表现） |
| 加到时间线、预览（颜色正确）、播放 | 可以 | `full`：预览左边是红条，播放时画面在动 |
| 导出 MP4 并保存到用户选的位置 | 可以 | `full`：1280×720 H.264 30 fps + AAC，3.07 s，帧颜色与源一致，音量 −21.2 dB（源 −21.1 dB） |
| 导出逐帧对齐 | 可以（11-29 修复） | `export-time` + 逐帧比对：4K、720p 的导出每一帧都与源对应，和 Chrome 一样。修复前整段晚一帧、开头重复第 0 帧 |
| 4K 素材导出 | 可以，较慢 | `export-time`：6 s 的 4K 片段 22 s 导出完（3840×2160，180 帧，AAC）；Chrome 3.6 s |
| 播放帧率 | 720p 正常；1080p 三层降到 18.5 fps；4K 预览基本不动 | `perf` / `chrome-perf`：720p 1 层 / 3 层 30.2 / 30.1 fps；1080p 26.1 / 18.5；4K 0.9 / 1.7。Chrome 全部 30 fps。瓶颈在运行时把解码出的帧画进画布（工作区探针 P27：解码和 Chrome 一样快，画进画布慢 3–4 倍，缩小画也不省），应用里无法绕开 |
| 导出 WebM（VP9） | 选项置灰，注明 “not available on this system” | `sweep`：运行时在 macOS 上只能编码 H.264/HEVC；Chrome 能编码 VP9，选项照常可用 |
| 蒙版（椭圆、删除、文字蒙版） | 可以 | `advanced`：椭圆让四角变黑，删除后画面复原 |
| 字体选择器、Google 字体 | 可以 | `advanced`：预览图正常显示；选 Lobster 后文字蒙版和画布文字都用 Lobster（约 7–11 s，见下表）。`font-export`：导出视频第 0 帧的文字轮廓与预览完全一致（IoU 1.000），与 Arial 版明显不同（0.398） |
| 关键帧 | 可以 | `advanced`：position x 的关键帧开关打开 |
| 项目保存，重启后重新打开 | 可以 | `scripts/check-persistence.sh`：新进程里时间线、素材（OPFS）、预览都和重启前一样 |
| 文字元素的 Font Family 输入框 | 和 Chrome 一样改不了（只留下最后一个键） | Chrome 158 同样：上游行为 |
| 转场、调整层 | 上游未实现 | 面板里是 “coming soon” |
| 特效（模糊）、文字 | 可以 | `features`：无帧错误；全屏大图里能看到模糊效果，文字清晰 |
| 预览全屏（进入、Esc 退出） | 可以 | `features`：492×276 → 1239×696 → 492×276 |
| 变速 2×，保持音高 | 可以 | `speed`：导出 1.56 s，音高 ≈ 440 Hz，与源相同 |
| 自动字幕（Whisper Small） | 可以 | `captions`：“Hello this is” … “brown.”，和 Chrome 结果一样 |
| 保存快照 | 可以 | `extras`：1280×720 PNG，颜色正确 |
| 项目缩略图 | 和 Chrome 一样是黑的 | `full` / Chrome：上游在退出时按第 0 帧渲染，那时第一帧还没解出来 |
| 贴纸面板 | 空的，和 Chrome 一样 | `extras` / Chrome：上游行为 |
| 音效搜索（Freesound） | 不可用 | 应用后端的 `/api/sounds/search` 回 500：需要配置 Freesound API key，属于部署配置，与运行时无关 |

**尚未覆盖**：在 Dopame OS 会话里运行（运行时的 WebCodecs 目前只有 macOS 实现，Linux 上视频编解码仍不可用；见工作区 `docs/research/opencut/`）。

## 为 Dopame 做的改动

代码里每一处都有 `Dopame migration:` 注释。除标注为“上游 bug”的以外，都只在 acde 运行时里生效（按 user agent 中的 `acde/` 或按特性检测），浏览器里保持上游行为。

| 问题（运行时的表现） | 改动 | 位置 |
|---|---|---|
| 机器上装有 Node.js 时，`acdev build` 构建 Next.js 失败（`--bun is not allowed in NODE_OPTIONS`） | 在 `next.config.ts` 里把 `--bun` 从 `NODE_OPTIONS` 去掉 | `next.config.ts` |
| 上游自身通不过类型检查（20 个错误） | 构建时跳过类型检查 | `next.config.ts` |
| 服务端密钥在加载时被强制校验，缺了就所有页面报错 | 改为可选 | `src/env/web.ts` |
| 没有 `WebAssembly.instantiateStreaming`，Turbopack 加载 opencut-wasm 时崩溃 | polyfill | `public/dopame-compat.js` |
| `copyExternalImageToTexture` 写入 `bgra8unorm` 时不转换通道顺序，预览和导出红蓝互换 | 对 `bgra8unorm` 目标自己交换 R/B 后 `writeTexture` | `public/dopame-compat.js` |
| `<a download>` 不存文件 | 用 `showSaveFilePicker` 保存 | `src/utils/save-file.ts` |
| WebGPU 画布要等帧呈现后才能读回，缩略图、快照是透明的 | 渲染后等一个任务再读 | `src/services/renderer/canvas-renderer.ts` |
| 选取 / 拖入的文件 `File.type` 为空，任何导入都失败 | 按扩展名推断 | `src/media/media-utils.ts`、`processing.ts` |
| 拖入超过 64 MiB 的文件不在 `dataTransfer.files` 里 | 从 `items` 的文件句柄取 | `src/media/dropped-files.ts` |
| `requestFullscreen` 不支持 | 用 `acde:window` 的 `requestState('fullscreen')`，并让预览铺满窗口 | `src/hooks/use-fullscreen.ts` |
| 没有 `ScriptProcessorNode`，变速保音高失败 | 用 soundtouch 的离线 API 直接处理采样 | `src/retime/audio-stretch.ts` |
| 打包器在 Worker 的启动脚本返回之后才求值它的模块，而运行时求值 transformers.js 要约 10 s（Chrome 里约 2 s 内就开始报告模型下载进度）；页面创建 Worker 后立即发的 `init` 在处理函数装好之前就到了，没人处理，字幕一直停在 “Preparing audio…”。简单情形下运行时和 Chrome 一样会排队早到的消息、上报 Worker 错误（探针 P22、P23） | Worker 就绪后发 `ready`，收到后再发 `init`；Worker 出错时报错 | `src/services/transcription/` |
| 不允许从外部主机 import ES 模块，onnxruntime 的 wasm 胶水从 jsdelivr 加载失败 | postinstall 把这两个文件复制到 `public/ort/`，Worker 从本应用加载 | `scripts/copy-ort-assets.mjs`、`worker.ts` |
| `AudioContext` 忽略 `sampleRate`，字幕音频是 48 kHz 却当 16 kHz 用（“(Gibberish)”） | 采样率不对时改用 `OfflineAudioContext` 重新解码 | `src/media/audio.ts` |
| WebGPU 画布在渲染的同一任务里读回，得到的是上一帧（探针 P29）；导出把画布交给编码器正是在同一任务里，整段导出晚一帧，开头重复第 0 帧 | 渲染后等一个任务再交给 `CanvasSource`（同缩略图的做法） | `src/services/renderer/scene-exporter.ts` |
| 运行时在 macOS 上只能编码 H.264/HEVC，选 WebM 导出会在中途失败（`vp09… is not supported`） | 打开导出面板时用 mediabunny 的 `canEncodeVideo("vp9")` 检测；不支持时 WebM 选项置灰并注明，已选的 WebM 退回 MP4（特性检测，浏览器同样受益） | `src/components/editor/export-button.tsx` |
| 样式表里 `@font-face` 的字体不用于画布文字（同源也不用），跨源的（Google Fonts 的 `<link>`）连 DOM 文字也不用：`document.fonts` 报 “loaded”，却仍用后备字体；用 `FontFace` API 加入的字体两边都用（工作区探针 P25） | 读同一份 CSS，逐条 `@font-face` 用 `FontFace` 加载并加入 `document.fonts`。Google 给运行时的 user agent 返回整份 TTF（Lobster 392 KB，Chrome 拿到 17 KB 的 woff2 子集），所以选字体要等 7–11 s | `src/fonts/google-fonts.ts` |
| 不能解码 AVIF（探针 P26），字体选择器的预览图（当作 CSS mask 的 AVIF 精灵图）是空白 | 附带 WebP 版精灵图（`scripts/convert-font-sprites.sh` 生成：白色 + AVIF 的 alpha，无损），运行时里用它 | `src/fonts/sprite-url.ts`、`public/fonts/*.webp` |
| **上游 bug**：特效图层的帧描述字段名与合成器不一致，加特效后每一帧都报错（Chrome 也一样） | 同时发送合成器读取的 `effect_pass_groups` | `src/services/renderer/compositor/` |

## 构建

```sh
bun install --frozen-lockfile     # postinstall 会把 onnxruntime 文件复制到 public/ort/
acdev check --platform linux
acdev build
```

CI（组织模板，acdev 0.1.3）跑的就是这三步。CI 运行记录见仓库的 Actions 页面。

## 测试

在 Dopame 工作区里用 `scripts/acdev.sh` 运行（它会选工作区的运行时和配套 CLI）。**一次只跑一个文件**：多个文件会同时跑 `next build`，抢 `.next/lock`。

| 测试 | 内容 |
|---|---|
| `e2e/full.e2e.ts` | 导入 → 时间线 → 预览 → 播放 → 导出并保存 → 项目缩略图 |
| `e2e/features.e2e.ts` | 特效、文字、预览全屏 |
| `e2e/speed.e2e.ts` | 2× 变速并保持音高，导出后可检查时长和音高 |
| `e2e/drop.e2e.ts` | 拖入大文件（`SMOKE_BIG=<超过 64 MiB 的视频>`） |
| `e2e/captions.e2e.ts` | 自动字幕（`SMOKE_SPEECH=<带人声的片段>`；`SMOKE_KEEP_EVIDENCE=1` 保留运行时日志） |
| `e2e/extras.e2e.ts` | 贴纸、保存快照、音效面板 |
| `e2e/sweep.e2e.ts` | MP3 / WebM / SRT 导入，分割与撤销重做，导出格式 |
| `e2e/advanced.e2e.ts` | 蒙版、字体选择器与 Google 字体、关键帧（`--timeout 300000`） |
| `e2e/font-export.e2e.ts` | 文字蒙版分别用 Arial、Lobster 导出，并存下当时的预览帧，用 ffmpeg 对比文字轮廓（`--timeout 300000`） |
| `e2e/perf.e2e.ts`、`e2e/chrome-perf.ts` | 播放帧率：每个片段 1 层、3 层，数 `GPUQueue.submit`（`SMOKE_PERF_MEDIA=<逗号分隔的片段>`；Chrome 对照用同一段页面代码 `e2e/perf-probe.ts`） |
| `e2e/export-time.e2e.ts`、`e2e/chrome-export.ts` | 导出耗时（`SMOKE_EXPORT_MEDIA=<片段>`），Chrome 里导出同一片段作对照 |
| `scripts/check-persistence.sh` | 重启后项目还在。`acdev test` 的会话只在内存里存网页存储，连刷新都会清空，所以这项用两个 `acdev dev --headless` 会话检查；会在本机的 acde 网页存储里留下一个项目 |
| `e2e/opencut.e2e.ts`、`e2e/import.e2e.ts` | 早期的冒烟测试 |
| `e2e/chrome-baseline.ts` | 在 Chrome 里跑同一流程，作对照（`bun e2e/chrome-baseline.ts`，需要先 `acdev build`） |

截图和结果写到 `build/smoke/`（不入库）。
