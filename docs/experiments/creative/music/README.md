# After Rain · #1271 · throwaway music prototype

Open [index.html](index.html) directly. Press play, edit the eight half-beats or generate a variation, then pick the instrumentation of each bar. The two guided examples at the bottom reset the piece. Changes restart the preview at zero, paused. **保存 WAV** saves the same in-memory audio the player uses.

Can a musical performance keep an onset between video frames through a tempo change? **Yes for this four-bar example.** A seeded pentatonic walk supplies alternate phrases. Arrangement repeats or reverses the phrase over four chords. Swing delays offbeats, accents change amplitude, and the lead can enter a single sample later. Analytic oscillators synthesize the keys, bass, kick and lead. No recorded audio is used.

- The tempo map converts absolute beat positions to the nearest 48 kHz sample once for each endpoint. At 100 → 120 BPM, beat 8 (zero-based) starts at sample 230400. A chord from beat 4 through 8.25 ends at 236400, including a quarter beat at the new tempo.
- The lead starts at sample 137, inside the first frame at all three rates. The sine starts at zero, so its first nonzero solo PCM value is at 138. The display fingerprint is a quick comparison only.
- A video frame may split a read request. Each voice uses its age in samples and a fixed summation order, so a new block can start in the middle of a sustained note. The page synthesizes the full piece before playback.

Run `node check.mjs` with no dependencies. It reads the pure script from the page and compares every PCM value with one uninterrupted render at three (block size, fps) pairs — (128, 24), (1024, 30000/1001), (4093, 60). It also checks a seek across the tempo change, a one-sample shift in isolation, phrase variation and the 16-bit mono WAV.

This only exercises the music source. The fixed form, two constant tempos and short duration keep absolute beat conversion simple. No guarantee of identical math across JS environments, real-time scheduling, device playback precision or long-form drift. No Studio or native integration. A future consumer could request half-open sample spans from this source, leaving film boundaries to the existing encoder (`engine/src/encode/sound.rs`) and mixing to #1259.
