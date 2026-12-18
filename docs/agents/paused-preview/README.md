# 原生预览暂停重绘交接 · 2026-12-18

**下一步先在 Windows 定位两次播放停顿，再拆开 Mac 首帧和恢复延迟。** 目前保留两项候选改进，暂缓合并。最重要的是保持每路视频画面正确和拖动、播放流畅。请勿为了减少内存直接削减预读、缓存或线程。

## 还原本轮对照

分支固定在 feature/wgpu 的 `727f9b463`，nsh `fb1e84e27573abb2e08b7a2cae8c9e83f4f688b8`。Windows 使用 `86c66f59`，Mac 使用 `727f9b463`，两者的 `engine/src` 和 `studio/ext/moga-native` 一致。分支上的产品源码保持实测前状态，按需在干净副本应用补丁。不要把最新 main 当成 A。

```sh
git fetch origin handoff/paused-preview-20261218
git worktree add --detach ../moga-preview-ab FETCH_HEAD
cd ../moga-preview-ab
p=docs/agents/paused-preview
python3 "$p/summarize.py"
git apply --check "$p/01-redraw.patch" && git apply "$p/01-redraw.patch"
# 此处是 A。先构建、保存 A 映像，再应用增量。
git apply --check "$p/02-filter-and-target.patch" && git apply "$p/02-filter-and-target.patch"
# 此处是 B。只回到 A 可用 git apply -R "$p/02-filter-and-target.patch"。
cargo test --manifest-path engine/Cargo.toml --locked --release --lib media::tests:: -- --test-threads=1
```

在 Dell 按机器规则先运行 `free -g`，重任务用 `~/bin/heavy` 包裹，构建串行。两份补丁包含测试，定位点见 [01](01-redraw.patch) 和 [02](02-filter-and-target.patch)。

- **A 已经修复暂停旧画面。** 解码结果抵达时，若仍有落后或等待的画面，`Media::redraw_when_ready` 会唤醒原生 Stage。检查 `engine/src/media/ahead.rs`、`engine/src/media/mod.rs`、`studio/ext/moga-native/src/stage.rs`。更早未修复版能推进合成帧号，视频却仍停在旧图。
- **B 只加两处改动。** Reader 在取回复前发布当前可用的源帧范围，工作线程仍交回所有结果，只有可用的回复才通知重绘。保留一路先到先更新。其次，实时模式进入新片段时，若第一张图还在解码而播放头已前移，将新目标排到后续预读之前，保持队列深度上限。
- Dell 此前组合版 51 项 release 媒体测试通过。重点看 `paused_readers_wake_only_for_pictures_they_can_show` 和 `a_seek_that_stops_while_entering_a_clip_reaches_its_final_frame`。原生主测没有触发第二项的 `first < index`。两端独立受控解码最终复测均为 A 0/5、B 5/5。A 解出 0、4 至 9 后仍显示 0，B 解出 0、3。Windows 早期专项曾在切换前等待打开回调超时。人工延迟 80 ms 仅验证顺序。真实跨片段性能仍待测。
- 不要混用 Dell 上一轮的单项数据。Dell 的完整性能对照只测了过滤通知。组合版有额外跨剪辑点截图验证。另一次网页与导出的 `pnpm bench` 在 teaser-slash 第 282 帧超过图差阈值，之前也失败，未更新基线。产品合入前仍要按项目要求完整验证。

## 实测记录

原生 release Host，独立工程、单 Host、两版相同探针，交替先后并反序复核。下表是逐轮中位数 A → B，末列为最后一次定位后重复提交的总次数。忽略首张，所有视频 Picture ID 都和上一张相同才算重复。78 次有效流程均正确对齐第 53 帧，之后无持续重绘。Windows 76 个半幅截图哈希匹配，Mac 诊断截图与原片对照通过。

| 设备及原片                    | 对数 |      播放 fps |   播放 P99 ms |      恢复 fps | 末点对齐 ms | 重复总次数 |
| ----------------------------- | ---: | ------------: | ------------: | ------------: | ----------: | ---------: |
| Mac M2 Pro 双路 4K 硬解       |   10 | 29.94 → 29.95 | 45.37 → 45.44 | 29.94 → 29.95 |   219 → 228 |     39 → 4 |
| Mac 单路 1080p DNxHR HQX 软解 |   10 | 29.95 → 29.94 | 49.01 → 49.02 | 29.91 → 29.94 | 8.93 → 8.52 |      0 → 0 |
| Windows RTX 3090 双路 4K 硬解 |   11 | 29.73 → 29.72 | 47.21 → 50.08 | 29.71 → 29.70 |   588 → 610 |     21 → 0 |
| Windows 双路 4K 软解          |    8 | 29.53 → 29.54 | 49.91 → 53.05 | 29.72 → 29.70 | 1049 → 1062 |     41 → 0 |

[Mac 完整流程](mac.csv)、[首帧专项](mac-first.csv)、[Windows 完整流程](win.csv)、[Windows 超过 100 ms 的间隔](win-gaps.csv) 均为本轮摘录。每格顺序 A/B，order 是执行先后。用 [summarize.py](summarize.py) 复算中位数、范围和逐对差。Windows 简表未含分位数和资源列，详见原机 measured.md。末位舍入与原始表可能略有差异。逐对差先相减再取中位数。

