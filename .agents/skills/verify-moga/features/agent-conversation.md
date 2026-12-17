# Agent conversation in the Studio

## Sub-features

- `new-chat`, `chat-send`, `stop-chat`, `get-chat`, `list-chats`: a conversation about a composition, with quotes, @ mentions and `/skill`.
- Guides: every skill with `kind: guide` in its front matter (MOGA's `skills/brief`, `elements`, `three-d`, `explainer`, `promo`, `generative`, `styles`, `characters`, `sound`, and a project's own) is listed in the system prompt; the agent reads the ones that fit with `lookup skill:<name>` (whole, not cut at 4,000 characters) before building a new film. Proof: on an empty project, 「做一个 10 秒的 3D 片头」 calls `run lookup` with `skill:three-d` before writing the HTML page and its `<Html>` element, and the page imports `three` by name.
- First turn in a new project: `new_project` makes the project with its main composition `main` (empty, 1920×1080, 30 fps, 10 s, titled 主合成 or Main by `lang`), and the Studio opens it in a preview tab. A message on no composition carries `<project-now>`; while `main` is the only composition and has no element it gives `main` whole and says to build there, without reading it again or creating another composition (a project with no composition at all still gets the older "new and empty" text). Proof: in a project made by `new_project`, 「你好」 answers with no tool call, and 「做一个 10 秒的产品发布短片」 asks or builds in `main` by writing `compositions/main.tsx`, with no `search`, `look`, `ls`, `find` or `read` first and no second composition (`pnpm bench:empty --web`: probes 0, `compositions besides main: 0`).
- Engines (`list-engines`): `api` (a model service set with `set-provider`), `claude` (Claude Code), `codex`.
- Setting up a model from the composer: while no engine is ready (`list-engines` all `ok: false`), the composer shows 先接上一个模型 (`studio/features/providers.tsx` `KeySetup`): pick a model and the service it comes through (makers down the left, their models on the right, as Tobs' model menu), paste the key, 接上 runs `set-provider` with both, and the card goes once an engine is ready; Send stays off until then. When the service is not ready the card says what it still needs as `set-provider` names it (`need`: key, url or model: 还差一个 key, 还差服务地址, 还差一个模型), and a custom OpenAI-compatible service that lists no models asks for its model ID in step 3's own field. Model IDs typed are kept (`add-model`, `remove-model`): listed in the composer's model menu to switch between, and as chips under Settings › Agent › 模型服务. On the desktop, 再检查一次 reads `list-engines` again for a Claude Code or Codex login made outside the Studio.
- The empty conversation (`studio/features/starters.tsx`): its title only while no engine is ready (the setup card is the one thing to do); once one is, 试试案例 opens two starters, the Marketplace's hot packages (`hub_search` sort `hot`, then `downloads`; a chip pressed imports the package and pre-fills the composer to use it) and 添加素材来制作 (a drop zone for documents, pictures, audio or video), and 查看演示教程 starts the tour. Proof: `cd studio && nsh test --target web test/starters.test.tsx` against `pnpm serve` on 8790 and a second `moga serve --port 8792` with no engine ready; it writes `out/studio-nsh/starters-*-<scheme>.png`.
- The composer's model button (`engine-pick`, `studio/features/model-menu.tsx`): every model `list-agent-models` lists (Claude Code's and Codex's by their logins, each keyed service's; the web version leaves Claude Code and Codex out), in the same picker as Settings' model service and the setup card (`studio/features/model-picker.tsx`): a rail of marks down the left, 收藏 first (`engine-pick-family-favorites`), then 全部 and the makers (`engine-pick-family-<maker>`, the name in a hint), their models on the right by short name, naming who serves each only when more than one service does; the model in use is the row filled (no check mark), and the star at a row's end (`engine-pick-star-<service>/<model>`) keeps it among the favorites on this device (`moga.model-favorites`), where the picker opens when there are any; typing searches every maker. Settings' model service lists only the services set up (a key, or the one chosen), the rest under 添加服务 (`settings-family-add`). Proof: `cd studio && nsh test --target web test/models.test.tsx` against a seeded demo with OpenRouter set up, and `test/picker-shots.test.tsx` (light and dark pictures in `out/picker-shots/`) with OpenCode Go set up.
- `answer-agent`: allow or refuse what the agent asked to do.
- `usage`: what the model calls used and cost, overall and per project (its cost, models and their share of its tokens).

## Reading a layer before editing it (#1925)

Run `node --import ./test/home.ts --test test/files.test.ts test/chat-tsx.test.ts`. With a layer that contains keyed nodes, the opening timeline shows the layer’s interval. Use `read` with `elements` and `detail: "graph"` to find a node, then `detail: "properties"` on its path. Request `attrs` and a `localAt` in layer seconds. Check an exact key can be edited with its unique `oldText`, a repeated value is widened or marked repeated, and an in-between time shows its neighbours. Check that the rest of the file stays unchanged. The built-in file tools are shared by the web and desktop agents. External clients use their own file tools.

## Camera work in a conversation (#1747)

On the desktop, use `node scripts/test-kiko.ts --agent` (also `--dark`) with the pinned NSH. This deterministic journey drives chat_send through Compose with scripted model replies and the real MCP subprocess, follows the Camera lens and parent rotation chips, undoes the single composition edit, redoes it and reopens the project. Check the shots in `out/studio-nsh`. This does not exercise a live model.

Run `node scripts/tests.ts fast test/camera-tools-monkey.test.ts` to exercise the same Kiko task through Design, Compose, Edit and external stdio MCP. Set `CAMERA_TOOL_SEED` and `CAMERA_TOOL_ROUNDS` to replay the shuffled requests. A denied operation, invalid envelope or invalid input schema must leave both TSX and history unchanged. A later runtime error stops execution and reports the successful prefix. `node formal/camera-tools/check.mjs` checks both cases and two counterexamples.

