---
name: brief
kind: guide
description: The person asked for a new film in a line or two. Read first, to turn the ask into a short production brief (the one idea, format, exact words, look, sections with times, sound) before building.
---

A one-line ask leaves most choices open. Settle them in a brief before the first element, so the film is built once and not rebuilt. Keep the brief in your head or in your reply; do not write files for it.

## 1. What is fixed, what is open

- **Fixed:** every word, number, name, file, language, length, format and style the person gave. Keep them exactly. Never invent a brand, price, statistic, award or quote; when a product is needed and none is named, make up an obviously fictional one.
- **Open:** composition, palette, motion, section lengths, sound. Decide them yourself.
- Ask only about a choice that would change the whole film and that you cannot guess well (language, length, vertical or wide, a voice or not, which of two very different readings): one `ask_person` call (AskUserQuestion in Claude Code) with all such questions, each with two to four options and your pick first. Everything else: decide and move.

## 2. The one idea and the type

Write the one idea as one sentence: what the viewer should feel, understand or remember. Then pick the type, and read its guide too:

| The ask is…                                                          | Type       | Guide      |
| -------------------------------------------------------------------- | ---------- | ---------- |
| teach or explain something (science, a process, data, history)       | explainer  | explainer  |
| a product, app, brand, launch, event, kinetic type, logo             | promo      | promo      |
| a 3D object, scene or camera move                                    | 3D         | three-d    |
| cards, a line or a camera travelling through depth (motion graphics) | depth      | depth      |
| particles, physics, flocks, fields, shaders, generative patterns     | generative | generative |
| a named style or medium (ink wash, pixel art, paper cut, vaporwave…) | styled     | styles     |
| people or animals that act                                           | character  | characters |
| music, a beat, narration, sound effects                              | sound-led  | sound      |

A website to promote is `/site-promo`; a reference video to remake is `/fork`.

## 3. Defaults when nothing is said

- **Length:** a social clip or effect 10–20 s, a promo or teaser 15–45 s, an explainer 45–90 s.
- **Format:** 1080p (`new_composition { format: "1080p" }`) at 30 fps; `vertical` when the person says phone, Reels, TikTok, 抖音, 小红书, Shorts or stories; `square` when asked.
- **Language:** the film's words follow the person's language.
- **Sound:** music and a few effects tied to the picture when the project has sound files (search kind media); never a voice unless asked.
- **Look:** the project's tokens and taste (`taste`); a style named by the person wins.

## 4. The brief

Before building, have these settled (say them in two or three lines when you reply):

1. **Format:** size, fps, length.
2. **Exact words:** every on-screen line, in order, and nothing else claims facts.
3. **Look:** background, 2–4 colours with roles (token refs), one display and one text face, the one motif that carries transitions.
4. **Sections:** a table of start–end times that adds up to the length: what is on screen, what changes, how it hands over to the next. Something meaningful changes every few seconds; one moment of stillness; the end holds long enough to read twice.
5. **Hard parts:** the two or three things most likely to go wrong (a recognisable subject, exact data, dense text, sync) and how you will check each (a `look` at that time, lint).

## 5. Build it in passes

- One composition per section, nested in the film (each with its own background, camera or transition), built with `put_composition` or `patch_composition` in few calls. Build each section finished, with its real content, the first time: a plain placeholder pass is never improved later.
- Fill the frame: at every moment one clear subject fills half to four fifths of the frame's width (scale it up, or zoom the camera in), and supporting details sit around it. A small line of text alone in a big empty frame, or a frame where the last thing has left and the next has not arrived, is a failure.
- Carry, do not cut: each section grows out of the last (a shape that stays and becomes the next frame, a camera that keeps moving), not a fade to a new slide. Vary shot lengths a lot (the longest several times the shortest).
- Reading time: hold a line after it has arrived for about letters / 15 + 1.5 s (Chinese: characters / 4.5 + 1.5 s). Never shrink text below about 28 px at 1080p to fit.
- Lint runs when your turn ends. `look` at the two or three riskiest moments once; describe what you see as a stranger would before comparing it with the brief.