每轮 30 fps 原片，固定暂停 180，确认恢复到正确的 181，继续 4.5–5 秒，再快速连续定位，最后静置 2.5 秒。双路 H.264 第二路覆盖右半。Windows 用共享纹理，关闭硬解用 `MOGA_HWDEC=off`，核对暂存上传。Mac 硬解核对 AppleAVD 和 IOSurface，软解用 DNxHR HQX 10 位。记录到 GPU 提交，未验证物理屏幕逐帧呈现。样本少且有后台负载，30 fps 限速下无法判断满载吞吐。两端计时起点、预览尺寸与定位轨迹不同，只比较同机同素材。

- Windows 实测窗口 1440×900，预览 694×390。以约 38 ms 间隔请求 13、286、44、267、21、314、88、273、53。统计整段播放标记之间的推进。软解快速定位整机 CPU 中位 96.79% → 98.68%，短窗采样不足，不能推断瞬时 Host CPU。
- Mac 窗口 1600×1000，预览 854×480。以约 50 ms 间隔请求 36、92、164、252、310、245、140、45、132、230、301、53。按首末提交计算帧率。4K 前 11 个定位点都没在下个指令前全路正确。限定同一目标号后统计整串重复为 123 → 0，和表中的末点窗口不能相加。

## 排查顺序和判定依据

1. **Windows 长停顿。** 先看 `Bhw11` 的 90→91（777 ms）和 `Bsw3` 的 109→110（2622 ms）。同期 nsh 窗口 present 最大约 750、2612 ms。两个线程没有共同帧号，暂时不能锁定因果。A 软解在 0→1 另有 128、158 ms。B 两次反序未复现，均未发现上轮相关的 Kernel-Power 566 RemoteConnection。硬解 Bhw5 另有一次 120 秒启动超时，重测整对，失败留档。优先用同一单调时钟标出取图、GPU 提交、交换链 Present 进入和返回、事件线程等待，关联线程调度与系统事件。独立诊断与正式计时分开。不要主动切换会话。
2. **Windows 硬解拖动。** 末点对齐慢 9/11 对，配对差中位 +29.93 ms（−111.51 至 +365.27）。含静置的定位段 Host CPU 也有 9/11 上升，配对差 +2.90 个单核百分点。记录请求、最后一路目标解码完成、通知、唤醒、再提交，拆分解码与重绘等待。核对新增队列锁的等待，勿仅凭重复提交减少断言性能提升。
3. **Mac 首图和恢复。** 双路 4K 打开到正确首图 1854 → 1888 ms。全程慢 9/10 对，专项慢 3/6 对，合计配对差 +51.54 ms。恢复到正确 181 慢 9/10 对，配对差 +3.66 ms。拆分服务就绪、工程加载、打开解码器、首图到达、首次提交，冷热缓存分开。不要把整个启动差算到解码锁。
4. **补真实跨剪辑点的对照。** 在启用实时模式的新片段刚打开、首图仍未到时再次移动并停止，确认命中 `first < index`。比较 A、只筛选通知、只补目标、两项合用。需同时核对两路源帧、正确像素、一路先到、最终对齐后不再绘制及重新播放。任何反复漏图或可重现的停顿都要先解释。

## 独立的内存实验

[关闭后释放暂存池](separate-idle-pool.patch) 单独应用到干净基线，未参与上述 A/B，勿叠加。它改变暂存池所有权和回调生命周期。硬件解码能直接共享表面时不会取用该池。此前 Mac DNxHR 关闭后 Host physical footprint 1429 → 456 MiB，拖动峰值仍约 1.5 GiB。Windows 软解关闭后共享 GPU 428 → 191 MiB，早期恢复变慢信号在固定暂停帧复测中未稳定复现。不要将 Host、serve、共享页、显存重复相加。#1861 的历史 RSS 不能直接视作可释放量，未确认泄漏。

## 原机证据

分支不包含媒体、二进制、截图、机器账户或整份日志。复跑时复制到新目录并检查缓存助手的内嵌路径，旧证据只读。每次只启一个后台 Host，最后清理自己启动的进程。

- Windows `D:/code/bearpair18/` 下的 REPORT.md、method.md、measured.md、checks.json、gaps.csv、tail.csv、power-day.csv 和 `ab/runs/2160x2-<编号>/studio.log`。早期会话事件对照在 `D:/code/beargap1218/`，暂存池复测在 `D:/code/bearmatch86/`。
- Mac `~/moga-visible-727f9b463-RFjvHx/` 下的 README.md、method.md、overview.csv、first-all.csv、probe.py、caseA.log、caseB.log、validation。暂存池复测在 `~/moga-ab-86c66f59-7iGL9C/`。
- Dell `~/code/drag727/combined-ab.brjbaw/` 保存跨平台复算、源码校验和两端方法摘录。`~/code/drag727/wake.OfuwV2/` 保存 Linux 实验、combined.log 和 bench.log。内存实验见 `~/code/mem1913/`。
