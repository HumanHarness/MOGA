# MOGA sample project (English)

A 94-second promo film for MOGA, made with MOGA. The main composition is `compositions/moga-promo.json`.

It is built only from motion-graphics pieces: the pain of describing a change in words and of repeating the same
note ten times, four chapters (the agent does it, circle it, AI reviews too, for real), a note becoming a rule, and
the real app with the features flying into the end card. Each shot is a nested composition (`el-*`); the transitions
are `x-wipe` and `x-rise`. The cuts sit on the music's beats (about 121 BPM). It runs at 1080p, 60 fps.

`history/` keeps how the film was put together, one commit per step.

The Chinese version is in `examples/sample`.

## Things to try asking Claude

- Make the chapter cards hold half a second longer.
- The feature chips at the end should fly in one after another, not all at once.
- Give the question on the postcard a stronger highlight.
- Fade the music out over the last three seconds.

## Media

| File                      | Source                                                     | Licence |
| ------------------------- | ---------------------------------------------------------- | ------- |
| media/launch-sequence.mp3 | "Launch Sequence", made by Vain with Suno for this project | Ours    |
| media/studio-take.webm    | A recording of MOGA                                        | Ours    |
