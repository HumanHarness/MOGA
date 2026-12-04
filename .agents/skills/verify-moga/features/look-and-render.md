# Look at a composition: still, sheet, preview, render

## Sub-features

- `still <composition> <t…>`: PNG frames at given times (seconds, `"80f"`, `"4b"`), `--theme light|dark`, `--lang`.
- `sheet`: a contact sheet of the whole composition.
- `preview --from --to`: a small MP4 of a stretch plus a strip of frames.
- `render`: the full frame-exact MP4; `background: true` over HTTP/MCP, then `jobs` / `cancel`.
- The frame cache: a second render or preview reuses unchanged frames (`cached` in the answer).
- A transparent ground (a new composition's `meta.background: "transparent"`): a still PNG keeps the alpha, an MP4 is black there, a WebM or ProRes render keeps the alpha without `transparent`; the Studio preview shows its panel through.

## How to get to it (user POV)

An agent calls `still` / `preview` over MCP or the CLI after an edit. A person presses play or exports in the Studio, which calls the same operations over HTTP.

## Driving it with verify-moga

```bash
node cli/moga.ts still teaser 1 --project $RUN/project        # → out/stills/teaser/f00030.png
node cli/moga.ts preview teaser --from 0 --to 2 --project $RUN/project
```

Proof: the answer names the file, the file exists under `$RUN/project/out/`, and you looked at it. For a render, run the same preview twice and check `cached` > 0 the second time.

Transparent ground: `new_composition clear`, add an element, then `still clear 1` (corner alpha 0), `render clear` (corner black) and `render clear --encode '{"codec":"vp9"}'` (corner alpha 0, `ffmpeg -c:v libvpx-vp9` to decode it with alpha); `test/ground-render.test.ts` does exactly this.

## Gotchas

- Frames are numbered from 0 at the composition's fps: t = 1 at 30 fps is `f00030`.
- `still` takes its times positionally (`still teaser 1 2.5`); `--times` is not a flag.
- The document model is changing from scenes to nested compositions (see `docs/decisions/document-model.md` once it lands): `--scene` flags go away. Update this file when it does.
