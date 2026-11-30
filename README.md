# MOGA

**Make Motion Graphic Easy to Adjust.** 一套给 Agent 写、给机器查、给人指着改的动效框架：场景是一份 JSON 文档，渲染是纯函数，lint / 视觉回归 / 编辑器 UI 测试全部能在无头云端跑。

> 原型阶段。架构和桌面壳选型见 [docs/decisions/0001-architecture-and-shell.md](docs/decisions/0001-architecture-and-shell.md)。

## 快速开始

```bash
npm install
npx playwright install chromium   # 已装好 Chromium 的环境可跳过
npm run dev        # MOGA Studio → http://127.0.0.1:8790/
npm run lint       # 场景 lint（数据级 + 渲染级，浅色 + 深色）
npm run ci         # lint + 关键帧视觉回归 + contact sheet → out/ci/report.json
npm run test:ui    # 无头驱动 Studio，断言文档改动并截图
npm run render     # 并行渲染 MP4
```

## 结构

| 路径 | 内容 |
|---|---|
| `core/core.js` | 弹簧闭式解与收敛时间、DTCG token 解析、资产展开、按时间求值、数据级 lint。浏览器和 Node 共用 |
| `runtime/` | 舞台：`renderFrame(t)` / `TOTAL` / `ready` 协议，渲染级检查 `MOGA.inspect(t)`；`components.js` 是 m3e-kit 的占位组件 |
| `tokens/tokens.json` | M3 Expressive token 的本地占位（DTCG），等 m3e-kit 发布后替换 |
| `cli/moga.cjs` | `lint` `still` `sheet` `render` `ci` `dev` |
| `editor/` | MOGA Studio：图层树、预览点选、Inspector（token 下拉、滑杆、弹簧选择带收敛时间）、时间轴（节拍网格、拖动关键段、lint 标记）、撤销、HITL 备注 |
| `examples/tobs-teaser/` | 示例：10.7 秒 Tobs 短片，带 golden 帧 |
| `judge/rubric.md` | 模型评审的打分标准和输出格式 |
| `test/studio.test.cjs` | 编辑器无头 UI 测试 |

## 场景文档一瞥

```json
{ "id": "card2", "use": "botCard",
  "props": { "x": 960, "fill": "{color.tertiary}", "scale": 0 },
  "anim": [ { "prop": "scale", "from": 0, "to": 1, "at": 0.5, "ease": "{motion.spring.spatial.bouncy}" } ],
  "idle": true }
```

每一次在 Studio 里的操作都等价于对这份 JSON 的一个小改动，并立即写回磁盘；Agent 用同样的方式改，CI 用同样的方式查。
