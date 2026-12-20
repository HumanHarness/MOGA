# MOGA 总交接（给新的 orchestrator）

写于 2026-12-20（用户在东京时区）。这份文件是入口：先读完它，再按工作流打开 `workstreams/` 里对应的文件。
每个工作流文件是当时负责那条线的 agent 写的，细节（代码位置、命令、坑）以它为准；这里只汇总状态、下一步、卡点和要用的机器。
状态是 2026-12-20 06:50 UTC 前后按 GitHub 核对的，接手时先用 `gh api` 再核对一遍（PR 可能已合并或又动了）。

- 仓库：`HumanHarness/MOGA`（集成分支 `feature/wgpu`，还没合回 `main`）、`HumanHarness/moga-site`（`main` 自动部署生产站）、`HumanHarness/nsh`（longbridge/nsh 的 fork，MOGA 固定在它的某个 commit 上）。
- 当时 `feature/wgpu` 头：`94a28ed3`（#2285 合入后）。nsh `main` 头：`714e798`，MOGA 固定的也是它。

## 一、长期规则（用户的项目规范，所有工作流都要遵守）

1. **依赖一律用 pnpm，装最新版本**（`pnpm add <pkg>@latest`，之后 `node scripts/studio-licenses.ts`，连 lockfile 一起提交）。
2. **性能问题先查清底层原因，再做根本、通用的修复**，不针对某个工程或某个视频调参。每次优化（包括 hill climbing 式迭代）之后，都要说明改了哪部分、为什么这样改，并给出前后数字。
3. **不要在用户电脑上弹出文件管理器**（Finder、File Explorer、文件夹窗口），不要用 `open` / `explorer` / `xdg-open` 打开文件夹。测试和脚本里设 `MOGA_FILE_MANAGER=off`；不要在用户机器上跑整套 TS 测试（`test/projects.test.ts` 会开 Finder）。
4. **需要真 GPU 的测试或基准，直接在用户的机器上跑，不用先问**（BEAR-PC、Mac mini 等）。要和其他任务错开：BEAR-PC 上先看 `D:\code\BEAR-PC-BUSY-*.txt` 标记，有别人的就等；自己跑时放一个标记，`finally` 里删掉；只杀自己的进程；不删别人的标记。Mac mini 也常被几个任务同时用，先看负载。
5. **各台机器上的 nsh 一律用 HumanHarness/nsh fork，并固定版本**（`node scripts/setup-nsh.ts --link`；当前固定 `714e798`；需要时用 `MOGA_NSH_HOOK=off` 关掉换 nsh 的 Git hook）。nsh 改动先在 fork 上开 PR、合入，再在 MOGA 里改 `studio/ext/moga-native/Cargo.toml` 的 rev。
6. **所有 UI/UX 改动：每个线程维护一个 artifact**，每做完一个功能就把 before/after 效果图（亮色和暗色）加进去，方便验收。
7. **合并门槛**（用户多次重申）：GitHub CI 全绿 + 真机测试通过 + TLA 模型 / monkey / seeded 测试覆盖、没有未处理的边界情况。满足后 squash 合并（`gh api -X PUT repos/HumanHarness/MOGA/pulls/N/merge -f merge_method=squash`；草稿先 `.../pulls/N/ccr/ready_for_review`）。有几个 PR 用户另外说了"等我看过 UAT 再合"，见各条。
8. **PR 的证据图可以直接上传到公开的 media.botharness.ai，不用再问**（用户 2026-12-20 给的长期授权）：`pnpm evidence:publish --file <png> --source-sha <完整 sha> --reviewed`（R2 偶尔失败，重试）。改了 `studio/` 的 PR，CI 的 `evidence` 检查要求正文里有亮/暗 Before/After 图和一行 `Design review:`；没有视觉变化就加 `no-visual-change` 标签。
9. **生产环境不动**：生产部署、生产 Hub 发布、合并 moga-site `main`（会自动部署生产站）都要用户明确同意。唯一已批准的生产发布见"云同步"一节。
10. **分支不要打包进 handoff**：用户明确不喜欢 `.bundle` / `.patch` 交接，接手很麻烦。工作做到一半要停，就把分支推上去（必要时开 draft PR），在 PR 或工作流文件里写清楚哪里没过。

