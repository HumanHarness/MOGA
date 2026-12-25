# PR visual evidence

A PR that changes what a person sees or does in the Studio (`studio/`) shows it:
Before and After screenshots, light and dark, and a short recording when the change moves or takes several steps.
A PR that changes how videos look shows the frames (`moga still`, `moga sheet`, a `moga preview` MP4). Put them in
the PR body's **Change outline**, next to the view they explain. Adapted from Tobs (BotHarness/DeepSeekBot
`docs/agents/pr-ui-visual-evidence.md`).

## Capture

1. Take each pair from the same window size, theme, language, project and state. Take **Before** from the base
   revision: a second checkout is the easy way (`git worktree add ../moga-base origin/main`). For a new view with no
   predecessor, show where it is reached from and label that Before.
2. Use the real UI, never a mockup:
   - NSH web target, headless, light and dark: write the steps as an `nsh/test` file that calls
     `app.screenshot(...)` (as `studio/test/shots.test.tsx` and `studio/test/update.test.tsx` do) and run it with
     `nsh test --target web <file>` against `node scripts/studio-bench.ts --project <dir>`. `pnpm studio:shots` takes the standard set.
   - Native macOS app: `pnpm studio:native` (on the Mac). Label these pictures **macOS** and the others **web target**:
     the web target does not show native controls, menus or the update prompt.
3. Recordings, at most a few seconds around the change: on macOS `screencapture -v -V 8 out/pr/drag.mov` or
   QuickTime; from a test, screenshots every step joined with
   `ffmpeg -framerate 10 -i out/pr/step-%03d.png -pix_fmt yuv420p out/pr/drag.mp4`. Trim before publishing.
4. Look at each pair side by side. Remove anything private (paths with a user name, keys, someone's messages).

## Publish

Pictures and recordings go to Cloudflare R2, never to Git (the repository is public and history keeps every byte):

```bash
pnpm evidence:publish --file out/pr/after-light.png --source-sha <full sha it was taken from> --reviewed --remove-local
```

It uploads with Wrangler (`npx wrangler`, logged in on the machine, or `CLOUDFLARE_API_TOKEN` in a cloud
environment; never paste a token in chat or an argument), to `pr/<sha12>/<sha256>.<ext>` on
`https://media.botharness.ai`, reads the URL back and checks it, then writes `<file>.r2.json`. A Before picture
uses the base commit's SHA. PNG, JPEG, WebP, GIF, MP4, WebM and MOV, up to 100 MiB each. A PNG goes up as lossless
WebP when that is smaller (36–64% on Studio screenshots), after decoding it back to check every pixel matches, so the
URL it prints ends in `.webp`; embed that one. Evidence is never re-encoded lossily: it is for checking thin strokes
and text.

## Put it in the PR

Embed the returned URL as `<img>` on its own line, or in a table whose header names the theme:

```markdown
### Settings → 版本与更新, 1440 × 900

|        | Light                                                                           | Dark                                         |
| ------ | ------------------------------------------------------------------------------- | -------------------------------------------- |
| Before | <img alt="Before, light" src="https://media.botharness.ai/pr/…png" width="420"> | <img alt="Before, dark" src="…" width="420"> |
| After  | <img alt="After, light" src="…" width="420">                                    | <img alt="After, dark" src="…" width="420">  |
```

- Keep each URL at 150 characters or fewer; some GitHub clients wrap longer ones in backticks and the picture
  shows as text.
- After every edit, read the body back and check that each `src="…"` is a bare URL and that one returns
  `200 image/webp` (or the type it was published as; `curl -sIL -o /dev/null -w '%{http_code} %{content_type}' <url>`). A PR whose pictures do not
  show is not ready for review.
- If a cloud session's GitHub writes turn `<img>` into text, use plain links instead and say so in the body.

## The `pr-visual-evidence` check

When a PR changes Studio source (`studio/**/*.ts(x)` outside tests, `studio/theme.json`), CI
(`scripts/check-pr-visual-evidence.ts`) fails until the body has a `media.botharness.ai` picture marked Light (浅色)
and one marked Dark (深色), Before and After labels (改前/改后), and a `Design review:` answer. A change that renders
nothing differently (a rename, types only) takes the `no-visual-change` label instead. The check reruns when the
body or labels change.
