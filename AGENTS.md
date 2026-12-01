# AGENTS.md

Project-specific guidance for AI coding agents.

## MOGA rules

- **Operation first.** Every capability is an operation in `ops/registry.ts` (name, `fr`, description, JSON Schema, run). The CLI (`cli/moga.ts`), the MCP server (`mcp/server.ts`) and the HTTP API the Studio calls (`POST /api/ops/<name>`) are generated from it. Never add a feature only to the UI, and never give the UI a private endpoint.
- **The UI stays small.** The Studio shows assets and compositions, plays them, and takes review notes. Editing, linting detail, rendering and CI belong to the CLI and MCP. Add UI only when a person must see or judge something.
- **The document is the truth.** Compositions and assets are JSON files in a project (`moga.json`, `assets/`, `compositions/`). Times are data; eases are `{md.sys.motion.spring.*}` tokens; colours are `{md.sys.color.*}` tokens.
- **Frame-exact time.** Times in a document are seconds, `"80f"` or `"4b"`; compile snaps them to whole frames. Code that renders addresses frame numbers (`renderFrameIndex(n)`), never accumulated float seconds. Look at a part with `moga preview <composition> --scene <id>` (or `--from/--to`) before rendering it in full.
- **Headless always.** Anything you build must run with no display and no GPU.
- **TypeScript, no build.** Everything is strict TypeScript. Node runs `.ts` directly, so imports name the `.ts` file and only erasable syntax is allowed (no enums, namespaces or parameter properties). The stage page gets `core/` and `runtime/` with types stripped by the stage server. Shared document types live in `core/types.ts`.
- **Effect stays in the render pipeline.** `ops/render.ts` uses Effect for pages, encoders, workers, retries and cancellation; every other module calls it through promises or jobs. The design lint rejects `effect` (and `playwright`) imports anywhere else. Inside it: acquire every process or page with `Effect.acquireRelease`, fail with `RenderError`, use `Effect.gen({ self: this }, ...)` in methods.
- **Renders go through the frame cache.** `render` and `preview` reuse frames whose on-screen content did not change; long renders over MCP/HTTP take `background: true`, then `jobs` / `cancel`.
- **One token set, from m3e-kit.** Colours, shapes and springs are the kit's tokens (`vendor/m3e-kit/tokens.json`): `{md.sys.color.primary}`, `{md.sys.shape.corner.large}`, `{md.sys.motion.spring.expressive.spatial.fast}`. A composition picks its colour scheme with `meta.seed` (classic-blue, mist-purple, forest-green, warm-amber) and `meta.variant`; light and dark come from `meta.theme` or the render. `tokens/tokens.json` holds only what video needs on top (`{video.type.*}` sizes); a project may add its own through `moga.json` `"tokens"`. `moga list_tokens [type] --seed <seed>` shows the resolved values.
- **Videos are multilingual.** Documents are written in the source language (`moga.json` `"lang"`, default `zh`). Each other language is `locales/<lang>.json`, `{ "source string": "translation" }`, covering text layers and component props the kit marks `x-m3e-text`. `list_strings <lang> --missing` lists what to translate, `put_strings` saves it, and `lang` on `still`, `sheet`, `preview`, `render` and `lint` shows that language (`i18n/missing` flags gaps; the render rules catch longer text that no longer fits). `render --lang all` writes one video per language, and scene CI checks every language against its own goldens (`golden/<name>@<lang>/`). Never copy a composition per language.
- **Components come from m3e-kit.** A `"type": "component"` layer names an m3e-kit custom element in `props.tag` (`m3e-button`, `m3e-switch`, …); set its props in `attrs` or `"attr:<prop>"`, and keyframe `"attr:<prop>"` for animatable ones. `moga list_components [tag]` lists them with their schemas, and lint checks every prop against the schema (`component/unknown`, `component/prop`). The bundle is vendored in `vendor/m3e-kit/`; refresh it with `pnpm m3e:sync <path to m3e-kit>` and commit it with its `VERSION.json`. Never edit it by hand; change m3e-kit instead.
- **Camera and depth.** A scene may have a `camera` (`x`, `y`: the world point at the frame centre; `zoom`; `focus`; `aperture`), keyframed with `anim`/`motion` like a layer and audited by the motion rules as layer `@camera`. Lay a sequence out as one world and let the camera pan, push and dive instead of cutting. Every layer takes `z` (stacking order; with an aperture, blur grows with distance from `focus`) and `blur` (screen px); `"fixed": true` keeps a layer on the frame while the camera moves. Transitions add `blur` (a defocus swap), `iris` and `ink` (the outgoing shot defocuses and burns out to white, the next one pulls back from 1.8x, measured in EVAL L-18). Text layers take `typed` (0–1, use a `progress` preset), `caret` and `font` (`sans`, `serif`, `mono`). Image layers load `/media/<file>` from the project's `media/` folder.
- **Taste is a file, motion is presets.** A project's look is `TASTE.md`: `extends: <style>[@<hash>]` (a style package `styles/<name>/STYLE.md`, built-in `m3-expressive` or the project's own), then overrides (`seed`, `variant`, `tokens`, `maxHold`, `motion.presets`, `motion.limits`) and prose saying what this project is going for. MOGA only reads it (`moga taste`, diagnostics for anything ignored); edit the file by hand. A layer moves with named presets, `motion: [{ "use": "rise", "at": 0.3, "by": 90 }]` (`moga list_motion`, `set_motion`); a layer's list replaces its asset's. The motion rules audit each preset's measured curve by its role (enter, exit, emphasis, hold, progress): overshoot, settle time, peak edge speed, entrances staggered, exits quicker than entrances, no linear timing outside progress (`moga motion <composition>` prints the numbers). Hand-keyed `anim` still works but is a `review` finding: use a preset, or write a new one in TASTE.md. Styles and tastes may set any limit except the speed limit, which they can only lower.
- **Layout comes first.** Render lint checks every frame it samples for layers at rest that partly overlap (`layout/collision`, error: neither contains the other) or sit less than 8 px apart side by side (`layout/crowded`, warn). Overlap while a layer is still moving is part of a move and is not checked. An overlap that is the point (a sheet over a list, a sticker on a card) is opted out on the layer with the reason a reviewer reads: `"allow": { "overlap": "the sheet covers the list" }` (or `"crowded"`). Never move a layer by a few pixels just to dodge the rule; fix the layout. Text inside a component counts as text: a text layer laid inside a component's box may not land on the component's own words (`layout/collision`), every run of text must render at 24 px or more at 1080p (`text/too-small`: 16 px when watched at 720p; an error below 20 px), and text inside a component is checked for contrast against the surface it is painted on (`a11y/contrast`). Scale a component up, or show less of it closer, rather than shrinking its type.
- **Motion is measured, not guessed.** Curves come from a reference where there is one (`EVAL.md` L-13 in the benchmark): layout shifts use the measured `{video.motion.ease.shift}` (a cubic bezier, `{ "bezier": [x1, y1, x2, y2], "dur": s }` inline) through the `shift` preset, nudges the soft overdamped springs `{video.motion.spring.soft|glide}` through `glide`. Headlines never enter as one block: set `"split": "char"` (or `"word"` for Latin) and `"stagger"` (seconds, default one frame) on the text layer and use `chars-in` (fade, 10 px blur and 14 px rise together on the soft spring; the finest), `chars-rise` or `chars-focus`, whose `char:opacity`, `char:y`, `char:blur` and `char:scale` steps play for each unit in turn; a short name can use `tracking-in` (`letterSpacing`, em). `motion/block-text` (review) flags a headline that enters as one block, `motion/early` a move that starts in the first half of the transition into its scene.
- **The product is told truthfully, and interactions land.** `moga.json` `forbiddenNames` lists placeholder names, other brands and a reference's sample content; `copy/product-name` fails any string that uses one. Typing is a layer field, not a keyed sweep: `"typing": { "at", "cps" }` (10–25 characters a second, `text/typing-speed`) lands each character within a frame of its beat, fades it in over 3 frames and keeps the caret solid while typing. A pointer names what it presses (`"clicks": "<layer>"`, `"hotspot": [0, 0]` is an arrow's tip); `interaction/cursor-target` checks the hotspot is inside the target's box on the frame the target presses. A press reads in three beats (EVAL EX-11): the target `squish`es (or a component's `press`), a `halo` layer behind it (above the page in z) swells and flashes, and the pointer `tap`s on the same frame; any preset named for a press (`press`, `squish`, `press-*`) is what the cursor rule looks for. A badge names the layer it sits on (`"on": "<layer>"`): it may overlap it, but `layout/badge` keeps it from hanging off by more than half its size. Scene backgrounds use the scheme's fill colours or the project's own colour tokens (`token/surface` names the token a raw near miss meant). `continuity/early-transition` flags a transition out of a scene less than 0.4 s after its last entrance lands, and `layout/frame-fill` (review) a shot that covers under a fifth of the frame with no text of 72 px or more.
- **Taste is learned from feedback ([docs/taste.md](docs/taste.md)).** A note with `verdict: "good" | "bad"` (on a layer, or a scene) is a case of the person's taste. `distill` proposes rules from the cases (a bound every bad case breaks and no good one does), `accept_rule` writes one into TASTE.md `rules:`, lint applies it as `taste/<id>` and CI checks it still agrees with the cases it came from. When a person says something is good or bad, record it as a case; after a few, run `distill` and offer the top proposal.
- **Measure against a reference, not by eye.** When a shot copies or answers a reference video, run `compare` on the stretch (crop with `region` to one element): it reports the lag, when each arrives and lands, and findings such as "arrives sharp where the reference arrives blurred". Fix what it names, then compare again.
- **Severity.** `error`: fix before handoff. `warn`: fix, or leave a note saying why. `review`: a departure to confirm, not a defect (hand-keyed motion, a hard cut, a hold longer than the taste's `maxHold`); a taste that wants it says so in TASTE.md.
- **Judged examples are test cases.** A person marks a moment, scene, track, layer, asset or the whole composition good or bad (`mark_example`; in the Studio: select on the timeline or circle a region on the preview). A bad example is a regression case: `check` reports `example/repeat` (error) when the marked element comes back unchanged, and `guard_example` proves which rule catches it (an open bad example with no guard means a rule is missing: write it). A good example can be promoted to an asset or a clip, track or composition template (`promote_example`, `use_template`). Examples live in `<project>/library/`; never delete one to make a check pass.
- **Conversations are operations too.** `new_chat`, `chat_send`, `stop_chat` run an agent turn on Claude Code (Agent SDK, the user's login), Codex (`codex app-server`) or DeepSeek (OpenCode Go). Every engine reaches the project only through `moga mcp`. A message carries what the person pointed at as data (quotes of messages, moments with a circled region, examples; @-mentions; a `/skill` from `skills/` or `<project>/skills/`).
- Stack (browser Studio, `app/`): React 19, StyleX, Astryx (`@astryxdesign/core`), Lucide icons through Astryx `Icon`, Oxlint, oxfmt. The Studio theme extends Astryx neutral with the M3 Expressive tokens in `tokens/tokens.json`.

## Desktop app (NSH)

The desktop Studio is `studio/`, an [NSH](https://nsh.dev) app (ADR 0007): native views for the conversation, the asset library and the timeline (under the preview, laid out like WeftCut's: a ruler that is the one scrub surface, lanes for scenes, comments and judgements, a row per track); a `WebView` only for the preview, which loads MOGA's own stage page (`runtime/stage.html`) so what shows is what renders. It talks to `moga serve` over HTTP (`POST /api/ops/<name>`) and to the stage through the host channel in `runtime/host.ts` (`load`, `frame`, `theme`, `hit`, `pick`, `solo`). The preview has browser-style tabs (a composition or one asset each); clicking the preview picks the component under the cursor, and a feedback card beside it takes comments and good/bad judgements over a stretch set on the ruler. The chat keeps every session in a list and @ reaches open tabs, feedback and assets.

Layout: a Control Rail at the left edge switches the side panel (conversation, library, settings, plugins; pressing the shown one hides the column so the preview gets the room); the preview fills the rest, with its sub panels (the timeline, plugins) under it, switched from the preview's header. Panels come from the registry in `studio/panels.tsx` (`registerPanel`): MOGA's own and a project's plugins alike. A plugin is `plugins/<id>/plugin.json` (`title`, `icon`, `place: side | sub`, `order`, `entry`) plus an HTML page, served by `moga serve` at `/plugins/<id>/` and shown in a panel; the page calls operations at `/api/ops/<name>` and talks to the Studio over postMessage (see `studio/features/plugins.tsx`); a plugin with a built-in's id replaces it. `examples/tobs/plugins/marks` is one. Settings that are set once (theme, preview language, default agent, server) live in the Settings panel, not on working panels. Demo project for pictures and testers: `node scripts/studio-seed.ts [--reference <video>]`, then `node cli/moga.ts serve --project <dir> --port 8790`.

- Write native components (`nsh`, `nsh/base`); write a custom native component when a control needs one. Never move UI into the web view: it shows the stage and nothing else.
- Style with Tailwind classes over the theme in `studio/theme.json`, generated from m3e-kit by `node scripts/studio-theme.ts` (`--check` runs in `pnpm lint`). Icons are Lucide SVGs from `node scripts/studio-icons.ts`. `pnpm lint` (design-lint `style/*`) enforces:
  - Tokens only. Colours are M3 roles (`bg-surface-container`, `text-on-primary-container`, `bg-bad`, `bg-good`); spacing is `p-(--space-3)`, `gap-(--space-2)` (M3 spacing, 2 px steps up); type is an M3 role, `text-(length:--type-body-small) leading-(--type-body-small-line)`; corners are `rounded-(--radius-sm|--radius|--radius-lg|--radius-xl|--radius-full)`. No arbitrary `[...]` values: a computed position goes in `style={{ }}` from a named constant.
  - No lines. No `border`, `ring`, `outline` or `divide`: regions are tonal blocks, and a state is a fill (`selected:bg-secondary-container`, `bg-primary/25`).
  - Every panel is `ui/panel`'s `Panel` + `PanelHeader` (icon + label, fixed `--panel-header` height) + `PanelBody`: a rounded block set apart by one gap (`--panel-gap`) that shows the window's darker tone; rows and controls inside a panel are not boxed.
- Signals drive everything: a prop that follows a signal must be read in the markup (`() => props.x`), not copied into a `const` at the top of the component.
- Every control a test or an agent presses has a `testID`.
- Run it: `pnpm serve`, then `pnpm studio` (`nsh run`). Type check: `nsh check studio` (or `node_modules/.bin/tsc -p studio` once `.nsh/` types exist). Light and dark pictures: `pnpm studio:shots` (`nsh test --target web`, against a running `moga serve` with a project that has a chat, examples and a template); they land in `out/studio-nsh/`.

## Axiomatic design (the spec for every feature)

MOGA follows Suh's axiomatic design ([reference](https://www.helywin.com/posts/20261127154500/)). The design lives in `design/axioms.json`; `docs/design.md` is generated from it (`pnpm design`). Read both before adding a feature.

1. **Start from the need, then the FR.** Write the functional requirement (what must be true) before any code. An FR never names a technology, a module or a file format ("Find craft problems before a person looks", not "Run oxlint on JSON"). Constraints (C1–C4) are not FRs: they bound every DP.
2. **Map each FR to exactly one DP.** The DP is the module that satisfies it; its `modules` list owns the files. Every source file belongs to exactly one DP.
3. **Keep the matrix triangular.** DPs have levels 1 (model) → 7 (review). A DP may depend only on DPs at a lower level (`dependsOn`). This makes the design _decoupled_: change DPs in order and no earlier FR breaks. A dependency upward or a cycle makes it _coupled_, which is not allowed. Fix it by moving the shared part down a level or splitting the DP, never by declaring the upward edge.
4. **Zigzag.** Decompose an FR only after you have chosen its DP; the children (`children`) live inside that DP.
5. **Fewest FRs, least information.** Do not add an FR or DP when an existing one covers the need. Among designs that satisfy the independence axiom, choose the simplest (fewest parts, fewest options, standard parts).
6. **Every operation names its FR** (`fr: 'FRn'` in the registry).

Adding a feature: edit `design/axioms.json` (FR, DP, modules, dependsOn) → `pnpm design` → write the code → `pnpm lint`.

## Styling: StyleX and tokens only

The Studio is styled only through StyleX and design tokens, so an agent can never drift from the design system.

- Style with Astryx component props first, then the `xstyle` prop or `{...stylex.props(...)}` with `stylex.create`.
- Values for spacing, radius, type, shadow and colour come from token vars (`spacingVars`, `radiusVars`, `colorVars`, `shadowVars`, `typographyVars` from `@astryxdesign/core/theme/tokens.stylex`). `0` is the only literal.
- M3 Expressive values enter through the theme (`app/src/theme.ts` maps `tokens/tokens.json` onto Astryx token names). A new colour or corner goes into `tokens/tokens.json`, then the theme; never inline.
- Not allowed in `app/src`: `className=`, `style=`, raw `<div>`/`<span>` (use Astryx layout and text components; `iframe`, `video`, `canvas`, `img` are fine), colour literals, local `.css` files.

## Checks: what runs where

`pnpm lint` runs Oxlint and `scripts/design-lint.ts`, which fails on:

| Rule                                                         | Catches                                      |
| ------------------------------------------------------------ | -------------------------------------------- |
| `axiom/fr-names-technology`                                  | an FR that names a technology                |
| `axiom/coupled`                                              | a DP depending on a same or higher level DP  |
| `axiom/upward-import`, `axiom/undeclared-import`             | code importing across DPs against the matrix |
| `axiom/cycle`                                                | an import cycle                              |
| `axiom/orphan`                                               | a source file no DP owns                     |
| `axiom/op-without-fr`                                        | an operation with no or an unknown FR        |
| `axiom/stale-doc`                                            | `docs/design.md` out of date (`pnpm design`) |
| `style/raw-length`, `style/raw-color`                        | raw lengths or colours instead of tokens     |
| `style/escape-hatch`, `style/raw-element`, `style/local-css` | styling around StyleX                        |

Keep CI light and do the heavy work locally:

- **GitHub CI** runs `pnpm check:fast`: format, lint (with the design lint), types, fast tests. No browser, no ffmpeg.
- **Judge.** `moga judge <composition>` sends the light and dark contact sheets, the lint report and the storyboard to a vision model (the newest DeepSeek on OpenCode Go, `OPENCODE_GO_API_KEY`; `MOGA_JUDGE_MODEL` and `MOGA_JUDGE_URL` override). It follows `judge/judge.md` and judges against the project's taste (STYLE.md and TASTE.md prose): legibility, hierarchy, composition, taste, copy. It judges stills only; motion is the motion rules' job. Its timed notes go into `doc.notes` with author `judge`, replacing its earlier open ones; fix them like a person's notes and resolve them. It costs a model call, so it is not part of `pnpm check`; the stub test is. Behind an HTTP proxy run it with `NODE_USE_ENV_PROXY=1`.
- **Locally, before every push**, `pnpm check` runs `check:fast` plus render tests, scene CI with golden frames (light and dark) and the headless Studio test. `pnpm install` installs a pre-push hook that runs it. If a golden changes on purpose, run `node cli/moga.ts ci --project examples/tobs --update` and commit the new goldens with the reason.

<!-- ASTRYX:START -->

Astryx v0.7.17 · 174 components
CLI: run every command as `pnpm exec astryx <cmd>` (shown below as `astryx ...`).

SETUP (once, in app entry e.g. main.tsx) — without these, components render unstyled:
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";

WORKFLOW — start every page from a template, never from scratch:

1. `astryx build "<idea>"` — names the template to scaffold from and the parts it lacks.
2. `astryx template <name> <path>` — scaffold it; keep its frame, gap and padding; replace the content.
3. `astryx component <Name>` to read props before using one; `astryx template <Block>` prints a block example to read for a part it lacks. Astryx names differ from other libraries: buttons, badges, tokens and tabs take their text in `label` (Text, Heading and Link take children), booleans start with `is` or `has` (`isOpen`, `isDisabled`), and every input takes `value` and `onChange`.
   Changing an existing page? Keep it: skip step 2 and add components inside its sections; read a block example when it helps.
   Before you deliver a build, run `astryx doctor --built <dir>`; don't deliver it if it fails.

RULES:

- No <div> — components handle all layout and spacing.
- Read `astryx docs layout` before changing a template's frame.
- Dense data = rows (Table, List/Item), not Card-wrapped lists. Badge = counts only.
- Style with component props first, then the xstyle prop / StyleX tokens. No raw hex/px.
- THEMES: palettes and custom colors go through the theme, never :root overrides; so does a denser or roomier app (`editor set <name> spacing tight`), never gap and padding changes page by page. A change to one kind of part (the sidebar, its selected item, the gaps in a form) is a theme change too, not props on one page: `editor how "<ask>"` names the `set … --on <part>` line. No app yet: `astryx experimental theme preview app <dir>` makes a starter app that shows the theme. To make or change a theme (colors, fonts, corners, spacing, a look from a picture), prefer the experimental theme editor over hand-written theme files: `astryx experimental theme editor new <name> --like neutral`, then `editor set <name> <thing> <value>` or `editor how "<what you want>"`; wire it with `astryx theme add <name>`; after each change look at it with `astryx experimental theme editor show <name> --png` (takes pictures of real components) and open the PNGs it writes; a theme change is not done until you have looked at the pictures. In code, extend an imported theme to customize it; `theme eject <slug>` only forks source. See `astryx docs theme`.
- SELF-CHECK: re-read the file; replace any className=, style={{…}}, raw <div>/<span>, imported .css/@apply, or hardcoded #hex/px with the component or the xstyle prop + a token.

`astryx help` lists every command. Key ones beyond the workflow:
search "<query>" find any component / hook / doc / template
discover <words> integrations you could add
docs <topic> getting-started, principles, tokens, theme … (`astryx docs` lists all)
docs cli commands and API reference
docs authoring build an integration package, and every field it holds
upgrade --from <old version> --apply run after a dependency bump
To remove this block, run `astryx init --remove-agents`, which removes it from the agent files at the project root and in the folder you run it in; from any other file it leaves, delete everything from ASTRYX:START to ASTRYX:END.
<!-- ASTRYX:END -->