### 仓库里的惯例（常踩的坑）

- 所有 PR 目标 `feature/wgpu`（不是 `main`）。标题 `<area>: <祈使句>`。PR 正文按 `.github/pull_request_template.md`，要有 `## Design record`。必须有一个 `risk:*` 标签和 `area:*` 标签；建 PR 后把 DoodleBears 设为 assignee 并请求 review。
- pre-push hook 跑 `pnpm check`：只改文档时只跑格式/lint/类型，改代码时 20–30 分钟。不要 `--no-verify`（个别线程经用户同意用过，写在各自文件里），不要 force-push。渲染测试需要本地新的 `engine/pkg`：拉了 engine 改动后先 `node scripts/engine-wasm.ts`（约 2 分钟）。`tsx-ops-monkey`、`node-edits` 在高负载下偶尔挂，单跑能过。
- 格式化用 oxfmt（`pnpm exec oxfmt <file>`），不是 prettier。文件超过 800 行会被 design lint 拒（`timeline-panel.tsx` 正好 800 行，`tsx-nodes.tsx` 799 行，`ops/live-copy.ts` 等接近上限）。新测试要登记到 `test/lists/*.txt`；单测用 `node --import ./test/home.ts --test <file>`。
- Studio Web UI 测试：`node scripts/studio-seed.ts --tracks` 拿到工程目录，`MOGA_FILE_MANAGER=off node cli/moga.ts serve --project <dir> --port 8790`，然后在 `studio/` 里 `nsh test --target web test/<x>.test.tsx`。Web 目标拖不住东西，拖放提示只能在 Mac 上看。
- 叠在别的 PR 上的分支，在底下那个被 squash 合并之后怎么接，见 `workstreams/plugin-sdk.md` 的 "How to land a stacked PR"（直接 `-s ours` 会悄悄丢掉别人的提交）。
- nsh hook 有个旧 bug 会把克隆设成 `core.bare=true`，用 `git config core.bare false` 修。
- 测试账号规则：不打印 token；测试账号不往素材市场发布（除非测的就是发布）。旧容器里的 `MOGA_HUB_TOKEN` 是**生产** token，绝不能拿来测试。UAT 测试 token 只在 Mac 的 `.env.test-accounts` 里。

## 二、机器

| 机器        | 系统 / 硬件                                     | 文件夹                                                              | 用途                                                                   |
| ----------- | ----------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| BEAR-PC     | Windows，RTX 3090，i5-12600KF（6P+4E，16 线程） | `D:\code`                                                           | D3D12/Vulkan、Windows 打包、播放与缓存实测、CPU/VRAM 调度测量、ComfyUI |
| Mac mini    | macOS，M2 Pro，144 Hz 显示器                    | `/Users/doodlebear/code`（另有 `/Users/doodlebear/Documents/code`） | 桌面 Studio 真机录屏和截图、拖放、播放测量、UAT 验收、jank.py          |
| MacBook Air | macOS，有 Developer ID 证书                     | `~/Documents/code`                                                  | 正式签名和公证（Mac mini 只有 Apple Development 证书）                 |
| Dell G15    | Ubuntu，RTX 3060 Laptop                         | `/home/doodlebear/code`                                             | Linux NVDEC/CUDA、Linux 性能                                           |

这个项目已批准的设备文件夹是 `/Users/doodlebear/Documents/code` 和 `D:\code`；跑构建、测试、脚本用 Remote Control 会话，只读文件用文件夹访问。

## 三、工作流总表

"状态"一栏：**可合** = 只差 CI/审查/用户点头；**进行中** = 还有代码要写；**待测** = 代码好了，差真机；**未开始**。

