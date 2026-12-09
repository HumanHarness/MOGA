# Agent conversation in the Studio

## Sub-features

- `new-chat`, `chat-send`, `stop-chat`, `get-chat`, `list-chats`: a conversation about a composition, with quotes, @ mentions and `/skill`.
- Guides: every skill with `kind: guide` in its front matter (MOGA's `skills/brief`, `elements`, `three-d`, `explainer`, `promo`, `generative`, `styles`, `characters`, `sound`, and a project's own) is listed in the system prompt; the agent reads the ones that fit with `lookup skill:<name>` (whole, not cut at 4,000 characters) before building a new film. Proof: on an empty project, 「做一个 10 秒的 3D 片头」 calls `run lookup` with `skill:three-d` before `add_code`, and the code layer imports `three` by name.
- First turn in a new project: `new_project` makes the project with its main composition `main` (empty, 1920×1080, 30 fps, 10 s, titled 主合成 or Main by `lang`), and the Studio opens it in a preview tab. A message on no composition carries `<project-now>`; while `main` is the only composition and has no element it gives `main` whole and says to build there, not to read it or call `new_composition` (a project with no composition at all still gets the older "new and empty" text). Proof: in a project made by `new_project`, 「你好」 answers with no tool call, and 「做一个 10 秒的产品发布短片」 asks or builds in `main` with `patch_composition`/`put_composition`, with no `get_composition`, `search`, `look`, `ls`, `find` or `read` first and no second composition (`pnpm bench:empty --web`: probes 0, `compositions besides main: 0`).
- Engines (`list-engines`): `api` (a model service set with `set-provider`), `claude` (Claude Code), `codex`.
- Setting up a model from the composer: while no engine is ready (`list-engines` all `ok: false`), the composer shows 先接上一个模型 (`studio/features/providers.tsx` `KeySetup`): pick a model and the service it comes through (makers down the left, their models on the right, as Tobs' model menu), paste the key, 接上 runs `set-provider` with both, and the card goes once an engine is ready; Send stays off until then. When the service is not ready the card says what it still needs as `set-provider` names it (`need`: key, url or model: 还差一个 key, 还差服务地址, 还差一个模型), and a custom OpenAI-compatible service that lists no models takes a model id typed into step 3's search (使用模型 …). On the desktop, 再检查一次 reads `list-engines` again for a Claude Code or Codex login made outside the Studio.
- The empty conversation (`studio/features/starters.tsx`): its title only while no engine is ready (the setup card is the one thing to do); once one is, 试试案例 opens two starters, the Marketplace's hot packages (`hub_search` sort `hot`, then `downloads`; a chip pressed imports the package and pre-fills the composer to use it) and 添加素材来制作 (a drop zone for documents, pictures, audio or video), and 查看演示教程 starts the tour. Proof: `cd studio && nsh test --target web test/starters.test.tsx` against `pnpm serve` on 8790 and a second `moga serve --port 8792` with no engine ready; it writes `out/studio-nsh/starters-*-<scheme>.png`.
- The composer's model button (`engine-pick`, `studio/features/model-menu.tsx`): every model `list-agent-models` lists (Claude Code's and Codex's by their logins, each keyed service's; the web version leaves Claude Code and Codex out), in the same picker as Settings' model service and the setup card (`studio/features/model-picker.tsx`): a rail of marks down the left, 收藏 first (`engine-pick-family-favorites`), then 全部 and the makers (`engine-pick-family-<maker>`, the name in a hint), their models on the right by short name, naming who serves each only when more than one service does; the model in use is the row filled (no check mark), and the star at a row's end (`engine-pick-star-<service>/<model>`) keeps it among the favorites on this device (`moga.model-favorites`), where the picker opens when there are any; typing searches every maker. Settings' model service lists only the services set up (a key, or the one chosen), the rest under 添加服务 (`settings-family-add`). Proof: `cd studio && nsh test --target web test/models.test.tsx` against a seeded demo with OpenRouter set up, and `test/picker-shots.test.tsx` (light and dark pictures in `out/picker-shots/`) with OpenCode Go set up.
- `answer-agent`: allow or refuse what the agent asked to do.
- `usage`: what the model calls used and cost, overall and per project (its cost, models and their share of its tokens).

