# #1273 · Show the motion in feedback

Open index.html offline. Start with the record already picked for a three-second stretch. Text works alone. Add one demonstration if words feel imprecise.

- **画轨迹** — drag from the record and release, or move with arrows and press Enter. A click alone cannot produce a path.
- **敲节奏** — tap the pad or press Space while it has focus. The first tap starts the clock. Two distinct frames are required within three seconds.
- **预览** replays the example. **重画 / 重敲** starts over. **取消** or Escape discards the attempt and preserves any previously attached example. **附到反馈** puts it in the draft. **移除** removes it. No action sends feedback or changes the composition.

## Where it fits

Source inspection of the wgpu worktree found both ways to pick in Studio. A timeline press calls pickLayer (studio/features/timeline-panel.tsx:680). The preview uses pickAt and pickLayer (studio/features/preview.tsx:211–219). Submission carries the picked layers and stretch through addNote (studio/features/feedback.ts:576–607, studio/notes.ts:27). Keep these targets and the existing send controls. Start capture explicitly inside feedback so normal drags still pick or transform.

The Rust engine exposes boxes and hit, including a hit test on one rectangle (engine/src/protocol.rs:14–15, 351–360). Studio's pickAt still asks its WebView stage for a measurement (studio/features/preview-stage.ts:103, 780–781). docs/decisions/gpu-engine.md:693,711 describes the switch. This evidence establishes the existing Studio flow and engine primitives separately. End-to-end feedback with a native wgpu preview remains unverified.

## Limits

An SVG stand-in, one fixed target, one example, memory only. Paths sample positions in a 640 × 360 frame and replay by point index over frames 0–89. Drawing speed is discarded. Rhythm keeps frame offsets and pulses scale for illustration. Neither implies authored keyframes. Production would need an optional field on the existing feedback operation and a way for readers to replay it. Changing the target or stretch while recording would need explicit handling.

Run `node check.mjs` for syntax and pure frame/pose checks. For a manual cancellation check, attach a path, start redrawing, press Escape and preview the original path again.
