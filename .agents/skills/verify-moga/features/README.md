# MOGA feature map

One file per user-facing feature. Each has four sections: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify-moga`, and `Gotchas`. Name things with the words in `GLOSSARY.md`.

| Feature | Surfaces | Needs a model | File |
| --- | --- | --- | --- |
| Disk caches seen and emptied | Settings, HTTP, CLI | no | [disk-caches.md](disk-caches.md) |
| Frames in memory and on disk | Studio, HTTP, CLI | no | [timeline-cache.md](timeline-cache.md) |
| New composition, layer or track | CLI, HTTP, MCP (read), Studio, Web Studio | no | [new-composition.md](new-composition.md) |
| Look at a composition: still, sheet, preview, render | CLI, HTTP, MCP, Studio | no | [look-and-render.md](look-and-render.md) |
| Lint and project CI with golden frames | CLI, HTTP, MCP | no | [lint-and-ci.md](lint-and-ci.md) |
| Feedback: notes, trail, fixes and verdicts | CLI, HTTP, MCP, Studio | no | [feedback.md](feedback.md) |
| Compare project branches and use a reviewed version | CLI, HTTP, MCP, Studio | no | [branches.md](branches.md) |
| Replay four branch versions from a saved reply | HTTP, MCP | no | [branch-review.md](branch-review.md) |
| One registry, every surface (CLI, HTTP, MCP parity) | CLI, HTTP, MCP | no | [surfaces.md](surfaces.md) |
| Agent conversation in the Studio | HTTP, Studio | yes | [agent-conversation.md](agent-conversation.md) |
| Descriptions: find media by what it shows | CLI, HTTP, MCP | no | [descriptions.md](descriptions.md) |
| Motion components: title, strap, list, quote, end card, subtitles (@moga/motion) | CLI, HTTP, MCP | no | [motion-components.md](motion-components.md) |
| Kinetic type: headline effects, typewriter, decode, word swap, keyword captions (@moga/kinetic-type) | CLI, HTTP, MCP | no | [kinetic-type.md](kinetic-type.md) |
| Eases between keyframes: speed curves, volume curves, code params | CLI, HTTP, MCP, Studio | no | [keyframe-curves.md](keyframe-curves.md) |
| Inline controls and native tool panels | CLI, HTTP, MCP, Studio | no | [tool-panels.md](tool-panels.md) |
| Extensions: installed from a folder, what each may do in a project, refused and taken back | CLI, HTTP | no | [extensions.md](extensions.md) |
| Recorded input as editable keyframes | CLI, HTTP, MCP, Studio | yes | [performance-keys.md](performance-keys.md) |
| Grading: adjustment elements (exposure, contrast, curve, LUT) | CLI, HTTP, MCP, Studio | no | [grading.md](grading.md) |
| Loudness: measure a mix, normalize it to a preset with a true-peak ceiling, heard in the preview and exports | CLI, HTTP, MCP, Studio | no | [loudness.md](loudness.md) |
| Sound effects: noise reduction, high-pass, EQ, compressor, gate, de-esser, de-hum, limiter, reverb inside a sound, keyable, heard alike in preview and render | CLI, HTTP, MCP | no | [sound-effects.md](sound-effects.md) |
| Ducking: music lowered under speech (transcript or level), written as volume keys, again and off | CLI, HTTP, MCP | no | [ducking.md](ducking.md) |
| Depth space: elements at a z, a camera with a lens (element "@camera"), focus pulls, shared nested compositions | CLI, HTTP, MCP, Studio | no | [depth-space.md](depth-space.md) |
| Downloads from MOGA Hub: progress, resume, retries, integrity, cancel | CLI, HTTP, MCP, Studio | no | [hub-downloads.md](hub-downloads.md) |
| Project packages: a whole project in the market (kind project), published, found and opened as a new project | CLI, HTTP, MCP | no | [project-packages.md](project-packages.md) |
| Media packages: pictures, video and sound on the Hub (kind media), with what each is, found by type and use, heard before importing | CLI, HTTP, MCP | no | [media-packages.md](media-packages.md) |
| Publishing any library item (or several picked) to the Marketplace from its own menu | CLI, HTTP, MCP, Studio | no | [publish-items.md](publish-items.md) |
| Upload review: private by default, publication requests, MOGA's review, trusted publishers, the private space's quota | CLI, HTTP, MCP, Studio | no | [upload-review.md](upload-review.md) |
| Browsing the Marketplace (kind chips, next page on scroll, search on Enter, the starter's cards), a package's detail view and its link on trymoga.app | Studio, CLI, HTTP, MCP | no | [marketplace-detail.md](marketplace-detail.md) |
| App icon: follow the theme, vivid, fixed looks (Dock and taskbar) | Studio (macOS, Windows) | no | [app-icon.md](app-icon.md) |
| Camera panel: a live camera picture, zoomed and dragged in its panel, mirror, choice of camera | Studio | no | [camera-panel.md](camera-panel.md) |
| Organizations: paid by the seat (subscription or prepaid), opened once paid, its states; a person's own plan changes | CLI, HTTP, MCP, Studio | no | [organizations.md](organizations.md) |
| Whole projects on MOGA Hub: cloud saves, auto sync across computers, 发现项目 on the start screen | CLI, HTTP, MCP, Studio | no (yes for the Agent journey) | [cloud-projects.md](cloud-projects.md) |
| Bringing in assets: files, a folder of footage, and how an agent finds a person's own files | CLI, HTTP, MCP, Studio | no | [adding-assets.md](adding-assets.md) |
| The library's order (name, duration, created, modified) and opening items in the preview | CLI, HTTP, MCP, Studio | no | [library-order.md](library-order.md) |
| Documents: a PDF, Word file or notes to read and cite by page | CLI, HTTP, MCP, Studio | no | [documents.md](documents.md) |
| Right-click menus in the Studio: preview, library, messages, conversations, feedback, rail and panels | Studio | no | [context-menus.md](context-menus.md) |
| Up a level: the compositions that use a composition, and the play bar's way back to one | CLI, HTTP, Studio | no | [used-in.md](used-in.md) |
| Hidden and shown alone on the preview, said in the play bar's row and shown all again (per tab, never saved) | Studio | no | [visibility.md](visibility.md) |
| Clip speed: faster, slower, ramped with keyframes, held at 0; set_speed, the Studio's speed steps; freeze_frame and the timeline's 定格当前帧 | CLI, HTTP, MCP, Studio | no | [clip-speed.md](clip-speed.md) |
| Small compositions at their own size, and the timeline's trim edges | CLI, HTTP, MCP, Studio | no | [crop-and-trim.md](crop-and-trim.md) |
| Tags: on library items, from the agent, in packages | CLI, HTTP, MCP, Studio | no | [tags.md](tags.md) |
| Preview tabs, property layouts, track groups and time filtering | Studio | no | [preview-range.md](preview-range.md) |
| What a version changed: the layer rows' change colours and the matching outlines in a compare tab | Studio | no | [compare-element-list.md](compare-element-list.md) |
| Compare two to four compositions or versions together or independently | CLI, HTTP, MCP, Studio | no | [version-grid.md](version-grid.md) |
| Exports that go on: a video export cut off half way is finished by exporting the same again | CLI, HTTP, MCP | no | [unfinished-exports.md](unfinished-exports.md) |
