# MOGA 1.0.0 总交接（协调与进度维护）

更新时间：2026-12-15 00:20（东京）。仓库：HumanHarness/MOGA，主工作分支 `feature/wgpu`（尚未合回 main）。另有 HumanHarness/moga-site、HumanHarness/nsh（用户 fork 的 longbridge/nsh）。

## 项目规范（用户的长期要求）

- 装依赖一律用 pnpm，并安装最新版本。
- 性能优化：先查清底层原因，再做根本、通用的修复，不针对某个工程或视频调参；每次优化都说明改了哪里、为什么。
- 1.0 流程：先开 issue（标签 1.0）再动手；PR 目标 feature/wgpu；合并前要用户点头。
- PR 正文开头保留 attribution 两行；建 PR 后把 DoodleBears 设为 assignee 并请求 review。

## 进度来源

- 进度页 artifact：https://claude.ai/artifact/4ZvyGg4aJ3CjPoSD35t458（最近一次 19:25 东京，按 GitHub 核对；之后的变化见下方）。
- 以 GitHub 上 label 1.0 的 issue/PR 状态为准，每次更新进度页前先重新核对。

## 今天已合并（进度页之后的增量）

- TSX：1371、1378、1440（convert_project 进程内转换）
- 转换器：1363、1437（静默丢失属性降到 0；code/html 页面也可转换）
- 网页端：1346、1377、1387（项目字体）、1428（网页读素材不依赖 ffmpeg）、1438（网页导出走引擎）
- 引擎/发版：1342、1372（自带 CEF）、1385、1393、1427（Mac JIT 权限）、1435、1439（CEF 偶发失败）
- 色彩空间：1344 等 9 个 PR，1.0 待办清空
- 节点图：1365、1376、1395（先切画面再填内容）；rail 方案 D：1409
- 暗边/色带：1396；解码零拷贝 Windows+Linux：1404
- Hono RPC 迁移：1436

## 各工作流的 handoff（都在 /mnt/project-files/handoff/ 或注明位置）

| 工作流                   | 文件                                      | 状态                                                                                    |
| ------------------------ | ----------------------------------------- | --------------------------------------------------------------------------------------- |
| 切 TSX（#1233）          | handoff/tsx-switch.md                     | PR 1450 已合并；剩确认 14 个示例可转换、两个 bench 脚本改 TSX、合到 main 后手动关 issue |
| 网页端                   | handoff/web-1.0.md                        | 剩余 #1258 余项、#1263 emoji、#1260、#1267、#1278、Mac 检查，均未开始                   |
| 发版打包                 | handoff/wgpu-release-packaging.md         | Windows 安装器+便携版在 BEAR-PC 测试中；发版脚本需上传安装器并写入 releases.json        |
| 零拷贝                   | handoff/zero-copy-1404.md                 | 已合并；剩 Windows 性能对比、Intel/AMD 的 VA-API                                        |
| 色彩空间压测/真实素材    | handoff/colour-footage-and-benchmark.md   | draft PR 1389（已有会话接手，check 失败待修）→ 1442                                     |
| 节点图 / 1374 / NSH 上游 | node-graph/handoff-1374-nsh.md            | 先做最小复现区分 NSH bug；"搬家"能力需先在 NSH 开 issue                                 |
| 多轨 4K 解码             | multitrack-4k/handoff.md                  | issue #1397–#1400，未开始；注意与零拷贝改动区域                                         |
| 层纹理按元素分配         | fringe-banding/handoff-layer-bounds.md    | 未开始                                                                                  |
| 导出单 pass 写 NV12/P010 | fringe-banding/handoff-export-one-pass.md | 未开始                                                                                  |

## 还没做的大块

1. 上表未完成项。
2. Linux 安装包 #1257（用户要求最后做，等稳定）。
3. feature/wgpu 合回 main。
4. 1.0 之后：#1381 手动指定素材色彩空间、#1382 相机 log、#1383 杜比视界。

## 机器

- Mac mini（只有 Apple Development 证书）；MacBook Air（Developer ID 证书，正式签名公证在这台做）
- BEAR-PC：Windows + RTX 3090，未装 HEVC 扩展；基准脚本在 `D:\code\moga-bench4k-work`
- Dell G15：Linux + NVIDIA

## 已做的决定

- CEF 直接打进安装包（不首次下载），随 app 发版更新；首次下载代码保留作后备。
- Windows 同时提供安装器和便携 zip。
- 网页主路径用 WebCodecs，不打包 ffmpeg.wasm（以后按需兜底）。
- 不换 `-srgb` 纹理（为与浏览器逐像素一致）。
- rail 用方案 D：从下往上自动收进"更多"，属性和节点图合为一个面板。
