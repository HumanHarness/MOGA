# Export: frames read back, their sound, and an export cut off

Run `pnpm verify:export` (Node and Java). `Export.tla` checks the export that reads its frames back to memory, encodes them, and has the film's sound encoded by two programs: `moga-gpu --mix` mixes it and ffmpeg encodes it, reading it from a pipe as it is mixed.

- **InOrder, AllFrames:** the encoder is handed every frame once, in order, though the GPU finishes the copies back in any order. There are `SLOTS` copies in flight (`engine/src/encode/readback.rs`).
- **Whole:** a film is delivered only with all of its sound, whichever program dies and whenever it does.
- **Delivered, Ends:** a film is refused only when a program ended badly, and neither program waits on the other for ever.

The negative controls:

- `Newest` hands over the newest copy first.
- `OnlyFfmpeg` looks at ffmpeg's end alone. A mixer that dies closes the pipe, which ffmpeg takes for the sound's end, so it writes half of the sound and exits 0.

`test/sound-mux.test.ts` does the same with real programs: a mixer that dies half way, an ffmpeg that fails or drops frames, and a cancel.

`Resume.tla` checks an export kept in parts (`ops/export-run.ts`), cut off by kills and power cuts and gone on with.

- **Whole:** the film is of one set of sources and holds nothing a power cut emptied.
- **Ends:** once nothing cuts it off any more, it comes out.
- **GoesOn:** an export that has parts has what they were drawn from.

Its negative controls: `NoteFirst` says a part is made before it is on the disk, `RemoveFirst` removes the parts before the film is on the disk, `AnyMedia` goes on though the media changed, `LiveSettings` draws each part with the settings the project has then, `PartWithout` makes a part before storage has what the export began with.

`test/export-run.test.ts` cuts real exports off at random and loses parts of what they left (`EXPORT_RUN_SEED`, `EXPORT_RUN_STEPS`).
