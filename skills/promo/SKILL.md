---
name: promo
kind: guide
description: A promo, ad, launch film, app demo, event teaser, logo reveal or kinetic type piece. Read before building, for the design system, motion with phases, exact copy and reading time, and faithful logos, screenshots and photos.
---

A promo is judged in seconds: does the first second grab, can every line be read, does it feel designed rather than templated, and is the brand exactly right. A stretched logo or a wrong price fails the whole film however good the motion is. A website as the subject is `/site-promo`; a product whose code is linked is rebuilt from that code.

## 1. Design system first

- **Palette:** 2–4 colours plus neutrals, as project tokens (`{md.sys.color.*}` or the brand's); nothing else.
- **Type:** one display face and one text face, on a scale (about 160 / 96 / 56 / 32 px at 1080p).
- **Safe area:** 5% margins in 16:9. In 9:16 keep copy and logo out of the top ~220 px and bottom ~320 px, where the apps' UI sits.
- **One motif** that carries every transition (a ripple, a wedge, a route line, the product's own shape). Transitions grow from it, not from generic fades and wipes.

- **Rich, not sparse:** a product shot shows real-looking content (a full screen of plausible rows, numbers, charts; several cards, not one), the subject fills half to four fifths of the frame, and the background has depth (a soft gradient, a few blurred shapes) rather than one flat colour.

## 2. Motion

- Every key action has phases: a small anticipation, a decisive move, a landing, a little overshoot that settles, then a hold that can be read. Use spring eases and the project's motion presets (`<motion-presets>`, `list_motion`) rather than linear moves; nothing moves at one constant speed.
- Stagger a group by 2–5 frames instead of moving it in unison. One main event at a time; the rest stays quiet.
- A new beat every 1–2 s in a fast promo, yet every line keeps its reading hold: make it fast with fewer words, not shorter holds.
- Carry from beat to beat: the element that ends one beat starts the next (it grows, moves, turns into the next frame). Shot lengths vary a lot, with at least one still moment.
- **Depth (a camera with a lens):** move elements, never a whole shot. A full-frame composition is not a panel to spin or fly: the cards in it (a player, a feedback card, a chart) turn and travel, each as one card, while the ground stays the project's clean surface (depth reads from scale, blur and overlap, not from a dark void or a border around the frame). Shots that hand elements to each other share one space: put them in one composition, or nested ones with `space: "shared"`. Carry the cut with an element already there, never one that appears from nothing: the player's progress bar stretches into the next shot's timeline, a stroke becomes the next stroke, a dot becomes the next button. Something that must stay readable stays in front; send the old cards back (lower z) rather than through the camera across it.
- **Camera moves:** one move per beat, in one direction, eased in and out; a push in or pull out takes about 1–2 s. Key the camera sparsely (two or three keys a move), never a key per element beat: a camera that goes in, out, left and right within a second reads as shake. A pull back, then one push in that lands as the shot settles, is plenty for a transition. Something travelling through the space (a stroke, a ball) keeps one continuous speed curve over its whole path (brisk off the mark, braking into where it lands), never even speed per piece with jumps between pieces; a flourish (a loop, a flower) earns its place by staying short, and the whole travel stays under about 2 s.
- End on a composed final frame (logo, offer, call to action) held long enough to read twice.

## 3. Copy

- The words on screen are exactly the person's: same words, case, punctuation, numbers and codes. No invented claims, prices, specs, awards or slogans; a fictional product when none is named.
- Hold a line letters / 15 + 1.5 s after it has arrived (Chinese: characters / 4.5 + 1.5 s). Headlines big; never below ~28 px at 1080p.
- Kinetic type may stretch, cut or morph letters, but each word reaches a complete readable state and holds there.

## 4. The person's own material

- **Logo:** the file as given, scaled uniformly; never recoloured, stretched, cropped, redrawn, or given effects that change it. Clear space around it.
- **Screenshots and UI:** what is shown matches them (layout, colours, icons, copy). To animate one part (a checkbox filling, a number counting), rebuild only that part as layers and match it to the pixel; `look` with the screenshot beside it. A changed value stays the same everywhere it appears.
- **Devices:** draw the phone or laptop frame as shapes (rounded body, screen inset, island), the UI clipped inside; scale screenshots down, never up.
- **Product photos** stay photographic: placed, scaled and cut out, never redrawn or restyled; not enlarged much past their real size.
- **Clips** play complete, uncovered, at the speed the person wants.

## 5. Shapes that work (10–30 s)

- **Product hero:** a reveal (a light sweep, a silhouette) → one or two feature beats with exact copy → end card.
- **Social (9:16):** a hook in the first second (a big headline or bold shape) → offer beats on the accents → code or call to action → logo hold.
- **App demo:** motif opening → one real interaction on the device (a touch dot, the screen answering) → the result → end card.
- **Kinetic type:** a few distinctive transformations of the letters → the full readable title → hold.

Sound: a music bed and effects on the hits when the project has them (the sound guide); a voice reads only the given lines; every line still works with the sound off.

## 6. Check

Every string against the brief, character by character. The logo's aspect ratio unchanged. Nothing outside the safe area on any frame (lint). Each line held at least its reading time. `look` at the first second: would it stop a thumb?