## How to get to it (user POV)

The conversation panel in the Studio; type a message, the agent edits the composition with its tools, and its changes wait in `pending-changes` for the person to keep or take back.

In the Backgrounds project, open the backgrounds folder and press `@` on Dot field. Open Chat, check the chip, type `@mesh-gradient` and choose Mesh gradient. Each component mention in the model request includes its project tag, description, how to place it, prop names and the lookup for its full schema. The grid and list journeys are in `studio/test/library-component-mention.test.tsx`. The model request is covered by `test/chat.test.ts`.

For linked codebases and saved sites, seed a throwaway project with `node test/mention-sources.ts <project> <empty code folder>` (absolute paths). Serve it on port 8849 and run `cd studio && nsh test --target web test/mention-sources.test.tsx`. Pick the codebase by name, its file by filename and the site by title. Each pick adds a chip. The same test file exercises a delayed reply, a failed read from each source and a change of window focus while the menu is open.

## Driving it with verify-moga

Needs a model. Use the latest DeepSeek model on OpenCode Go with `OPENCODE_GO_API_KEY`, set inside the run's home:

```bash
node cli/moga.ts set-provider --provider opencode-go --key "$OPENCODE_GO_API_KEY" --project $RUN/project   # answers the models the key can use
node cli/moga.ts new-chat --engine deepseek --model <latest DeepSeek id from list-agent-models> --composition teaser --project $RUN/project
node cli/moga.ts chat-send --chat <id> --text '把标题提前 0.5 秒出现' --project $RUN/project
node cli/moga.ts get-chat <id> --project $RUN/project
node cli/moga.ts pending-changes --project $RUN/project
```

Proof: the reply, the tools it called (`get-chat`), and the change it made (`changes`, a still before and after). For changes to the system prompt or tools, `pnpm bench:agent` gives the token numbers for the PR.

Setting up from the composer: serve a project with no agent ready (a fresh `HOME`, no `OPENCODE_GO_API_KEY`, no `claude` or `codex` on `PATH`), then `cd studio && nsh test --target web test/chat-setup.test.tsx` checks the card shows, Send and 接上 are off, and writes `out/studio-nsh/chat-setup-<lang>-<scheme>.png`. To see it connect, pick OpenCode Go in the card, paste the key and press 接上: the card goes and the model menu names the service's model. A custom service with no model list: run an OpenAI-compatible server on 127.0.0.1:8791 whose `/openai/v1/models` is 404, then `nsh test --target web --filter "(light)" test/custom-provider.test.tsx` (remove `$MOGA_HOME/providers.json` before each run) checks 还差一个模型, not 还差一个 key, that a typed ID connects, that a second ID typed in Settings is kept beside it, and that the model menu lists both.

In the Studio, a reply shows its work above the answer: its thoughts (set like the answer, without a label), then each tool call as a row with the tool's own icon, its name and what it looked at or changed (`studio/features/calls.tsx`); a call that changed an element says whether that change waits, was accepted or rolled back. Settings › 回复的过程 picks 清单 (a row per call, the default) or 分组 (runs of looking and of changing folded into a group each). `studio/test/chat-steps.test.tsx` drives both against the seeded project. Under each call, what it worked on (its composition, one chip per moment a look asked for, an asset, a reference video, a skill or a rule) and the elements it read, added, changed or removed are chips in their kind's colour and icon (`studio/features/call-chips.tsx`, worked out from the call's arguments and the reply's change list in `call-touches.ts`, never sent to the model); pressed, one opens its composition in a preview tab, picks it and moves the playhead into its stretch when it is outside (`open-element.ts`, as the palette does); one removed, or gone since, is muted, struck through and cannot be pressed. Proof: `cd studio && nsh test --target web test/call-chips.test.tsx` against the seeded project writes `out/studio-nsh/call-chips-<scheme>.png`. Follow mode (the header's toggle, `studio/features/follow.tsx`): while a reply runs the preview follows its edits and looks and stops paused on its last change; a press of play pauses it until the next message. Proof: serve the seeded project with `MOGA_AGENT_URL` pointed at a stand-in model (`node scripts/follow-model.ts`) and `OPENCODE_GO_API_KEY` set, then `cd studio && nsh test --target web test/follow.test.tsx` (it picks the DeepSeek engine so no other agent answers).

A comparison stays under its original reply even with the work folded. Serve a disposable project from `node scripts/studio-seed.ts --plain --comparison`, then run `cd studio && nsh test --target web test/reply-comparison.test.tsx`. Open the saved conversation, press the comparison, close it and reopen it. Both versions of the press must return in order at 6.2 s, even after subsequent edits. This saved-reply journey needs no model. Only successful `show_in_studio` calls with two to four explicit, pinned versions qualify. Failed batches, unconfirmed results, omitted versions and `now` have no shortcut.

The built-in model gets `read`, `edit`, `write`, `ls` and `grep` for files. Verify that mentioning a codebase or reopening an older conversation cannot load `find`, `bash` or a withdrawn operation. A write to a composition returns compile errors with locations. Check the corrected file and its history in the same project.

## Gotchas

- A DeepSeek turn run from the CLI needs `NODE_USE_ENV_PROXY=1` behind an HTTPS proxy, or OpenCode answers 401.

- Model ids change: read them from `list-agent-models` (or `list-models --provider opencode-go`) each time and take the newest DeepSeek.
- Never paste a key into evidence or a PR; `export-logs` strips secrets, raw JSON may not.
- Without a key this journey reports a failure; it is never replaced by a stubbed reply.
