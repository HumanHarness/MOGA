# Export: frames read back, sound put beside them

Run `pnpm verify:export` (Node and Java). `Export.tla` checks the export that reads its frames back to memory, encodes them, and then has the film's sound put beside the finished picture by two programs: `moga-gpu --mix` mixes it and ffmpeg encodes it, reading it from a pipe as it is mixed.

- **InOrder, AllFrames:** the encoder is handed every frame once, in order, though the GPU finishes the copies back in any order. There are `SLOTS` copies in flight (`engine/src/encode/readback.rs`).
- **Whole:** a film is delivered only with all of its sound, whichever program dies and whenever it does.
- **Delivered, Ends:** a film is refused only when a program ended badly, and neither program waits on the other for ever.

The negative controls:

- `Newest` hands over the newest copy first.
- `OnlyFfmpeg` looks at ffmpeg's end alone. A mixer that dies closes the pipe, which ffmpeg takes for the sound's end, so it writes half of the sound and exits 0.

`test/sound-mux.test.ts` does the same with real programs: a mixer that dies half way, an ffmpeg that fails or drops frames, and a cancel.
