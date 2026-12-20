# Export: frames read back, sound written beside them

Run `pnpm verify:export` (Node and Java). `Export.tla` checks the export that reads its frames back to memory and writes them with the film's sound (Media Foundation on Windows, ffmpeg's pipe):

- **InOrder, AllFrames:** the encoder is handed every frame once, in order, though the GPU finishes the copies back in any order. There are `SLOTS` copies in flight (`engine/src/encode/readback.rs`).
- **SoundWithin, SoundWhole:** the sound never runs past the film's end. When the film is done, the sound runs from 0 to the film's end, or to its own end if that comes first, with no gap (`Sound::write` and `write_frame` in `engine/src/encode/windows.rs`).

The sounds checked have short samples, long ones (a resampled wav's), a sound shorter than the film, one sample longer than the film, and a sample crossing two frames.

The negative controls are the two bugs BEAR-PC found:

- `Whole` writes a sample that starts before a frame's end whole. Before 7ab26e99 this ran 117 ms past the film.
- `Cut` cuts the sample crossing the first frame's end and ends the sound. Before 2c0264da this left 43 ms of sound.

A third control, `Newest`, hands over the newest copy first.

`Mux` checks the Windows route for AAC bitrates Media Foundation's encoder lacks (anything but 96, 128, 160 or 192 kbps): the encoder writes the picture alone, then ffmpeg puts the whole mix beside it, cut at the film's end (`muxFilmSound` in `ops/sound-mix.ts`, ffmpeg's `-shortest`). Its control, `MuxUncut`, muxes the mix without that cut and lets a sound longer than the film run past its end.

The same rule is fuzzed in Rust by `encode::sound::tests` (random sample lengths, frame lengths and sound lengths).
