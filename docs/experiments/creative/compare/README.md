# Four directions on one playhead · #1276

Open `index.html` directly. It starts paused and muted. Space plays or pauses, arrows step, dragging pauses, 1–4 enlarge a direction and Esc returns to the grid. Press the speaker on one direction for a synthetic beat during playback. Enlarging another direction mutes a hidden speaker.

Try the event setting at 2.50 s. The first three titles begin together at different local times. The fourth has no title cue or beat metadata and explicitly stays on the clock in either mode. Try clock time at 9 s to see the shorter second direction hold its last frame. Yellow spans are hand-authored changes relative to an imagined earlier cut of each direction. The filter loops their union, including while enlarged. Seeking into a gap snaps to the nearest included frame.

## Design findings

- The existing pair comparison in `studio/features/compare.tsx` shares a playhead and can shift one side by an entrance. With four independent clocks, showing each local time and held frame status makes the shift inspectable.
- Use absolute time for pacing and normalized progress for comparing endings. Beat alignment rescales time by each fixed beat interval. A named event translates time without changing speed. Both are anchored to the first direction, so some local beginnings or endings can fall outside the shared window.
- Following the merged ranges in `studio/features/change-ranges.ts`, map edits into shared time before skipping gaps. Keeping that union fixed when enlarging a direction preserves the exact instant on return.

## Scope and checks

The four original canvas animations use a 30 fps shared clock. No projects, real diffs, recorded sound, beat detection, persistent state or Studio integration. Synthesized tones illustrate exclusive listening and are triggered on visual updates. They do not test media sync. These are design observations, with no user study or performance claim.

Run `node check.mjs` to check script syntax and exercise the embedded time mapping, holds, fallback, edit union, seeking and wrapping. Browser interaction and audio need separate checks.
