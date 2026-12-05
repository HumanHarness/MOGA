# Descriptions: find media by what it shows

## Sub-features

- `look --media media/<file>`: a picture as it is, a video as a grid of frames (as `--reference`).
- `describe <ref> <text> [--spans '[{"from":0,"to":3,"text":"…"}]'] [--tags …]`: what a media file, component, motion preset, asset or composition shows; empty text removes it. Kept in `<project>/descriptions.json` by ref with a fingerprint.
- `search <words>`: a described thing is found by its text, spans and tags, and its hit's `detail` carries the description (`not described yet` on media with none). A composition is also found by its own element ids, text, media and components.
- `lookup <ref>` and `look` answer with `described`; `look` on media, a component or an asset with none answers `describe: "nothing describes … yet"`.
- Stale: a file, component, preset, asset or composition that changed after it was described reads `stale: true` (`(changed since described)` in a hit).
- In a MOGA conversation, `<composition-now>` lists `<media-used>` with each file's description.

- Descriptions travel: `pack_component` / `pack_folder` / `hub_publish` carry each item's description (`described`, outside the hash); `import_package` / `hub_import` write it back only where none is; `import_file { description, tags }` describes and tags a media file as it comes in. MOGA Hub searches packages and items by it and a component card carries `described`. Studio: a picked row's tag button opens 标签 and 描述 together; the publish dialog starts its description from it.

## How to get to it (user POV)

An agent looks at a picture or clip once, then calls `describe`; any later turn (or another agent) finds it with `search` and reads it instead of looking again. A person can do the same from the CLI.

## Driving it with verify-moga

```bash
node cli/moga.ts look --media media/coffee.webp --project $RUN/project         # describe: "nothing describes media:media/coffee.webp yet"
node cli/moga.ts describe media:media/coffee.webp "A latte on a wooden table" --project $RUN/project
node cli/moga.ts search latte --project $RUN/project                           # the hit's detail is the description
node cli/moga.ts lookup media:media/coffee.webp --project $RUN/project          # described.text
```

Proof: the search hit and lookup carry the text; replace the file and lookup says `stale: true`. `pnpm bench:describe` measures what it saves with a live model.

## Gotchas

- A video under media/ is a reference: its search ref is `reference:media/<file>`, and `media:` and `reference:` name the same description.
- Spans use seconds on the thing's own clock.