| #   | 工作流                                  | 文件                                                           | 仓库 / 分支                                                                                                                                                | PR                                                                        | 状态                         | 机器                                |
| --- | --------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------- | ----------------------------------- |
| 1   | 云同步（#2041–#2054）                   | [cloud-sync.md](workstreams/cloud-sync.md)                     | MOGA，3 个修复分支 `claude/project-thread-uh71ld-{sync2,orgfix,stream}`                                                                                    | #2297（orgfix，已合）、#2298（stream，已合）、sync2 未开；#2266（送组织） | 进行中，有回归               | Mac（UAT）、BEAR-PC（Windows 双人） |
| 2   | 素材市场改成共享图层                    | [market-layers.md](workstreams/market-layers.md)               | MOGA `claude/project-thread-jn8ksg`、`claude/download-priority`、`claude/import-states`；site `claude/project-thread-jn8ksg`；nsh `claude/coloured-cursor` | MOGA #2270、#2286、#2294、#2278、#2283；site #137；nsh #12                | #2270 等用户看 UAT；其余草稿 | Mac mini                            |
| 3   | 播放缓冲与磁盘帧缓存                    | [playback-buffering.md](workstreams/playback-buffering.md)     | MOGA `claude/read-ahead-disk-179774310823730`                                                                                                              | #2284                                                                     | 进行中 + 待测                | BEAR-PC                             |
| 4   | 显示器时钟 / 声卡时钟播放               | [audio-clock.md](workstreams/audio-clock.md)                   | nsh `claude/project-thread-53aen6`；MOGA 同名分支                                                                                                          | nsh #11、MOGA #2232                                                       | 待测                         | Mac mini、BEAR-PC                   |
| 5   | 拖效果卡的落点提示                      | [add-effects.md](workstreams/add-effects.md)                   | MOGA `claude/project-thread-3xrgh2-drop-cues`                                                                                                              | #2292                                                                     | 待测（Mac 录屏）             | Mac mini                            |
| 6   | 片段上下半区（Avid Smart Tool）         | [clip-halves.md](workstreams/clip-halves.md)                   | MOGA `claude/clip-past-end-1797744748`                                                                                                                     | 未开                                                                      | 进行中（4 个测试失败待查）   | BEAR-PC（实体鼠标）                 |
| 7   | 时间线片段缩略图                        | [clip-thumbnails.md](workstreams/clip-thumbnails.md)           | MOGA `claude/project-thread-hzkjoy`                                                                                                                        | 未开                                                                      | 进行中（末帧 bug）           | BEAR-PC、Mac mini                   |
| 8   | 快捷键预设和首启设置                    | [shortcut-presets.md](workstreams/shortcut-presets.md)         | MOGA `claude/project-thread-biyz2w`                                                                                                                        | 未开                                                                      | 已推送，差截图和 PR          | 云端即可                            |
| 9   | 网页版引擎预览打开速度                  | [web-engine-preview.md](workstreams/web-engine-preview.md)     | MOGA `claude/project-thread-kbxh2p`                                                                                                                        | #2293                                                                     | 差证据图 + Mac 测量          | Mac mini                            |
| 10  | Studio 状态更新审计                     | [state-updates-audit.md](workstreams/state-updates-audit.md)   | nsh / MOGA `claude/project-thread-dvf7ze`（仅调查，不要合）                                                                                                | 无                                                                        | 调查完，未修                 | 云端 + Mac mini                     |
| 11  | D3D12 与 Vulkan 噪声像素差（#2280）     | [d3d12-noise-diff.md](workstreams/d3d12-noise-diff.md)         | MOGA `claude/project-thread-r9town`                                                                                                                        | 未开                                                                      | 待测                         | BEAR-PC                             |
| 12  | moga-gpu 在 Windows 退出后残留（#2279） | [windows-process-exit.md](workstreams/windows-process-exit.md) | 无分支                                                                                                                                                     | 无                                                                        | 未开始（只有调查计划）       | BEAR-PC                             |
| 13  | 插件 SDK + UAT 市场收尾                 | [plugin-sdk.md](workstreams/plugin-sdk.md)                     | MOGA `claude/project-thread-tkpfo0-*` 叠加分支；site `claude/project-thread-tkpfo0`                                                                        | #2131 → #2148 → #2152 → #2155 → #2199；#2268；site #127                   | 草稿                         | Mac mini、BEAR-PC                   |
| 14  | 统一资源调度（#2100）                   | [resource-scheduling.md](workstreams/resource-scheduling.md)   | 无未合分支                                                                                                                                                 | 无                                                                        | #2103、#2104 未开始          | BEAR-PC、Mac mini                   |
| 15  | D3D12 启动（#2262）                     | [d3d12-startup.md](workstreams/d3d12-startup.md)               | —                                                                                                                                                          | #2263、#2285 已合                                                         | 完成                         | —                                   |

