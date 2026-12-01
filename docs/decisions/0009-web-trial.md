# 0009 A no-install web trial runs MOGA in the browser tab

Date: 2026-12-01 · Status: accepted

## Context

Trying MOGA today means installing the desktop Studio and signing in to an agent. Most people who hear about it will
not do that before they have seen it change a video for them. We want a page where someone picks a model provider,
pastes their own key, optionally points at a GitHub repository, asks for a video, watches it change and exports it,
with nothing installed and no MOGA backend holding their project or key.

## Options

|                           | Run the registry in the tab (chosen)                                                                                       | Server-side MOGA per visitor     | Connect to a local MOGA (MCP, Agent SDK) |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ---------------------------------------- |
| Install                   | none                                                                                                                       | none                             | the desktop app or CLI                   |
| Our server state          | none: a stateless Worker relays only providers without CORS                                                                | projects, keys, render workers   | none                                     |
| Same behaviour as desktop | same `ops/registry.ts`, `core/`, `runtime/`, `agent/chat.ts`; only `ops/render.ts` and `agent/engines.ts` are swapped      | same                             | same                                     |
| Export                    | stage frames pictured in the tab (snapdom) and encoded with WebCodecs (mediabunny), as ClipCombo does                      | headless Chromium + ffmpeg       | the local renderer                       |
| Agent                     | AI SDK with the visitor's own key: DeepSeek, OpenCode Go, OpenRouter, Anthropic, OpenAI, Gemini, any OpenAI-compatible URL | our keys or theirs on our server | their subscription                       |

A local subscription (Claude Code, Codex) cannot be reached from a web page without the person running something
locally, which defeats "no install"; that stays the desktop's job, and the page links to it.

## Decision

`web/` (DP9) builds the tab app with Vite. Node built-ins are aliased: `node:fs` is a memfs volume, mirrored to the
origin private file system so the project survives a reload, and a service worker serves `media/` from it to the
stage, as the desktop stage server does. `node:crypto` is a small @noble/hashes shim; process-spawning modules are
stubs that say they need the desktop. The stage page is `runtime/stage.html` with the document sent inline over the
host channel (`runtime/host.ts` accepts `doc` and `tokens` in `load`), so preview and export use the page that the
desktop renders with. The agent is `web/src/engines.ts`: AI SDK `streamText` over the registry's operations as tools,
inside the same `agent/chat.ts` conversations; keys stay in `sessionStorage` unless the person asks to remember them.

`web/worker.ts` is the only server code. It serves the build as Cloudflare assets and relays `/relay/<provider>/…`
to providers that refuse browser calls (OpenCode Go today), only for pages on its own origin, forwarding the key and
body and nothing else. It is deployed as `moga-web` to trymoga.app on the same Cloudflare account as tobs.app
(`pnpm web:deploy`).

## Consequences

- Export runs at about 4–5 frames a second for a 1280×720 teaser in Chromium; long or 4K videos belong on the desktop.
- Operations that need a process (headless render, contact sheets, desktop agents) report that they need the
  desktop app; the agent's system note tells it so.
- A GitHub repository is read over the REST API and raw files (README, manifest, a few docs, up to six pictures),
  without git; private repositories are out of scope.
