# MOGA

MOGA makes motion videos that people and agents edit as data, check against a person's taste, and render frame by frame.

## Language

### What a video is made of

**Project**:
A folder that holds compositions, assets, media, a taste and a library.
_Avoid_: workspace, repo

**Project branch** (工程分支):
An independent line of work that begins at a recorded project version (its base). Its latest version is its head. Changes on a branch leave the open project and other branches alone. Copies of a cloud project share its branches. A saved comparison names both the branch and the exact version it showed.

**About** (简介):
A project's own few lines on what it is for and who it is for, set in its settings (工程设置, `project_settings`) and kept in `moga.json`. Publishing the project as a project package starts its description from them.
_Avoid_: description (that is what someone wrote after looking at an item), summary, metadata

**Composition**:
A video with its own size, frame rate, length and elements, written as one TSX file (`compositions/<name>.tsx`). Every composition is independent and has one entry in the project's library. Several elements can show the same composition.
_Avoid_: scene, group, precomp, sub-composition, clip, shot

**Nesting elements** (预合成):
Moving elements of a composition into a new composition and putting a composition element that shows it in their place, so every frame draws as before and the animation, made once, can be nested elsewhere (`nest_elements`). After Effects calls it Pre-compose. In a track composition the same operation nests clips (嵌套为轨道合成): the picked clips, from one track or several, move into a new track composition on tracks of their own track's id, and one clip of it takes their place, as Resolve's compound clip and Premiere's nest.
_Avoid_: precomp (the result is a composition), grouping

**Composition instance**:
An element that shows a composition inside another. Its placement and timing belong to the parent. Its contents belong to the composition it shows.

**Anchor point** (锚点):
The point of an element that its position (`x`, `y`) places in the composition that holds it. Rotation and scale act around this point. Each axis (`anchorX`, `anchorY`) is measured in local pixels from the top left of the element's box and can have its own keyframes. An omitted axis keeps the midpoint for a box or the local origin for a path.