## How to get to it (user POV)

The conversation panel in the Studio; type a message, the agent edits the composition with its tools, and its changes wait in `pending-changes` for the person to keep or take back.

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

Setting up from the composer: serve a project with no agent ready (a fresh `HOME`, no `OPENCODE_GO_API_KEY`, no `claude` or `codex` on `PATH`), then `cd studio && nsh test --target web test/chat-setup.test.tsx` checks the card shows, Send and 接上 are off, and writes `out/studio-nsh/chat-setup-<lang>-<scheme>.png`. To see it connect, pick OpenCode Go in the card, paste the key and press 接上: the card goes and the model menu names the service's model. A custom service with no model list: run an OpenAI-compatible server on 127.0.0.1:8791 whose `/openai/v1/models` is 404, then `nsh test --target web --filter "(light)" test/custom-provider.test.tsx` (remove `$MOGA_HOME/providers.json` before each run) checks 还差一个模型, not 还差一个 key, and that a typed id connects.

In the Studio, a reply shows its work above the answer: its thoughts (set like the answer, without a label), then each tool call as a row with the tool's own icon, its name and what it looked at or changed (`studio/features/calls.tsx`); a call that changed an element says whether that change waits, was accepted or rolled back. Settings › 回复的过程 picks 清单 (a row per call, the default) or 分组 (runs of looking and of changing folded into a group each). `studio/test/chat-steps.test.tsx` drives both against the seeded project. Under each call, what it worked on (its composition, one chip per moment a look asked for, an asset, a reference video, a skill or a rule) and the elements it read, added, changed or removed are chips in their kind's colour and icon (`studio/features/call-chips.tsx`, worked out from the call's arguments and the reply's change list in `call-touches.ts`, never sent to the model); pressed, one opens its composition in a preview tab, picks it and moves the playhead into its stretch when it is outside (`open-element.ts`, as the palette does); one removed, or gone since, is muted, struck through and cannot be pressed. Proof: `cd studio && nsh test --target web test/call-chips.test.tsx` against the seeded project writes `out/studio-nsh/call-chips-<scheme>.png`. Follow mode (the header's toggle, `studio/features/follow.tsx`): while a reply runs the preview follows its edits and looks and stops paused on its last change; a press of play pauses it until the next message. Proof: serve the seeded project with `MOGA_AGENT_URL` pointed at a stand-in model (`node scripts/follow-model.ts`) and `OPENCODE_GO_API_KEY` set, then `cd studio && nsh test --target web test/follow.test.tsx` (it picks the DeepSeek engine so no other agent answers).

What goes ahead without the person: the file tools' reads and writes in the project, and a shell command that only reads in it (`readsOnly` in `agent/files.ts`: ls, find, cat, grep… with no redirection into a file, no `-exec`/`-delete`, no path outside); any other command asks. A change to a project text file (`.md`, `.txt`: TASTE.md, skills, notes) is kept by itself under every 同意 threshold but 不自动 (`standsAlone` in `studio/store.ts`). Proof: a turn like 「用命令行找一下项目里有没有音效文件，然后在 TASTE.md 末尾加一行」 ends with no `asks` in `get-chat`.

## Gotchas

- A DeepSeek turn run from the CLI needs `NODE_USE_ENV_PROXY=1` behind an HTTPS proxy, or OpenCode answers 401.

- Model ids change: read them from `list-agent-models` (or `list-models --provider opencode-go`) each time and take the newest DeepSeek.
- Never paste a key into evidence or a PR; `export-logs` strips secrets, raw JSON may not.
- Without a key this journey reports a failure; it is never replaced by a stubbed reply.
