# 0001 · MOGA 架构与桌面壳选型

- 状态：提议（原型已跑通，等 Vain 拍板壳框架）。Studio 与操作入口部分已被 [0002](0002-operation-registry-and-studio.md) 取代
- 日期：2026-11-30

## 目标

Make Motion Graphic Easy to Adjust。往终局看：Token TPS 很高、模型能批量出片的时候，仍然稀缺的是**可调、可检查、可回归**。所以 MOGA 先做的是一套让 Agent 能写、机器能检查、人能指着说"这里改一下"的框架，桌面 App 只是它上面很薄的一层。

硬约束：

1. 绝大多数工作由 Agent 完成：所有编辑都是对一份 JSON 文档的小改动，CLI 能做编辑器能做的一切。
2. 完全云端无头：渲染、lint、视觉回归、编辑器 UI 测试都能在没有显示器、没有 GPU 的 Linux 容器里跑。
3. 消费 M3 Expressive 的 token 和组件（[m3e-kit](https://github.com/HumanHarness/m3e-kit)）。
4. 原生、轻量的桌面体验。

## 决定

### 1. 分三层，壳和内核解耦

```
┌ Studio（编辑器 UI）── 时间轴 / Inspector / 预览 / HITL 备注
│   现在：Web 页面（任何浏览器、无头 Playwright 可测）
│   以后：装进原生壳（见下）
├ 场景文档 doc.json ─── 唯一事实来源：scenes → layers → props + anim 段；token 引用；资产复用；notes
└ 内核 core + runtime ─ 纯函数 renderFrame(t)；弹簧闭式解；数据级 lint + 渲染级 inspect
    CLI：lint / still / sheet / render / ci / dev   ← Agent 和 CI 用的入口
```

内核选 **HTML/DOM + 无头 Chromium**，不选自研 GPU 合成器：

- m3e-kit 本身就是 Web 组件，token 是 CSS 变量，动效 token 是闭式弹簧；同一份代码在编辑器预览和最终渲染里像素一致。
- 无头渲染已验证：本原型 10.7 秒 1080p 片子 3 个 worker 8 秒渲染完（约 40 fps，纯 CPU、SwiftShader），上一版宣传片也是这条路。
- HyperFrames、Remotion、WeftCut 的 Motif 都是同一结论：网页即画面，渲染器按帧求值。

### 2. 桌面壳：推荐 nsh，rune 作为远期备选

| 维度                    | **longbridge/nsh**                                                                         | **anomalyco/rune**                                                        | Tauri（基线）                 |
| ----------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ----------------------------- |
| 渲染方式                | 各平台原生控件（AppKit / Win32 / GTK4 / UIKit / Android），Web 目标输出 HTML               | 自研 GPU 渲染（wgpu），自带文字、布局、弹簧                               | 系统 WebView                  |
| UI 写法                 | TSX（Solid 风格 signal + Tailwind）或 Rust                                                 | 纯 Rust builder API                                                       | 任意 Web 框架                 |
| 能否内嵌 WebView 做预览 | **能**（README 写明可嵌入 web view，gallery 有 web view + video 示例）                     | 文档里没有 WebView；要预览 HTML 合成只能把合成器用 Rust 重写              | 能                            |
| 无头 UI 验证            | 未写明原生无头；但**Web 目标**同一份 TSX 可在无头浏览器里测                                | **最强**：官方说每个 App 都能无头运行、渲染 PNG、导出元素树、脚本驱动输入 | 依赖 WebDriver，Linux 需 Xvfb |
| 平台                    | macOS 14+ / Windows 10 / Linux GTK4 / iOS / Android / Web / TUI                            | macOS / Windows / Linux / iOS / Web                                       | 桌面 + 移动                   |
| 成熟度                  | 3.7k★，Apache-2.0，有 Homebrew 安装、官网、Agent skills、llms.txt                          | 8.9k★，MIT，**明确 pre-release**，不接受 PR                               | 成熟                          |
| 对 MOGA 的意义          | 编辑器 UI 用 TSX 写，原生控件做面板，中间嵌 WebView 跑 runtime；Web 目标让 UI 测试仍然无头 | 适合"未来把合成器也原生化"；现在会逼我们放弃 HTML 内核和 m3e-kit          | 最省事，但不够"原生、轻量"    |

推荐 **nsh**，理由：

1. 预览必须是 HTML（内核决定），nsh 能嵌 WebView，rune 不能。
2. nsh 同一份 TSX 有 Web 目标，Studio 现在的 Web 版和 Playwright 测试可以平滑迁过去；rune 要整个重写成 Rust。
3. Apache-2.0、可提 PR；rune 不收 PR、无发布版。

rune 的无头 PNG + 元素树思路很好，MOGA 的 Studio 测试已经照这个思路做了（`window.STUDIO` 暴露状态，Playwright 截图 + 断言文档）。如果将来要做实时 3D / 大量粒子、WebView 成为瓶颈，再评估 rune 做原生合成器。

**还没验证的风险**：nsh 的 WebView 和原生面板之间的消息通道、在 macOS 上嵌 WebView 的帧率、以及它的无头能力只覆盖 Web 目标。下一步在 Mac 上做一个 nsh 壳 spike（需要连 Vain 的电脑）。

### 3. 参考项目取什么、不取什么

| 项目                                  | 取                                                                                             | 不取                                                                                                                                    |
| ------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **HyperFrames**（HeyGen，Apache-2.0） | HTML 即合成、按帧 seek、golden 回归、Agent skills、云端分布式渲染                              | 以 GSAP 时间线为事实来源（不可被 lint、难被 Inspector 精确改）。将来可以把 MOGA 文档编译成 HyperFrames HTML，借它的 Lambda 渲染做规模化 |
| **Remotion**                          | zod schema 驱动的 props 编辑器思路（MOGA 用组件 `static schema` 做同一件事）                   | 许可证：超过 3 人的公司要付费，自动化渲染按次收费；React 组件作为事实来源对 Agent 不友好                                                |
| **WeftCut**（MIT，Electron）          | MCP 工具面（`set_keyframe`、`move_layers`）、"Tacks" 时间段备注、checkpoint + 时间轴 diff/批准 | 传统 NLE 的复杂度；Electron + GPU，无头渲染没有文档                                                                                     |

## 质量体系（Agent 做，人终审）

| 层                      | 做什么                                                                                                                                           | 原型状态                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| **场景 lint（数据级）** | token 未解析 / 裸色值 / 裸缓动；场景有缝隙；不在节拍上；无动机硬切；弹簧在切镜前没收敛；超过 3 秒死静止；文字停留不够读完                        | ✅ `core/core.js` `lintDoc`                                             |
| **场景 lint（渲染级）** | 出安全框；文字溢出盒子；两段文字重叠；文字对比度 < 4.5（浅色 + 深色都查）                                                                        | ✅ `runtime.js` `inspect(t)`                                            |
| **视觉 CI**             | 关键帧 × 浅/深色截图，和 golden 逐像素比较，出 diff 图和 contact sheet                                                                           | ✅ `moga ci`                                                            |
| **资产 CI**             | 组件 schema 校验、token 覆盖、每个资产单独渲染一张 golden                                                                                        | ✅ `moga ci` 含资产与组件 lint                                          |
| **编辑器 UI CI**        | 无头驱动 Studio：选中、改 token、拖时间轴、撤销、写备注，断言磁盘上的文档                                                                        | ✅ `test/studio.test.cjs`                                               |
| **Judge（模型评审）**   | 把 contact sheet + lint 报告 + 分镜交给模型，按项目 taste（STYLE.md + TASTE.md）评静帧，输出带时间点的修改建议；动效由预设审计规则查（ADR 0006） | ❌ 已移除（模型的建议和 agent 的修改一样要人接受，所以由 agent 直接改） |
| **HITL 终审**           | 人在 Studio 里指着某一帧某个图层留言，备注写进 `doc.notes`；Agent 读取后改文档、跑 CI、把备注标 resolved                                         | ✅ 备注落盘；Agent 闭环下一步                                           |

## 场景文档要点

- 时间全部是数据：`anim: [{ prop, from?, to, at, ease: "{motion.spring.spatial.bouncy}" }]`，`at` 相对场景开头；不写 `from` 就从上一段的值接着走。
- 缓动只能是 M3 Expressive 弹簧 token；lint 知道每个 token 的收敛时间（如 spatial.bouncy 0.65s），所以能判断"会不会被切掉"。
- 资产：`assets` 里定义一次（样式 + 默认动画），图层用 `"use": "botCard"` 引用并覆盖个别属性；Inspector 里继承来的属性带"·"标记。
- 组件：`type: "component"` + `tag`，属性走 `attrs`，可动画属性用 `"attr:pressed"` 打关键段。
- 备注：`notes: [{ t, scene, layer, text, author, status }]`，和文档一起进 Git，可 diff、可评审。
