# HTML deck

## Sub-features

Export the composition as one offline HTML file. Pages play ranges of the original composition;
none is rendered into footage. Sequential top-level compositions give the default pages
or pass explicit page breaks.

## How to get to it (user POV)

Run `moga export-html main`. To set the page starts, use
`moga export-html main --breaks '[4,8]'`. Open the file in a browser; use the
navigation buttons or arrows and replay a page after it holds at the end.

## Driving it with verify-moga

Use an isolated project with at least two pages and a moving text element. Run
`node cli/moga.ts export-html main --project "$RUN/project"` and open the
returned file offline. Check the slide count, in-page movement, last-frame hold,
manual flip and replay. The repeatable CLI-registry/browser journey is
`node scripts/tests.ts render test/presentation-deck-render.test.ts`.

## Gotchas

This slice is CLI-first. It supports native text, shapes and nested compositions.
The HTML carries the whole exported composition, not only the currently shown page.

## Source media and trusted components

With project-local fixtures, export and remove the source fixture files, then
check that audio/video still plays in an offline browser. Sound must stop when
leaving the page. Repeat with a built component and `--allow_components true`.
The component must animate on the original time and run inside the opaque-origin
frame. Exercise refusal without opt-in and with a missing or linked media file.

```sh
node scripts/tests.ts render test/presentation-deck-media-render.test.ts test/presentation-deck-components-render.test.ts
```

Only enable executable components you trust. Re-encode unsupported codecs first;
separately referenced nested composition audio is not supported.

## Web Studio download

Open one composition, open **Export**, select **HTML slides** and use
**Download HTML**. It downloads the whole composition in the current preview
theme and source language. The executable-component toggle starts off each time.
Export to video should still be the default and keep its own settings.

The web engine bundles the same player at build time and uses project-local
bytes. Bring any missing originals into this tab first. Open the downloaded file
with networking disabled and verify navigation. The feature-map route is CLI
and Web Studio, not a cloud worker agent operation.
