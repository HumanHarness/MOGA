# 0009 A no-install web trial runs MOGA in the browser tab

Date: 2026-12-01 · Status: accepted

## Context

Trying MOGA today means installing the desktop Studio and signing in to an agent. Most people who hear about it will
not do that before they have seen it change a video for them. We want a page where someone picks a model provider,
pastes their own key, optionally points at a GitHub repository, asks for a video, watches it change and exports it,
with nothing installed and no MOGA backend holding their project or key.

## Options

|                           | Run the registry in the tab (chosen)                                                                                                    | Server-side MOGA per visitor     | Connect to a local MOGA (MCP, Agent SDK) |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ---------------------------------------- |
| Install                   | none                                                                                                                                    | none                             | the desktop app or CLI                   |
| Our server state          | none: a stateless Worker relays only providers without CORS                                                                             | projects, keys, render workers   | none                                     |
| Same behaviour as desktop | same `ops/registry.ts`, `core/`, `runtime/`, `agent/chat.ts`; only `ops/render.ts` and `agent/engines.ts` are swapped                   | same                             | same                                     |
| Export                    | stage frames pictured in the tab (snapdom) and encoded with WebCodecs (mediabunny), as ClipCombo does                                   | headless Chromium + ffmpeg       | the local renderer                       |
| Agent                     | one tool-calling loop on the visitor's own key: DeepSeek, OpenCode Go, OpenRouter, Anthropic, OpenAI, Gemini, any OpenAI-compatible URL | our keys or theirs on our server | their subscription                       |

A local subscription (Claude Code, Codex) cannot be reached from a web page without the person running something
locally, which defeats "no install"; that stays the desktop's job, and the page links to it.

## Decision

The web version is the Studio itself, not a second UI: `studio/` packaged by NSH for the web target
(`pnpm web:studio`), unchanged, with only its first steps different. `web/` (DP9) runs MOGA in the page behind it:
`web/src/boot.ts` starts the project, the registry and `server/http.ts`'s handler (`web/src/serve.ts`, a node:http
shim), and the service worker answers the Studio's `/api/*`, `/media/*`, `/footage`, `/p/<id>/…` requests from it,
exactly as `moga serve` answers the desktop app. Node built-ins are aliased: `node:fs` is a memfs volume mirrored to
the origin private file system, so projects and settings survive a reload; process-spawning modules are stubs that say
they need the desktop, except ffprobe, which answers from what the tab read ahead with the browser's decoders
(`web/src/media.ts`, mediabunny), which also decodes a video layer's stills. The Studio's preview frame is sandboxed
by NSH (an opaque origin), so it gets the document inline, with media as data URLs, and plays video layers in a video
element.

Since 2026-12-07 MOGA runs in a worker of the tab, not in the page (`web/src/engine-worker.ts`): the page registers
the service worker, starts the worker and hands it each request the service worker forwards, with the port the answer
streams back on. What needs a document stays in the page and is asked for over calls (`web/src/rpc.ts`): a stage in an
iframe for stills, looks and exports (`stage-host.ts`, `stage-remote.ts`) and the sound mixed with Web Audio
(`audio-mix.ts`); the export encodes the stage's RGBA pixels in the worker, with no canvas between. The worker is what
lets a media file be read from OPFS a range at a time (`web/src/node/handles.ts`) instead of held in memory. The phone
app's engine page runs MOGA in a worker the same way (`engine-host.ts`), turning each of the app's requests into one
for the worker. `?engine=page` runs MOGA in the page as before.

A model on the person's own network (Ollama or LM Studio on another computer, an OpenAI-compatible address in plain
http) is the one request the engine page cannot make itself: the page is https, and its web view refuses plain http as
mixed content. The app sends it instead (`web/src/app-net.ts`, `studio/in-app.ts` `sendFor`): the engine hands it the
request through the page and gets the whole answer back, which suffices because a model's reply is one JSON body
(`agent/api-chat.ts`). The app sends only plain-http addresses, never MOGA in the app itself, and says it can
(`{ can: ['net'] }`) each time the page is ready, so an app from before it could answers with an error that says to
update it rather than a request left waiting. Such a server needs no key (`keyless` in `agent/providers.ts`). The app
declares the local network on iOS (`NSLocalNetworkUsageDescription`, `NSAllowsLocalNetworking`) and plain http on
Android (`usesCleartextTraffic`) in `studio/nsh.json`.

That stage iframe is sandboxed (`sandbox="allow-scripts"`, its page given as `srcdoc`), so its origin is opaque and
Chrome, with site isolation on as it ships, runs it in a process of its own: a render, a cover or a bake drawing frames
never holds up the Studio's own thread (measured: a 1 s busy loop in the stage left the page with no gap over 250 ms,
against 1000 ms in a same-origin iframe). A subdomain would not do this, being the same site. With no origin the stage
cannot reach the service worker, so the page hands it the document's media as blobs before a load, fetches a still it
asks for, and the stage sends each picture back as an `ImageBitmap` (`web/src/stage-bridge.ts`). Safari has no
out-of-process iframes; there the stage still shares the page's thread.

The agent is the `api` engine (`agent/providers.ts`, `agent/api-chat.ts`): one OpenAI-compatible tool-calling loop on
the person's own key for DeepSeek, OpenCode Go, OpenRouter, Claude, OpenAI, Gemini or any compatible URL. It is the
same on the desktop (tools from the MCP server) and on the web (tools from the registry in the tab), and is set up in
Settings › Agent, or on the web's first screen. The choice is kept in the MOGA home (`providers.json`), which on the
web is browser storage. On the desktop the key itself goes into the system's store for secrets (`agent/secrets.ts`:
macOS's keychain, Windows' DPAPI, Linux's Secret Service where one runs), and the file keeps a marker in its place,
because a plain file in the home is readable by anything running as the person, and a backup or a synced folder copies
it. Where there is no store (the web version, the phone app's engine page, a server with no keyring, or
`MOGA_KEY_STORE=file`) the key stays in the file as before.

On the web the first screen is the conversation and the preview: set up a model service (or look at the sample
project first), then pick an example site (Hacker News, Shopify, Shopee) or paste one's own. The Control Rail shows a
highlighted download switch for the desktop app, with the mark of the visitor's system.

`web/worker.ts` is the only server code. It serves the build as Cloudflare assets, relays `/relay/<provider>/…` to
providers that refuse browser calls (OpenCode Go, Anthropic, Gemini), and opens websites taken as references
(`add_site`) on Cloudflare's browsers (Browser Rendering, `/capture`) with the same in-page reading as the desktop
(`ops/site-style.ts`). Both are only for pages on its own origin, and it keeps nothing. It is deployed as `moga-web`
to trymoga.app on the same Cloudflare account as tobs.app (`pnpm web:deploy`).

## Consequences

- Rendering video, contact sheets, references and the judge need the desktop; the agent's system note says so, and
  the Studio's export on the web is still to come (`web/src/export.ts`, WebCodecs).
- Claude Code and Codex subscriptions stay on the desktop: a page cannot run them.
- Every project the person makes lives in their browser; clearing site data clears it.
