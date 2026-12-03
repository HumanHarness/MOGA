# MOGA

MOGA makes motion videos that people and agents edit as data, check against a person's taste, and render frame by frame.

## Language

### What a video is made of

**Project**:
A folder that holds compositions, assets, media, a taste and a library.
_Avoid_: workspace, repo

**Composition**:
A video with its own size, frame rate and length, made of elements and other compositions. A composition placed inside another is still a composition, written inline or referenced by name.
_Avoid_: scene, group, precomp, sub-composition, clip, shot

**Element**:
One thing a composition shows or plays, with its own start and end in that composition: a video, audio, text, image, code or shape.
_Avoid_: layer, track, item, node

**Video element**:
An element that plays footage from the project's media.
_Avoid_: footage layer, clip

**Audio element**:
An element that plays music, a voice-over or a sound effect.
_Avoid_: sound, track

**Text element**:
An element that shows words.
_Avoid_: title, caption (as a type)

**Image element**:
An element that shows a still picture.
_Avoid_: picture layer, bitmap

**Code element**:
An element drawn by code: one of the project's components, a sandboxed page, or a captured piece of a website.
_Avoid_: component layer, html layer, kit component, effect

**Shape element**:
An element that is a filled or stroked box or path.
_Avoid_: rect, rectangle layer

**Component**:
A piece of code in the project that a code element draws, with props it can animate.
_Avoid_: kit, widget, custom element

**Package**:
A component packed into one file at one version, which another project imports as its own copy, pinned by its content hash.
_Avoid_: plugin, library, dependency (an imported package is a copy, not a reference)

**Asset**:
A reusable element template that elements in any composition start from.
_Avoid_: preset (for this), symbol, prefab

**Media**:
A file of footage, sound, pictures or fonts the project keeps or links.
_Avoid_: asset (for files), resource

**Description**:
What a media file, component, motion preset, asset or composition shows, in words and timed spans ("0–3 s: a hand pours coffee"), written once someone has looked at it, so the next search finds it by those words instead of looking again.
_Avoid_: annotation, caption, note, mark, marker

**Transition**:
How a nested composition replaces the one before it, while that one plays on under it for the transition's length.
_Avoid_: cut (except the transition that is none), wipe (as the general word)

**Camera**:
The view a composition is seen through: where it looks, how far it is zoomed, and what is in focus.
_Avoid_: viewport

### Motion and look

**Motion preset**:
A named move an element makes (rise, chars-in, press), with a role: enter, exit, emphasis, hold or progress.
_Avoid_: animation preset, effect

**Recipe**:
A build of several elements with the craft already in it (a lower third, a title card, subtitles), which an agent calls with a few inputs like a function instead of placing each element itself.
_Avoid_: template (a template is a fixed piece, not built from inputs), macro, preset (for this)

**Sequence**:
Shots of footage laid end to end on one track of a composition, each with its own sound, so a trim moves every later shot up and never leaves a gap.
_Avoid_: timeline (the whole composition's), edit (for this)

**Keyframe**:
A value an element's prop moves to at a time, by hand rather than by a motion preset.
_Avoid_: anim segment

**Token**:
A named design value (a colour, a corner, a spring, a type size) that elements use instead of a raw value.
_Avoid_: variable, constant

**Style**:
A packaged look that a taste extends: its tokens, motion presets and limits.
_Avoid_: theme (for this), template

**Taste**:
What one person or project wants a video to look and move like: a style it extends, its overrides, and its rules.
_Avoid_: preferences, config

**Taste rule**:
A bound on one measured feature that a taste says every video keeps.
_Avoid_: constraint, policy

### Judging a video

**Feedback**:
What a person or a model says about a moment, a stretch, an element or a whole composition.
_Avoid_: note, comment, review note

**Verdict**:
Whether a piece of feedback says something is good (keep doing it) or bad (never again).
_Avoid_: rating, score

**Example**:
Feedback with a verdict that is kept as a test case the project is checked against.
_Avoid_: case, sample, mark (as a noun)

**Finding**:
Something a check or a model reports about a composition, with how severe it is and how to fix it.
_Avoid_: issue, lint error, warning (as the general word)

**Check**:
Running every rule over a composition, with or without painting its frames.
_Avoid_: lint (for the whole), validate, test

**Library**:
Where a project keeps its feedback, examples, templates, references and rules.
_Avoid_: database, store

### Working on a project

**Operation**:
One thing MOGA can do, reachable the same way from the command line, an agent and the Studio.
_Avoid_: tool (for this), command, endpoint, API

**Studio**:
The app where a person watches compositions and gives feedback.
_Avoid_: editor, dashboard

**Chat**:
A conversation in which an agent works on a project for a person.
_Avoid_: session, thread

**Mode**:
The craft a chat is started for, motion design or editing footage, which decides the operations its agent gets first, the brief it works by and the recipes it is shown.
_Avoid_: session type, persona, profile

**Skill**:
Instructions for the agent in `skills/<name>/SKILL.md` (MOGA's, which every project has, and the project's own): a person asks for one with "/name" in a message.
_Avoid_: prompt, recipe

**Guide**:
A skill (front matter `kind: guide`) on how to make a kind of film (3D, an explainer, a promo…), listed to the agent on every turn so it reads the ones that fit before building, without being asked.
_Avoid_: handbook, craft, playbook

**Render**:
Painting a composition's frames into a video file.
_Avoid_: export (for this), encode
