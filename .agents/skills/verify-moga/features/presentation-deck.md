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