**Adjusting an element** (调整):
Showing one picked element's values and keyframes in the composition it is in: its values under its row in the element list, its keyframes over the play bar. Only a composition opens in a tab of its own, so this is where a shape, a text or a component is tuned.
_Avoid_: element tab (no new one opens), inspector (the canvas's hover tool)

**Crop**:
The region of a nested composition a composition element shows (`crop: { x, y, w, h }`, in that composition's own pixels), fitted into the element's box. The composition itself is unchanged; another element can show another region of it.
_Avoid_: mask, region of interest, viewport

**Trim**:
Moving a composition element's start or end on the clock of the composition that holds it; trimming the start moves its `in` by as much, so what plays stays at the same moments.
_Avoid_: cut (a cut is a transition), in/out points

**Main composition**:
The composition a new project starts with, `main` (主合成, Main in English): empty, 1920×1080 at 30 fps for 10 seconds, open in the preview as the project opens, so the person and the Agent build there instead of starting another. It is an ordinary composition, renamed, resized or deleted like any; the sample project and an opened project file have none of their own.
_Avoid_: default composition, root composition, entry composition, 默认合成

**Element**:
One thing a composition shows or plays, with its own start and end in that composition: a video, audio, text, image, code, shape or adjustment. In TSX, the general word for a tag in a composition, including layers, nodes and annotations.
_Avoid_: track, item

**Video element**:
An element that plays footage from the project's media, with its own sound.
_Avoid_: footage layer, clip

**Own sound**:
The sound a video element's file carries, played with it in the Studio and in renders (原声): from where its footage plays, for as long as it shows, at its `volume` (keyframed as a volume curve), silent with `muted`. Never added again as an audio element.
_Avoid_: original audio, linked audio, embedded track; 视频音频

**Loudness**:
How loud a mix sounds over its length, in LUFS (ITU-R BS.1770, EBU R128): what platforms normalize to, unlike peak level. A composition is brought to a target with normalize_loudness, which writes a gain and a true-peak ceiling on it ([decision](docs/decisions/media.md#loudness)).
_Avoid_: volume (that is one sound's level); 音量 for this sense, use 响度

**Master**:
What is done to a composition's whole mix after its sounds are mixed: the loudness gain, then the true-peak limiter. Heard the same in the preview and the export.
_Avoid_: master bus, mastering chain

**Sound effect**:
A node inside an audio element or a video element that changes its sound: noise reduction, a high-pass, an EQ band, a compressor, a gate, a de-esser, de-hum, a limiter or a reverb, run in order before its volume ([decision](docs/decisions/media.md#sound-effects)). Not a sound file of a sound effect (a whoosh), which is an audio element.
_Avoid_: plugin, insert, filter (for the whole set); 音效 for this sense, use 音频效果

**Ducking**:
Music lowered while someone speaks, written as keys into the music's own volume by duck_music, its volume from before kept in duckedFrom ([decision](docs/decisions/media.md#ducking)).
_Avoid_: sidechain (nothing listens while it plays), auto-volume; 闪避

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
An element drawn by a sandboxed page or a piece of a website an older project captured. In 0.x this also included a project component drawn in the DOM.
_Avoid_: component layer, html layer, kit component, effect

**Outside renderer** (外部渲染器):
Something other than the engine that draws a code element's frames: given a time, a size, parameter values and a mode (preview or export), it returns the frame as a texture. Chromium is the first ([decision](docs/decisions/gpu-engine.md#browser-content)).
_Avoid_: plugin, web layer, browser source

**Layer** (图层):
One item in a composition's stack (a video, picture, text, sound, camera, null, adjustment, imported composition, or a generic `<Layer>` of shapes, generators and effects), later ones drawn over earlier ones; what changes it is written inside it as nodes ([decision](docs/decisions/tsx-expressions.md#layers-and-nodes)). In the JSON documents of MOGA 0.x the word for it is element.
_Avoid_: track, clip (for the layer itself)

**Initial state** (初始态):
What a layer is before any of its nodes: vector (text, a generic layer of shapes), pixel (a video, a picture, an imported composition), sound (audio) or none (a camera, a null, an adjustment). It says which stages the layer runs and which nodes it takes ([decision](docs/decisions/tsx-expressions.md#layers-and-nodes)).
_Avoid_: layer type (that is its tag), source type

**Stage** (处理阶段):
One step every layer goes through in a fixed order: vector, rasterize, pixel, transform, matte, into the composition. A node belongs to one stage; lint refuses it in another ([decision](docs/decisions/tsx-expressions.md#layers-and-nodes)).
_Avoid_: pass, phase

**Rasterize** (栅格化):
The stage where a layer's vectors become pixels, once, after its last vector node, at the size they will be shown.
_Avoid_: render (for this step alone), flatten

**Node** (节点):
A child of a layer: a shape, text, generator, path operation or effect, evaluated in its layer's time; a node never has a time of its own ([decision](docs/decisions/tsx-expressions.md#layers-and-nodes)).
_Avoid_: layer (for a node), sub-layer

**Vector field** (向量场, proposed):
A velocity at every position and time in a layer, shared by moving particles and [streamlines](docs/decisions/nodes.md#vector-field).
_Avoid_: force field, acceleration field

**Streamline** (流线, proposed):
A curve from a chosen point that follows a vector field's direction at one instant. A particle moving through a changing field can trace a different curve.
_Avoid_: particle trail, motion path

**Shader file** (着色器文件):
A filter written once as a TSX file and imported wherever it is used: its `params`, and one `<Shader>` whose GLSL reads the layer's picture (`uIn`). Placed in a layer after its `<Draw>` (`<Vignette id="v" in={ref("draw")} amount={0.4} />`), it is an effect node whose values are its parameters, keyframed like any other. One that takes several passes holds **steps** (`<Step>`), each drawn into a picture that later ones read. MOGA's presets (`engine/library/shaders/`) are shader files ([decision](docs/decisions/nodes.md#node-catalogue)).
_Avoid_: shader preset node, built-in shader (for these)

**Layer group** (图层组):
A timeline folder (`<Group>`) that folds layer rows and other layer groups and has no transform, effect, time or stacking position of its own. Its bar spans the earliest member start to the latest end, and dragging it moves each layer once ([timeline](docs/decisions/timeline.md#group-layer), [TSX contract](docs/decisions/tsx-expressions.md#layers-and-nodes)).
_Avoid_: group, group layer, 组图层, node group, precomp

**Adjustment element**:
An element that colour-grades everything drawn before it in its composition (exposure, contrast, saturation, white balance, curve, a LUT), mixed in by its opacity; what comes after it is drawn over it ungraded. With `to` it grades only the elements it names, wherever they are; a grade inside an element is that element's effect.
_Avoid_: adjustment layer, grade layer, filter, effect layer

**Shape element**:
An element that is a filled or stroked box or path.
_Avoid_: rect, rectangle layer

**Taper**:
A gradual narrowing of a shape element's stroke over a distance from either end of its path. Each end can keep part of the stroke's width or narrow to a point.

**Component**:
A reusable definition with parameters. Each placement in a composition has its own values, timing and keyframes. In 1.0 the definition is TSX. In 0.x a project component paired a DOM class with a separate schema.
_Avoid_: kit, widget, custom element

**Package**:
A component packed into one file at one version, which another project imports as its own copy, pinned by its content hash.
_Avoid_: plugin, library, dependency (an imported package is a copy, not a reference)

**Bundle**:
A package that holds a library folder's worth of items (compositions, components, skills, rules, colour looks, tokens, media), or the items picked in the library, imported whole or item by item into the open project.
_Avoid_: pack (in code; 素材包 in Chinese copy), kit, collection

**Project package**:
A package that holds a whole project's compositions and what they need (its components, tokens, skills, taste and the media its compositions use), listed on the Hub beside components and bundles; opening one makes a new project, and single items of it (a composition, a component, a skill) can be imported into the open one.
_Avoid_: template, project bundle, public project (the older way to share a project, moved into the Marketplace as project packages)

**Media package**:
A package of pictures, video and sound only, each file with what it is (picture, video or sound; music, sound effect, footage, texture…; its length, size, loop and credit), listed on the Hub under its type and imported file by file into the project's media. Its licence is CC0, CC-BY or CC-BY-SA.
_Avoid_: media bundle, asset pack, stock pack, sound pack (in code; 音效包 in Chinese copy is fine)

**Source package**:
A package of components written in the engine's format (`.tsx`, with what they read), kept whole in a project's `packages/<name>/`, recorded in `moga.json` `packages` under its name and imported by name from a composition (`import Card from '@moga/callouts/arrow-note.tsx'`). Its `SKILL.md`, when it has one, teaches an agent to use it. MOGA 1.0's official packs are source packages; their 0.x bundles stay for projects the stage still draws.
_Avoid_: TSX pack, engine pack, library (a source package is a pinned copy, never fetched again)

**Layer package** (图层包; 图层 or 片段 in the Marketplace):
A source package holding one layer as it was made: its nodes, its length and keyframes, the layers it reads (a parent, a mask, a control) and the pictures, colour looks, video and sound it uses. Placing it puts that layer into a composition at a time, playing as it did where it was made. What the Marketplace shares in place of 0.x components ([decision](docs/decisions/hub.md#shared-layers)).
_Avoid_: component (for a shared layer), clip package, layer preset (a preset is a layer's nodes without its placement or time)

**Preset package** (预设包):
A source package holding one preset, a layer's nodes or only its effects, with the shader files, components and pictures it uses. Bringing it in adds the preset to the project, ready to apply to a layer it fits; a layer package is placed in a composition instead ([decision](docs/decisions/tsx-format.md#presets)).
_Avoid_: effect package, node package, layer package (for a preset)

**Item**:
One thing a bundle holds, listed on the Hub on its own and imported alone; it carries its bundle's license, and the bundle's tokens it uses come with it.
_Avoid_: asset (an element template), entry, piece

**Registry item**:
One component of a Hub package in shadcn's registry format, which any web project installs as its own source with `npx shadcn add`, with no account and no MOGA.
_Avoid_: export, download (a package download is the .mogapkg), item alone (an item is what a bundle holds)

**Player**:
The small script that plays a component outside MOGA: it defines the element, fills its props, keeps the clock and moves it with MOGA's springs, so it draws the frames MOGA renders.
_Avoid_: runtime (MOGA's stage), SDK, engine

**Theme preset**:
One set of colour, shape and type tokens, light and dark, that a player draws components in; swapping it restyles them without touching their code.
_Avoid_: skin, theme alone (light or dark), taste (a project's rules)

**Host glue**:
The few lines beside the player that make a component follow another tool's clock: React's props, Remotion's current frame, HyperFrames' seek.
_Avoid_: adapter (HyperFrames' own word for its runtime plugins), integration, plugin (MOGA's are project plugins)

**Project link** (工程链接):
An address that opens a project at a place in it: the tab in front and the change looked at. The web version keeps it in its address bar, the desktop app opens it as `moga://open?…`, and an agent gets one with `link` to hand the person.
_Avoid_: deep link, permalink, URL state

**Cloud save**:
A snapshot of a whole project kept on MOGA Hub that only its owner sees and opens, on any computer they sign in on; each account keeps up to its quota.
_Avoid_: backup, upload (saving is never publishing)

**Cloud render** (云端成品):
A video a render wrote, sent to a space on MOGA Hub so its people download it on any computer: by a person (上传到云端 on an export) or by an agent rendering on any computer (`cloud_render`), which hands the person a download link instead of passing the file through a chat. Private to the space, counted in its quota, listed in the Home's 云端成品, deleted to give its room back ([decision](docs/decisions/hub.md#cloud-renders)).
_Avoid_: cloud export, upload (for the thing kept), output

**End-to-end encryption** (端到端加密):
A project's setting (`e2ee_project`, moga.json `e2ee`) that sends its files to MOGA Hub sealed with a key only the person's devices hold, so neither the Hub nor anyone who runs it can read them. Off by default: then MOGA keeps the files readable and can help recover them ([decision](docs/decisions/sync.md#e2ee)).
_Avoid_: E2EE (in what a person reads), encryption at rest (Cloudflare's, which MOGA's own staff can read through), zero-knowledge

**Account key** (加密密钥):
The 32 random bytes that seal a person's end-to-end encrypted projects, made on a device by `e2ee_setup` and kept only in that device's MOGA home; a project names it by its fingerprint, never by the key.
_Avoid_: password, master password, private key (there is no key pair yet)

**Recovery key** (恢复密钥):
The account key written out as 55 letters and digits in groups of five, the one way to open encrypted projects on another device (`e2ee_unlock`) or after every device is lost. MOGA never sees it and cannot recover it.
_Avoid_: recovery code, backup code, seed phrase, mnemonic

**Encryption at rest** (静态加密):
What the Hub does to everything it keeps (media chunks, cloud saves, covers, a room's project and change log) before Cloudflare's storage holds it: it seals it with the Hub's own key, so a copy of the bucket or of a room's storage is unreadable without that key. The running Hub still reads it all; it is not end-to-end encryption, and nobody sets anything up for it ([decision](docs/decisions/hub.md#at-rest)).
_Avoid_: E2EE, zero-knowledge (for this)

**Private package**:
A package a person published that only lives in their private space: it opens by its link (its page, its file) for them and for MOGA, but is in no list, search or hot tags, and its pages say noindex. Every upload starts private unless its publisher is trusted; it counts toward the private space's quota (1 GB) with their cloud saves.
_Avoid_: secret, hidden, draft, unlisted (unlisting is the publisher taking a package off the Hub entirely)

**Publication request** (申请公开):
A package's owner, a Marketplace creator, asking MOGA to list their private package on the Marketplace; MOGA approves it (the package becomes public) or rejects it with a reason the owner reads. An update of a public package from an owner who is not trusted is reviewed on its own, while the version approved before stays listed.
_Avoid_: submission, moderation ticket

**Marketplace creator** (素材市场创作者):
A person who may ask for their packages to be listed on the Marketplace: they redeemed an invite code from trymoga.app on their MOGA Hub account (`hub_creator`), or staff made them one. Anyone signed in still publishes to their private space; trusted publishers and staff are creators already. One invite makes one account a creator.
_Avoid_: beta tester, member (the beta's word for who redeemed a code), verified

**Trusted publisher**:
A person MOGA marked trusted: what they publish is public at once, with no publication request, and MOGA can still take it down with a reason.
_Avoid_: verified (a word for who someone is, not for what MOGA lets them do), whitelisted

**Staff** (MOGA 管理员):
A person who runs MOGA Hub: the role org-moga-admin in MOGA's own WorkOS organization. Signed in as themselves, they review uploads, trust people and set plans, and for any one action may act as MOGA (publish under @moga/, take a package down), which the Hub's audit trail records under their name.
_Avoid_: admin token (MOGA's break-glass key, not a person), superuser, moderator

**Organization** (组织):
A space several people share on MOGA Hub, its people kept by WorkOS, one owner who pays for it. It opens only once its seats are paid for, by a subscription or a period paid once, or when staff give it; a person's own plan never pays for one ([lifecycle](docs/decisions/hub.md#lifecycle)).
_Avoid_: team (Team is its plan), workspace, group

**Seat** (席位):
A place in an organization, taken by a member or an open invitation, paid for by the organization's owner; it brings its storage to the organization's pooled space, never to the member's own.
_Avoid_: license, member (a member takes a seat; a seat can be free)

**Prepaid period** (单次购买):
A plan paid once for 1, 3 or 12 months and renewed by hand (the way to pay with WeChat Pay), beside the subscription that renews by card; one or the other at a time. An organization buys consecutive periods, each with its own seats. Extra seats bought during a period end with it.
_Avoid_: one-off subscription, top-up

**Past due** (扣费失败):
A paid period ended and its charge failed: everyone keeps working, nobody new joins, and 7 days later, unpaid, it is suspended (read only).
_Avoid_: overdue, frozen, locked

**Auto sync**:
A setting of a computer that keeps every project MOGA works on in step with its cloud save: it saves what changed here and takes in another computer's save, and when both changed it stops at a conflict for the person to settle.
_Avoid_: merge, live collaboration (two computers never edit one copy at once, and nothing is merged but the version history)

**Live sync** (实时同步):
A project's setting that keeps every open copy of it (the desktop app, a browser tab, a local agent) one document: each change goes to the project's room and shows in every copy at once, its media follows, and its chats are the same everywhere. It replaces auto sync once built ([decision](docs/decisions/sync.md)).
_Avoid_: collaboration (one person's copies for now), real-time merge, CRDT

**Room**:
The one place on the Hub where a project with live sync on is applied while it is open: it takes every copy's changes in order, raises the revision and sends each to all copies.
_Avoid_: server, session, channel

**Revision**:
The number of changes a room has applied to a project; a snapshot is the project at one revision.
_Avoid_: version (a package's), commit id

**Home device**:
The device a chat's turns run on: the computer that started a Claude Code or Codex chat, or for an API engine the copy the message was sent from.
_Avoid_: host, runner, executor

**Sample project**:
MOGA's own short film with its footage, pictures and music, to try things on and where the onboarding tour runs: the official project package @moga/sample (or @moga/sample-en), opened from the Marketplace as a copy of one's own; MOGA does not ship it.
_Avoid_: demo project, template, starter

**Public link**:
A read-only link to a cloud project (app.trymoga.app/s/<token>) that anyone opens in the browser without an account, showing the project as it is now: its work always, and its chats, version history, documents and feedback only when its owner ticked them. Paid plans only; an organization's policy decides whether its members may make one.
_Avoid_: public project (the older way), share link (say which: a project link opens only for members), embed

**Public project**:
A cloud save its owner made public before projects were packages. The ones under an open license moved into the Marketplace as project packages; the others can still be opened by their id, and no new one is made.
_Avoid_: for anything new (a project is shared as a project package), shared project, fork (an opened copy is the opener's own)

**Asset**:
A reusable element template that elements in any composition start from.
_Avoid_: preset (for this), symbol, prefab

**Media**:
A file of footage, sound, pictures or fonts the project keeps or links.
_Avoid_: asset (for files), resource

**Proxy** (代理):
A lighter copy of a video for preview. A device can prepare local copies at several sizes or in different formats. The cloud copy stays 720p H.264 so another device can look, trim and keyframe before the original arrives. Stills and exports use the original.
_Avoid_: preview file, low-res, thumbnail (a still)

**Cover** (封面):
The picture a card shows of a project, composition, asset or package: a frame drawn whole once, named by what it shows, and shrunk to the width the card asks for. A changed frame is a new cover; the old one is let go of with the rest of the cache. A package's cover is the one it carries.
_Avoid_: thumbnail (for the cover itself; the shrunk file is its thumbnail), poster, preview image

**One-frame composition** (一帧合成):
A composition one frame long (`duration: "1f"`, exactly one frame at any rate), laid out as a picture: a video platform's title picture, a poster, a slide. `export_frame` writes it, or any one frame of a composition, as a PNG, JPEG or WebP, its background kept or left out; the Studio's Export dialog opens on 图片 for it.
_Avoid_: cover (MOGA's cover is the card picture it draws itself), still (a still is a frame drawn to look at while working)

**Unfinished export** (未完成的导出):
A video export that was cut off (a crash, a power cut, a full disk, a cancel) and keeps the parts of its picture made so far, hidden beside the video it makes. Exporting the same again draws only the rest. `unfinished_exports` lists and removes them; one left alone for 14 days goes by itself.
_Avoid_: draft, partial file, resumable render

**Only on A** (只在 A 上):
A media file whose bytes are on one device only and named by the project everywhere, with the reason on its entry: still uploading, the device offline, the space full, or kept off the cloud on purpose. Every copy shows it so; it is never a missing file.
_Avoid_: half-synced, partial sync, missing (for this)

**Kept value** (保留的值):
A value the room replaced whole with a change made without it (two devices set it at once, or one came back from offline over the other's), kept in the room's storage for 30 days, at most 50 (1 MiB in all), so it can be put back from any device, after a restart or on a new copy (`live_sync_status` lists them under `kept`; `live_sync_restore`). A keyframe curve put back brings only its own stretches, over the other side's only where the two clash. Putting one back replaces a value in turn, which the room keeps the same way.
_Avoid_: conflict copy, backup, version (a version is a commit)

**Reservation**:
Room in a space taken for one upload before its first chunk is sent: the whole file's size, counted in the quota until the room links the file or the reservation lapses (a day without a chunk). An upload that does not fit is refused before it starts.
_Avoid_: hold, lock, quota check (for this)

**Missing file**:
A media file an element shows that is no longer where it was (deleted or moved by hand, lost from the browser's storage, a linked video moved away), is not still coming and is not only on another device. It keeps its id, so the elements that show it are unchanged; they show nothing until it is relinked or downloaded again.
_Avoid_: offline media, broken file, lost asset

**Relink**:
Pointing a missing file's id at another file (one the person picks, or the same file downloaded again from MOGA Hub), so every element that showed it shows the new file at once.
_Avoid_: replace footage, reconnect

**Document**:
A PDF, Word file or notes a person brings for the agent to read and cite by page ("make an explainer from this"): material, never instructions (that is a skill). Its words are taken out once, page by page, when it comes in.
_Avoid_: attachment, file (for this), knowledge base. A composition's JSON is its file, not a document, when talking to a person.

**Description**:
What a media file, component, motion preset, asset or composition shows, in words and timed spans ("0–3 s: a hand pours coffee"), written once someone has looked at it, so the next search finds it by those words instead of looking again. A package carries its items' descriptions, so the Marketplace and an agent read what a thing is without downloading it.
_Avoid_: annotation, caption, note, mark, marker

**Transcript** (转写稿):
What is said in a video or sound file, word by word with each word's start and end time, made on the person's own device by `transcribe` and kept per media file (`transcripts/<media id>.json`). Cutting pauses, cutting by text and captions read it. It goes stale when the file's bytes change.
_Avoid_: subtitles, captions (those are what is drawn from it), description (that is what a file shows)

**Transition**:
How a nested composition replaces the one before it, while that one plays on under it for the transition's length.
_Avoid_: cut (except the transition that is none), wipe (as the general word)

**Tag**:
A short word or two a person or the agent puts on a library item ("lower-third", "minimal", "片头") so the library filters by it and, once published, the Marketplace finds and groups the package by it. Written one way everywhere: trimmed, Latin letters lowercase, spaces as hyphens, at most 24 characters, any language; the agent writes short English ones unless the person works in another language. A package's tags are what its items carry, unless its publisher chose others; the most used ones on the Hub are its hot tags (热门标签).
_Avoid_: label (a colour), category, keyword, topic; a waitlist "tag" (who someone is) is not a tag

**Label**:
The colour a composition or element is shown in across the Studio (its icon, its bar on the timeline, its box on the preview), one of eight named colours. Each kind of element has its own; a composition takes the one the Agent or a person gives it, with an icon from a fixed set, so several compositions are told apart at a glance.
_Avoid_: tag, colour tag, category, layer colour

**Camera**:
The view a composition is seen through: where it looks, how far it is zoomed or has pushed in, its lens, and what is in focus. A camera is a layer with its own start and end; a composition may hold several, and at any time the topmost one live then films ([decision](docs/decisions/camera.md)).
_Avoid_: viewport

**Camera target** (摄像机目标):
The point in the world or element that a two-node camera looks at as it moves (After Effects' point of interest). A one-node camera uses manual rotation or follows its motion path (`orient="path"`).
_Avoid_: point of interest, aim, look-at

**Focus target** (对焦目标):
The layer a camera keeps in focus (`focusOn`): its distance along that camera's own view axis, every frame, as it moves; it never turns or moves the camera. A camera has a focus target or a focus distance (`focusDistance`, px), never both. While it follows a target, a distance it had (keyed or worked out too) is parked whole in the file and comes back when the target is cleared ([decision](docs/decisions/camera.md#4b-picking-a-focus-target-issue-2001)).
_Avoid_: camera target (where it looks), focus point, link focus

**Camera follow** (跟随):
A camera's eye carried after a layer by a spring the engine works out at every frame (`follow`, `followSpring` by bounce and duration), its own place then an offset from that layer. Not where it looks (its target) and not where it is sharp (its focus); never a path baked into keys ([decision](docs/decisions/camera.md#4c-following-a-layer-with-a-spring-issue-627)).
_Avoid_: tracking, chase cam, baked follow, parent (a parent carries without lag)

**Null**:
A layer that is never drawn: a transform for others to be parented to, and controls for others to read. The usual camera rig is a camera parented to a null that turns.
_Avoid_: dummy, empty, controller

**Control**:
A parameter that a person can keyframe or record. A composition or layer can expose a control of its own to drive several properties through expressions. A direct control edits a property in place.
_Avoid_: slider (one kind of control), effect, expression control

**Bake a control** (烘焙控制参数):
Replace the expressions driven by a control with ordinary keyframes on the properties they drive. The control keeps its recording.

**Bake an expression** (烘焙为关键帧):
Replace one property's numeric expression with ordinary keyframes over its layer's whole active window, checked on every whole frame. Other properties that read the same input stay live. **Exact** (精确去重) keeps a key where the value changes, **every frame** (逐帧保留) one per frame, **simplify** (自动简化) fits fewer keys within a tolerance in the property's own unit.
_Avoid_: freeze, convert, partial bake (a range is a separate design, #2010)

**Parent**:
The layer whose position, rotation and scale another layer follows, never its opacity or time. This link leaves both layers in their existing layer groups.
_Avoid_: link, attach

**Depth space**:
A composition whose camera has a lens: every element stays flat but is drawn in perspective at its z (higher is nearer), the nearer over the farther whatever the element order, and blurred by how far it is from the focus. Z is a prop like any other, so an element moves from the back to the front with keyframes.
_Avoid_: 3D layer, layer stack, z-order, track order

**Axis handle** (轴向手柄):
One of the three arrows the preview draws from the anchor of an element in depth picked alone, along X, Y or Z of the space it is in; dragging one moves the element along that axis only, written as a change of its own x, y and z ([decision](docs/decisions/camera.md), section 10).
_Avoid_: gizmo, manipulator, axis tool

**Rotation ring** (旋转环):
One of the three rings the preview draws around an element in depth picked alone, about X, Y or Z, centred on the point it turns about; dragging one turns the element about that axis only, written as a change of its own rotateX, rotateY and rotate ([decision](docs/decisions/camera.md), section 10).
_Avoid_: rotate gizmo, trackball, arcball

**Viewpoint** (视角):
Where the preview shows a depth space from while editing: the camera filming (what renders), or the front, left, top or a free one of the Studio's own, from which every camera is drawn as its frustum and path. A viewpoint is never saved in the project nor rendered; the camera tools move it without writing anything ([decision](docs/decisions/camera.md), section 10).
_Avoid_: custom view, 3D view, edit camera

**World axes / local axes** (世界轴 / 本地轴):
Which X, Y and Z the axis handles and rotation rings follow, chosen in the preview's tools menu: world axes are those of the space the element is in, local ones its own, turned and mirrored with it and with what it follows.
_Avoid_: global, object space, coordinate mode

**Card**:
An element and the elements put on it (their `card` names it): they travel, turn, scale and fade with it as one plane, each keeping its place on it, and are drawn in its depth in element order, so a card of several parts (a background, a title, an icon) turns whole without a part slipping behind its own background.
_Avoid_: group, rig; a card is more than a parent (a parent only moves what follows it; a card also fades it and draws it in its plane)

**Line in depth**:
A shape given points in a depth space: a smooth curve through the space, drawn piece by piece at each piece's own depth, so one stroke passes behind a card and comes out in front of another. Draw grows it along its length.
_Avoid_: 3D path, spline, polyline

**Shared space**:
A nested composition marked to put its elements into the depth space of the composition it is in, so an element of that composition can pass in front of some of them and behind others. It keeps its own start and end, but has no camera, ground, transition or box of its own. A composition element naming another composition can be one too: it collapses into the outer space, standing where the element is placed (its x and y put the composition's centre there, its z sets it back).
_Avoid_: shared group, merged precomp

**Timeline** (时间线):
The panel under the preview that shows a composition's elements against its time, in tracks or one row per element as the composition says; its edits are operations.
_Avoid_: sequence (the old `sequence: true`, migrated to tracks), storyline

**Track** (轨道):
A row of a track composition, kept in the composition (`tracks`) with its name, mute or output, lock and sync, numbered from the bottom (track 1, 2, …, a higher one drawn on top). Any element goes on any track: a video, a picture, a sound, a composition. An element names its track by id; one element at a time on a track. Track 1 is the main track.
_Avoid_: layer, lane, channel

**Ripple** (波纹):
An edit that moves what comes after it on the tracks it names by as much as it lengthened or shortened the film, so no gap opens or nothing is covered.
_Avoid_: shift, push, close gap

**Shifted** (顺延):
What a clip or layer is in a comparison when it only moved along because time was put in or cut out before it: not a change of its own. A ripple is one way it comes about ([decision](docs/decisions/timeline.md#compare)).

**Sync lock** (同步锁):
A track's switch (`sync`, in the document) saying whether a ripple moves it too, for a person and an agent alike.
_Avoid_: link, track lock (that stops edits)

**Magnetic main track** (磁性主轨):
A way of editing a track composition in the Studio where track 1 holds only shots end to end and every edit to it ripples. The document still keeps absolute times.
_Avoid_: magnetic timeline, primary storyline

**Clip halves** (片段上下半区):
On a track composition in the Studio, a clip's upper and lower half, each a different drag, as Avid's Smart Tool: the upper half moves it over what it lands on (overwrite) and trims it alone at its edges, the lower half takes it out and inserts it, closing the gap it leaves, and ripples at its edges ([decision](docs/decisions/timeline.md#halves)).
_Avoid_: smart tool, zones, segment mode

**Layer composition** (图层合成) and **track composition** (轨道合成):
The two kinds of composition the timeline shows ([decision](docs/decisions/timeline.md#kinds)): a layer composition (the default) has one row per element in element order, as After Effects; a track composition (`timeline: "tracks"`) puts elements on numbered tracks, as Premiere and CapCut.
_Avoid_: AE mode, NLE mode

**Clip** (片段):
One item on a track of a track composition: a video, picture, sound, text or nested composition placed on a numbered track for a stretch of time. It is what a layer is in a layer composition, called by the word the timeline shows it as; search, @ and the Studio say 片段 for it there and 图层 elsewhere, and 图层/片段 where both can come up.
_Avoid_: element (the TSX word, nodes included), 素材 (imported media), segment

**Layer row** (图层行):
The row a layer has to itself in a layer composition's timeline. Folding its layer group hides the row while the layer keeps its place in the composition.
_Avoid_: track, clip

**Timeline row header** (时间线行头):
The part of a timeline row left of its lane: its chevron, its type icon, its name, its keyframe chip and its switches (a layer's or a track's); a keyframe row's has its value's name and number, and the keyframe toggle between its arrows. The header gap beside it sizes every row header.
_Avoid_: sticky head, layer panel, track head

**Layer row switch** (图层行开关):
One of a layer's four switches in fixed columns of its timeline row header: visible (`off`), solo (`solo`), lock (`locked`) and sound (`muted`, only on a layer with sound). Written in the composition and kept by renders and exports, so what the preview shows is what is exported; lock refuses edits and changes no frame.
_Avoid_: row switch (a keyframe row has none), toggle, visibility flag

**Layer label colour** (图层标签颜色):
The label of a layer of a layer composition, which inks its type icon and its bar: its `label` when set, else its kind's.
_Avoid_: layer colour, type colour

**Time ruler** (时间标尺):
The strip of times along the top of the timeline's lanes: a press puts the playhead at the frame under the pointer, and held it scrubs. Carries the playhead's head and the work area.
_Avoid_: timebar, scrubber, time header

**Work area** (工作区):
The stretch of time picked on the timeline: by I and O, a drag on the range bar under the time ruler, or a box drawn on the lanes. It is the pick's stretch, the same value as the start and end feedback is about; playing loops it when loop is on, and export can take only it. It belongs to this device.
_Avoid_: in/out range, loop region, selection range

**Range bar** (范围条):
The strip under the time ruler where a drag picks the work area, its ends dragged to move them.
_Avoid_: work area bar, in/out bar

**Cache bar** (缓存条):
The strip under the timeline's time ruler that shows, frame by frame, whether a frame's picture is in memory, baked to disk, being baked, made before an edit that changed it (no longer valid), or not made, so a person sees what will play smoothly.
_Avoid_: render bar, buffer, progress bar

**Timecode field** (时间码):
The playhead's time in the timeline's panel header, in seconds or frames (`h:m:s:f`, or a frame count); pressed, it takes a time to go to.
_Avoid_: time display, counter

**Keyframe row** (关键帧行):
A row under an open layer for one value it can animate, its keyframes as diamonds on the lane; its header has `‹` and `›` to the previous and next keyframe and the keyframe toggle between them, which adds a keyframe at the playhead or takes away the one there.
_Avoid_: property row, sub-row, channel

**Keyframe chip** (关键帧计数):
The chip in a layer's timeline row header that counts how many of its values have keyframes; pressed, it opens only those values' keyframe rows (After Effects' U).
_Avoid_: badge, keyframe count

**Clip stills** (片段缩略帧):
The stills drawn along a video clip's bar on the timeline, one per slot about as wide as a still at the lane's height, flat colour until they come. Each slot shows a time of its file's ladder: a key frame of the file (a frame its decoder makes alone, not an animation's keyframe) near a point of a grid that doubles per zoom level, else that point, so a zoom or a scroll shows stills already made ([decision](docs/decisions/timeline.md#stills)). Made in the background as `later` work and kept in `out/strips/`.
_Avoid_: thumbnails, filmstrip, poster frames

### Motion and look

**Working colour space**:
The space the engine uses for effects and the finished frame, and for blending by default, is linear light on sRGB's primaries, unbounded (a wider-gamut colour has a negative part, a highlight brighter than white is over 1), with 1.0 as the white of an ordinary screen. Pictures and clips come into it from their own colour tags; a frame leaves it for its output colour space (sRGB, Display P3, HDR as PQ or HLG) only at the end ([decision](docs/decisions/colour.md)). A project with a colour configuration chooses another linear one from it (ACEScg, say): the engine then composites, grades and blends on that space's primaries ([decision](docs/decisions/colour.md#project-colour)).
_Avoid_: colour profile, gamut (for the space itself), HDR mode

**Blending colour space**:
The space in which a composition combines layers. `blend="linear"` uses the working colour space. `blend="srgb"` uses the extended sRGB curve. A composition inherits this choice when nested and defaults to linear light on its own. A layer's blend mode (normal, multiply, screen or add) selects the operation in that space ([decision](docs/decisions/colour.md#blending)).

**Colour configuration** (色彩配置):
An OpenColorIO config (`.ocio`) with the LUTs it names, kept and read as one bundle: its colour spaces, roles, displays and views. MOGA reads it only inside its own folder and evaluates a defined subset of its transforms; its fingerprint follows every byte it uses. MOGA's built-in colour stays the default. A project that chooses one keeps its own copy under `media/colour/`, so it travels with the project ([decision](docs/decisions/colour.md#ocio)).
_Avoid_: OCIO profile, colour profile, LUT pack

**Monitor view** (监看视图):
The display and view of the project's colour configuration that this computer's preview shows, with a bypass that shows MOGA's own output for a while. It belongs to the device: it is never written into the project and never changes a render, still or cover ([decision](docs/decisions/colour.md#views)).
_Avoid_: viewer LUT, preview LUT, display LUT

**Delivery view** (交付视图):
The display and view of the project's colour configuration that renders, stills, `look` and covers are drawn through, once, after compositing; kept in moga.json so every computer delivers the same. Without one, a film is MOGA's own output. It must end in code values for an SDR or HDR screen, written as the render's colour ([decision](docs/decisions/colour.md#views)).
_Avoid_: output LUT, ODT, export LUT, output transform (for the project's choice)

**Colour interpretation** (色彩解读):
What a media file was recorded in when its own colour tags do not say: one camera Log curve with one camera gamut (S-Log3 / S-Gamut3.Cine, LogC4 / ARRI Wide Gamut 4), saved by a stable id with the file. A video or picture layer inherits this preset by default. It can choose another preset, disable Log or vary its strength. Original colours follow the file’s tags, with sRGB as the fallback ([decision](docs/decisions/colour.md#camera-log)). In a project with a colour configuration it can instead be one of the config's colour spaces, saved as `ocio:<space>`; the camera the file's metadata named when it came in is kept beside the choice ([decision](docs/decisions/colour.md#input-space)).
_Avoid_: LUT (a look on top, not what the file is), input transform, IDT, colour profile, interpret footage

**Colour space transform** (CST, 色彩空间转换):
A fixed node of a video or picture layer, after its Log node: the layer's picture read as one space (`cstSource`) and converted to another (`cstTarget`), each the working space, a camera's Log codes or a space of the project's colour configuration, then back into the working space; its strength mixes the two pictures as light. It changes one placement, never the file's colour interpretation, which says what the file is; a camera source has the Log node decode the file's codes as that camera, so they are decoded once ([decision](docs/decisions/colour.md#layer-cst)).
_Avoid_: input override (the Log node's job), LUT, interpretation

**Motion preset**:
A named move an element makes (rise, chars-in, press), with a role: enter, exit, emphasis, hold or progress.
_Avoid_: animation preset, effect

**Graph view** (节点图):
The Studio's view of how a composition's data flows: each element a box, each reference (`ref`, `prop`, `size`) a wire, kept in step with the TSX it shows; box positions live in `compositions/<name>.graph.json` ([decision](docs/decisions/graph-view.md)).
_Avoid_: node editor, node (for an element), patch

**Node section** (节点分区):
A titled area in the [graph view](docs/decisions/graph-view.md#node-sections) that names nodes in a layer or layers in a composition through `<Section of={…} />`. It leaves their nesting, wires, timing and rendered output unchanged.
_Avoid_: section, node group, group, frame, 节点组

**Take** (录制片段):
The timed input recorded during one stretch of a performance. A later take replaces only that stretch when making keyframes. Keep the original takes to try a different mapping or undo a retake.

**Text animator** (逐字动画):
A text's per-unit motion: how it splits into units (`split`: characters, words, either by script, or lines), how far apart they start (`stagger`) and the unit values keyframed as one unit moves (`unitY`, `unitOpacity`…), every other unit playing the same keyframes in turn. One per text; per-unit fonts, fills or several timings are `<Units>` nodes ([decision](docs/decisions/text-animators.md)).
_Avoid_: range selector, text effect (for the animator)

**Frame** (帧):
One image of a video at a particular time. A frame number identifies it at the composition's frame rate.
_Avoid_: frame for a spatial area, folder or node section

**Keyframe** (关键帧):
A property value set at a specific time. The ease determines how the property approaches that value.
_Avoid_: anim segment

**Ease**:
How a keyframe moves into its value: a spring, a speed curve, a named curve or linear. Every keyframe has its own, so each stretch between two keyframes can move differently, whatever the prop (a position, a code element's param, an audio element's volume).
_Avoid_: timing function, interpolation

**Clip speed**:
How fast a video or a sound plays its file: 2 is twice as fast, 0 holds one frame (a freeze, silent). Keyed, the source time is the speed integrated over time, so a change of speed eases. `speed` on a `<Video>` or `<Audio>`; set_speed sets one constant speed; `pitch` says whether its sound keeps its pitch (`keep`, the default) or moves with its speed (`shift`). 速度 in the Studio.
_Avoid_: rate, playback rate (the 0.x `rate`, migrated to `speed`)

**Freeze frame**:
One frame of a video held for a while: a clip of the same file at speed 0. freeze_frame cuts one into a clip (two seconds by default) and the rest of the clip comes on later; a clip's tail past the end of its file holds its last frame. 定格 in the Studio.
_Avoid_: still (a still is any frame read out as a picture), frame hold

**Speed curve**:
An ease drawn as a cubic bezier `[x1, y1, x2, y2]`, as video editors draw one: time across, the value up, two handles. On a keyframe it spans the time from the keyframe before.
_Avoid_: bezier handles, easing graph

**Curve area**:
The plot under the play bar's track while an element is adjusted (or in an element's tab): the picked value's keyframes over its time, lined up with the track, in 数值曲线 (the value) or 速度曲线 (each move as progress 0 to 1). The speed curve into the picked keyframes shows its handles; 曲线预设 sets any ease, and keeps one as an ease token of the project (存到工程) or as one of the person's own presets for every project (我的预设, synced with their account).
_Avoid_: graph editor, curve editor

**Volume curve**:
An audio element's (or a video element's own sound's) volume keyframed over its time (a duck under a voice, a swell), each stretch on its own ease.
_Avoid_: envelope, automation

**Param**:
A value a code element's page draws by (`param:<name>`), keyframed like any prop and read by the page at each time, so the page's moves keep MOGA's eases. The element declares each in `params` (its type, range, unit, the name a person reads, and a default); the Studio's knobs for it are made from that. A component's props are params too (`attr:<name>`, declared in its `schema.json`, `title` the name a person reads, `x-moga-group` the visible part of the picture it changes, such as 标题 or 注释; a component with more than 6 groups every one, and the params without a group form one group). Either kind is one of five: number, color, boolean, text, choice. In an element's own tab the Studio lists them under the tabs, and the moments any of them has a keyframe at are its keyframes A, B, C, each a press away there and on the play bar; a value set at one sets that keyframe (`set_param`). The agent and a person edit the same keyframes, and each sees the other's changes.
_Avoid_: uniform, variable

**Steady element**:
An element at the top of a composition that draws the same at every frame it is drawn in: nothing in it reads time (no keyframes, no expression of `t`, no clip, page, particles or shader) or another element's place or size, and it is laid over the frame with plain alpha. It is sampled once and drawn into a layer of its own that the layer cache keeps ([decision](docs/decisions/media.md#layer-cache)).
_Avoid_: held element, static element

**Layer cache**:
The steady elements' layers a renderer keeps on the GPU between frames, named by what their pixels depend on, and laid down again while the element is drawn; below the frame cache in the memory ledger ([decision](docs/decisions/media.md#layer-cache)).
_Avoid_: held layers, layer memo

**Held value**:
A value a person is still moving (a slider or number dragged, a colour dragged, a keyframe slid along the play bar, a field typed in): shown at once in its row and on the stage, never written; it is written once, as one change, when the hand lets go ([decision](docs/decisions/studio.md#held-values)).
_Avoid_: live edit, autosave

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
What a person or a model says about a moment, a stretch, an element or a whole composition, or about any other library item: a video, a picture, a sound, an asset, a rule, a skill or a code file.
_Avoid_: note, comment, review note

**Close reason** (关闭原因):
Why a discussion ended, either resolved (已解决) or not planned (暂不处理). Reopening resumes the discussion and leaves its earlier decisions in the thread.

**Feedback tag** (批注标签):
A person's own words or symbols attached to feedback. A tag can be used to find the feedback again and carries no verdict or choice.

**Favorite feedback tag** (常用批注标签):
A feedback tag a person keeps close at hand across projects on this device. Removing a favorite leaves every discussion and its tags intact.

**Feedback target** (批注指向):
One thing a piece of feedback is about: an element, a node, some keyframes of one value, or a region of the frame. A piece of feedback has none or several, and its time follows the one it was said about.
_Avoid_: anchor (for the thing), attachment, link

**Lapsed** (已失效):
Open feedback that has lost all its feedback targets. It is kept and listed apart, never deleted, and comes back when what it pointed at does.
_Avoid_: orphaned, stale, dead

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

**Inbox** (收件箱):
The feedback with something one reader has not read yet: what others said, replied, reopened or accepted since that reader last looked. Each reader keeps their own (a person by their account, an agent by its chat or program), and reading marks it read for that reader alone (`inbox`, `mark_read`, `ops/inbox.ts`).
_Avoid_: notifications, outbox, unread messages (for the whole)

**Whose move** (`awaiting`):
The side, person or agent, that did not write the last reply on a piece of feedback; none once it is closed. A fix an agent says it made is the person's move.
_Avoid_: assignee, owner, turn (a chat's)

### Working on a project

**Canvas** (画布):
The surface in the upper part of the Studio preview that a person can pan and zoom. Elements can be placed anywhere on it. A selected element keeps its outline and handles even outside the composition bounds ([decision](docs/decisions/studio.md), "The preview is a canvas").
_Avoid_: viewport, pasteboard, 预览区域, 洞

**Composition bounds** (合成边界):
The rectangle on the canvas defined by a composition's width and height. Only content inside it appears in the exported video.
_Avoid_: frame, 画面框, safe area (a guide inside the bounds)

**Operation**:
One thing MOGA can do, reachable the same way from the command line, an agent and the Studio.
_Avoid_: tool (for this), command, endpoint, API

**Account** (资源账本):
What lends one kind of a device's resources (memory, cores, video memory, the hardware decoder, cache disk) to the parts of MOGA that use them, so none sizes itself from the whole machine ([decision](docs/decisions/resources.md#accounts)).
_Avoid_: budget (one account's size), pool (one account's form), scheduler

**Priority class** (优先级):
How urgently a piece of work needs what it takes: `now`, `ahead`, `asked`, `later` or `upkeep`. A higher class may make a lower one give back, never the other way round ([decision](docs/decisions/resources.md#classes)).
_Avoid_: priority number, QoS (the system's own setting)

**Broker** (资源总管):
The one part of MOGA on a device that lends memory, and later cores, decoder places and the disk sweep, to every MOGA process; it runs in the shared serve on a thread of its own, only lends and runs no operation. Proposed in `docs/decisions/frame-supply.md#broker`.
_Avoid_: daemon, service (nobody installs or starts it), scheduler, manager

**Shared serve** (共用服务):
The one `moga serve` on a device that runs every local agent's operations, renders and sync; `moga mcp` only forwards to it (forwarding is proposed; one serve for a MOGA home is built). `docs/decisions/shared-serve.md`.
_Avoid_: backend, host process; broker (the part of it that only lends)

**Outside change** (外部修改):
A change to a project's files that no MOGA operation made and no agent said was its own: recorded with no author guessed.
_Avoid_: external edit, unknown edit, manual edit (an agent's tool may have made it)

**Generation** (代次):
A count that rises with every change that can change a pixel of a composition's frames: an edit, an undo, a switch of composition, a replaced media file, a tuned page. An ask for a decoded frame, a page or a bake carries it and the answer repeats it, so an answer for an older one is dropped ([proposal](docs/decisions/frame-supply.md#frames)).
_Avoid_: version (a saved state of a project), revision, epoch (one reader's own count)

**Exact frame** (完整帧):
A frame every part of which (footage, pages, layers) answered for the current generation and this frame. Only an exact frame is kept in memory or on disk, or written by an export ([proposal](docs/decisions/frame-supply.md#frames)).
_Avoid_: complete frame, final frame, clean frame

**Frame quality** (帧质量):
Who a frame was drawn for (a preview or an export), the size it was drawn at, and every preview setting that changes a pixel (motion blur level, a proxy in place of the footage). It is part of the name a frame is kept under; an export reads only an export's ([proposal](docs/decisions/frame-supply.md#quality)).
_Avoid_: resolution (one part of it), draft, LOD

**Playhead window** (播放头窗口):
The span of frames around the playhead that pre-decode, page asks, disk reads and the filling of the cache all follow: forward while playing, outward both ways while resting ([proposal](docs/decisions/frame-supply.md#window)).
_Avoid_: lookahead buffer, prefetch range, viewport (the canvas's own)

**Extension** (扩展):
A contribution that gives a person or agent another way to work in MOGA, such as a control or a skill.

**Extension manifest** (扩展清单):
The file that says what an extension is, which MOGA versions it works with, what it contributes and which grants it asks for ([proposal](docs/decisions/tool-panels.md#extensions)).
_Avoid_: plugin.json, package manifest (that describes a package's files)

**Grant** (授权):
What a person lets one extension do in one project. It is kept on their computer and ends when the extension is disabled or removed ([proposal](docs/decisions/tool-panels.md#extensions)).
_Avoid_: permission (for the stored answer), scope, capability

**Control console** (控制台):
A set of controls recorded together on one playback clock. Each output parameter has its own keyframe track and can be recorded again independently.

**Input source** (输入源):
What drives a control, such as a gesture, a MIDI knob, an audio element's amplitude or the beat. Two axes of a control can have different input sources.

**Tool panel** (工具面板):
An extension that lets a person steer a selection using a control made for a particular task. Its edits belong to the work even after the panel is removed.

**Studio**:
The app where a person watches compositions and gives feedback.
_Avoid_: editor, dashboard

**Listening volume**:
How loud the Studio plays sound while a person watches (试听音量): turned down or muted from the speaker beside the preview's loop button, remembered on the device. It is never in a document and never in a render; an audio element's own volume is.
_Avoid_: master volume, output volume, mute (for the level itself)

**Pick**:
The elements (and the stretch of time) a person points at in the Studio, to talk about. A press on an element adds it or takes it out, on the canvas, in the element list and on a nearby chip alike; a press on nothing clears it ([decision](docs/decisions/studio.md#selection-model)).
_Avoid_: pick mode, focus (for this)

**Chat**:
A conversation in which an agent works on a project for a person.
_Avoid_: session, thread

**Orchestrator**:
A chat that reads the project but changes nothing: it splits a person's request into assignments and answers the person from their reports.
_Avoid_: manager, coordinator, dispatcher

**Assignment**:
A chat an orchestrator starts for one part of the work, in the mode that fits it, running beside the others; it reports back when its turn ends, and can be resolved and reopened. It may own elements, which the other open assignments may then not change.
_Avoid_: subtask, worker, sub-chat

**Report**:
What an assignment said when its turn ended, as the orchestrator receives it.
_Avoid_: result, callback

**Steer**:
A message sent while the agent answers that its turn reads before its next step, going on with it. The default.
_Avoid_: interrupt, inject

**Queue**:
A message sent while the agent answers that waits for a turn of its own once this one ends (Alt+Enter).
_Avoid_: backlog, pending

**Skill**:
Instructions for the agent in `skills/<name>/SKILL.md` (MOGA's, which every project has, and the project's own) or in a source package the project holds: a person asks for one with "/name" in a message.
_Avoid_: prompt, recipe

**Guide**:
A skill (front matter `kind: guide`) listed to the agent on every turn, so it reads the ones that fit without being asked. MOGA's own say only how its files are written (`elements`, `html-page`). How to make a kind of film comes from the Marketplace when a film needs it (`docs/guides/` is the same advice as pages for people), or from the project's own.
_Avoid_: handbook, craft, playbook

**Tour**:
A walk through part of the Studio an agent writes on the spot for what a person asked (`show_in_studio { tour }`): each step lights one control by its testID and says what it is for, played by the same pointer and cards as the onboarding; `studio_map` lists what it can point at, from the Studio's map (`studio/onboarding/features.yml`).
_Avoid_: guide (that is a skill), walkthrough, Driver.js tour

**Render**:
Painting a composition's frames into a video file.
_Avoid_: export (for this), encode

**Ground**:
What a composition paints behind its elements: its `meta.background` (a colour token or a colour), or nothing when that is `"transparent"`, as a new composition starts. Where nothing is painted, the Studio's preview shows its own panel, a still PNG, a WebM or a ProRes 4444 .mov keeps the transparency, and an MP4 is black. A composition that names no background is from before and paints the surface.
_Avoid_: canvas colour, backdrop

**Transparent render**:
A render with no ground (`render { transparent }`, or any WebM or ProRes render of a composition whose ground is transparent): the composition's background is left out and the video keeps its alpha channel, in a WebM (VP9) or a ProRes 4444 .mov, to lay a motion graphic over other footage in an editor. MP4 has no alpha: it is black there.
_Avoid_: alpha export, green screen

**Rendered alone**:
One element rendered by itself (`render { element, alone }`): nothing else of its composition and no sound, the frame cut to its box where it rests (the full composition bounds when it has no size).
_Avoid_: solo (the preview's own word for showing one element)