更早的（12 月 14–15 日）交接，大部分已经合并，作为背景：[moga-1.0-overview.md](workstreams/moga-1.0-overview.md)（1.0 总览）、[tsx-switch.md](workstreams/tsx-switch.md)（#1450 已合）、[web-1.0.md](workstreams/web-1.0.md)、[wgpu-release-packaging.md](workstreams/wgpu-release-packaging.md)、[zero-copy-1404.md](workstreams/zero-copy-1404.md)（#1404 已合）、[colour-footage-and-benchmark.md](workstreams/colour-footage-and-benchmark.md)（#1389、#1442 已合）。它们剩下的事见第五节。

## 四、各工作流：下一步和卡点

### 1. 云同步 — [cloud-sync.md](workstreams/cloud-sync.md)

- 已合：#2062 到 #2281 一长串（文件里有清单）。UAT 在 2026-12-20 用 Mac 复测过 #2042 的 Mac 部分，全部通过。
- **三个修复分支都已在远端**（2026-12-20 08:4x UTC 核对）：`orgfix` → [#2297](https://github.com/HumanHarness/MOGA/pull/2297)（已合入 `feature/wgpu`）、`stream` → [#2298](https://github.com/HumanHarness/MOGA/pull/2298)（已合入 `feature/wgpu`），两者推送前的完整 `pnpm check` 都通过了（之前失败只是缺 `engine/pkg`，先跑 `node scripts/engine-wasm.ts`）。项目文件里的 `.bundle` 不再需要。
- `sync2` 已在远端（WIP，用户同意过一次 `--no-verify`），推送前检查有 7 个回归测试没过，修好后再开 PR。
  - `sync2`：先在根上修好 `test/live-agent-attribution.test.ts:105`、`test/live-agent-handoff.test.ts:44/273/291/559`、`test/live-first-join.test.ts:60`（很可能是新的 `ignored`/fence 应答或 `FileStamps.saw` 和租约、ask 互相影响）。
  - `orgfix`（#2297，已合）：没在真 WorkOS 上试过，没有 Studio 界面。
  - `stream`（#2298，已合）：被杀掉的下载要从头再来；web memfs 仍整文件缓存。
- #2266（送组织）：规则用户已批准，CI 绿，差独立审查后合并，再在 UAT 上送一个测试组织验证。
- 小问题：被移出后，Studio 可能还显示"已同步"最多 15 秒（状态每 15 秒轮询一次）。改成推送拒绝，或在 socket 关闭时立刻查。
- 没覆盖的：BEAR-PC（Windows）双人协作、>10 分钟离线"暂停"、Safari、0.3 客户端、#2047 的 24/72 小时跑、大工程下载。测试组织 `uat2042-20261220` 留给 BEAR-PC 那一轮，跑完后用户已批准删除。
- **用户已批准的 5 项**（2026-12-20 05:08 UTC）：#2053 和 #2054 的生产发布（按 `docs/agents/pr-risk-labels.md` 高风险发布流程：Hub 先、写入方后，两账号隔离检查，准备好回滚命令）；`sync_state` 留在 `agent/tools.json`；复测后删除测试组织；#2266 的规则；#2050 里 Hub 能看到加密工程的路径和哈希这一取舍。
- 机器：Mac（UAT 验收，测试 token 只在那里）、BEAR-PC（Windows 双人）。

### 2. 素材市场改成共享图层 — [market-layers.md](workstreams/market-layers.md)

- **#2270**（图层包）：CI 绿、已标 ready。**用户说要先自己看 UAT 再合。** UAT Hub 上已有 12 个 2.0.0 包（95 个图层），还没从 UAT 导入到 App 里检查；product-ui 没发布，生产 Hub 没动。
- 下一步：在 UAT 上逐个图层亮/暗检查（能播、封面、时间、关键帧、节点），截图加到 artifact https://claude.ai/artifact/2cLPkg19L8UMvLqFJk8KuU ；修弱封面（keyword-captions、light-sweep 是空白，另有 5 个偏弱）；用 `c4602a14` 之后的代码重新打 product-ui，在真 CEF 里确认 device-3d 能画出来，再发到 UAT；用户看过 UAT 后合 #2270 → 问过再发生产 Hub → 删 0.x 组件。
- **#2286**（全局下载队列）：草稿，CI unstable，要看 CI；可能还需要 "queued" 文案的亮/暗证据图。不要让任何人再做第二个下载队列；3 级还是 5 级优先级用户没定。
- **#2294**（市场卡片的导入状态）：草稿，本地完整检查通过；下载是模拟的，没在真 App 里从 Hub 导入过；差正文里的证据图（可直接上传）。
- **#2278 / #2283**（滑块宽度 / 数字框拖动速度区，#2283 叠在 #2278 上）：草稿，差证据图；#2283 还没在桌面 App 里用手拖过。
- **nsh #12**（彩色光标）：草稿；Mac 真窗口测过，Linux CI 绿，Windows 能编译（lint 修复在重跑），Windows/Linux 没人看过实际效果。合入后改 MOGA 的 nsh rev，再接到数字框上。
- **site #137**（网站数字拖动速度区）：草稿，CI 绿，等用户审，然后合并 + 部署（部署要用 `MOGA_CLOUDFLARE_API_TOKEN`，每次部署前问用户）。
- 机器：Mac mini（UAT 检查、桌面 App 手测）。

### 3. 播放缓冲与磁盘帧缓存 — [playback-buffering.md](workstreams/playback-buffering.md)

- **#2284**（草稿，`25a814cf`，CI 全绿）。BEAR-PC 上 read_ahead 已测过：五万星工程二次播放 103→34 ms/帧。
- 下一步：实现暂停时预读（模型里的 WantPaused / ColdPlay，`stage.rs` 约 1517、1586 行）；把在 BEAR-PC 上复现 bug 的三个引擎测试补进 `frame_cache.rs`；更新 PR 正文；BEAR-PC 复测（关闭重开、替换视频、放不进内存的 60 秒片子）。
- 遗留：带视频的重工程每帧仍约 36 ms 花在 read-ahead；stars+cuts 二次播放出现 2 次卡顿（新回归，要查）。根本修法是只采样视频节点，见文件第 9 条。
- 用户新提的两件，**未开始**：预览面板的进度条播放时会往回跳（先查原因，看 `studio/features/native-stage.tsx` 约 430、493 行）；时间线标尺下面加缓存条（绿 = 内存，蓝 = 磁盘），要引擎报告已缓存区间，并配亮/暗前后图。
- 机器：BEAR-PC（只测量，不从那里推送）。

### 4. 显示器时钟 / 声卡时钟播放 — [audio-clock.md](workstreams/audio-clock.md)

- nsh #11（CI 绿）+ MOGA #2232（固定 nsh `45a3f36`）。MOGA CI 里 `web` 挂了一个和本 PR 无关的同步测试，重跑一次失败的 job。
- 下一步：Mac mini 上 3 个工程前后各播两次 60 秒的测量（Remote Control 会话排过队，先去 `~/code` 看有没有结果）；BEAR-PC 先编译检查 Windows 后端（`display_target()` 从没在 Windows 上编译过），再测量 + jank.py；把数字写进两个 PR。
- 合并顺序：先合 nsh #11 → MOGA 改 rev 到 nsh `main` 上的合并 commit → #2232 转 ready。
- 机器：Mac mini、BEAR-PC。

### 5. 拖效果卡的落点提示 — [add-effects.md](workstreams/add-effects.md)

- **#2292**（草稿，`6053f0dd`）：正文还差 `Design review:` 一行和证据图。
- 下一步：看 CI；在 Mac mini 上切到这个分支（nsh 固定 `714e798`，`MOGA_NSH_HOOK=off`），亮/暗录屏各个场景（文件里有清单）；加到 artifact https://claude.ai/artifact/5z8UbpgoBiwMTFQ6XDG5HY 的"拖放提示"项。
- 还没修的（#2292 之后）：把节点框拖到连线上时，Esc 不取消、一次拖动要按两次 ⌘Z 才能撤销、短连线上被拖的框盖住提示、插入后和邻居重叠。先修 Esc 和一次撤销（用户要"每个状态都能回去"）。
- 机器：Mac mini（只有它能真拖）。

### 6. 片段上下半区 — [clip-halves.md](workstreams/clip-halves.md)

- 主功能 #2273 已合。后续分支 `claude/clip-past-end-1797744748`（拖到片尾之外的片段不再消失），已推送，没开 PR。
- 下一步：在基线 worktree 上跑 `timeline-range`、`timeline-panel`、`timeline-move-track`、`timeline-new-track`，看失败是不是本分支造成的；修；重跑 `pnpm check`；把片尾前后图加到 artifact（slug `d8e16077-e304-47f1-ab65-73f711b793c1`）；开 draft PR。
- **用户已决定（2026-12-20）：剪映键位下上下半区也默认打开。** 分支上的 `halvesOn` 现在只在 MOGA 键位下默认开，要改成剪映（以及没选过预设时）也默认开，并改对应测试。
- BEAR-PC 实体鼠标测试需要用户在机器前授权鼠标控制。
- 机器：BEAR-PC。

### 7. 时间线片段缩略图 — [clip-thumbnails.md](workstreams/clip-thumbnails.md)

- 分支 `claude/project-thread-hzkjoy`（`f5343696`，含 Mac mini 基准结果），没开 PR。
- 下一步：修 `core/clip-stills.ts` 的 `askedFor` 末帧问题（要夹到最后一帧的开始，不是 `duration - 1 ms`）并加测试；让探针在整个窗口里都有缩略图在生成；在 BEAR-PC 上跑同样的基准；开 `bench:` PR。之后做色彩核对（4K HEVC/HDR、ProRes、Log 素材）。
- BEAR-PC 上 `D:\code\tmp-stills-hwaccel-1219`（2.9 GB）用户要求保留。
- 机器：BEAR-PC、Mac mini。

### 8. 快捷键预设和首启设置 — [shortcut-presets.md](workstreams/shortcut-presets.md)

- 分支 `claude/project-thread-biyz2w` 已完整推送，并通过了推送前的 `pnpm check`：`fd42bb7d`（布局 + 编辑器图标）、`f539019a`（草图）、`6e22449b`（草图改用主题间距和圆角）。补丁文件已删除，不再需要。
- 下一步：让草图更清楚；亮/暗截图；更新 artifact https://claude.ai/artifact/WuKrrCb6t9oBRqdHLbtf7N ；开 PR（risk:low、area:studio），CI 绿就合（用户已同意）。
- **用户决定（2026-12-20）**：快捷键默认用剪映方案时，片段上下半区拖拽也默认打开（具体改动在第 6 条的分支上）。
- 机器：云端即可。

### 9. 网页版引擎预览打开速度 — [web-engine-preview.md](workstreams/web-engine-preview.md)

- **#2293**（草稿）：`evidence` 失败，要读 TSX 时预览的亮/暗前后图（前：空白，后：骨架）。
- 用户问过还没回答：大海报能否正确播放、帧率、60 fps 下每帧多少时间。Mac mini 上的测量报告没回来，没有就重跑。
- 机器：Mac mini。

### 10. Studio 状态更新审计 — [state-updates-audit.md](workstreams/state-updates-audit.md)

- 只做完了调查；两个 `claude/project-thread-dvf7ze` 分支是探针，**不要合**。原始数据和脚本在 [state-audit-data/](state-audit-data/)。
- 下一步：MOGA 新分支修 4 类写法，先修 `preview.tsx:123` 的 `regionNow`（播放时每帧都会触发）、`palette.tsx:556`、`compare.tsx:119`；nsh fork 修 ResizablePanel/GroupContext 的写入（最大的一组），把警告带 JS 栈的那部分单独做成 nsh PR；Mac mini 上确认启动警告 31 → 约 0，并记录播放时的 `perf.ts` 计数。
- 机器：云端 + Mac mini（和拖放提示那条线错开）。

### 11. D3D12 与 Vulkan 噪声像素差（#2280） — [d3d12-noise-diff.md](workstreams/d3d12-noise-diff.md)

- 分支 `claude/project-thread-r9town`（`354a71e7`，mod-4091 精确哈希），没开 PR。用户已同意改变噪声图案。
- 下一步：看 BEAR-PC 上 `D:\code\moga-2280-out\fix2\` 有没有结果，没有就重跑（Vulkan vs dx12 第 0/10/20/30 帧，最大差 ≤1，没有重复的颗粒）；可选做文件里说的"每个坐标单独过哈希链"；前后对比图加到 artifact；开 draft PR，标题已拟好。
- 另外约 15 个文件用了同样脆弱的哈希，单独开 PR，会改外观，要先问。
- 机器：BEAR-PC。

### 12. moga-gpu 在 Windows 退出后残留（#2279） — [windows-process-exit.md](workstreams/windows-process-exit.md)

- 什么都没提交。D3D12 依赖的 #2263 已合，worktree 从 `origin/feature/wgpu` 建即可（文件里写的是旧分支）。
- 下一步：在 BEAR-PC 上按文件里的方法逐次记录退出码、句柄、线程、GPU 计数器，dx12/vulkan 各 ≥12 次；残留 >15 s 时抓 WPR；三种退出方式 A/B；按找到的根因修，不要用重试或超时糊过去。不要改 Defender、驱动或注册表（要先问用户）。
- 先清理上次可能留下的 `D:\code\moga-2279` 和本线程的旧 BUSY 标记。
- 机器：BEAR-PC。

### 13. 插件 SDK + UAT 市场收尾 — [plugin-sdk.md](workstreams/plugin-sdk.md)

- 草稿叠加链：#2131（设计文档，要按用户的决定更新）→ #2148（自绘 NSH 沙盒视图，**dirty** 且差 Mac 桌面 Studio 的证据图）→ #2152 → #2155 → #2199（ComfyUI，只对 mock 测过）。#2268（多 pass 滤镜 + bloom）单独基于 `feature/wgpu`，还要 BEAR-PC 测速度。
- 扩展功能留在 设置 → 通用 → "扩展插件（实验性功能）" 后面，默认关。
- 下一步（用户定的顺序）：#2253 做完 → #2254 → glow/示例；2D 物理插件；真 ComfyUI 测试（BEAR-PC 跑 ComfyUI，端口转发到 Mac）。
- UAT 市场：site #127 未合（合 `main` 会自动部署生产，要用户批准）；`@moga/uat-orbit-project` 1.1.0 发布到 UAT 要用户在 Mac mini 上做员工登录；#1961 要不要合的决定卡没回答。
- 机器：Mac mini（截图、登录）、BEAR-PC（bloom 速度、ComfyUI）。

### 14. 统一资源调度（#2100） — [resource-scheduling.md](workstreams/resource-scheduling.md)

- 已合 #2108 到 #2260。剩 #2103（按 CPU 物理结构分核：先在 BEAR-PC 测曲线再定公式，再在各 OS 上探测拓扑）、#2104（VRAM 账本：先测，接近预算才做）、#2102（引擎子进程自己记账）。
- 先看 BEAR-PC 上 `D:\code\vram-2104` 和 `D:\code\cpu-compete-1219\runs-topology` 有没有排队跑完的结果，并确认没留下本线程的标记。
- 机器：BEAR-PC（测量时要整机安静）、Mac mini。

### 15. D3D12 启动（#2262） — [d3d12-startup.md](workstreams/d3d12-startup.md)

- 完成：#2263、#2285 都已合。可选打磨：预览里显示一行本地化的原因，wgpu 原文放进"复制诊断信息"。`b7e050f0`（Retry 重新建渲染器）没在设备上验证过。没开 issue 的：Windows ARM 没有静态 DXC；没有 Windows CI runner；ACES 1.3 逆色域压缩 GPU/CPU 差 1.04e-3。

## 五、早期工作流剩下的事（12 月 14–15 日的交接）

- **1.0 总览**（[moga-1.0-overview.md](workstreams/moga-1.0-overview.md)）：进度页 https://claude.ai/artifact/4ZvyGg4aJ3CjPoSD35t458 ，以 GitHub 上 label `1.0` 的 issue/PR 为准。大块：Linux 安装包 #1257（用户要最后做）、`feature/wgpu` 合回 `main`、1.0 之后的 #1381/#1382/#1383。
- **切 TSX**（#1450 已合）：确认 14 个示例都能进程内转换；两个 bench 脚本改成 TSX；合到 `main` 后手动关 #1233、#1297、#1327、#1375。
- **网页版 1.0**：#1258 余项、#1263 彩色 emoji、#1260/#1267（依赖网页引擎预览）、#1278（moga-promo 在 Mac mini 上 60 fps）、Mac 检查（MacBook Air、HEVC、Safari），都没开始。
- **桌面发版打包**：Windows 安装器 + 便携版在 BEAR-PC 上的完整测试没有结果；`scripts/studio-release.ts` 还要上传安装器并写进 `releases.json`。正式签名在 MacBook Air 上做。
- **零拷贝**（#1404 已合）：可选的 Windows 性能对比；Linux Intel/AMD 走 VA-API 的零拷贝是后续。
- **色彩真实素材 / 基准**（#1389、#1442 已合）：BEAR-PC（Media Foundation）的 footage-check 和 bench-colour 结果是否补上了，要查 `bench/colour/` 和 `docs/decisions/colour.md`。
- 项目文件里还有几份更早的交接，没收进这里：`/mnt/project-files/multitrack-4k/handoff.md`（#1397、#1398、#1400 已关，**#1399 还开着**）、`/mnt/project-files/fringe-banding/handoff-{layer-bounds,export-one-pass}.md`（当时未开始）、`/mnt/project-files/node-graph/handoff-1374-nsh.md`（#1374 已关）。

## 六、没有交接文件的开着的 PR

这些 PR 是开着的，但没有对应的交接文件，接手时先看一眼是继续、合并还是关掉：

- MOGA #2130 `colour: Draw the Studio's preview through this computer's monitor view`（非草稿；截图在项目文件 `display-views/`）。
- MOGA 引擎系列（非草稿，分支 `claude/project-thread-nkiek6-*`）：#2026、#2027、#2030、#2034、#2036、#2059、#2061、#2064、#2066、#2080、#2082、#2086；草稿 #2069。
- MOGA #1961（市场图层预览，决定卡未答）、#1840（Hub 退役 stage 响应）、#2207（README 对比）。
- MOGA 目标 `main` 的 dependabot：#1899–#1903。
- moga-site #110（对比页）、#70（多语言更新日志）。

## 七、建议的分派方式

一条工作流一个线程，线程开头把本文件第一节和对应的 `workstreams/*.md` 给它。容易撞车的地方：

- **BEAR-PC** 同时被 #3、#4、#6、#7、#11、#12、#13、#14 需要，按标记排队；优先级建议：#3（播放，用户最常提）> #11、#12（D3D12 收尾）> #4 > 其余。
- **Mac mini** 同时被 #2、#4、#5、#9、#10、#13 需要；#5 和 #10 都在 Studio 里跑，要错开。
- #2 的下载队列（#2286）只能有一个，别的线程要用下载就用它。
- #4 和 #3 都改 `studio/ext/moga-native/src/stage.rs`，后合的那个要 merge 前一个。
- #10 修 nsh、#2 的 nsh #12、#4 的 nsh #11 都会改 MOGA 固定的 nsh rev：每次只改一个，按合并顺序来。
