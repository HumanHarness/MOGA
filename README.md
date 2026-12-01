<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-dark.png">
    <img alt="MOGA. Human taste, turned into lint. Agents make the motion graphics. You just say what's off." src="docs/readme/banner-light.png" width="100%">
  </picture>
</p>

<p align="center">
  <b>Make Motion Graphics Easy to Adjust.</b><br>
  You don't need complex. You just need human taste, and good human feedback that gives agents all the context.
</p>

<p align="center">
  <a href="https://trymoga.app"><b>Try it in your browser</b></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#use-it-from-claude-code-or-codex">MCP</a> ·
  <a href="docs/taste.md">How taste works</a> ·
  <a href="README.zh-CN.md">中文</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-4e5e8c"></a>
  <img alt="Runs headless" src="https://img.shields.io/badge/runs-headless-4e5e8c">
  <img alt="MCP server" src="https://img.shields.io/badge/MCP-server-4e5e8c">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-4e5e8c">
</p>

---

Every marketing video starts from scratch. You explain the same things again ("the cards bounce too much", "that lands too early"), the agent fixes this one, and the next video makes the same mistake.

MOGA treats a video like code. A video is a JSON document, rendering is a pure function, and every capability is an operation an agent can call. When you say what's off, MOGA keeps it as a test case, turns it into a lint rule, and checks every later video against it. **Code has lint. Now taste does too.**

## An agent makes the video

<p align="center"><img src="docs/readme/agents.gif" alt="Claude Code drives MOGA: find footage, import it, write the composition, lint, render" width="100%"></p>

Claude Code, Codex or DeepSeek drive MOGA through its CLI or MCP server. They find your footage, write the composition, lint it and render an MP4, all headless, with no timeline to drag.

## You say what's off, once

<p align="center"><img src="docs/readme/taste.gif" alt="A bad note becomes the rule calm-cards, and lint catches the same problem in another video" width="100%"></p>

A note with a verdict ("cards bounce too much, like a toy") is a case of your taste. `distill` measures the cases and proposes a rule (`enter.overshoot ≤ 0.055`), you accept it into `TASTE.md`, and from then on `moga lint` catches it in every video, and `moga ci` fails if a change breaks it. [How taste works →](docs/taste.md)

## What it makes

<p align="center"><img src="docs/readme/opener.webp" alt="A promo opener rendered by MOGA from real footage and music" width="100%"></p>

This promo opener was made end to end by an agent with MOGA: real footage, music cut to the beat, M3 Expressive type and motion. Nobody touched a keyframe. Swap the footage and the same shots and timing carry over.

## Why it holds up

- **The video is a document.** Compositions and assets are JSON files. Colours, corners and springs are design tokens (M3 Expressive, from m3e-kit), so a video can't drift off its design system.
- **Frame-exact and headless.** Every frame renders the same way on a laptop or in CI, with no display and no GPU.
- **Lint for motion.** Data rules and render rules check every sampled frame, in light and dark: too fast, never settles, text too small, outside the safe area, low contrast, overlapping layout, a pointer that misses its button.
- **Taste is measured.** Good and bad marks are regression cases. A bad example that comes back unchanged is an error, not a judgement call. Copying a reference? `compare` reports when each element arrives and lands against it.
- **One registry, three surfaces.** Each operation has a JSON Schema in `ops/registry.ts`. The CLI, the MCP server and the Studio's HTTP API are all generated from it, so an agent can do anything a person can.
- **Multilingual.** One composition, many languages, each checked against its own golden frames.

## The Studio

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/studio/feedback-dark.png">
    <img src="docs/studio/feedback-light.png" alt="MOGA Studio: chat with the agent, the preview, a feedback card and the timeline" width="100%">
  </picture>
</p>

The Studio is where a person watches and judges. Play the video, circle a part of a frame or select a stretch on the timeline, and say good or bad with one line of why. Talk to the agent about what you're looking at: `@` a scene, track or layer, `/review`, `/mark`, `/fix-notes`. The desktop app is native ([NSH](https://nsh.dev)); only the preview is a web view, and it is the render stage itself, so what you see is what renders.

## Quick start

```bash
pnpm install
pnpm build && pnpm serve          # Studio at http://127.0.0.1:8790/
pnpm studio                       # the native desktop Studio (run pnpm serve first)
```

In any MOGA project folder:

```bash
moga help                          # every operation
moga lint teaser                   # scene lint: data and render rules, light and dark
moga add-note --composition teaser --t 6.4 --layer cta --verdict bad --text "the button presses too fast"
moga distill                       # propose rules from good and bad notes
moga still teaser 4.4 --theme dark # render one frame
moga render teaser                 # MP4
moga ci                            # lint, golden frames and contact sheets for every composition
```

### Use it from Claude Code or Codex

The repo's `.mcp.json` already registers `moga mcp`, so Claude Code picks it up when you open the repo. To use it in any folder:

```bash
claude mcp add moga -s user -- node <path-to-repo>/cli/moga.ts mcp
```

One server works across projects: `use_project`, `open_project` and `new_project` switch between them, and `import_file` brings files in from your computer. Rendered frames come back as images, so the agent sees what it made.

## Project layout

```
moga.json                 { name, tokens }
TASTE.md                  the project's look, motion presets and learned rules
assets/<name>.json        reusable elements: type, props, motion, preview
compositions/<name>.json  timeline: scenes → layers ("use": "<asset>") → motion; notes
library/                  marked examples: good ones to reuse, bad ones as regression cases
golden/                   reference frames for CI
```

## Contributing

MOGA is built with [axiomatic design](docs/design.md): every feature starts as a functional requirement in `design/axioms.json`, and `pnpm lint` keeps the dependency matrix triangular. Each level may depend only on lower ones. Read [AGENTS.md](AGENTS.md) before changing code; agents and people follow the same rules.

| Level | Design parameter     | Paths                                                                                                  |
| ----- | -------------------- | ------------------------------------------------------------------------------------------------------ |
| 1     | Scene document model | `core/core.ts`, `ops/project.ts`, `ops/library.ts` (cases and templates), `tokens/`, `vendor/m3e-kit/` |
| 2     | Deterministic stage  | `runtime/stage.html`, `runtime/runtime.ts`, `ops/stage-server.ts`                                      |
| 3     | Rule sets            | `core/lint.ts` (data), `runtime/inspect.ts` (render, injected only when checking)                      |
| 4     | Headless render      | `ops/render.ts`                                                                                        |
| 5     | Verification         | `ops/verify.ts` (lint summary, golden frames, reports)                                                 |
| 5     | Conversation         | `agent/` (Claude Code, Codex and DeepSeek engines), `skills/`                                          |
| 6     | Operation surfaces   | `ops/registry.ts`, `ops/context.ts`, `cli/`, `mcp/`, `server/`                                         |
| 7     | Review               | `studio/` (desktop app, NSH), `app/` (browser, React 19 + StyleX)                                      |

```bash
pnpm check:fast   # what CI runs: format, lint (including design lint), types, fast tests
pnpm check        # before pushing: also render tests, scene CI and the headless Studio tests
```

## License

[MIT](LICENSE). Made by [HumanHarness](https://github.com/humanharness).
