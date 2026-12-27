# Places heavy work takes in turn

Run `pnpm verify:job-places` with Java on PATH. The repository runner pins TLC 1.7.4.
The bounded model has four exports, one transcription a person asked for and two places.
Exports and the transcription are asked in any order; a place goes to the job asked first.

- `ops/proxy-jobs.ts` admits work into the places: `holdPlace` for a transcription, `holdRenderPlace` for an export.
- `ops/render.ts` (`Renderer.videosE`) takes an export's place before the engine renders.

`Places` checks that no export asked after the transcription starts before it, and that it is served.
`NoPlaces` lets exports start without a place, as before #3028; an export asked later then overtakes it.
