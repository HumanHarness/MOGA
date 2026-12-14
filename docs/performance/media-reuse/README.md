# MOGA 交接｜多轨预览、解码器复用、后台代理与精确导出

2026-12-15 · [HumanHarness/MOGA](https://github.com/HumanHarness/MOGA) · 目标分支 `feature/wgpu` · [总体调查 #1386](https://github.com/HumanHarness/MOGA/issues/1386)

## 从这里开始

本目录是独立交接分支 `handoff/media-reuse-1519` 上的实验记录。当前快照以 `feature/wgpu` 的 `6e45e3b0` 为基准。接手时从最新产品分支开展工作，保留这份快照作对照。已有本地仓库时，可在仓库根目录只读查看文档，不必切换当前分支。

```sh
git fetch origin refs/heads/handoff/media-reuse-1519:refs/remotes/origin/handoff/media-reuse-1519
git show origin/handoff/media-reuse-1519:docs/performance/media-reuse/README.md
```

若要运行脚本，可把这份快照检出到独立目录。下面的命令保留当前工作区，后文的脚本命令以新目录为仓库根目录。

```sh
git worktree add --detach ../moga-media-reports origin/handoff/media-reuse-1519
cd ../moga-media-reports
```

快速入口包括 [原生 4K](reports/report.md)、[代理任务](reports/follow-report.md)、[前台交互](reports/interaction.md)、[连续解码](reports/windows-1494.md) 和 [精确导出](reports/1506-report.md)。

## 给接手 Agent 的任务

> 先核对远端 `feature/wgpu` 和 [#1507](https://github.com/HumanHarness/MOGA/pull/1507) 的关系。若连续解码改动还在 PR 上，先在独立工作树验证它与已合入的 [#1519](https://github.com/HumanHarness/MOGA/pull/1519) 一起运行时的行为。重点检查暂停、跳转、切镜、代理切换和同源多偏移。前台播放要持续推进，后台任务要有进度，精确导出必须拿齐源帧。用下文的对照组复测，保留失败和缺样，分开报告 Windows 与 Mac 的数据。优先定位 Windows 原片回环和重载切镜，别用加大缓存或重试次数掩盖错误。

**最值得带走的结论**是把复用边界划在连续访问序列上。一份视频可以共享索引和已解码画面。同一时刻，四条轨分别在读第 0、60、120、180 帧，它们需要各自的播放位置。即使能共享缓存，也要等四条轨都声明完需求，才能决定哪些帧能被淘汰。编码器则跟随一次输出，从开始到完成或取消。

## 1. 先分清哪些已合入

| 改动                                                                                                                | 交接时的状态                                                                                                            | 作用                                                               |
| ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [#1460](https://github.com/HumanHarness/MOGA/pull/1460) · #1397–#1400                                               | 已合入 `37ca438f`                                                                                                       | 原生实时预览按解码能力推进，按实例读，回收离场资源，支持 720p 代理 |
| [#1478](https://github.com/HumanHarness/MOGA/pull/1478) · #1461–#1463                                               | 已合入 `7655e53e`                                                                                                       | 代理规格、优先级、任务状态、前台让行、Studio 读代理、缺失原片保护  |
| [#1507](https://github.com/HumanHarness/MOGA/pull/1507) · [#1494](https://github.com/HumanHarness/MOGA/issues/1494) | **仍开放**，`555f78b8`，当时 17 项检查通过                                                                              | 浏览器预览跨绘制保留连续解码游标                                   |
| [#1519](https://github.com/HumanHarness/MOGA/pull/1519) · [#1506](https://github.com/HumanHarness/MOGA/issues/1506) | 已合入 [`6e45e3b0`](https://github.com/HumanHarness/MOGA/commit/6e45e3b009e8fce8548a2681e235b2eab9b2e188)，issue 已完成 | 按整次绘制保留全部必要偏移，禁止向编码器交付缺帧结果               |

这是分支快照。#1519 合并时有 5 项检查通过、12 项非必需检查仍在运行，无失败。发布这份交接记录时，17 项检查已全部通过。实现是 `84696a78`，`7ae78012` 只登记快速测试清单。#1507 与 #1519 曾在临时合并树一起跑通一对 4K 导出。做新实验前重新取远端状态，尤其检查同一个 `runtime/engine-media.ts` 上的两组改动。

```sh
git fetch origin feature/wgpu
git log -1 --oneline origin/feature/wgpu
git branch -r --contains 555f78b8
git diff 351456f2 7ae78012 -- engine/src/media/mod.rs runtime/engine-media.ts
git diff 7655e53e 555f78b8 -- runtime/engine-media.ts runtime/engine-serve.ts
```

如果本地没有 PR 提交，先取 `git fetch origin refs/pull/1507/head`。若后续采用 squash 合并，还要在目标分支检查 `releaseCursor` 和行为测试，单看原 SHA 的祖先关系会漏判。

## 2. 参考过的最佳实践，以及在 MOGA 的取舍

| 依据                                                                                                                                         | 实际含义                                                                                       | MOGA 的应用与边界                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [W3C WebCodecs 规范](https://www.w3.org/TR/webcodecs/) 和 [MDN 队列与 flush](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API) | 编解码工作异步排队。解码器 flush 之后下一次输入要从关键块开始。频繁 flush 也可能影响编码质量。 | 保留连续读取状态。用有界请求限制在途工作。结束时排空输出，取消时清理。不要把 flush 当成逐帧同步手段。      |
| [Mediabunny Media sinks](https://mediabunny.dev/guide/media-sinks)                                                                           | 按时间戳批量取样能减少重复解码，时间戳还可由惰性迭代器提供。                                   | #1507 在下一帧恰好接续时复用迭代器。对不连续请求另开读取序列。保留当前正在拷贝、下一批仍需要的帧。         |
| [GStreamer Bufferpool 设计](https://gstreamer.freedesktop.org/documentation/additional/design/bufferpool.html)                               | 缓冲区还有消费者持有引用时不能归还池。                                                         | 借用生命周期原则。#1519 在整次绘制结束后统一淘汰。这里没有引入 GStreamer，也没有建立跨工程的解码器对象池。 |
| [MDN 使用 WebCodecs](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API/Using_the_WebCodecs_API)                                 | 要控制积压，及时关闭不再使用的帧，异步错误要能传回调用方。                                     | 一次输出拥有自己的编码会话。释放样本、完成封装和处理错误都有明确位置。浏览器编码由 Mediabunny 包装。       |

这里区分了公开接口约定和项目内部策略。18 帧预算、48 帧顺读范围、最多两路代理任务都来自本项目代码。没有证据表明 Premiere Pro 或 DaVinci Resolve 内部使用相同调度方式，不能据此推断它们如何复用解码器。

## 3. 顺着代码看四条路径

### A. 原生播放跟随能解出来的帧

[旧问题 #1397](https://github.com/HumanHarness/MOGA/issues/1397) 把解中间帧的耗时也计入下一轮预读距离。越慢越往前跳，超过后端顺读范围就不断 seek。把已经显示的旧帧排在请求尾部还会引发回读。只删尾部请求的 E1 实验能恢复部分负载，更重时仍会冻住。

现在 [Reader::live](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/engine/src/media/ahead.rs#L389) 从已经推进到的位置向前读，交付不晚于目标的最新可用画面。倒退或请求跨过顺读范围才重新定位。原生连续范围为 48 个源帧。[Media::still_for](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/engine/src/media/mod.rs) 区分实例的取帧状态，保留切点预热并回收离场读者。GPU 名额随 reader 生命周期归还。DOM 入口见 [preview-clips.ts](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/runtime/preview-clips.ts)。

导出 `Pace::Every` 要求精确帧，不能沿用实时播放的暂时保持策略。#1404 已涉及 Windows 和 Linux 零拷贝，调度实验先保留纹理导入和色彩转换路径，避免把两种成本混在一起。

### B. 浏览器预览跨绘制保持连续访问

[#1507 的 engine-media.ts](https://github.com/HumanHarness/MOGA/blob/555f78b88fe70b69277547f2ec5e0e6c0ce84a78/runtime/engine-media.ts) 和 [engine-serve.ts](https://github.com/HumanHarness/MOGA/blob/555f78b88fe70b69277547f2ec5e0e6c0ce84a78/runtime/engine-serve.ts) 是本段的版本。旧版还在复制 28 时又收到 [28, 29]，交付 28 后又从 28 重读。重叠去重后，连续播放仍会反复启动读取。最终版本把下一个索引与惰性 samplesAtTimestamps 迭代器保存在 clip 上。暂停、跳转、离场、切换源或销毁时要归还游标。归还游标和销毁整份 Input 是两级资源释放。

回归应看到 [6, 6, 7, 10, 11] 变为 [6, 7, 10, 11]。连续 18 帧只开启一次读取。在单独的五轮连续读取实验中，启动数 696 → 16，重复采样 44 → 0，记录到的目标帧 755/900 → 900/900。仅去重那组等待也清零，但覆盖从 859/900 降到 844/900，说明只看等待率会漏掉漏绘。

### C. 浏览器导出按整次绘制确定所需帧

[浏览器供帧缓存 Fed::finish_draw](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/engine/src/media/mod.rs#L584) 和 [Media::wants](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/engine/src/media/mod.rs#L879) 是关键。之前每访问一个元素就按它的偏移裁剪共享缓存，后面的元素清掉前面需要的帧，重绘也可能永远缺一部分。旧驱动耗尽重试后仍把最后一张画面交给编码器。

1. 每次绘制先收集全部不同源帧，包括命中上次画面的元素。
2. 若有缺帧，先按时间顺序请求必要帧。齐全后再把空位分给离各个偏移最近的后续帧。
3. Web 常规预算为 `FED_KEEP = 3 × AHEAD = 18`，这里 AHEAD 是 6。一次绘制若必需 20 个偏移，就先容纳 20 个。离场后即使没有下一次采样也要缩回预算。
4. [mediaDriver.exact](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/runtime/engine-media.ts#L305) 发现读取失败或重试耗尽时，报告合成帧、文件和原因。中间重绘可以等待，**交给编码器的最后一次回读必须没有 waited=true**。
5. [exportFilm](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/runtime/engine-export.ts) 每次导出建立自己的输出和 VideoSampleSource，循环内等待添加样本并关闭样本，成功 finalize，异常 cancel。没有实现跨文件共享编码器。若考虑跨作业复用，先测初始化在总耗时中的占比，再验证关键帧、时间戳、色彩、取消与输出隔离。

### D. 后台代理让前台先用资源

[ops/proxy.ts](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/ops/proxy.ts) 提交任务，[proxy-jobs.ts](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/ops/proxy-jobs.ts) 接入渲染任务系统，用 Effect 的 scoped 和 acquireRelease 管理占用与释放。[proxy-variants.ts](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/ops/proxy-variants.ts) 定义 FFmpeg 参数和缓存。调度范围是同一服务进程中的工程和窗口。跨进程的操作系统级资源池没有在这里实现。

- 导入先返回。以源文件版本、规格和格式复用可验证的成品或在途任务。当前缺失和即将播放的素材优先，拖动、前台迟到和渲染会限制新任务。已开跑的任务可以继续前进。当前最多同时两路，其中软件编码最多一路，还要满足内存条件。
- 支持 540p、720p、1080p，以及自动、优先原片、优先代理。浏览器使用 H.264 或原片。原生 ProRes Proxy 和 DNxHR LB 需要通过编码和读回探测。暂停不自动切回原片。
- FFmpeg 读取第一路视频，保留时间戳，按显示比例缩小到偶数尺寸，不放大，不带音频。H.264 禁用 B 帧，约每 0.5 秒强制关键帧。Mac 优先 VideoToolbox，Windows 优先 NVENC，Linux 尝试 NVENC 或 VA-API，硬编不可用时可排队软编。缺空间或权限等错误应明确报出。
- 先写临时文件，再探测并验证，通过才发布。完成、失败、取消都要可见，等子进程退出并清掉临时文件后再归还资源。入口包括 `create_proxy`、`proxy_settings`、`jobs`、`cancel`。静帧和正式导出使用原片。缺失原片时保护已有输出。
- Mac FFmpeg 9.1 曾因 `-enc_time_base -1` 导致 26/26 失败。修复传入源流的 time_base 分数，原生环境 26/26 成功。不要恢复依赖版本的简写。

## 4. 报告里的关键对照

### 原生播放 · #1404 零拷贝合入后重测

同机对照 `7510ab8a` → `4656f209`，release、1920×1080 窗口、vsync。下表每格为两次观测，最慢轨按 3–9.5 秒内不同源帧数除以 6.5 秒。Windows 使用 D3D12，Mac 使用 Metal。Windows 早期部分轮次与构建重叠，重载数据只用于判断是否还冻结。

| 用例                                       |             上游原片 |       修复后原片 | 修复后 720p |
| ------------------------------------------ | -------------------: | ---------------: | ----------: |
| BEAR-PC RTX 3090，H.264 60p 四轨最慢轨 fps |            0.8 / 0.8 |      18.6 / 24.5 |     60 / 60 |
| Mac mini M2 Pro，H.264 60p 四轨最慢轨 fps  |        8.923 / 8.462 |  59.692 / 59.231 |     60 / 60 |
| Mac 同用例，全轨命中数，共 570 帧          |                9 / 6 |        560 / 559 |   566 / 568 |
| Mac 非零偏移切点首笔 sampleMs 的 p95       | 482.960 / 565.081 ms | 0.761 / 0.840 ms |    本轮未列 |

Windows 四轨原片能继续出帧，但迟到率仍为 99.82% / 99.47%，代理为 0.18% / 0%。Windows 八轨切镜原片首笔 p95 为 502.19 / 628.09 ms，代理降到 0.39 / 0.28 ms。代理两轮首帧均 12/12 正确，整段仍有 3.00% / 4.33% 迟到。原片同源四轨 6 秒循环补测迟到率为 7.39% / 7.75%。这些场景仍超过 2% 门槛。

切点首笔 sampleMs 只计入绘制内采样。以切点为起点，等到第一次正确采样完成，Mac 的 p95 为 486.20 / 575.65 → 9.08 / 6.75 ms。每轮 12 个切点，nearest-rank p95 恰好是最大值。旧版同源日志按路径取最后一个返回值，无法独立证明每块都错。缺样需单列，不能算成功。Windows 这台机器 HEVC 原片走软解，Linux 没有同口径实测。

### Studio 交互 · #1507 独立分支

固定热代理，播放 4K30 合成约 6 秒并拖动 120 次。后台开启时两份 H.264 4K60 编码均在推进。每版五对交错实验。等待分母来自实际 decodedSamples，漏绘另看覆盖。Windows p95 合并每组 600 次输入，Mac 取各轮 p95 的中位数。

| 场景                            | 无后台的等待次数 / 样本 | 有后台的等待次数 / 样本 | 拖动 p95，关 / 开 |
| ------------------------------- | ----------------------: | ----------------------: | ----------------: |
| Windows 旧版独立复测 `88b7c1ea` |                 241/879 |                   1/838 |    10.8 / 13.1 ms |
| Windows 连续读取 `555f78b8`     |                   0/853 |                   1/864 |    12.1 / 13.1 ms |
| Mac 连续读取 `555f78b8`         |                   0/918 |                   0/918 |    16.6 / 15.9 ms |

Windows 无后台 p95 增加 1.3 ms，有后台持平。配对的后台额外开销中位数从 +2.3 降到 +1.4 ms。Mac 有一次拖动总耗时 2252 ms，原因未定位。这里估计的是事件至下一次绘制机会，不能证明实屏延迟或用户完全无感。旧版开后台反而等待更少，不足以推出转码能加速播放。

### 精确导出 · #1519

- Windows 小样同源与四路径的首帧一致性从 0/5 到 5/5。两台机器各自做 4K30 同源与四路径两轮，每台 40 次编码前 NV12 回读，逐帧对应 SHA-256 一致，最终等待数为 0。同一台机器内固定时间后的四份 MP4 一致。
- Windows 乱序回读序列为 179、0、89、30、30、31、0、121、57、179。相同素材两种路径结果逐帧一致。缺失原片时 Web 报文件和 404，原生返回 1，已有输出保持原哈希。
- Windows 和 Mac 分别比较原生 FFmpeg 同源 0–9、非零切镜 116–125 两段十帧成品，与对应基准逐字节一致。编解码器、封装时间和上游像素路径都会改变文件。不要把 WebCodecs 与 libx264 之间，或不同平台之间的文件哈希相等当作要求。
- Windows Rust release 122 项通过。Mac 浏览器相关 12/12，Rust media 45/47。Apple 色彩用例 full.mp4 28.7 dB、pq.mp4 32.5 dB，均低于 40 dB，父提交也复现。保持这两个用例可见。
- `7ae78012` 的 WSL `pnpm check` 最终通过，普通测试 2163 项、示例 11 个。渲染首轮 181/183，WebKit 平台用例在 Mac 通过。另一个 40×40 裁剪用例遇到 Chromium no damage，自动重试只运行了包装文件，随后单跑真实用例 3/3 通过。随机 UI 检查仍出现 6 次定位超时。交接整理期间只复跑了下述导出对照和数据复算。

## 5. 最短复现路径

### 先用本目录的脚本验证导出

从所测 MOGA 工作树根目录运行。使用仓库版本的 Node、pnpm 和 Rust，准备带 libx264 的 FFmpeg、ffprobe、支持 WebGPU 和 WebCodecs 的 Playwright Chromium。按 [engine/README.md](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/engine/README.md) 准备支持 Wasm 的 clang。以下构建命令用于该版本的 Rust 引擎，TypeScript 由 Node 直接运行。若切换提交，必须同步重建对应 JS 与 Wasm。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
cargo install wasm-bindgen-cli --version 0.2.130 --locked
cargo build --release --lib --target wasm32-unknown-unknown --manifest-path engine/Cargo.toml
wasm-bindgen --target web --out-dir engine/pkg engine/target/wasm32-unknown-unknown/release/moga_gpu.wasm
node docs/performance/media-reuse/verify-offsets.mjs
node docs/performance/media-reuse/verify-offsets.mjs /path/to/h264-30-0.mp4
```

第二条导出命令中的素材路径需要替换为本机路径。已有对应工具可直接使用。若使用独立构建目录，设置环境变量 `MOGA_ENGINE_PKG` 指向同时含 moga_gpu.js 和 moga_gpu_bg.wasm 的目录。脚本在独立临时目录写入素材、TSX、MP4 和 JSON，首行给出位置。无参数用 FFmpeg 生成 320×180 动态小样。可选参数为至少 8 秒、3840×2160、30 fps 的 H.264 动态素材，建议使用无音轨的基准片，预留四倍源片磁盘空间。

脚本固定浏览器日期、关闭加速视频编码，生成同一路径与四份相同内容不同路径两种四轨工程，偏移 0、2、4、6 秒。它在测试页面内观察 exportFilm 的 planes 返回值，核对实际 206 路径数、0–9 的帧序、等待状态、逐帧哈希和 MP4 字节，最后用 FFmpeg 解码检查。新版本若改变调用形态，请更新观察点，切勿在没有采到帧时判绿。相同输出能验证复用一致性，独立的绝对帧正确性仍依赖已知源帧或逐画块对照。

本次 BEAR-PC 使用 `7ae78012` 工作树和对应实现的已编译 Wasm，小样与原 4K 素材各 40 次回读通过。4K 完整文件 SHA-256 为 `ebb6b7820e6fce15ea31e1a55f403158657388cb5646889a2b1f0103faa207e5`，与旧报告一致。一次 4K 运行在全部断言通过后，Playwright 等待关闭 Chromium 超过 20 秒，随后核对该进程已退出。本目录的脚本为关闭预留 120 秒。此脚本仅验证内容，不能用来测性能。

### 无需 MOGA 或 GPU 也能复算 Windows 交互数据

在交接分支的仓库根目录运行下列命令。第一个脚本输出 late 的顺序是等待数、实际样本数。第二、三个命令的 total 依次为等待、不同目标帧、读取启动、重复采样。

```sh
node docs/performance/media-reuse/reports/a4stats.mjs clean1 idleFixed
node docs/performance/media-reuse/reports/trstat.mjs idleAB
node docs/performance/media-reuse/reports/trstat.mjs streamAB
```

### 重跑播放矩阵时统一口径

- 原生用 release 的逐元素测量版 moga-play，1920×1080、vsync。普通片 9.5 秒，完整非零偏移切镜至少 10 秒，末切在 9.5 秒、第 285 帧。Group 内 Video 使用相对起点 0。历史测量程序需要另备，本目录的脚本仅覆盖 Web 导出。
- 基准片为 3840×2160、12 秒、testsrc2 加噪声、2 秒 GOP、2 个 B 帧。H.264 30/60p 分别 60/90 Mbps，HEVC 分别 40/60 Mbps。两版使用同一份输入文件。每个临界用例至少两轮。Windows 关闭高开销的 CIM 采集，避开并行构建。
- 逐元素记录请求、实际显示源帧、空返回、未来帧、后端、返回尺寸和 sampleMs。先查正误，再看吞吐。原片与已生成代理分目录，保留原片。返回 1280×720 才能确认用到 720p。仅有代理文件或 AVFoundation 标签不能证明实际硬解。
- Studio 做至少五对交错测试。固定工程、窗口、热缓存、播放位置和输入轨迹。检查 timing 200、bytes 206、实际代理 URL、原片请求和两个任务进度。分别报全部、首秒后、漏绘、最长间隔、拖动 p95 和配对差。不要从平均帧率推出交互无感。
- 改动后跑 `pnpm check`，并核对 [回读测试](https://github.com/HumanHarness/MOGA/blob/6e45e3b009e8fce8548a2681e235b2eab9b2e188/test/engine-media.test.ts)、[播放测试](https://github.com/HumanHarness/MOGA/blob/555f78b88fe70b69277547f2ec5e0e6c0ce84a78/test/playback.test.ts)、Rust media、两组原生导出和缺片保护。不能禁用失败项。记录版本、构建哈希、失败日志、前后对照和测量限制。

## 6. 下一轮优先级和验收

1. **先验证两条浏览器路径能共存。** #1507 与当前上游组合后，重跑连续、重叠、跳转、暂停、切镜、刷新、销毁。确认释放后没有迟到回调污染新请求，导出回读无未满足请求。保留 20 偏移和离场回收用例。
2. **追 Windows 瞬时停顿。** 对比八轨与两轨、原片与热代理。在第 135 帧和第 213–224 帧附近同时记录目标帧、实际绘制间隔、reader 进退场、GPU 名额和解码等待。先区分根本没绘制、绘制时无帧、拿到错误帧。目标为迟到率 ≤2%，12/12 切点首帧正确，并单报漏绘。约 2 ms 的采样目标与端到端延迟分开验收。
3. **把后台无感变成可重复的体验测试。** 保证后台确实推进。记录拖动时的前台让行、进度展示、取消和失败清理。扩大交错轮次后再约定交互 p95 的可接受增量。现有五对不足以给所有设备设硬阈值。
4. **另行跟踪色彩和跨平台差异。** Apple 两条色彩失败保留父提交对照。Linux 需要单独测 VA-API、软件回退和码率矩阵。未经实测不可外推。

## 7. 证据索引

| 文件                                                                                                               | 内容                                                     |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| [原生 4K 报告](reports/report.md)                                                                                  | 含 #1404 后基准、早期失败、切镜与导出，按提交区分        |
| [代理任务报告](reports/follow-report.md)                                                                           | #1478 的验证记录、格式、FFmpeg 兼容性、缺片保护          |
| [Studio 历轮交互](reports/interaction.md) · [Windows 解码复用](reports/windows-1494.md)                            | 五对交错、只去重与连续读取的独立对照、旧版发现的导出问题 |
| [精确导出报告](reports/1506-report.md) · [4K 逐帧](reports/1506-4k-ready.log) · [乱序](reports/1506-shuffle.log)   | #1519 及其与 #1507 的组合验证                            |
| [可运行脚本](verify-offsets.mjs) · [小样记录](reports/verify-small/run.log) · [4K 记录](reports/verify-4k/run.log) | 两个目录各含四份 JSON，逐帧哈希与等待数可独立比对        |
| [校验清单](SHA256SUMS)                                                                                             | 本目录中除清单自身外所有文件的 SHA-256                   |

历史附件记录的是各自提交当时的状态，引用的本机路径、临时程序和待办可能已失效。本目录保留核对数据所需的 Windows JSONL 字段、关键日志和完整检查的结果摘录。Mac 结果来自对应机器的复测报告，仅有汇总。未附原片、成品视频、Mac 临时目录、依赖或引擎二进制。
