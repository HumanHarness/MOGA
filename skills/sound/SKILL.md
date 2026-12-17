---
name: sound
kind: guide
description: A film with music, a beat, sound effects or a voice, or a music-led film such as a lyric video, beat-cut edit or visualizer. Read before adding sound, to plan it from the picture's own timeline and land hits on the frame.
---

Sound is planned from the same timeline as the picture, never typed as a second list of times. Every sound besides a video's own is an audio element: `<Audio id="music" src="media/music.wav" start={2} offset={1} duration={6} volume={0.3} fadeIn={0.2} fadeOut={1} />` with a file under `media/` (`import_file` first; search kind media for what the project has). A video element's own sound plays with it (its props `volume`, `fadeIn`, `fadeOut`, keyframed `volume` for a duck; `muted={true}` to silence it): never add a video's file as an audio element too, or it plays twice.

## 1. Plan the layers

- **Music:** tempo, instruments and energy per section; where it builds, drops and resolves.
- **Effects:** one sound per meaningful visible action (a landing, a click, a whoosh on a fast move), matched to its material; not every particle needs one.
- **Ambience:** quiet and continuous, changing when the place changes.
- **Voice:** only the lines the person gave, or a script they approved. Budget about 130–150 English words or 220–260 Chinese characters per minute; the picture is timed to the measured voice, not the other way round, and the same words show as subtitles in a band that never covers the subject.

When the person said nothing about sound, music plus a few effects usually help; say what you chose. When they said silent, add nothing.

## 2. One timing source

- With a song, the song decides the timing. Convert beats to seconds (60 / BPM per beat) and align bar one with `start` and `offset`. Timing the person gives (beats, lyric times) is used as given.
- Without a song, write the cue map from the picture: the times of the section changes and hits come from the composition (`timeline`, the keyframes you wrote), and each effect's `start` is that time.
- A hit lands on its frame: the contact, the cut or the peak of a pop is exactly on the cue; its anticipation starts before.

## 3. What lands where

Not everything on every beat. Section changes → a new scene or palette; downbeats → cuts and big changes; beats → small accents; strong hits (kick, snare, a sung attack) → specific moves. Leave some beats empty so the hits mean something. A visual idea runs a whole phrase (2 or 4 bars) and changes at the phrase boundary.

## 4. Lyrics and captions

A line appears 3–5 frames before it is sung and stays until the next one starts; at most two lines, high contrast, in a font with every glyph, never over the subject. The words are exactly the supplied ones.

## 5. Mix

Music sits well below a voice while it speaks (about 10–14 dB lower, a volume of 0.2–0.3) and comes back up between the lines: one music element with its volume keyframed (keyframes on its `volume`, a stop down just before each line and up just after it, each on a speed curve such as `[0.4, 0, 0.2, 1]` so it never steps), not the song cut into pieces. It fades in and out (`fadeIn`, `fadeOut`); a supplied song is not trimmed, stretched or re-timed unless asked. The film ends with the music, not mid-note.

## 6. Making your own sound

Only when the project has no fitting file and a shell is available: synthesize short effects or a simple bed in code (sine kicks with a falling pitch, noise snares and hats, plucked strings by Karplus–Strong, chiptune squares for pixel art, soft drones for ink wash), write a WAV, `import_file` it, and place it from the cue map. A short clean piece beats an ambitious muddy one: fade in and out, no clipping, the bass under control.

## 7. Check

Play the stretch around each hit in the Studio, or `look` from/to around it, and confirm the visual peak sits on the cue frame (±1 frame). The audio ends with the film.
