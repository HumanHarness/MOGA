# MOGA 总交接（2026-12-23）

给接手的云端 Claude 项目。先读完这一份，再按需要打开 `workstreams/2026-12-23/` 里对应的文件（英文，由做那条线的 agent 写，细节以它们为准）。

- 仓库 `HumanHarness/MOGA`，**公开**。集成分支是 `feature/wgpu`，所有 PR 都以它为目标，不是 `main`。
- 接手时 `feature/wgpu` 在 `39e49419d5eff85029d4f9a1e03eab8a267352e6`，已部署到 UAT。
- 上一份交接是 [README-2026-12-20.md](README-2026-12-20.md)，里面的长期规则仍然有效；状态以这一份为准。
- 状态会变。动手前先用 GitHub 核对每个 PR 的 head、CI 和冲突。

## 一、先做什么

1. **先核对第六节里标着“还没推上来”的分支。** 原来的总调度还在从用户的 Linux 机器上推它们，只推送，不合并。推上之前不要从头重写；要用时再看一眼远端。
2. **先让完整检查在你的环境里跑通**（第四节）。做不到就先别写代码，改走别的推送办法。
3. **收尾两个快好的 PR**：[#2349](https://github.com/HumanHarness/MOGA/pull/2349)、[#2471](https://github.com/HumanHarness/MOGA/pull/2471)，见第六节。
4. **[#2430](https://github.com/HumanHarness/MOGA/issues/2430) 每个网页自己画自己**（含 [#2423](https://github.com/HumanHarness/MOGA/issues/2423)）。**网页版发布前必须合并。**
5. **时间线两个会丢操作的问题**：[#2457](https://github.com/HumanHarness/MOGA/issues/2457)（刚放手就再拖，第二次会丢）、[#2450](https://github.com/HumanHarness/MOGA/issues/2450)（文件在 MOGA 外改过之后，拖动一直被拒）。
6. **[#2467](https://github.com/HumanHarness/MOGA/issues/2467)**：粒子很多时，一次提交给显卡的活太长，Windows 可能中断它。[#2415](https://github.com/HumanHarness/MOGA/pull/2415) 合并后更容易碰到。
7. 其余按第六节的表。

## 二、合并规则（用户定的）

1. **一次只合一个 PR，由一个人统一排队。** 接手后，由读这份文档的总调度排队；重构那边的 PR 也要先向它要“可以合”。原来的总调度从现在起不再合并，只把剩下的分支推上来。
   不冲突的开发和测试可以同时做，每台机器一次只跑一个重活。
2. **合并条件**：另一个 agent 独立复审通过、head 上 CI 全绿、没有冲突、说好的验收做完。达到就直接合，不用再问用户。
3. **合并方式**：`gh pr merge <N> --merge --match-head-commit <完整 sha>`，锁定复审过的 head。
4. **每次合并后**先确认主干 CI 通过、UAT 真的部署了，再合下一个。
   - `Deploy UAT` 显示绿色不代表部署了：如果部署前主干又前进，它会跳过部署但仍是绿色。要看四个部署步骤是否真的执行。
   - 核对线上版本：`node scripts/uat-deploy.ts smoke --hub-url https://uat-hub.trymoga.app --web-url https://uat-app.trymoga.app --sha <sha>`。
   - 只改文档的合并不触发 CI 和部署。
5. **例外**：[#2266](https://github.com/HumanHarness/MOGA/pull/2266)（组织支付）合并前必须先备份 UAT 数据库，并且单独合。备份要用户提供登录和凭据。
6. `feature/wgpu` 没有分支保护，CI 红了 GitHub 也不会拦，要自己看。
7. 上一份交接里写的 squash 合并已不再使用，现在用 merge commit。

## 三、长期规则

- 每次推送前都跑完整的 pre-push 检查（`pnpm check`），不用 `--no-verify`，不强推，不放宽时限、断言或测试数量。
- 不碰生产环境、真实支付、真实用户和用户自己的项目。不手动部署。支付只用测试替身或测试模式。
- 密钥、令牌、个人信息不写进仓库、issue、PR 或聊天。
- 桌面测试可以打开 app 自己的窗口；不要弹出文件管理器或外部链接（`MOGA_FILE_MANAGER=off`）。
- 每个 PR 要有一个 `risk:*` 标签和至少一个 `area:*` 标签。
- 向用户汇报用中文，简短，PR 和 issue 用完整链接，不要只写编号。
- **缓存号**：改动会影响画面或指纹时，`engine/src/changed.rs` 里的 `moga-changed-N` 要加一，用合并时主干的下一个号。两个 PR 用了同一个号，git 不会报冲突，但会读到旧画面。主干现在是 `moga-changed-6`。
- 从 GitHub 评论取补丁时，用 `gh api` 读原始内容，并核对补丁给出的 tree 哈希。网页上复制会丢字符。

## 四、云端怎么推代码

有些线程提到云端环境过不了完整检查，所以先前的分支都是在用户的 Linux 机器上推的。三种办法，**默认用第一种**，换办法要先问用户：

1. 让完整检查在云端跑通，云端自己推。
2. 云端出补丁，用户的 Linux 机器应用、检查并推送。那台机器一次只能跑一个，一轮 11–20 分钟。
3. 跳过本地检查，只看 GitHub 的 CI。不推荐，而且要用户明确同意。

之前的云端环境卡在 `test/setup-nsh.test.ts`：它用 `command -v rm` 找到的是那个会话包装过的 `rm`。不是因为没有 GPU；装了 `mesa-vulkan-drivers` 就能用 CPU 画图。

第一步：在没改动的 `feature/wgpu` 上准备环境并跑一次完整检查，记下每一步的结果。

```sh
pnpm install --frozen-lockfile
node scripts/format-wasm.ts
node scripts/engine-wasm.ts
node scripts/setup-nsh.ts
MOGA_FILE_MANAGER=off pnpm check --all
```

需要 Node 26、pnpm、Rust（含 `wasm32-unknown-unknown`）、能编译 wasm32 的 clang 和 llvm-ar、ffmpeg 8.1、`libfontconfig1-dev`、`pkg-config`、`mesa-vulkan-drivers`、Java 17 和 TLA+ 工具、Playwright 的 Chromium。

PR 的 CI 不跑渲染测试、像素测试、场景对比、UI 随机操作和重海报，所以 CI 全绿不能代替这项检查。

## 五、已合并并上了 UAT 的

[#2358](https://github.com/HumanHarness/MOGA/pull/2358)、[#2412](https://github.com/HumanHarness/MOGA/pull/2412)、[#2066](https://github.com/HumanHarness/MOGA/pull/2066)、[#2030](https://github.com/HumanHarness/MOGA/pull/2030)、[#2426](https://github.com/HumanHarness/MOGA/pull/2426)（设计）、[#2429](https://github.com/HumanHarness/MOGA/pull/2429)、[#2431](https://github.com/HumanHarness/MOGA/pull/2431)（设计）、[#2059](https://github.com/HumanHarness/MOGA/pull/2059)、[#2418](https://github.com/HumanHarness/MOGA/pull/2418)、[#2455](https://github.com/HumanHarness/MOGA/pull/2455)、[#2473](https://github.com/HumanHarness/MOGA/pull/2473)、[#2474](https://github.com/HumanHarness/MOGA/pull/2474)、[#2415](https://github.com/HumanHarness/MOGA/pull/2415)。

## 六、进行中的 PR 和分支

| 工作                                                                                                                                                                                               | 分支和 head                                                                                                                                                          | 还差什么                                                                                                                                                                                                                                                                                                                                                                                      | 细节                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [#2349](https://github.com/HumanHarness/MOGA/pull/2349) 时间线拖动                                                                                                                                 | `fix/timeline-past-end-halves`：`0edda6787`，复审和 CI 都过了，等用户点头合并                                                                                        | 用户点头；可选：在 Windows 上用真鼠标再点三步                                                                                                                                                                                                                                                                                                                                                 | [timeline.md](workstreams/2026-12-23/timeline.md)                         |
| [#2471](https://github.com/HumanHarness/MOGA/pull/2471) 混合模式、缺字体提示、置换前的调整层                                                                                                       | `fix/blend-fonts-displace`：`19e2da471`，复审后的四点小改动还没推上来，在排推送检查                                                                                  | 核对新改动、CI、合并；合并后关掉 [#2061](https://github.com/HumanHarness/MOGA/pull/2061)、[#2027](https://github.com/HumanHarness/MOGA/pull/2027)、[#2026](https://github.com/HumanHarness/MOGA/pull/2026) 和 [#2060](https://github.com/HumanHarness/MOGA/issues/2060)、[#2025](https://github.com/HumanHarness/MOGA/issues/2025)、[#2024](https://github.com/HumanHarness/MOGA/issues/2024) | [engine-and-older-prs.md](workstreams/2026-12-23/engine-and-older-prs.md) |
| [#2430](https://github.com/HumanHarness/MOGA/issues/2430)、[#2423](https://github.com/HumanHarness/MOGA/issues/2423) 每个网页自己画自己                                                            | `feat/web-html-self-draw`：草稿 [#2475](https://github.com/HumanHarness/MOGA/pull/2475)；**`ff755d7f3` 不能合**，会让桌面版预览打不开，修复 `781054983` 在排推送检查 | 完整 Studio 预览里看一遍、复审、CI、合并                                                                                                                                                                                                                                                                                                                                                      | [web-html.md](workstreams/2026-12-23/web-html.md)                         |
| [#2386](https://github.com/HumanHarness/MOGA/pull/2386) 预览画面存盘                                                                                                                               | `fix/2385-cache`：远端还是 `42aadda33`；新提交 `0491cc09f` 还没推上来，在排推送检查                                                                                  | **没达标，不要合。** 首次播放比主干略差，之后好很多                                                                                                                                                                                                                                                                                                                                           | [native-disk-frames.md](workstreams/2026-12-23/native-disk-frames.md)     |
| `<Html>` 精确帧                                                                                                                                                                                    | `split/html`：还没推上来，在排推送检查                                                                                                                               | 叠在 [#2386](https://github.com/HumanHarness/MOGA/pull/2386) 上；测试没补完，没验收                                                                                                                                                                                                                                                                                                           | [native-disk-frames.md](workstreams/2026-12-23/native-disk-frames.md)     |
| [#2266](https://github.com/HumanHarness/MOGA/pull/2266) 赠送组织、组织支付                                                                                                                         | `claude/org-gift`：`a72cc515f`，CI 全绿                                                                                                                              | 独立复审、合并前备份 UAT、用户点头                                                                                                                                                                                                                                                                                                                                                            | [organizations.md](workstreams/2026-12-23/organizations.md)               |
| [#2445](https://github.com/HumanHarness/MOGA/pull/2445) 播放时的预览轮廓                                                                                                                           | `fix/preview-hover-outline-playing`：`9ca2c7bd0`                                                                                                                     | 前后对比图、CI、复审、验收                                                                                                                                                                                                                                                                                                                                                                    | [preview-outline.md](workstreams/2026-12-23/preview-outline.md)           |
| [#2469](https://github.com/HumanHarness/MOGA/pull/2469) 带声音的导出丢最后几帧                                                                                                                     | `fix/sound-mux-frames`：`effdc59f8`                                                                                                                                  | 复审、CI、Windows 上导出一次                                                                                                                                                                                                                                                                                                                                                                  | [timeline.md](workstreams/2026-12-23/timeline.md)                         |
| [#2336](https://github.com/HumanHarness/MOGA/issues/2336) 导出结束后的等待                                                                                                                         | `fix/export-end-2336`：`05bd27e2e`，草稿 [#2477](https://github.com/HumanHarness/MOGA/pull/2477)，推送检查通过                                                       | 复审、CI、Windows 验收；单线程压缩小图和队列上限还没写                                                                                                                                                                                                                                                                                                                                        | [windows-wgpu.md](workstreams/2026-12-23/windows-wgpu.md)                 |
| [#2396](https://github.com/HumanHarness/MOGA/issues/2396) 后台 ffmpeg 抢不到 CPU                                                                                                                   | `fix/background-ffmpeg-priority-2396`：还没推上来，在排推送检查                                                                                                      | 写了一半；Windows 验收                                                                                                                                                                                                                                                                                                                                                                        | [windows-wgpu.md](workstreams/2026-12-23/windows-wgpu.md)                 |
| [#2373](https://github.com/HumanHarness/MOGA/issues/2373) Windows 上的基准测试                                                                                                                     | `fix/windows-bench-2373`：`f6870d7e3`，草稿 [#2476](https://github.com/HumanHarness/MOGA/pull/2476)，推送检查全过                                                    | 复审、CI、Windows 上真跑一次                                                                                                                                                                                                                                                                                                                                                                  | [engine-and-older-prs.md](workstreams/2026-12-23/engine-and-older-prs.md) |
| [#2395](https://github.com/HumanHarness/MOGA/issues/2395) 推送检查提速                                                                                                                             | `fix/check-narrow-tests-bench`：还没推上来，在排推送检查                                                                                                             | 开 PR、复审                                                                                                                                                                                                                                                                                                                                                                                   | [engine-and-older-prs.md](workstreams/2026-12-23/engine-and-older-prs.md) |
| [#2034](https://github.com/HumanHarness/MOGA/pull/2034)（`<Noise>`，用户要保留）、[#2036](https://github.com/HumanHarness/MOGA/pull/2036)、[#2064](https://github.com/HumanHarness/MOGA/pull/2064) | 补丁在 PR 评论里，合并主干后的版本还没推上来，在排推送检查                                                                                                           | 复审新版本，再逐个合并；[#2064](https://github.com/HumanHarness/MOGA/pull/2064) 最后                                                                                                                                                                                                                                                                                                          | [engine-and-older-prs.md](workstreams/2026-12-23/engine-and-older-prs.md) |

**云端项目自己开的 PR**：[#2440](https://github.com/HumanHarness/MOGA/pull/2440)、[#2443](https://github.com/HumanHarness/MOGA/pull/2443)、[#2448](https://github.com/HumanHarness/MOGA/pull/2448)、[#2449](https://github.com/HumanHarness/MOGA/pull/2449)、[#2452](https://github.com/HumanHarness/MOGA/pull/2452)、[#2453](https://github.com/HumanHarness/MOGA/pull/2453)、[#2456](https://github.com/HumanHarness/MOGA/pull/2456)、[#2462](https://github.com/HumanHarness/MOGA/pull/2462)、[#2463](https://github.com/HumanHarness/MOGA/pull/2463)、[#2464](https://github.com/HumanHarness/MOGA/pull/2464)、[#2466](https://github.com/HumanHarness/MOGA/pull/2466)、[#2468](https://github.com/HumanHarness/MOGA/pull/2468)、[#2470](https://github.com/HumanHarness/MOGA/pull/2470)。原来的总调度没有复审过，也没有排它们的合并顺序，请按第二节的规则处理。

- [#2468](https://github.com/HumanHarness/MOGA/pull/2468) 对应 [#2420](https://github.com/HumanHarness/MOGA/issues/2420)：旧数据必须仍能读，旧片子画面不变。
- [#2448](https://github.com/HumanHarness/MOGA/pull/2448) 动了时间线，和 [#2349](https://github.com/HumanHarness/MOGA/pull/2349) 可能冲突，等 [#2349](https://github.com/HumanHarness/MOGA/pull/2349) 合并后再并主干。
- [#2462](https://github.com/HumanHarness/MOGA/pull/2462) 更新很多依赖和格式化工具，单独合，合前后都要看 CI。

**这一轮没动的旧 PR**：[#2207](https://github.com/HumanHarness/MOGA/pull/2207)、[#2148](https://github.com/HumanHarness/MOGA/pull/2148)、[#2152](https://github.com/HumanHarness/MOGA/pull/2152)、[#2155](https://github.com/HumanHarness/MOGA/pull/2155)、[#2199](https://github.com/HumanHarness/MOGA/pull/2199)、[#2131](https://github.com/HumanHarness/MOGA/pull/2131)、[#2130](https://github.com/HumanHarness/MOGA/pull/2130)、[#2069](https://github.com/HumanHarness/MOGA/pull/2069)、[#1961](https://github.com/HumanHarness/MOGA/pull/1961)、[#1840](https://github.com/HumanHarness/MOGA/pull/1840)。状态看上一份交接。

## 七、整块交给你的重构

用户决定：资源管理、出帧管线、`moga serve` 和 `moga mcp` 这一整块由云端做。设计已经合并，先读：
`docs/decisions/processes.md`、`shared-serve.md`、`frame-supply.md`、`frame-supply-audit.md`。

| 内容                                                | Issue                                                                                                                       |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 设备上只有一本内存账、一本显存账                    | [#2102](https://github.com/HumanHarness/MOGA/issues/2102)、[#2104](https://github.com/HumanHarness/MOGA/issues/2104)        |
| 整台设备共用一个磁盘总额                            | [#2380](https://github.com/HumanHarness/MOGA/issues/2380)                                                                   |
| 本机 agent 共用一个 `moga serve`，`moga mcp` 只转发 | [#2410](https://github.com/HumanHarness/MOGA/issues/2410)                                                                   |
| 关掉最后一个窗口后从托盘继续工作                    | [#2419](https://github.com/HumanHarness/MOGA/issues/2419)                                                                   |
| 删除网站参考功能，保留读取旧数据                    | [#2420](https://github.com/HumanHarness/MOGA/issues/2420)，云端已开 [#2468](https://github.com/HumanHarness/MOGA/pull/2468) |
| 长片预览存盘、网页版画面缓存中，现有 PR 以外的部分  | [#2385](https://github.com/HumanHarness/MOGA/issues/2385)、[#2389](https://github.com/HumanHarness/MOGA/issues/2389)        |
| 缓存复用、多任务同时运行的验收                      | [#2378](https://github.com/HumanHarness/MOGA/issues/2378)、[#2379](https://github.com/HumanHarness/MOGA/issues/2379)        |

- [#2387](https://github.com/HumanHarness/MOGA/pull/2387) 已关闭、不合并：它按卷记账，会被“整台设备一个总额”取代。分支 `fix/volume-cache-budget` 保留，里面的测试可以参考。
- [#2422](https://github.com/HumanHarness/MOGA/issues/2422) 和 [#2424](https://github.com/HumanHarness/MOGA/issues/2424) 改的是同一块，建议一起做；用户还没回复。
- 用户同意过的（由别的线程转述，不是原话）：
  - `moga mcp` 只转发，不能脱离 serve 单独工作。云端项目连云端 server，不要求本地有 serve。
  - 每个进程按系统给的数字管自己的显存；只有显存就是内存的机器，才在共用的内存账里再记一次。
  - 磁盘是整台设备一个总额，缓存目录全局一个，用户可以改。
- **和先前那份重构交接的分工**：用户已经把一份重构交接发给了云端项目。
  - 那一份负责：设备资源、出帧管线、共用 serve、`moga mcp`，以及 [#2420](https://github.com/HumanHarness/MOGA/issues/2420)。
  - 这一份负责：没完成的 PR、已动手的分支（[#2386](https://github.com/HumanHarness/MOGA/pull/2386)、`split/html`、[#2430](https://github.com/HumanHarness/MOGA/issues/2430) 含 [#2423](https://github.com/HumanHarness/MOGA/issues/2423) 等），以及其他 1.0 issue。重构那边不要另写一份。
  - **两份不一致时，以这一份和已合并的 `docs/decisions/` 为准。**
- **对先前那份的更正**：
  - 显存：每个进程按系统给的数字管自己的；只有显存就是内存的机器，才在共用的内存账里再记一次。
  - 不兼容的只是旧地址和旧版 serve；用户的旧项目数据仍要能读。
  - [#2420](https://github.com/HumanHarness/MOGA/issues/2420) 删除功能，但旧数据仍要能读，旧片子画面不变。
  - [#2389](https://github.com/HumanHarness/MOGA/issues/2389) 是网页版 Code Layer 的截图和缓存，不是显存问题。
- **建议的开工顺序**（不是用户的决定）：可以先做 `shared-serve.md` §12 的第 1–2 步。`frame-supply.md` §10 的第 0–3 步，以及网页版 HTML 图层的绘制代码，等 [#2386](https://github.com/HumanHarness/MOGA/pull/2386) 和 [#2430](https://github.com/HumanHarness/MOGA/issues/2430) 合并后再动，免得两边改同一段代码。

## 八、其他待办

- **发版**：`deploy-uat.yml` 的“没有真的部署”提示要等它也进 `main` 才生效。
- **时间线**：[#2458](https://github.com/HumanHarness/MOGA/issues/2458)、[#2451](https://github.com/HumanHarness/MOGA/issues/2451)、[#2460](https://github.com/HumanHarness/MOGA/issues/2460)、[#2459](https://github.com/HumanHarness/MOGA/issues/2459)、[#2427](https://github.com/HumanHarness/MOGA/issues/2427)、[#2434](https://github.com/HumanHarness/MOGA/issues/2434)，顺序和说明在 [timeline.md](workstreams/2026-12-23/timeline.md)。[#2461](https://github.com/HumanHarness/MOGA/issues/2461) 要先问用户。
- **wgpu 桌面版要比 v0.3.0 更快、更省内存**：总入口 [#2405](https://github.com/HumanHarness/MOGA/issues/2405)。还差打开速度 [#2401](https://github.com/HumanHarness/MOGA/issues/2401)、代理文件 [#2402](https://github.com/HumanHarness/MOGA/issues/2402)、内存 [#2403](https://github.com/HumanHarness/MOGA/issues/2403)、网页服务不退出 [#2404](https://github.com/HumanHarness/MOGA/issues/2404)，见 [windows-wgpu.md](workstreams/2026-12-23/windows-wgpu.md)。CEF 必须保留。
- **支付正式开放之前**：[#2414](https://github.com/HumanHarness/MOGA/issues/2414)。
- **小问题**：[#2433](https://github.com/HumanHarness/MOGA/issues/2433) 粒子、[#2472](https://github.com/HumanHarness/MOGA/issues/2472) 文件开头的 `'use client'`、[#2465](https://github.com/HumanHarness/MOGA/issues/2465) CI 里偶尔超时的 agent 测试、[#2416](https://github.com/HumanHarness/MOGA/issues/2416) 网页比图层宽时导出失败。
- **[#2354](https://github.com/HumanHarness/MOGA/issues/2354)**：修复已经合并，核对清单后关闭。

## 九、只能在真机上做的

云端做不了，需要用户的机器，或请用户安排：

- **Windows（NVIDIA 显卡）**：粒子的真实显卡测试、时间线的实体鼠标验收、[#2336](https://github.com/HumanHarness/MOGA/issues/2336) 和 [#2405](https://github.com/HumanHarness/MOGA/issues/2405) 的计时。这台机器会整机停顿 1–14 秒，约占 9% 的时间；计时要同时跑停顿探针，剔除撞上的那几次。
- **Mac（Apple 芯片）**：[#2386](https://github.com/HumanHarness/MOGA/pull/2386) 和主干的播放对比，要求机器空闲。

## 十、要问用户的

1. [#2349](https://github.com/HumanHarness/MOGA/pull/2349) 可以合吗？建议合：复审和 CI 都过了，只差在这个版本上用真鼠标再点三步。
2. [#2386](https://github.com/HumanHarness/MOGA/pull/2386) 的标准要不要放宽？现在首次播放多丢约 7 帧（共 240 帧），之后几次少丢很多。不放宽就继续改。
3. [#2266](https://github.com/HumanHarness/MOGA/pull/2266)：复审通过后，请用户提供 UAT 的备份权限，并同意合并。
4. [#2445](https://github.com/HumanHarness/MOGA/pull/2445) 的对比图要发布，需要在云端环境里配置 Cloudflare 令牌。不要贴进聊天。
5. [#2461](https://github.com/HumanHarness/MOGA/issues/2461)：把片段拖到空白处的下半区，应该留出空隙，还是拒绝？
6. [#2422](https://github.com/HumanHarness/MOGA/issues/2422) 和 [#2424](https://github.com/HumanHarness/MOGA/issues/2424) 要不要和重构一起做？
