# Media: decoding, preview and export of video

Date: 2026-12-12 · Status: decoding and the Apple encoder are on the `feature/wgpu` branch; the rest is the plan below

How the engine reads pictures and video, shows them while a person edits, and writes a film out. The engine itself
(scene, painter, passes, effects) is [gpu-engine.md](gpu-engine.md); this document owns the two seams beside it,
`engine/src/media` (decode) and `engine/src/encode` (encode), and how frames cross between them and the GPU. Its
sections there, [Pictures and video](gpu-engine.md#pictures-and-video) and
[Export](gpu-engine.md#export-the-platforms-hardware-encoder), keep the measurements; this document keeps the
decisions, who owns what, and what is left.

## 1. Every platform decodes with its own decoder, behind one seam

<a id="decode-seam"></a>
_Accepted; built for macOS, Windows and the ffmpeg fallback._

A `media::Backend` opens a clip as a `Decoder` that answers frame _i_; nothing else differs per platform. Which frame a
still shows is chosen once, in Rust, from the clip's own frame times (`still_frames`), by the rule ffmpeg's fps filter
uses and `ops/references.ts` (framesOf) gives the stage, so every backend shows the frame a render shows.
`moga-media` (and `engine/media-check.ts` for the fixtures) holds a backend to ffmpeg's stills frame by frame, forward
and shuffled.

| platform   | decoder                                    | state                                                                                                                                                                            |
| ---------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS, iOS | AVFoundation, `AVAssetReader` (`apple.rs`) | exact on every fixture, colour as ffmpeg's; open 21 ms, next frame 0.1 ms, seek 5–13 ms (M2 Pro)                                                                                 |
| Windows    | Media Foundation (`windows.rs`)            | exact; ProRes and DNx in process (`craft.rs`), HEVC to ffmpeg when the system has no decoder; open 0.2–1 s, seek 40–100 ms (i5-12600KF)                                          |
| Linux      | FFmpeg's libraries in process (`libav.rs`) | exact (the ffmpeg process's frames bit for bit in software); ProRes and DNx in process (`craft.rs`); the app carries its own (`libav-static`); a source build links the system's |
| others     | an ffmpeg process per clip (`ffmpeg.rs`)   | exact; ProRes and DNx in process (`craft.rs`)                                                                                                                                    |
| Android    | MediaCodec (`android.rs`)                  | stub; mobile is paused                                                                                                                                                           |
| the web    | WebCodecs in the page (`web.rs`)           | the page hands frames in (`Media::insert`)                                                                                                                                       |

<a id="ffmpeg-fallback"></a>
On a desktop Mac ffmpeg takes over a clip AVFoundation cannot read, and one it fails on after `isDecodable` said yes, as
it opens or from the frame that fails (#2137: H.264 of a profile past High 48 pixels high or less, a damaged stretch of
a file). The two are matched by time, and a clip AVFoundation drew before goes back to it past the damage: ffmpeg leaves out a
frame whose data is gone, so the ones it sends after come early. A video no decoder draws is left out of the preview's frame, and fails whatever
is written to a file (an export, a still), which names the file, the frame and both reasons.

Why not ffmpeg everywhere: a phone cannot start a process, and the platform's decoder writes into GPU-shareable memory
that ffmpeg's pipe never can.

## 2. A decoded frame stays where the decoder wrote it

<a id="zero-copy"></a>
_Accepted; built on Apple._

On Apple a frame is the decoder's own IOSurface-backed `CVPixelBuffer` (`media::Surface` on `Picture`), in the
decoder's own bi-planar Y′CbCr, and the renderer makes a Metal texture on each plane of that surface
(`apple_surface::texture_from_pixel_buffer`, shared with the encoder) and turns them into RGB in one pass on the GPU
(`crate::yuv`, the clip's own matrix: backlog 9): no copy to the CPU and none back. (A BGRA buffer, left to
AVFoundation's conversion for a format with no planes the engine reads, is sampled as it is.) The renderer's texture keeps the `Picture` alive, so the buffer does not
go back to the decoder's pool while the GPU may read it. `Picture::packed` copies the rows out only for what needs bytes
(`moga-media`'s comparison, a device that is not Metal).

Measured on a Mac mini M2 Pro (macOS 27.2), 300 consecutive frames of one full-frame H.264 clip drawn with no read
back, against copying each frame out and uploading it: 1080p 575 frames/s against 318 (1.8×), peak resident memory
54 MB against 153 MB; 4K 288 frames/s against 105 (2.7×), 108–129 MB against 504 MB. The pixels drawn are the same,
bit for bit, and every fixture still shows the right frame forward and shuffled. A seek still costs far more than the
next frame (83 ms a frame for a 4K list that jumps, 0.1 ms in order), which is what decoding ahead (section 3) is for.

On Windows a jump forward used to decode on whenever its frame was at most 48 ahead, past key frames too. It starts at the
key frame before its frame when that leaves out 8 frames or more (#3203). On BEAR-PC, the first 40 frames of a 4K HEVC 10-bit
clip shuffled took 187 to 232 ms at the 90th percentile, against 225 to 271, and of a 4K H.264 one 151 to 167 against 177
to 207 (medians within 11 ms, the pictures the same). Over all 300 frames, where most jumps go back or further and always
sought, nothing changed: about 245 ms for the HEVC clip. Its decoders do not offer
`IMFQualityAdvise`, so frames nothing refers to cannot be left out. The rest of a jump is mostly the wait for the frames
before it, and in `moga-media`, which compares bytes, a copy back into memory.

On Windows, Media Foundation's DXGI device manager decodes into D3D11 NV12 textures. Each frame is split there, by a
compute shader, into a Y′ texture (R8) and a CbCr one (R8G8). Each plane is shared through an NT handle and opened once
by the renderer's device, Vulkan (`VK_KHR_external_memory_win32`) or D3D12 (`OpenSharedHandle`; a preview where Vulkan cannot be had), then
turned into RGB by the same pass (`windows_surface`). The planes are shared as plain textures because Vulkan's import of
a whole NV12 texture makes a two-plane image in the driver's own layout: on an RTX 3090 a 640×360 frame came out in
shifted blocks with a green bottom third, a 4K frame came out blank, and multi-clip playback lost the device (#1403).
The textures belong to no clip: one no picture holds is used again by the next clip of its size (`media/reuse.rs`). Made
anew for each clip opened, they left video memory behind that neither device gave back: an export that opened 4K clips
over and over held 1.4 GB more for every minute of film, 16.6 GB after five (BEAR-PC, #3026).
10-bit frames (P010: HEVC Main 10, AV1) stay on the GPU the same way, as R16 and R16G16 textures, where the renderer's
device has them (`TEXTURE_FORMAT_16BIT_NORM`). On BEAR-PC one 4K HEVC 10-bit clip then played with 0.35 GB of memory
instead of 0.83 and 1 % of the processor instead of 2.5 %, for about 0.4 GB more video memory; the export of a film with
one among other clips came out byte for byte the same (#3217).
Before this, Vulkan copied every frame back: in a 4K benchmark on BEAR-PC each copy waited 45–53 ms behind the
decoders' queue and then took about 18 ms of row copies (#1587).

**ProRes and DNx in process (#1669).** No hardware decoder takes ProRes or DNxHD/HR, and Media Foundation has no
software decoder for them either, so every such clip on Windows and Linux was an ffmpeg process: an ffprobe scan to
open it, a conversion to RGB on the CPU, and the frame through a pipe. They now decode in process (`media/craft.rs`)
with storytold's pure-Rust decoders and MP4/QuickTime reader (`craft-video`, `craft-media`, MIT OR Apache-2.0, pinned
to a commit), which the ffmpeg backend tries before it starts a process. Why these and not FFmpeg's libraries: an
LGPL FFmpeg would have to be built, signed and shipped on three platforms, and these two codecs are intra-only, so a
decoder of its own is small. Measured on BEAR-PC against ffmpeg 8 (300 frames, packets in memory): ProRes 422 HQ 4K
45.8 frames/s on one core to ffmpeg's 13.5, within about 1 LSB of ffmpeg's output (75–78 dB). Its H.264 (bit exact,
half ffmpeg's speed), VP9 (bit exact, 30 %) and HEVC (27.6 dB in the worst frame: wrong) are not used. Every frame
decodes from its own sample, so there is no seeking; ProRes decodes its slices on the decoding pool (`media::cpu`) into
the buffers of the frame before. The planes go to the GPU as they are (`Layout::Yuv`: 4:2:2 or 4:4:4, 16 bits a sample,
ProRes 4444's alpha plane, which the conversion multiplies in), and chroma is spread bicubic at every pixel, centre
sited (`yuv::Chroma::Bicubic`), the way the ffmpeg process's `full_chroma_int` conversion spread it: on ffmpeg's colour
bars all but a few edge pixels land within one 8-bit step of what the process sent. A clip wider than 4096 is now shown
at its own size, as Media Foundation shows one; the process scaled it down to 4096.

On Linux FFmpeg's libraries took these clips until #3233, though craft was there: a 4K ProRes 422 frame cost 106 ms
decoded and turned into RGB on 4 cores, against 57 ms in craft, and opening the clip 140–170 ms against 0.5.

**Decoding below the drawing, frames staged off it (#1780).** Every thread that decodes runs below the drawing
thread's priority (`media::cpu`): the decode-ahead workers, the pool ProRes splits a frame over, and the ffmpeg
process. At the drawing thread's own priority, four 4K ProRes HQ clips on BEAR-PC took it off the CPU for a time slice
at each GPU call (10.7 frames/s, 248 ms at p95). Uploading with `Queue::write_texture` then still cost the drawing
thread a copy of each frame into a staging buffer wgpu made for it, and the submit the allocation and release of that
buffer (8–12 ms and 10–28 ms a frame at 4K). Now the worker that decoded a frame copies it into a buffer of the
renderer's device that stays allocated (`media::staging`: mapped for writing, rows padded to 256 bytes), and the
renderer only records a copy from it, with every picture's copies and conversions in one submission a frame. The
buffer then holds the frame in place of its pixels, which go back to the decoder's pool at once, so a frame read ahead
is held once (#1822: staged alongside its pixels, it had cost 300–600 MB more on BEAR-PC); a frame drawn again after its
texture was let go is copied from it again, and the CPU, which never reads a preview frame, reads it back from the GPU.
The buffers are in main memory on every GPU. wgpu's Vulkan asks for memory on the GPU first, which with a resizable BAR is
all of the card's: about 80 MB for each 4K clip, so 40 of them did not fit an RTX 3060's 6 GB (#3177, patched in
`engine/vendor`). The buffer is mapped again once the picture is dropped and the GPU has read it. The buffers are bounded by the read-ahead
budget (the memory ledger's, below); a frame past it keeps its pixels and is uploaded from them as before. A decoder that packs its frames row by row
(craft's ProRes and DNx, libav's NV12 and 4:2:0 frames) packs them straight into such a buffer (`staging::pack`), one
pass over the frame instead of a pack and a copy: 4K ProRes HQ from 39.5 to 34.2 ms a frame decoded, packed and staged
on a 4-core Linux container (#1822).

**Below in priority, never on slower cores (#1822).** On a computer with performance and efficiency cores the system
sends work it judges to be in the background to the efficiency cores: Windows 11 throttles (EcoQoS) a process with no
window in front, Apple runs utility quality of service there. On BEAR-PC (i5-12600KF) a 4K ProRes HQ frame split over
the decoding pool decoded 15.9 times a second throttled, all of it on the 4 efficiency cores whatever the pool's size,
and 74.5 with the throttling off. Decoders are what the player and an export wait on, so each keeps its lower priority
and opts out: Windows' execution speed throttling off for each decoding thread and the ffmpeg process, user-initiated
quality of service on Apple (under the drawing thread's user-interactive, above utility).
The Studio itself opts out as it starts (#2770): Windows takes a process whose window other windows cover for background
work too, at whatever priority its threads run. On BEAR-PC with the efficiency cores kept busy, a project opened under
another window took 59 s to over a minute, and 11 to 13 s with the throttling off.
The browser that draws pages is kept to the performance cores too, the page server and each process Chromium starts
(`on_fast_cores`, #3256): Chromium lowers some of them itself, which puts them in the efficiency cores' queue with the
throttling off as well. With those cores kept full, a page took 4.4 to 5.5 s to say what it draws, and 0.8 s from the
performance cores.

**Places on the hardware decoder (#1656).** How many clips decode on the GPU follows the machine, not a fixed count
(`media::places`). Video memory bounds the places: a clip gets one only while the adapter's budget holds the dozen
frames it keeps (`QueryVideoMemoryInfo` on Windows, NVML's `nvmlDeviceGetMemoryInfo` for NVDEC on Linux, where a clip
takes 16 frames for the decoder and 8 it leaves on the GPU). The decode engine's busy share caps them: on Windows a thread samples the
system's GPU engine counters once a second (`\GPU Engine(*engtype_VideoDecode)\Utilization Percentage`, summed over
processes, as Task Manager shows), and once two samples in a row have room below 85 % for a whole clip more, at what each one held costs, and a clip was turned away, the cap rises;
two samples at 97 % or more lower it by one, never below six. (One sample with any room was enough at first. In the
second that clips open, or come in at a cut, those holding a place are not all decoding yet: six 4K clips showed the
engine 20 to 60 % busy then and 92 to 99 % a second later, and in 106 of the 107 rises logged on BEAR-PC a place had been
taken or given back in that second. With a seventh 4K clip let in, 43 to 56 % of an eight-track section's frames came
late, against 14 to 21 % with six: #2986.) On BEAR-PC six 4K clips keep NVDEC at 98–100 %
between cuts, so 4K plays as before, while eight 720p proxies keep it at 18–21 %, so every proxy decodes on the GPU.
On Linux libav's NVDEC sessions take the same places (they were six, `HW_SESSIONS`), sampled through NVML's
`nvmlDeviceGetDecoderUtilization` for CUDA's device; VA-API reports no such share, so its places stay at six.
Clips decoding in software take places too (`media::places::software`), one for each clip on the CPU (a Media
Foundation software reader, a libav software decoder, an ffmpeg process), capped by the computer's CPU busy share the
same way (`GetSystemTimes`, `/proc/stat`). They start with no cap, as one clip costs a hundred times another (a 4K
H.264 clip against a 720p ProRes proxy) and a cap starting low held cheap clips back: eight ProRes proxies on BEAR-PC
fell from 0.97 of frames on time to 0.90. Once the CPU is saturated they fall to the places held, so no new clip comes
in, and on towards as many as the cores hold software decoders at once (cores over `software_threads`, two on
BEAR-PC). A clip coming into view that has no place on either is turned away as the 16
reader seats turn one away (`Backend::has_room`): in real time its track holds until a place frees. Before, a clip past
the hardware's places always opened in software. The cap rises
by as many places as the room holds at what each held place costs, so eight 720p clips in software do not take a
second each to come in.
Throughput is no measure of room: 720p clips ask for fewer frames than the decoder gives, so their frames a second stop
rising long before it is full, and timing each `ReadSample` measures the source reader's queue (0.05 ms for a frame
decoded ahead). Both were tried first and capped the places at 1–3, 4K falling from about 115 to 45–85 fps. A place is
taken before the clip's reader opens, so clips opening together never build more hardware decoders than there are
places. A clip that opened in software for want of a place moves onto the GPU at its next seek once one frees, where
before it stayed in software for its life. Before, the count was six plus three for cuts read ahead (`GPU_CLIPS`),
whatever the clip's size: even 720p proxies went to software for 10–44 % of reads on BEAR-PC (#1634).

Android needs an `AHardwareBuffer` imported into Vulkan through wgpu-hal, which wgpu 29 has no API for.

## 3. Preview: the engine decodes ahead; the stage keeps its own policy

<a id="preview"></a>
_Accepted; built._

Today the Studio's preview is the stage page: video layers show ffmpeg's stills while paused and WebCodecs frames while
playing, and the live-or-bake work decides when a stretch is baked.
The engine's own window (`moga-play`) draws a source to the screen with nothing read back.

For the engine's preview to play video, its `Decoder` decodes ahead of the playhead on a thread of its own, a few frames
deep, so a seek on Windows (40–100 ms) does not stall the frame that follows. Which frames are worth starting and when
to give up is the live-or-bake work's policy on the stage side; the engine follows the same rule rather than a second
one. How the engine's window enters the Studio belongs to the engine ([gpu-engine.md](gpu-engine.md)).

Built in `engine/src/media/ahead.rs`, chosen per `Media` by its `Pace`. Each clip gets a thread that opens the decoder
and is the only one to use it (Media Foundation's objects stay on their thread), decoding a list of frames the caller
hands it in order and taking up a newer list at once. `Pace::Every` (`moga-gpu`'s exports) asks for the next 6 frames
the stills will show while one is drawn and encoded, and waits for the one it draws. Live playback (`Pace::Live`, `moga-play`) keeps a separate
reader and held picture for each video element and file. It shows the newest decoded picture due, then asks for
the next distinct frames from there. Only consecutive reads contribute to the decode time estimate. Under overload
a reader can rejoin the clock after a run of 48 source frames, the native decoders' sequential window. This keeps
a slow seek from causing a longer one on the next draw. It rejoins where the clock will be once the decoder is back:
the reader times each catch-up until its frame comes back and leads the next by the lower quartile of the last 8
(`Reader::catch_up_lead`), as landing early freezes the picture and landing a little late only plays on behind.
Rejoining where the clock was left a track still about 25 frames behind after each 0.9 s hold (16 tracks of 4K on
BEAR-PC); once timed, catch-ups land a median 0–5 frames behind, and big jumps fell by about 15 % (#2092). `moga-play`
reports how steadily clips moved (`steadiness`: the longest a clip held one picture, and how far it moved per new
picture). A stationary playhead lets the reader reach its exact frame.

<a id="short-of-memory"></a>
An export that runs short of memory ([#3091](https://github.com/HumanHarness/MOGA/issues/3091)) does with less instead
of being ended by the system (`media/short.rs`). Before each frame, and before it opens a file, it asks what the system
has left (`memory/left.rs`: free memory and swap on Linux, within its control group's limit; what is left to the commit
limit on Windows; macOS, which swaps to the disk, is not asked). With under 768 MB for the clip to come, and as much
again for each one opened within the last two frames, it reads nothing more ahead and closes the clips read ahead. If
that is not enough, a clip is opened for that frame alone and closed again. Under 256 MB (640 MB on Windows, where
opening a clip of 4K takes over 500 MB for a moment) it closes clips one by one until there is that much again; half of
them when the system refuses a decoder memory, as what it needed is not known. It keeps no more open than are left then
until there has been room for 24 frames in a row. (Half of them each time was too many: twenty 4K clips with 5 GB on
Windows closed 8 for want of 70 MB, left 2 GB unused and took 372 s instead of 148 s.) With none left to close the export ends and names the frame and the file. When memory runs out again soon after
more were let in, the next try waits twice as long (at most 960 frames), so an export neither swings between opening
and closing nor stays slow for hours because another program took memory for a moment. A clip opened moments ago has to
be counted because it does not hold all it will: on Windows twenty 4K clips passed the check one by one, grew by some
hundred MB together within the next frame, and every export under a limit ended there. 40 clips of 4K in one frame, in a
container of 1.5 GB: ended by the system before, 25 s for 3 frames and a peak of 0.7 GB now, against 16 s with 8 GB
before this rule.

Video memory can run out as well (#3177), and nobody can ask beforehand how much a frame takes: other programs hold it
too. An export keeps on the GPU only the pictures of the frame it draws, and makes the next frame's in their textures (a
preview keeps two frames' for a view drawn beside another). When the GPU still refuses a frame, the export closes its
clips and draws that frame once more from clips decoded in main memory, with nothing kept from the frames before: a 4K
clip on NVIDIA's decoder holds near 300 MB. If that is refused too, the export ends and names the frame and its files.
What the GPU refuses beside the drawing, as for the encoder, ends it the same way.

On Linux ffmpeg opens NVENC or VA-API with an export's first frames, up to 100 s after it was tried (#3179). By then other
programs, or the film's own pictures, may have the memory. When it cannot open, nothing is encoded yet, so the film is
encoded in software from its start, as when the trial fails. Once a part is made its encoder stays: another's pictures
would differ. Then the export ends with ffmpeg's own words, keeps its parts and can go on later, and one begun in
software goes on in software.

A software decoder keeps pictures for each of its threads, so it gets few: `media::cpu::threads` in libav, and four at
most in Media Foundation, which left alone goes by the processors. Twenty 4K clips on Windows held 10.6 GB so and
7.6 GB with four, in the same time; one 4K clip still decodes at 117 (H.264) and 73 (HEVC, 10 bits) frames a second.

Reading across a loop must leave the current reader moving forward until the playhead wraps. At that boundary
the player drops its held pictures and reuses the cued opening frames within its read-ahead budget. For live playback the FFmpeg process seeks to a keyframe at or before the
requested picture and trims in presentation order. Seeking straight to a B-frame before an open GOP can return
the following keyframe instead and shift the rest of that run by one.

Readers unused for two draws expire outside the preroll window. Their workers finish off the drawing thread and
release their hardware sessions and buffer pools. Every frame a reader decodes is counted in the process's memory
ledger (`crate::memory`, #2091) at its decoded size, wherever it lives, until the last hold on it goes, under the
`ahead` priority class (`docs/decisions/resources.md`). Live read-ahead shares the ledger's budget (1 GiB until the
device's memory account hands the preview its share, #2102) among up to 16 readers, a reader's share less the frame
it shows; pinned cuts come on top. Before a reader asks for frames the budget cannot hold, it lets go of the frames it
holds that it is not about to ask for: a jump back used to leave the frames read ahead of where it left until the
playhead passed them again (a peak of 32 against 20 bytes in `a_preview_holds_no_more_than_its_ledger_allows`).
`moga-play` reports the ledger's peak (`memoryPeak`). The player samples the next three half-second
intervals so that opening a file, scanning its timestamps and seeking can span more than one short shot. Windows
and Linux allow one overlapping hardware session per interval. When all are occupied, the next sample retries
after outgoing readers have had a chance to return their sessions. The DOM stage keys WebCodecs readers by element,
shares a 512 MiB cache target and falls back to stills on a decoder error.

Import and playback share proxy jobs across windows in a process. The renderer owns each job, including its
probes, encoder, temporary files and memory lease. A window reports the next visible sources and whether it is
busy. The first input in a burst puts new work on hold across windows. During input the Studio sends no
source list. Once quiet it sends the order at the settled playhead. After probing, a job gives back its
memory lease and competes for a slot again before encoding. Existing encoders keep their progress at low
process priority. No new job starts during a render. The process can
run two jobs, one of them in software. A failed or cancelled source version waits for an explicit retry.
A process that exits leaves no committed result for an unfinished copy. A future request can start again.
A transcription takes one of the same two places (section 7).

Device preferences choose automatic playback, originals or proxies independently of bake resolution. Automatic
playback starts with 720p H.264 for material outside a 1280 by 720 box in either orientation or unsupported by
the stage. ProRes Proxy and DNxHR LB require an explicit native selection and an encode and seek check.
Sustained measured decode misses can step down to 540p. Stepping up to 1080p requires a larger visible area and
longer stable playback. Stills and exports always open originals. Pausing does not change the preference.

The v2 cache separates canonical source paths, file versions, sizes and formats. A writer holds a lock across
encoding and verification and publishes the completion marker last. It includes the original timestamps.
Older entries without a verifiable source identity are misses. Old readers ignore the new folders. A reader
keeps its selected version for byte ranges, even if the preferred size changes. Native live playback
and the engine page use these times to choose a frame, then decode that index in the proxy. The page tags preview
requests and replies by element so even a late reply cannot replace a source frame for a still or export.
A missing or invalid cache entry leaves playback on the original.

**A clip open before its proxy was made moves to it (#2402).** A reader keeps the file it opened, so a film opened before
its proxies were ready read its originals, and held their larger pictures, until it was closed. A finished proxy job now
tells the desktop's stage (`proxy-ready`), as choosing another proxy does (`proxy-settings`), and the clips of that file
move at the preview's next rest (`Media::rest`, `media/moving.rs`): a second reader opens the file chosen now, decodes the
frame shown beside the first, and takes its place. The picture shown never goes blank, a clip that plays is not
disturbed, and one clip moves at a time, so at most one has two decoders. The old file's textures go once its decoder has
ended, for which the preview is woken: at rest nothing else would draw and let go of them. On Windows the decoders'
D3D11 device is flushed and trimmed then too (`windows::free_closed`): it destroys nothing before a flush, and the
driver keeps memory for the next clip until a trim (350 MB private after one 4K clip on BEAR-PC). A trim takes 17 to
40 ms there, on a thread of its own. While a clip still owes the frame shown nothing
moves (its reader is the one asked for it), and a play drops a move half done. A clip's original and its proxies
are different pictures, so a kept frame's name says which of them it was read from, beside the file's version (#2898; before
that, a film opened while its proxies were being made showed other pixels than the same film opened later). The
loader tells it for a film about to open (`media::files_read`); from then on the clip's last draw decides
(`engine/src/media/reading.rs`). A frame drawn from another file than told is not kept, and the next one is looked for and
kept under what was read. So once its proxies are made a film is drawn again from them, and choosing the originals finds
their frames where they were (`formal/frame-disk/ReadFrom.tla`).

A jump within a clip that stays in view (a seek, a scrub) never waits: the frame shown stays while the reader seeks, so the drawing thread never waits 150–250 ms on Media Foundation's seek to a keyframe. Only frames the caller let go are decoded again; one still decoding is never started twice (the first Windows run of this decoded a frame twice on every cut and made a film of cuts export 2.5× slower). A clip coming back into view after a cut (not asked for on the frame drawn before, `Media::next_frame`) waits for its own frame instead: the one it showed last time is from elsewhere in it and flashed up wrong for 2 to 7 frames on BEAR-PC. That wait (one seek, up to about 250 ms with Media Foundation) is taken ahead of time: a player (`moga-play`, the Studio's native stage) plays through `Playback` (`engine/src/playback.rs`: the play's clock, exact playing's hold, cueing a play and reading ahead), whose `read_ahead` samples the film at half-second intervals up to 1.5 seconds ahead (one of those times a draw at most, each again once the film has moved an eighth of a second, and none in a film without clips: each is a whole frame sampled, and sampling all three every draw cost a frame the cache held 95 ms of its 96 on BEAR-PC) and hands the clips it shows to `Painter::preroll`, which pins the cut's first three frames in the clip's reader (`Media::preroll`). A clip seen ahead stays open from look to look (`Media::look_ahead`): it is let go once two rounds of looks have not seen it again, or the player stops reading ahead or plays from elsewhere, never by how many draws went by; and never before the cut it was seen for is due (a clip shorter than the half second between two of those times is seen by one and then not for a while: slow to open, it had nothing pinned yet, was let go and opened again, and its cut came with nothing read, #1542). A clip seen ahead that is refused a decoder place, or is still opening, is asked for again at every draw until its frames are asked of its reader, the soonest cut first. Left to the next look, it waited 130 to 1040 ms with a place free, and the clip of a farther cut was read before it (#2986). Its place is taken before the thread that opens it starts (`Media::start_ahead`): of two clips opened at once for one free place, either could come first, and the other opened in software. It waits only for a place that a clip leaving at the cut gives back. Before that, clips for a coming cut may take three places past the cap, or as many as the decoder has room for at what each held clip costs: with three at most, the last four of eight 720p clips that took over from eight others opened only once the cut had come, 3 to 5 frames late, on a decoder 15 % busy. Of the clips on screen together at the time looked at (`Media::seen_together`), no more than the cap decode on the hardware; the rest open in software ahead of the cut. With every clip waiting until it had a place, eight tracks of 4K all came to an RTX 3090's decoder, more than it can decode, and 80 to 99 % of their frames came late, against 10 to 18 % with the last two in software. Those opened in software count as turned away once they are on screen, not before: a decoder whose clips wait for their cut is idle, and the cap would rise for no reason. (Let go after two draws, as a clip on screen is, it was closed between two looks and opened again at the next, and most cuts began late: #2778.) Pinned frames are read behind the ones asked for (first, for a clip out of view), kept through going back, and let go once shown; a clip read ahead before it is ever shown is opened then, on a thread of its own, so neither its first appearance nor the drawing thread waits on opening it. Samples slide past a cut before it comes (the first one to see it may already be a frame in), so pins made for a cut are kept rather than replaced by later samples of it, and the frame before the one sampled is pinned too. (The first BEAR-PC run replaced pins each sample: the cut's first frame was never pinned, and asking for it after the next one was a seek back, so most cuts still waited 50–180 ms.) On the second run the film of cuts played at 109 fps against 84 before, with a cut's median wait on the drawing thread about 1 ms. Pins are kept for up to two seconds of the clip (the first cuts of a run, with decoders still cold, had lost theirs after 12 frames). A sample can also land far past a cut: after the drawing thread stalls (opening the film's first clip, a cut that waited), the first one to see a cut may be 10 frames into it, and with a 2 s GOP the cut's first frame is a seek back of 40–50 frames (126–145 ms on BEAR-PC, the worst cut of every build). So `Painter::preroll_from` finds where a cut it sees begins, sampling the time between the frame drawn and the one sampled (a few samples, once a cut), and pins from that frame. A clip found on screen already is read on from where it is, and for that only the time it was seen by is remembered: near a loop's end its own start is a cut still to come, and is looked for again. (Remembered as on screen for good, each sample past the loop pinned the frame it landed on, and eight 4K decoders went forward and back while the film's last cuts needed them: #2778.) Picture files are read ahead by the same looks (`Media::read_picture`), two at a time on threads of their own, and counted in the ledger: a photo of 12 megapixels held its cut's draw up for 85 ms, and each one shown stayed in memory for as long as the project was open. When memory is short they go after the frame cache's frames, and none goes before the cut it was read for (`engine/src/media/pictures.rs`, #3026). An export reads them ahead too, half a second of film before their cut. Short of memory it reads only a picture's size when it first meets it, and decodes it once, as its texture is made; one that grows is decoded again for every fourfold. Before that each of 100 photos that zoom in was decoded 3.6 times, and their scene took 28 to 30 s on BEAR-PC, against 9 s with every photo kept. Exports read clips' cuts ahead the same way (`moga-gpu` pre-rolls the frame half a second on): a film of cuts exports about 20 % faster in the container, frame for frame the same. `Pace::Asked` (the default, `moga-media`) decodes

<a id="real-time"></a>
**Real time and exact (#1534).** That wait is right for a layer composition, which is After Effects' kind of film: every frame shows every clip at its own frame, and playback falls behind the clock rather than show anything else. A track composition is an editor's film (Resolve, Premiere): the clock goes on and a track that cannot keep up holds its picture. On BEAR-PC eight 4K H.264 clips (six on the GPU, `GPU_CLIPS`, two in software at 3–4 cores) left a cut's pinned first frame undecoded, and the wait stopped all eight tracks for about 11 frames (8-track original cuts 17–18 % late, the cut's first sample p95 410–428 ms; the 720p proxy and two tracks 0 %). So a live preview has two modes (`Media::set_real_time`; `moga-play --real-time`). Exact, the default, waits as above. Real time never waits on a clip coming into view: `Reader::enter` urges the frame it came in at and answers at once, the element draws nothing of its own until a frame from there is back (never one from before it), and its track (`<Video track>`, written by the converter for a track composition) shows the picture it showed in the draw before (`Painter`). A video on no track holds only its own picture, so one new in view shows when its frame comes. While a clip waits so, clips playing on ask for no more than the frame they show next, so the decoders go to the clip cut to first, and a clip not open yet is opened off the drawing thread, as a coming cut's is. Seats: the 16 live readers bound the decoders at work, retiring ones included (a retiring reader finishes the frame it is decoding, a seek from a key frame included). Past them a clip drawn is decoded on the drawing thread in exact, as before, and waits for a seat in real time, its track holding. Letting a clip drawn past the seats instead put some 50 decoders on the Mac mini's one 4K hardware decoder with eight tracks of cuts, and every track froze; what to decode first is a scheduler's job (#1542): decodes take turns (`Turns`, per backend through `Backend::turns`), due first, coming cuts one at a time on the video engine, the one that comes first before the others (`Decoder::on_engine`: it decodes one frame after another, so eight 4K clips opened for a loop's start each went before a frame of the clip on screen, 74 to 132 ms on BEAR-PC; one at a time, the last four cuts of that film went from 10 late frames to none, and the first frame of every cut was still ready 0.4 s before it; before they went in order, a film cutting every 0.25 s overtook a cut that needed 60 frames from its key frame with four turns for the two after it, and that cut came 0.23 s late; and a clip waits for its cut's next frame from the moment it gives the turn back, or a later cut's clip took the turn between two of its frames and read for up to 0.4 s), and a reader that goes cancels the seek its decoder is in (`Decoder::cancel_with`). Scheduling cannot make up for throughput, though. Eight 4K tracks cutting every 0.77 s ask the Mac mini for about 590 4K frames a second (240 to play on, about 34 from a key frame for each cut) where its decoder gives about 300 (ffmpeg VideoToolbox, saturated at four streams); fewer turns at once (2, 4 or 8) only moved decoding between the tracks playing on and the clips cut to, and 92–95 of 104 segments never showed a frame of their own. So a live preview plays a 4K original from its proxy, in either mode: preview's `auto` setting (the default) proxies any source over 1280 px (`ops/proxy.ts`), and a live reader opens a ready proxy in its place (`proxy::select`); 8-track 720p is fully fresh in both modes. Exports read the originals and are exact whatever the mode. In the Studio the native stage (`studio/ext/moga-native/src/stage.rs`) plays a composition whose videos are on tracks in real time and any other exact, and the play bar's switch (`play-options.tsx`, kept per thing shown for the session) overrides it either way (`realTime`). Exact there plays every frame: past the frame after the one last drawn, the film's start moves on by as much and it falls behind the clock rather than skip, and the stage says so (`waiting`), the hook its sound will mute on once the native stage plays sound. A film whose frames take longer than one each does not run at full rate between holds (#2093): its pace (`Playback::aim_pace`, a fraction of its rate between an eighth and the whole) follows, over half a second (`pace_for`, EffectCraft's), the rate at which the next half second of frames can be shown: `FrameCosts` keeps what a frame drawn and a frame found in the frame cache have cost lately, and the frames ahead count each as one or the other, as EffectCraft paces by the frames its prefetch has ready. A frame on disk counts as kept before it is read (`FrameCache::comes_kept`), and one the reader has not answered for is left out: a draw takes in one frame ahead, so a film played from disk never holds the next half second. Counted as drawn, two frames drawn after Settings closed held such a film at half its rate until it was paused (#3145). A frame's cost is its render's time, or, when the next frame was behind, the time until that next one began (the GPU's share and the wait for the display included). So a stretch the cache kept plays at full rate, and one it has to draw slows evenly; the hold is left for what the pace did not see coming. While slowed the stage says `waiting` too and its sound mutes, as it does while held: sound slowed with it would drop in pitch. In a host simulation of frames costing 40–50 ms at 30 fps, both play at the same 45 ms a frame with the same spread (3.1 ms), and the paced one holds 1 frame against 69, each hold having stopped the sound.
on the caller's thread as before. On the web the page decodes, so there is no thread.

<a id="giving-way"></a>
**A clip reading on for a cut gives way (#1542).** The video engine decodes frames in the order they are asked for,
whichever clip they are of, and Media Foundation asks for some 19 at once while it reads on from a key frame. A clip on
screen got its next frame after all of them: with one 4K clip playing and another jumping, 150 of 360 frames came late
on an RTX 3090. With at most 4 of the jumping clip's frames in the engine none did, but its reads took a third longer,
and with a cut every quarter of a second twice as many frames came late as before. So a clip gives way only while its own
cut and those known to come after it will be met at the pace it has, and while such a read takes no longer than there is
from one cut to the next; from then on it hurries (`engine/src/media/pace.rs`). With cuts closer than that the reads live
on the time gained before them, and a clip that gave it away made cuts late that nobody knew of yet. The pace leaves out
the start of a read: the first frame takes some 40 ms to come through the decoder, and counted to every frame left it
made every read hurry. Before a clip has a pace of its own it goes by what reads of its size took lately, those that
hurried too. The clips behind it do not say how far they read, so one of them counts as the longest read there was lately:
short reads that gave way with time for their like made the long one after them late.
Which clip decodes next is not changed by it (`formal/frame-supply/DecodeTurns.tla`).

The same reader plays the Studio's baked preview frames (`media/baked.rs`): a clip the host names with
`Media::insert_frames`, one `.rgba.z` file a frame. Its frames decode each on their own, so it has several workers
(`Frames::workers`, one fewer than the cores, at most 8), each with its own Zstandard context, taking the next in-time
frame from the same list: a 4K frame takes about 32 ms on one thread and is due every 16 ms at 60 fps. Their pixels are
decoded into buffers kept for reuse (`Pool`: a picture gives its buffer back when the renderer lets go of it), which
saves the page faults of 33 MB of fresh memory a frame (about 14 % of a decode on an x86 container, but only 0.1–0.3 ms of a 31 ms 4K decode on the Mac mini). `moga-play --baked frames.txt` plays
them so, and `--report` writes a line a frame: the frame due, the frame shown, sampling and encoding time, and the
decode average. The decode itself is tuned by the live-or-bake work on `moga-baked`, its bench. A frame the playhead waits on (a seek, a clip's first frame, a frame blocked on in an export) is marked urgent in the reader's queue, and the worker that takes it calls `Decoder::urgent`, which for a MOG2 baked frame spreads its 8 chunks over the machine's threads (4K in about 6 ms on the Mac mini against 34 ms on one); frames read ahead in order stay one a worker, so steady playback does not oversubscribe.

<a id="frame-cache"></a>
**Whole frames kept in memory (#2094).** A stretch played once plays again at the film's rate: the Studio's native
stage and `moga-play --frame-cache` draw each frame through `FrameCache` (`engine/src/frame_cache.rs`). A frame is
found first by its place (the composition as it stands, the film frame, the view's size and where the frame sits in
it), with nothing sampled, hashed or painted. The composition as it stands is its identity (`changed::Fingerprint`:
its description hashed once an edit, with solo and hide, the caches it fills as it draws left out and its maps read in
order), which the stage hands the cache after a load, a tune or a solo or hide (`FrameCache::set_edit`). Another identity
puts the places found by and finds those of that identity, so an undo (which compiles the source again into the same
composition) or a solo turned off finds every frame it had at once: counting edits instead forgot them all, and a
played stretch had to be drawn again after each undo. The places of the last 32 identities are kept. An edit also
carries over the places of every film frame it did not change (`Fingerprint::changed`): the fingerprint hashes each
element at the top of the composition apart, with the seconds it is drawn in (its fixed `start` and `duration`, as
`Node::drawn` bounds it) and the names it mentions, and two fingerprints give the frames of each element that differs,
before and after, and of each element that names one of them, until no more do, widened by three frames each side (rounding, and a motion blur open up to 720°). An element
whose own keyed values alone changed draws differently only over the segments that read a key that differs: a
segment reads the keys at its ends, a smooth or bezier one the keys either side of those too (automatic handles), and
a spring past the last key the one before it. What applies to every frame (size, rate, colours, component inputs,
solo), elements put in another order or a camera changes them all. On BEAR-PC, moving the middle of three keys of an
element drawn the whole 120 frames drew all 120 again, 60 of them exactly as before; now those 60 come from the cache. Playing keeps frames by their place alone, so before this an edit to
one clip of a track composition drew the whole film again, every other clip's frames included (0 of the frames
outside the edit found again, BEAR-PC). A test edits each number of the fixtures in turn and checks every frame
outside those an edit changed draws exactly as before it (`changed::tests`). Another stamp from the
server for the project's fonts and pages (`/api/baked-stamp`, fetched with each load) lets every frame go. The clips and
pictures the composition names (`changed::files_named`) come with the stamp, each with a version of its own, and are part of the fingerprint: one replaced is an edit to the elements that name it, so the frames
that do not show it stay, and with the old file put back the old frames are found again (#2885; one stamp for every
file let them all go before). The stage takes the versions with the session that opens the files, never before it, or a
picture of the old file would be kept as the new one's (`formal/frame-disk/FileVersions.tla`). A file the composition
does not name changes nothing. The server's file watch tells the Studio of a file in `media/` changed from outside
MOGA, which draws again what uses it and so fetches the versions again: before, a clip replaced under its name went on
showing the old one, cache or not, until the next edit. A frame is kept
under its place's key (`place_key`), played, paused or filled alike, and nothing of it is hashed: on 56,320 stars that took 65 ms on BEAR-PC, against 46 ms to draw the whole
frame. A paused frame used to be kept by its content, and its file was named so too, while a play and the filling at
rest look for files by place: the frame a preview rested on was written where nothing read it, and a damaged file of it
stayed damaged however often the frame was drawn again (#2897, `formal/frame-disk/OneName.tla`). A place takes in where the 3D view looks from, and not the Studio's
number for it, which starts again each time the Studio opens (#2399). A frame found
is copied into the view, texel for texel; one not found is painted into a texture of the view's size and format,
copied into the view, and kept only when it was drawn whole (`painted_whole`: nothing missing, every clip at its own
frame; every page at its time). Kept frames live on the GPU (no read back, so a hit costs one full-view copy) and are
charged to the memory ledger as `later`, up to an eighth short of its budget (`HEADROOM`: readers count what the cache
holds as room and take it before the cache gives it back, which took a full cache 56–64 MiB past 1 GiB). Each frame
the cache gives back whatever the ledger holds past that (`give_way`), so the readers find their headroom again by the
next draw: frames from before the latest edit first, then the one shown last, since a looping play shows next what it
showed longest ago (giving back the least recently shown let each frame go just before it came round, and a film's
second round found almost none of the first's). A frame that will not be kept (not whole, or no room) is drawn
straight into the view: through the cache's texture, each miss of 16 tracks of 4K cost about 4 ms more. A frame shown from the cache in a real-time preview still tells its clips
where the film is (`Painter::follow_clips`, no painting): otherwise a stretch shown from the cache left each reader
where it began, and on 16 tracks of 4K every clip of the frame after it waited on a seek at once (300–460 frames drawn
without their clips' own, BEAR-PC). An exact preview does not tell them, since it would wait for frames the cached
frame already shows. Without a disk store, a full cache keeps what it has
rather than let a new frame push out an older one: a looping play longer than the cache otherwise let each frame go
just before it came round again, and on 4K, where 1 GiB holds about 31 frames, the second round found none. Frames
last shown before the latest edit, or of another view size, make room for new ones. Each reader sets four frames' room
aside in the ledger once it knows a frame's size (`Ledger::set_aside`): the frame it waits on first, the one it shows,
and the two the last draws hold beside that one (`HELD_BY_DRAWS`, the largest part held past the budget on 16 tracks of
4K). Setting aside three, without the one shown, left every reader holding a frame it had no room for: the frame it
waits on went past the budget each time (`formal/play-ledger`, NoShown). That was not what took 16 tracks of 4K 2–5 %
past 1 GiB, though: four or five frames set aside peaked the same. A frame still decoding as a looping play went round
came back after `Reader::enter` let the rest of that run go, and stayed held, far past the clock, until the clock got
there: 11 such frames at the peak (about 130 MiB). `Reader::live` now lets go of any frame held past what it reads
from there (`FORWARD` past the clock or the decoder's run), and the peak stayed at 878–957 MiB in eight runs (BEAR-PC).
The frame it waits on goes there, and
every other frame, a coming cut's included, waits for room beside every reader's. Letting each reader take that
frame, and a cut's pinned frames, past a full budget instead took 16 readers of 4K 4–30 % past it, more the slower
they decoded, and 50–90 % with the cache on as a looping play came round. Kept frames are counted in the same ledger as decoded
frames although a discrete GPU holds them in its own memory, until the GPU has a ledger of its own (#2104). Exports
never make one.

<a id="layer-cache"></a>
**Parts of a frame that do not change (#2228).** The frame cache keeps whole frames, so the first play of a
frame paid for every element in it, and one moving dot made the rest of the frame drawn again each frame. A
top-level element that reads no time (a _steady element_, `Node::steady`) is now sampled once per document and
view (`format::steady`, keyed by its own definition, the composition's size, rate and look and the faces the
painter has loaded) and handed to the painter as one `Item::Steady`. The renderer draws it into a layer of its
own and keeps that texture (`layer_cache::Layers`), keyed by the steady key, its matrix, the view's size and
format and the server's stamp for the project's files; the next frame lays the kept texture down where it would
have drawn the subtree. Steadiness is decided from the document alone (a kind allow-list, no parameter that
reads `t`, no blend mode, no parent that moves, nothing naming another element), never from what a frame
happened to show, so exports draw the same isolated layers and a kept layer gives bytes identical to drawing it
again. Isolating a group into its own `Rgba16Float` layer rounds once more than drawing it straight into the
frame: at most 1/255 on a few hundred pixels against the old output. Only elements worth a layer are steady
(children, text, repeats, or a blur, glow or shadow); a lone rectangle costs more as a layer than drawn.
An edit changes the edited element's key only, so the rest stay kept; solo and hide keep or drop an element
whole. A layer whose picture has not arrived is drawn but not kept. Kept layers are charged to the ledger as
`Class::Layers`, below the frame cache's `Later` class: the frame cache counts them as room it may take, and
layers find no room past what the frame cache leaves.

**What a frame measures (#3210).** An element that does move is sampled for every frame, and what it places by
`size("id")` was the dearest part of it. Measuring a text also worked out where the text stands, which reads its own size
and its neighbours', so each was measured again for every one placed by it; finding an element by its id asked every group
passed on the way for its time; and a text was laid out anew each time it was measured. Measuring now reads the text and
its look alone, the time is asked of the groups that hold the element, and the painter keeps the sizes of up to 4096 texts
until a face is given. Four groups of tables side by side (`examples/industrial-ui` at 180 s) went from 26.8 to 4.8 ms a
frame on a 4-core Linux container, and 40 frames across the film stayed the same to the pixel.

**Whole frames kept on disk (#2095).** Every frame the cache keeps is also written as MOG2 (`frame_cache::disk`,
`FrameCache::keep_on_disk`), named by its key in the cache, the server's stamp for the project's files and the view's
size and format, so a clip or picture replaced under its name names new frames and an old one is never shown; the
file's checksum makes a damaged one a miss. The Studio's native stage keeps them through the project's server in
`out/baked/engine/` (`PUT`/`GET /baked/engine/<name>`, `ops/engine-baked.ts`), the folder and budget the web version's
baked frames already have (the preview's bake budget, `ops/disk-budget.ts`): past it the files used longest ago go,
a read counting as a use, but never one of the film as it stands used in the last five minutes
([why](resources.md#baked-folder)). Playing, the stage asks for the next half second of frames not held in
memory (`FrameCache::want`); a thread reads and decodes them (`baked::decode_bands`, the chunks on several threads) and
the next draw takes them into the cache (`FrameCache::tend`) where there is room, so they count as kept when exact
playing paces itself (#2093). Places are keyed by the composition's identity, which is its description hashed with its
maps in order, so they name the same frames after the project is opened again. Writing never holds up the drawing
thread: the copy back from the GPU is waited for and the frame encoded and handed over on a thread of its own, and at
most three frames (`IN_FLIGHT`, 33 MB each at 4K) are on their way; one kept while that many are is written the
next time it is shown from memory or on an idle draw while still resident.

With a disk store (#2385), the playhead and its upcoming half second stay in memory. A complete draw or an upload
can replace a resident outside that window. Prefer a frame without a deferred write, then one just passed so the next loop can reuse the earlier frames. The frame that replaces it is drawn or read into its texture. A pending write
owns its copy independently of the resident. A deferred write owns no pixels and goes away with its resident.
If the store stays slower than playback for longer than the window can absorb, some frames will need another pass.
The stage does not keep frames that show an Html page. Exports never consult this cache.

The reader queues up to 16 names including up to three charged reads. A jump outside the window, edit or stamp
change retires old requests. An upload checks the current window again. Read grants cover the file and decoded
pixels through transfer. Write grants cover padded readback and encoding buffers. Both borrow from the supplied
ledger, with reads ranked ahead and writes later. Count a successful read, upload and first use separately.

The reader's thread puts the pixels in a buffer the GPU reads, so taking a frame in is one copy recorded: writing
them to the queue took the drawing thread about 5 ms a frame at 4K (Mac mini). Playing, a draw takes in the frame it
shows and at most one ahead, and none ahead when it has to paint its own: the slowest draws of a second play were the
ones that painted and took in up to three.

A frame is kept on disk because getting it back costs less than drawing it (docs/decisions/frame-supply.md
§3.1a). What a draw costs runs from its start on the drawing thread to the end of its GPU work, which the writer
thread waits for between writes. A frame that costs less than the last read, decode and upload is not
prefetched, not written, and takes no kept frame's place: it stays in memory where there is room and is drawn straight into the
view otherwise, as without a disk. A frame with video or pictures is not timed, as it owes decoder work no draw waits
for: it is always written and prefetched.

A paused view asks once per place. When memory is tight it leaves those names in the same bounded queue
without holding any read bytes. Registering a one-shot wake rechecks admission, covering a grant returned
during registration. A charge or set-aside released, or a budget increase, wakes the view once enough space
returns. The reader also wakes it after posting a result. A new paused place, resume, edit, stamp change or
close retires the wait. The host needs no periodic timer for reads.

A read to show takes no more than the cache fills the ledger to, seven eighths of the budget, once it has let go of the
frames outside the window. When it could reach into the last eighth, the cache gave back a frame of the same window
(`give_way`) for the read, and a host that asks for its window at each draw read that frame again, for as long as memory
stayed short: a small budget looped so at rest, and a play whose window does not fit would read for nothing. A frame read
that finds no room after all goes back to the queue of a paused view (`formal/frame-disk/PausedRead.tla`).

The window's account can shrink while the view is hidden, and NSH draws nothing of a hidden view. The thread that keeps
the account (`memory::device`) then takes back what is kept and what was read and not yet shown, under the lock a draw
holds (`Shelf`). It never waits for a draw: it tries again at its next look. It wakes the view, or lets a wait of the
cache do so, while it holds that lock, so a wake must only schedule a draw.

A write put off waits the same way: for the room its copy needs, or for the writer to finish one when all three are
on their way. Asking again at every idle tick instead drew a paused view short of memory about 30 times a second for
as long as the shortage lasted. Room that comes back and is gone again by the draw wakes the view at most eight times
for one place; the write is then tried every five seconds. The budget moves several times a second while other processes
take and give back memory, so stopping there would leave a frame unwritten (`formal/frame-disk/DeferredWrite.tla`).
A write that fits while reads wait for more room skips the check of its file, which would queue behind them.

What each film frame's last draw cost is kept for the edit and the view's size. A frame not drawn yet goes by the
nearest two within 32 frames, the lower of them; with none, or next to a draw with media, it is read. A film read
back all the way so needs no draw to go on being read: drawing one every 32 frames to look again made a heavy film
stall once a second. Before any frame was read back, one just written is read for its cost alone, so a first play
knows both sides. The reader thread copies it into the texture it is kept in, which holds the same pixels, and waits
for the GPU, so the drawing thread pays nothing and the read is timed to the same end as a draw. A read costs the
middle of its last eight: a few slowed by whatever else the machine does must not turn a heavy film back to drawing,
and the best of eight against one draw had a light film, where both cost the same, written over and over.
A file that is not there gives its memory back as the reader finds out. Held until the next draw, it put the ledger
past the cache's limit, so the cache let three frames go and kept the next three drawn, and a frame drawn to be kept
costs one more copy (0.7 ms at 4K on a Mac mini). Where frames are cheap one is still read every 32 frames, as the
disk may change.
After a cheap draw, one slow sample alone cannot open a full prefetch window.

A playing window drops queued requests it has passed. Each read already running keeps its reservation
until it returns. Before copying a redraw back, the Stage lets an outstanding read finish. For an unknown
name it uses the same reader and memory grants to validate the file without uploading. The reader gives
playback priority over these checks. A miss can start a copy while the texture remains resident. A full
queue defers the check. Count validated files, copies started and confirmed writes separately. Reopening
rechecks the files so a pruned or damaged file can be repaired.

The writer waits for the map callback even after the GPU submission completes.
Another thread polling the device can still be delivering that callback. The submission and callback share the
five-second limit used for export readback. Each local frame GET or PUT also gets five seconds so a stalled
server cannot hold the writer open indefinitely when the cache closes. Only a successful store write counts as
written. The server confirms a PUT with 204 only after pruning. If Windows prevents replacement, the existing
file must match byte for byte. A failed copy or write leaves the frame eligible for another attempt on its next showing
(`formal/frame-disk/FrameWrite.tla`). `moga-play` and tests keep them in a folder of their own (`disk::Folder`). While the preview rests, the stage
fills the frames of the seconds that played slow, nearest the playhead first, as the web version bakes them
(`playback::Heavy`): a second is heavy when more than a tenth of its frames took longer than their time or were
played at a slowed pace (exact: once the whole film is slowed, no frame falls behind by itself, #3017), or were skipped
by the clock (real time). It waits 0.6 s of rest (`REST`), draws one frame a draw into the cache, not
the view (`FrameCache::fill`), and so to disk, and stops when anything is asked of the preview, when the cache has no
room, or after 30 fills that kept nothing; it fills only once the frame shown is kept, so filling never moves the
clips away from a frame still to be drawn. A draw that answers what the Studio asked for (the frame a pause or a seek ends
at) is no rest, so that draw starts it and asks for the next one itself: nothing else woke the view, and after a play it kept
273 frames of a film's 1,800 (#2378).

Each frame filled and each page saved ahead wakes the paused view, and its picture is the same. The draw then asks NSH to
keep the frame on screen (`GpuFrame::keep`) while the picture due is the one the last draw left there and the cache still
holds it, so nothing is drawn or presented (`Stage::on_screen`, #2743; each of 600 pages saved drew it again before). NSH
answers that it cannot after it cleared the view, which it does for one folded away (`formal/frame-disk/StillView.tla`).

A film of more frames than memory holds is filled to its end as well (#2385). With memory full, a frame filled takes
the place of one outside the window around the playhead, and only once the last write put off has gone, so no frame
leaves memory before the disk has it. A frame the disk has already is not drawn again: it is read when it is played.
The filling ends where the disk is full of this film too, which is when a write fails or the store lets go of a frame
used since the film has stood as it does (`Disk::crowded`; the server says when the last frame it let go of had been
used, `x-moga-let-go`). Filling on would trade the frames nearest the playhead for ones further away, at every rest
again (`formal/frame-disk/FillAhead.tla`).

<a id="clocks"></a>
**Which clock a play runs on (#2225, #2226, #2227).** The native stage runs on the display's clock while it plays
(`GpuRenderer::animating`): each display frame shows the film frame due when that display frame reaches the screen
(`GpuFrame::shown_at`, which NSH predicts from the display's timing and how many display frames its frames have lately
taken to be shown), and a display frame within the film frame shown keeps it (`GpuFrame::keep`: nothing drawn or
presented). It used to wake itself on a timer thread at each film frame's start: NSH then drew at its next display
frame, so a frame landed up to the timer's lateness (about 15.6 ms on Windows' default timer) plus a display frame late,
and a 30 fps film missed the display frame it was due on, unevenly. Playing in real time with sound, the film's time is
the sound card's (`Speaker::heard`): the card plays on by its own samples from where a play or seek put it, its clock
smoothed over its buffers (`CardClock`: each buffer's instant jitters with its callback's lateness), and the picture
shows where the card is when the frame is shown, so the sound is never moved while it plays. The picture used to be
the clock and the sound followed it, jumping back whenever the two came more than 40 ms apart (`SLIP`): the display's
and the card's clocks drift apart steadily, so a long play skipped or repeated sound again and again (5 minutes at a
card 0.1 % fast, simulated: at least 5 jumps; on the card's clock, none). Without sound, and playing exact (#1534,
whose film holds or slows with its frames), the display's clock stays the film's, and the sound is told where the film
is when the frame is shown, so it no longer runs ahead of the picture by the render-to-display latency. Each move of
the sound nobody asked for is counted, and a play logs them when it stops (`stage sound: N corrections over S s`).

Two models check this design with TLC. `formal/play-clock` plays a film exact and in real time against a clock, with
edits and undos between draws: a frame shown from the cache is the frame as it would draw now, a draw is kept under the
key it started with, and an exact play never skips a frame, which it did when a frame shown from the cache was
forgotten as the frame drawn last (fixed in 88b2bddc). `formal/play-ledger` starts and stops readers, asks for frames
ahead, shows them and admits whole frames to the cache: a reader holds no more than it set room aside for, a frame
asked for ahead leaves room for every reader's aside, and whatever the cache holds past its limit it gives back. What
goes past the budget is then only a frame a reader waits on, which it asks for whatever the budget holds: a reader
starting into a full ledger takes it past by at most its aside, until the readers before it show what they read ahead.
The cache's spare textures and pages are not in the ledger yet.

## 4. Export: the engine draws, the platform's hardware encoder writes

<a id="export"></a>
_Accepted; built on Apple and the ffmpeg fallback._

`engine/src/encode` turns the engine's frame into NV12 (BT.709 limited) on the GPU and hands the planes to the
platform's encoder: VideoToolbox and AVAssetWriter on Apple with nothing read back, ffmpeg (libx264/libx265) where no
hardware backend exists yet. Measurements and the CRF to Quality mapping are in
[gpu-engine.md](gpu-engine.md#export-the-platforms-hardware-encoder).

`render` draws a TSX composition through it (`ops/engine-draw.ts`). A project still in JSON reaches the engine only
by being migrated to TSX (`convert_project`, run on open by `moga serve` and MCP): its JSON is never converted and drawn
at export. The prototype's export-time route (`MOGA_ENGINE_RENDER=1`, a JSON composition converted under `out/engine/`
and drawn when it converted exactly) is gone (#1497); it looked up the files the cached source named in the project's
folder instead of beside the source, so a JSON film with clips exported black. A composition left in JSON (one the
converter's own bakes render, or one that would not convert) renders through Chromium until that route goes, and a
colour only the engine writes is refused for it with the advice to convert. Measured when the route was built: about
2× faster than Chromium on the Mac mini for `examples/sample`, VideoToolbox at CRF 18 losing no more than x264 does.

## 5. Time is counted in integer ticks, frame rates are fractions

<a id="ticks"></a>
_Accepted. Built: fractional rates, exact still selection in Rust (`engine/format/src/time.rs`) and TypeScript (`core/rate.ts`).
Built since: drop-frame timecode on export (ffmpeg's timecode track; not yet on the AVAssetWriter path), footage
rates snapped from ffprobe's averaged rate (`footageFps`), VideoToolbox time stamps on the exact fraction. Not yet:
evaluation taking (frame, rate)._

Today a clip's frame times and a composition's frame rate are `f64` seconds, and which frame a still shows is rounded
from them. Floating point lands just under a halfway point (24 fps footage at 60 fps, still 122 is 122.4999…), so the
engine adds 1e-9 before rounding and `ops/references.ts` does not. A composition's `fps` is any decimal: 29.97 is
stored as 29.97, not the broadcast rate 30000/1001, so a "29.97" export drifts from footage shot at 30000/1001.

Premiere and FilmCraft count time in integer ticks, 254,016,000,000 a second (2¹² · 3⁴ · 5⁶ · 7²). It divides evenly by
every frame rate in use (23.976, 24, 25, 29.97, 30, 50, 59.94, 60, 120: 24000/1001 is 10,594,584,000 ticks a frame),
by the sample rates (44,100, 48,000, 96,000) and by the containers' time scales (90,000, 600, 15,360, 12,800, 1,000),
so frame and sample boundaries are exact integers and comparisons need no tolerance. An `i64` holds about 420 days of
ticks; a JavaScript number holds exact integers up to about 9.8 hours of them.

The proposal:

- A frame rate is a fraction `num/den`. 23.976, 29.97 and 59.94 (as typed, or as stored today) mean 24000/1001,
  30000/1001 and 60000/1001.
- Media timing (`media::Timing`) holds ticks, converted once from the container's own integer time stamps; a time scale
  ticks do not divide (rare, such as 1/2997) is rounded to the nearest tick, once.
- `still_frames` compares integers: still _k_ starts at `k · den · TICKS / num` and takes the frame by ffmpeg's rule with
  exact halves, so the 1e-9 goes away; `framesOf` in TypeScript does the same.
- Exports write the exact fraction as the container's rate, and drop-frame timecode for 29.97, 59.94 and 119.88 (a
  rate over 1001 whose rounded base is a multiple of 30; 23.976 has none), dropping base / 15 frame numbers a minute.
- Taken from FilmCraft (`craft-libs` `crates/time`, rev 5de3996): the frame a time falls in is
  `floor(t · num / (TICKS · den))` and a frame's start `ceil(f · TICKS · den / num)`, with 128-bit products; a decimal
  rate within 0.005 of a standard one is that fraction; an MP4, which stores only frame durations, gets its rate from
  the mean of the durations near the median, snapped to a standard fraction within 0.5 % (phone footage stamped in
  whole milliseconds reads as 30, not 29.94), else `n/1000`. MXF, AVI and Y4M store a fraction and keep it. Which
  source frame a still shows stays ffmpeg's rule, so renders keep matching.
- One small Rust module, `engine/format/src/time.rs`, holds `Rate { num, den }` and the tick helpers. Evaluation takes a
  frame as (index, rate) and asks for `t = n · den / num` once per frame, so 29.97 never accumulates; eases and keys
  stay in `f64` seconds, being continuous in `t`. Evaluation's video still (`eval/media.rs`) calls `still_frames`
  rather than repeating the rule.
- Compile snaps document times (`"80f"`, seconds, beats) to frames with the same fraction, so a key at `"48f"` lands on
  the frame's boundary.

## 6. A clip's speed is integrated over time

<a id="speed"></a>
_Accepted (#1794). Built: keyed speed and time remap on `<Video>` and `<Group>` (`Node::own_time`,
`eval::keys::integral`), set_speed (#1795), freeze frames (#1796), sound at another speed (#1797)._

A `<Video>` shows source second `s(t) = offset + ∫ speed(τ) dτ` from its `start` to `t` (on its parent's clock), and a
`<Group>` gives its children the same. Multiplying the elapsed time by the speed now, as before, made a keyed speed
jump the picture (#632); the integral makes a ramp ease and a stretch at speed 0 hold a frame, so a freeze is not a
model of its own. `time`, keyed, says the source second directly instead (After Effects' and EffectCraft's Time Remap).

- **Integral.** Exact for hold and linear segments; any other ease is Simpson's rule with a fixed number of steps (64,
  or 240 a second if more), so it is the same number on every machine. A spring into the last key settles for 10 s
  before its value holds. A speed worked out by an expression or read live is taken as it is now over the whole
  stretch, as before.
- **Edits.** A clip has a time of its own (format 2.0, tsx-format.md#versions). A head trim or cut moves `offset` on by
  the source seconds played: elapsed × speed, or a keyed speed integrated over what is cut, exactly where it is held or
  ramps straight there; a cut or trim inside a ramp on another ease is refused with why (put a key there, or make that
  ramp linear). A remapped time keeps its keys, which move with the clip. set_speed keeps the stretch of the file shown
  by default: the clip's own duration changes and its keyframes are drawn together or apart (After Effects' and
  EffectCraft's Time Stretch; FilmCraft's Speed/Duration). The Studio's speed field and its 0.5×–5× steps write it.
- **Compared.** FilmCraft (Premiere's model) keeps a constant speed, reverse, maintain pitch and a whole-clip frame hold,
  and stores time-remap speed keys without reading them when it picks a frame. EffectCraft (After Effects') has time
  stretch, time remap and freeze frames as remaps.

<a id="speed-sound"></a>
**Sound at another speed.** A sound at another speed plays its file along a time map: [seconds from its start, its
file's second] points joined by straight lines (`Sound.map`), in place of `in + t`. The compiler samples it 60 times a
second from the same integral the picture uses (`engine/format` `sounds::time_map`, a keyed speed integrated point to
point), so the two mixers (the export's `engine/src/mix.rs` and the Studio's native `sound.rs`) read no curve of
their own and cannot disagree with the picture. Its pitch is kept by default (`pitch="keep"`, as Final Cut and CapCut
default to; FilmCraft's `maintain_pitch` defaults off): `mix::Stretch` lays 30 ms grains along the map by WSOLA
(storytold's `craft-audio-dsp`, MIT or Apache, pure Rust, so the web build mixes it too), each moved within 8 ms of
where the map puts it to the place that best continues the grain before. Grains are laid afresh every 16 (240 ms)
from where the map puts the one before, so a stretch mixed alone is the same as in the whole mix, and a player that
jumps lays at most 16 grains to start again. `pitch="shift"` reads the file along the map instead, higher when faster.
Where the map holds still (speed 0, a frozen frame) the sound is silent. A clock at another speed above a sound (a
component's `speed` or `time`) is part of its map: each component's own time is applied on the way down, sampled 60 times a
second where it does not run at the film's pace. That track (`sounds::track`, a video's own sound marked `video`) is
the only one: an export mixes it, the native preview takes it from the composition it compiled, and the browser tab
asks its engine (`sounds`) and has its engine mix each sound at another speed a window at a time
(runtime/engine-sound.ts), so a keyed speed, a remap and a kept pitch sound the same while editing as exported. A
`<Video>` takes `volume` (keyed too), `fadeIn` and `fadeOut` for its own sound, as an `<Audio>` does, and the converter
writes a JSON video's there, never as an `<Audio>` beside it (#1897).

<a id="freeze"></a>
**Freeze frames.** freeze_frame holds the frame a video shows at a moment (two seconds by default, as Premiere's and
FilmCraft's Insert Frame Hold Segment do): the clip is cut there, a clip of the same file at speed 0 starting at that
source second comes in, and the rest of the clip comes on that much later. Held at its first frame, the whole clip comes
later; held at its end, its last frame stays after it and nothing moves. Only that clip moves: a composition of layers
has no ripple, so what is beside it keeps its time. The held clip is an ordinary clip, so it is trimmed, moved and
deleted as one. A clip's tail dragged past the end of its file holds its last frame (the engine keeps it, as
EffectCraft's Freeze On Last Frame does). The timeline hatches both, a clip at speed 0 and the stretch past its file's
end, and marks them 定格. A video with a keyed speed or a remapped time holds a frame in its keyframes instead.

## 7. Speech becomes text on the person's own device

`transcribe` turns what is said in a media file into a transcript: words with start and end times, the language heard
and the model that heard it, in `transcripts/<media id>.json` (keyed by id, so moving or renaming the file keeps it;
a file under `media/` would itself be listed as media). The file's hash is kept with it, so changed bytes mark it stale
and `transcribe` runs again instead of reusing it. It is a background job on both surfaces, with download, read,
find-speech and transcribe steps.

**It is work done once on a file, asked for by people and agents alike.** It is not a layer, a node or an effect: a
person asks for it from the file's menu in the library (all that are picked, a job each) or from a clip's on the
timeline (its whole file, once, however many clips are cut from it), and an agent calls the same operation. A file being transcribed is
one job whoever asks, so a second ask follows it. The library shows each job: the model's download in bytes, what it is
queued behind, how much is written down, or why it failed with a way to go on. The jobs are the server's, so one an
agent started shows there too. A later tool of the same kind (one pass over a file, with an end, that may fail) takes
this shape: a job of the runner, a line in the library, an entry in the file's menu.

**What is said is found as moments (#2436).** Each line of a transcript, each line of a subtitle file and each caption a
composition shows is a search hit of its own (search kind `said`, `ops/search-said.ts`), named by its file or its
composition's track and its seconds, so a search names the moment and not only the file. The Studio's search lists
them under 说的话: each card shows the frame on screen then (a transcribed video's own frame, a caption's composition
then), its file and time; the highlighted one shows the lines before and after it and, for a transcript's line, each
composition clip that plays it (a press opens it there), 没有合成用到这一句 when none does, and the compositions that
could not be read to say. Enter opens a caption in its composition at that moment and a transcribed file in its tab at
that second. A subtitle file's line has no tab of its own: placed on a timeline (`add_captions`) its lines are found
again as that composition's captions.

**The index is kept in the web version too (#2437).** Search's inverted index (`ops/search-index.ts`, SQLite FTS5 with
trigram tokens) runs the same queries everywhere: node:sqlite in memory on the desktop, SQLite's WebAssembly build
(`@sqlite.org/sqlite-wasm`, 909 KB, loaded as the Studio's search opens or on the first search, never at start) in the web version, its databases in browser storage
through the opfs-sahpool VFS (no cross-origin isolation needed). The tab no longer goes through every line on each
search, and after a reload the index is there: what each key was indexed with is kept beside it, so only lines whose
words changed are worked out again. That VFS holds its files open, so the tabs of one browser take turns: a tab that
wants the index says so and takes a lock, and the tab that has it lets it go after its own search. A page that is left
lets it go too: Safari keeps such a page for the back button with its worker stopped and the lock still held, so each
search on the page after it waited four seconds. When a tab does keep it, only the first search waits, and those after
it read an index in memory until the lock is free
(`web/src/search-db.ts`; `formal/search-index` checks that no two tabs have the files at once, that no tab writes from an index another has changed since, that no page left keeps the files between searches, and that a search ends unless its own tab is frozen). With the engine in the page, where that VFS cannot run, the index is in memory for the visit. The index is only a cache: a file that fails (storage full, damaged) is removed and that project's searches read an index in memory until the next visit builds it again, and the pool keeps the indexes of the 16 scopes (8 projects) used last, so a deleted or long-unopened project's index does not stay.
In Chromium on 4 cores, 120,000 lines: building the index 9.9 s (pinyin forms most of it, as on the desktop), loading
SQLite 0.1 to 0.3 s, the first search after a reload 0.3 to 0.45 s (12,000 lines: 0.07 s) where it was a whole build before.

**A search costs what it finds, not what the project holds (#2588).** At 120,000 lines a search after the first one
still went through every line three times: telling which had changed, reading back each line the words found a row at
a time, and scoring and writing out every hit before keeping a page of them. Each of the three is gone:

- What is said comes as one source a file (a transcript, a subtitle file, a composition's captions track), stamped by a
  hash of its bytes, or a caption track's by one of its lines (`ops/search-said.ts`). The index keeps each source's stamp and rows (`ops/search-index.ts` `Source`)
  and passes over a source whose stamp it has, unread; one whose stamp changed is taken again whole, and one gone has its
  rows removed. The stamp is of what is written and not of the file's time, because the web version writes its files into
  memory again on every visit: stamped by time, each reload took the whole index again (42 s at 120,000 lines).
- A match is read back as one text of row numbers, and a row's key and words the first time it is found.
- A word of one or two letters or digits is found by a second FTS5 table of the pairs side by side (`pair`, contentless,
  no positions), where it read every body by LIKE before. Pinyin initials (jt) are often that short.
- Only the page shown is written out, and each line's fields as scored (normalized, their pinyin) stay with the line:
  with 120,000 lines the pinyin cache was too small to hold them, so a word with a Latin alternative (镜头, shot) worked
  out the pinyin of every line it found again on each search.

Measured in Chromium on 4 cores through the whole `search` operation in the web build, with 30 subtitle files of 4,000
lines (before, then after): a word in one line 150 to 225 ms, then 15 to 35 ms; a word in none 160 to 185 ms, then 19 to
34 ms; a word in a third of the lines 230 to 730 ms, then 61 to 100 ms; the first search after a reload 2.4 s, then 1.8 s;
the index alone for a word in a tenth of the lines 53 to 80 ms, then 9 to 15 ms; one file of 4,000 lines changed 5.7 s,
then 2.4 s. Building the index whole takes as long as before (13 s). What a search for a very common word still costs
is scoring each line it finds, to order them.

**The first search after a reload costs what it finds too (#2437).** It took 1.8 s at 120,000 lines, to learn that
nothing had changed: 0.9 s reading every line's key and row back from the index, and 0.4 s reading every subtitle file
into lines to hash them. Now a source's rows are one run, kept as its first and last row; a line's key and words are
kept by row (`line`) and read only for the rows a search finds, and its hit is made of them, so a file whose bytes have
the stamp indexed is not read into lines at all. The Studio's search, as it opens, asks for what is said by no words,
which finds nothing and has SQLite loaded and the project's index open for the first word typed. The index's file has
32 KB pages and up to 64 MB of them kept in memory while it is open: each page read or written is a call to the
browser's storage, and SQLite's own 4 KB pages and 2 MB made up more than half of building the index.

Measured as above: a line said once, 34 to 53 ms after a reload with the search open, 0.45 s when nothing opened the
index first (an agent's search); a word in an eighth of the lines 0.3 s; building the index whole 7.6 to 8.8 s where it
took 19 s in the same run. A search after three seconds with none opens the index's file again (70 to 95 ms).

The model is SenseVoice-Small (FunAudioLLM, 2024-07-17, int8 ONNX, 239 MB) with Silero VAD v5 to find speech. On 40
FLEURS sentences per language it heard zh 8.9 % CER, ja 8.0 %, en 6.6 % WER at about a thirtieth of real time on 4 CPU
cores in native sherpa-onnx, ahead of Whisper small on all three and of Whisper turbo on Chinese at a tenth of its cost (#1860). Nothing
ships in the installer: the first transcription on a device fetches the model as part of its job and says so (everything
asked for meanwhile waits for the one download), and `download: false` answers how many megabytes it needs instead. It
fetches the three files by size and sha256 through the one download module
(`ops/download.ts`: progress, retries, resume, cancel), from MOGA's own copy on download.trymoga.app (R2), into
`<home>/speech/` on desktop and Cache Storage in the browser (`MOGA_SPEECH_MIRROR` points at another copy).

Operations run in TypeScript on both surfaces (Node on desktop, the engine worker in the browser), so the pipeline is
one TypeScript module set, `ops/speech/`, on `onnxruntime-web`'s WASM backend: Kaldi fbank and low-frame-rate stacking,
the VAD, CTC decoding with one row per 60 ms (each segment read with 0.2 s of sound either side, short of its
neighbours, so a soft first word is heard from its onset), and words from pieces (a CJK character is a word; punctuation joins the
word before it). The browser swaps only where the files come from and how the runtime is loaded
(`web/src/speech-files.ts`, `web/src/speech-runtime.ts`). Its output matches sherpa-onnx's for the same model in zh,
yue, ja, en and ko, with word times within one 60 ms row. On 4 cores the WASM build heard a 192 s
recording in 12.6 s, model loading and start-up included (about 0.05 of real time once loaded, so an hour takes about
three minutes); the GPU (WebGPU) backend is left until a measurement on real machines shows it pays for its larger
download and less even support.

**A transcription shares the queue and never runs on slower cores (#2011).** On desktop it takes a place in the queue
the proxies use (`holdPlace` in `ops/proxy-jobs.ts`): none starts during a render or a gesture, and with two jobs
running it waits. The model's download comes before the place. It then runs in a process of its own
(`ops/speech-job.ts`), so its memory goes back when it ends and the server's other answers never wait on it. The process
follows the decoders' rule (section 1, #1822): below the Studio in priority, opted out of Windows' execution speed
throttling, before it loads anything else. Without that, Windows runs it on the efficiency cores while the app that
started it is behind another: on BEAR-PC a 160 s recording took 33 to 43 s, and takes 10 to 14 s now. A short one takes
2.3 to 2.8 s wherever the window is: 2.6 to 4.6 s before from behind, but 1.1 to 1.8 s in front, as the process and its
WASM runtime now start for each file. Before, the server answered nothing while a file was transcribed. Node has no call for
it, so the process makes Windows' own through `node:ffi`, an experiment in Node 26; where that fails it transcribes all
the same and logs `speech.throttled`. The tab transcribes in its worker, as before.

**A transcription never holds the file's sound whole (#2083).** Six hours of it at 16 kHz is 1.4 GB of floats, and
reading it at once ended the process near two hours. `sampleChunks` (`ops/media-read.ts`, the tab's in `web/src/media-read.ts`) gives it a stretch
at a time as it is decoded, ffmpeg waiting for its reader (`streamFfmpeg`) and the tab resampling as it goes
(`web/src/resample.ts`). It is decoded twice: the first pass keeps only the VAD's scores (4 bytes per 32 ms) to find
the segments as one pass over the whole would, the second keeps only the stretch the segment being read needs (at most
28 s and its margins). Decoding again costs a few percent of a run, against keeping the decoded sound on disk or
deciding segments before the sound after them is known; the words are the same as before, word for word.

**A long transcription goes on where it stopped (#2084).** Six hours takes about half an hour on a fast machine and
several times that on a slower one, so a run that is cancelled, or ends with MOGA, should not start again from zero.
After each segment `transcribeFile` says how far it got (a `TranscribeRun`: the segments found, how many are read, their
words and the languages heard), and given one back it skips finding the segments and reads on from the next one; the
words are the same as one run's, word for word. On desktop the speech process keeps it in `<home>/speech/runs/`, one
file per fingerprint and language asked (`ops/speech/runs.ts`), written whole at most every 15 s (a stop loses at most
that much) and removed when the run ends well; one nobody picks up within two weeks is swept then. It is the device's
state, never synced. The tab keeps none: its files are in memory.

**A transcription takes a second reader while nothing else wants the room (#2011).** The WASM runtime reads one segment
at a time per loaded model, so reading several at once loads the model again for each. On BEAR-PC (6 performance cores)
the 32 segments of a 160 s recording took 6.8 s with one reader, 4.6 s with two and 3.8 s with three, about 1 GiB more
for each; one reader with 6 threads instead of 4 took 6.1 s. So the most is two, the queue's two places. The second is
an extra place (`holdPlace` with `class: 'extra'`): it ranks after every job that waits, borrows as `later`, is asked for
only with at least 6 segments left, and gives its place back, after the segment it has, when the Studio plays, draws
under a gesture or renders, or another job or a more pressing borrowing wants the room. The readers are worker threads of
the speech process (`ops/speech/crew.ts`). Their segments are taken in order, and one whose start moved with the end of
the one before it is read again, so words, times and the runs kept are those of reading in turn. The process stays 30 s
after it answers with its model loaded, for the next of several files; that memory is borrowed as `later` too, so
whatever needs it ends the process. Whole, that recording went from 9.9 to 11.0 s to 6.5 to 7.8 s, and a 7 s clip after
another from 2.3 to 3.1 s to 0.6 to 1.3 s; the process peaked at 1.9 GiB with two readers.

<a id="speech-accuracy"></a>
**A word's time is about 50 ms late, against a forced aligner (#1871).** The first 40 FLEURS test sentences of each
language, joined with 0.6 s between them, were transcribed whole by `transcribe` and their words compared with Montreal
Forced Aligner 3.4.5's alignment of the reference text (an aligner's boundaries, not times marked by hand). Of the
aligner's words 788 of 874 English, 777 of 829 Chinese and 722 of 761 Japanese were found. A word starts late by
50 to 54 ms on average in all three, 56 to 60 ms in median absolute error, with 90 % within 122 to 138 ms and 96 to 99 %
within 200 ms; it ends late by 66 to 76 ms, 89 to 93 % within 200 ms. The lateness is CTC's: a piece is emitted a row or
so after it begins. Against word times marked by hand (the 160 recordings of the TIMIT sample NLTK distributes, 16
speakers, 1,351 of 1,394 words found, 3.4 % WER; not kept in the repository, as its licence is non-commercial) English
gives the same picture: a word starts late by 40 ms on average, 58 ms in median absolute error, 90 % within 127 ms and
99.6 % within 200 ms, and ends late by 76 ms, 93.7 % within 200 ms. No Chinese or Japanese speech with words marked by
hand was found under a licence that allows using it: those two rest on the aligner alone. The whole pipeline (VAD,
segments, margins) costs about a point against reading each sentence alone: en 11.8 % against 10.5 % WER, zh 12.7 %
against 11.7 % CER, ja 8.8 % against 7.7 % (NFKC, punctuation removed, numbers as written, so not comparable with
#1860's figures). The sentences were first brought to one peak level: 29 of the 40 English recordings peak under −30
dBFS, the VAD scores them 0, and as recorded 75.9 % of the English was wrong before quiet speech was raised
(#2444, below). `scripts/bench-speech.ts` measures speed on a machine, the desktop's
operation or the web version in a Playwright browser. On a 506.8 s reading the desktop took 0.062 of real time on the
Mac mini (M2 Pro) and 0.033 on the Dell G15 (i7-11800H), and Chromium, with the model cached, 0.20 and 0.15: the tab is
not cross-origin isolated, so the runtime has one thread. The MacBook Air was not measured. Playwright's own Firefox 162
and WebKit 27.2 have no WebGPU adapter, so the web version does not start in them: Safari and Firefox are measured in
their releases.

<a id="speech-level"></a>
**Quiet speech is raised before it is heard (#2444).** Silero VAD scores by level as well as by shape: speech peaking
near −45 dBFS (a lavalier set low, gain turned down) scored 0 throughout and was written down as silence. Both passes
read the sound through `leveled` (`ops/speech/level.ts`): a gain that brings the loudest peak within 2 s either side up
to −18 dBFS, never lowers anything, raises by at most 30 dB, and moves smoothly from one 32 ms block to the next, so
nothing moves in time and a recording made at a working level is read as it is. It is a function of the samples read
in order, so both passes, and a run resumed, hear the same sound (`RUN_VERSION`: runs of another version are read again).
On the 40 FLEURS sentences as recorded, English went from 75.8 % WER with 29 sentences empty to 12.6 % with none, and
Japanese from 25.8 % CER with 7 empty to 9.6 % with none; Chinese, recorded at −25 to −5 dBFS, stayed at 12.8 %. Pink
noise and hum alone at −40 to −60 dBFS still give no segment. A target of −26 dBFS heard the Japanese at 11.8 % and one
of −12 dBFS changed the Chinese.

<a id="speech-quiet"></a>
**Speech still too quiet after that is said, never written down as silence (#1871).** 30 dB brings speech peaking at
−60 dBFS near enough: on 12 English and 8 Chinese and Japanese FLEURS sentences scaled to peak there, 14.9 % WER, 19.8 %
and 6.2 % CER, against 12.8 %, 17.6 % and 7.6 % at −30 dBFS. At −66 dBFS Chinese is 55 % wrong, and at −72 dBFS half of
the Chinese sentences are not found at all. So where the loudest peak within 2 s stays under −60 dBFS and is not digital
silence, the file is decoded once more and those parts alone, raised by up to 54 dB, are given to the VAD: a second or more
of speech in all becomes the transcript's `quiet`, stretches in seconds of the file where words are missing or wrong. A
recording with no such part is read as before, at no cost. `transcribe` and `transcript` answer `quiet`, `add_captions`
names the files in `too_quiet` when its clips play such a stretch, and the Studio says it with the file's or the
captions' done notice, and in place of "Nobody speaks in it".

The words are not read at that gain. It would find more of them (Chinese at −66 dBFS 31 % wrong instead of 55 %), but
over 250 noises of ESC-50 peaking at −54 dBFS it wrote words nobody said in 18, against 7. Of those noises at −62 dBFS 6
have a second or more taken for quiet speech (insects, coughing, a siren). Quiet speech within 2 s of loud sound is not
raised and not told of: the gain follows the louder one.

<a id="captions"></a>
**Captions are made from a cut, as ordinary texts.** `add_captions` takes the sounds a composition plays (the compiled
list, each with its file, its start and the map from its time to the file's), and puts every word of their transcripts
that is still heard at the time it is heard: an offset, a speed, a freeze or a cut needs no rule of its own, and a word
cut out has no caption. A word belongs to the clip that plays its middle. Lines break at the end of a sentence, at a
pause, where the cut jumped, and at what fits one line. They are plain `<Text>`s on a track of their own on top (a group
in a layer composition), so many are styled at once, an agent edits them in the file, and nothing new is drawn or
exported. People heard at once get a track each.

After another cut they are made again `into` the same track: the texts are replaced, the look of the first is kept, and
the Studio asks first, because words typed over are lost. In the Studio it is on a clip's menu (every picked clip) and a
track's; a file not transcribed yet is transcribed first and the captions follow by themselves, also after a retry of one that
failed. The operation itself
refuses and names such a file, so an agent transcribes it as a job it can follow. `nest_elements` turns the captions'
track into one clip, moved, scaled or given an effect as a whole.

**A subtitle file is placed the same way** (`add_captions` with `subtitles`: `.srt`, `.vtt`, `.ass`, `.ssa`). Its lines are
read in Rust by `craft-captions` (`engine/format/src/captions.rs`, through the format's Wasm, `ops/subtitles.ts`) and
placed as written, one `<Text>` a line, never broken again. With clips named its times are the file's own, so they go
through the clips' maps as a transcript's words do and follow the cut; without, they count from `at` on the
composition's clock. Lines on screen at once get a track each. A `<Text>` has no runs, so italic, bold and underline are
taken out, and an ASS or SSA file's look (styles and override tags: fonts, colours, outlines, positions, moves,
karaoke) is not read: its animation is per-line commands, not keyframes, and half a conversion would look wrong. The
answer's `left_out` says each of these, so a file is never said to have come in whole. A subtitle file beside a video
or sound (same folder and name, as a player looks for one: `talk.srt` or `talk.zh.vtt` beside `talk.mp4`) is what that
file says when it has no transcript (`ops/transcripts.ts` `besideCues`; an empty file, or one that does not read, counts as
none, so the recording is transcribed as usual): `transcribe` answers its lines at once
(`by: subtitles`) and transcribes only with `replace`, `transcript` reads them with their times (a line is one entry,
as the file gives no finer times), the library marks the file as written down (one pass over
`media/`, each file looked up once in its folder's table of subtitle names, as it runs on every listing), and `add_captions` without `subtitles`
captions it from those lines, as written, following the cut. `export_captions` writes a
captions track (or group) back out as `.srt` or `.vtt` to upload beside the film; a round trip gives the same texts and
frames. In the Studio a subtitle file carried from the library, or from the computer, and let go on the timeline is
placed this way: let go on a clip that is heard, its lines follow that clip's cut (`elements`); elsewhere they start
where it was let go (`at`); the notice says when the file's own look was left behind. A captions track's menu has
导出字幕文件 with SRT and WebVTT, delivered as any export is (saved in `out/` on the desktop, downloaded on the web).

Each caption keeps its own look, and `apply_look` gives one caption's look to more of them in one write and one undo
step, as a slide transition is set on one slide and applied to the rest: the texts named, its track (its group in a
layer composition), every track of only texts in its composition, or, for a font and the like, the attributes named on
every text in the project. A look is every attribute but the words, the clock, the name, the switches and the parent, so an
entrance (split, stagger, unit keyframes counted from each text's own start) moves with it. A locked text is passed over
and named, and refused when named on its own. In the Studio it is 套用外观到 on a text clip's menu, each scope with how
many texts it reaches; the font for the whole project asks first, with how many texts in how many compositions.

Why: a caption element that read the transcript as it drew would follow the cut by itself, but one line could not be
corrected, moved or styled, and an agent could not see its words in the file.

Enforced by: `test/captions.test.ts`, `test/add-captions.test.ts`, `test/apply-look.test.ts`, `test/tsx-nest.test.ts`, `studio/test/captions.test.tsx`, `studio/test/subtitle-drop.test.tsx`, `studio/test/apply-look.test.tsx`,
`engine/format/src/captions.rs` (its tests).

<a id="loudness"></a>

## 8. Loudness is measured once and written on the composition

A composition's mix is brought to a loudness target the way editors do it in DaVinci Resolve (Normalize Audio Levels)
and Premiere (Auto Match): measure once, write a gain, hear it at once, touch it again only after the sound changes.
`normalize_loudness` (the Studio's 标准化 button in the export dialog) mixes the composition, measures it to ITU-R
BS.1770-5 / EBU R128 (integrated, LRA per EBU Tech 3342, true peak at 4× oversampling, max momentary and short-term;
the `ebur128` crate, MIT, pure Rust) and writes three attributes on `<Composition>`: `loudnessGain` (dB),
`truePeak` (the ceiling, dBTP) and `loudness`, the integrated loudness reached. Writing what was reached rather than the
target keeps a gain capped at +20 dB from reading as drift later. `measure_loudness` measures the mix through what is
written and reports drift when it is more than 1 LU from `loudness`, which is the hint to press again after the sound
changed. `off` removes the three attributes.

The export dialog measures each normalized composition when it opens and says when it has drifted, with the loudness
now and the one it was brought to.

A sound can be brought to a level alone as well: `normalize_loudness` with `elements` measures each named `<Audio>` (or
a `<Video>`'s own sound) as it plays there, over the stretch it is heard, and scales its `volume` (every key of a keyed
volume by the one gain, so its shape stays), which is how dialogue clips are matched to one level before the mix is
normalized. No limiter holds a single sound, so its gain stops where its true peak meets the ceiling, and says so.

Presets: streaming −14 LUFS / −1 dBTP (Spotify, YouTube), Apple −16 / −1, podcast −16 / −1, broadcast −23 / −1 (EBU
R128), ATSC A/85 −24 / −2. Below 128 kbps the ceiling drops a further 1 dB, since lossy encoding adds inter-sample
peaks.

The gain and ceiling form the composition's master (`sounds::Master`, on the sound track beside its sounds), applied
after the mix and before the listening volume everywhere the track is heard. The ceiling is held by one look-ahead
limiter (`engine/src/loudness.rs`, 3 ms look-ahead, 100 ms release): each frame's gain need comes from 4× oversampled
peaks, a sliding minimum over the look-ahead and a box average in front of it never let the gain exceed the need, so
no true peak passes the ceiling. It runs frame by frame, so the native preview (cpal, studio/ext/moga-native) and the
engine's mix for export and the web version's export run the same code and the same samples, delayed by its look-ahead.
Normalizing loops up to four times, adding back what the limiter took, so a loud target still lands within 0.5 LU.

Two places approximate it. The browser tab's live preview (runtime/sound.ts) plays through a GainNode and a
DynamicsCompressor at the ceiling (ratio 20, 3 ms attack, 100 ms release), which holds sample peaks rather than true
peaks; the export from the same tab uses the engine's limiter. The ffmpeg fallback mix (no engine) applies the gain
with `volume` and the ceiling with `alimiter`, and measures with ffmpeg's `ebur128` filter.

**A mix holds what is heard now, not the film** (#3043). `moga-gpu --mix` read every sound's file whole and held the
whole mix beside them: 23 MB for each minute of every file, so a film of 10 s with a recording of 30 minutes took
1.3 GB. The mixer (`engine/src/mix.rs` `Mixer`) now gives the mix a stretch at a time, and the master and the meter
take it as it comes (`loudness.rs` `Mastering`, `Meter`). While a sound is heard it holds the block of its file being
read (64 KB; four of them at another speed) and its effects' delay lines, charged to the process's ledger; before and
after, nothing. A film of 30 minutes and one of two hours each take 14 MB in all, in the time they took before, and every
sample is the same to the bit. Only the meter keeps anything for the length: 8 bytes for each 100 ms, which its gates
read at the end. `normalize` reads the mix once for each pass, from a file beside its output. A WAVE's header still
counts in 32 bits, so a mix over 3 h 6 min is refused, before anything is mixed. Enforced by
`a_monkeys_mix_is_the_same_to_the_bit_however_it_is_cut`, which holds it to the mix worked out all at once.

<a id="sound-effects"></a>

## 9. A sound's effects are nodes inside it, run by the engine wherever it is heard

A sound is changed as a picture is: by nodes inside its layer. `<HighPass>`, `<LowPass>`, `<Eq>` (one band: peak,
lowShelf, highShelf or notch), `<Compressor>`, `<Gate>`, `<DeEsser>`, `<DeHum>`, `<Limiter>` and `<Reverb>` are written inside an
`<Audio>` or a `<Video>` (for its own sound) and run on its samples in the order written, before its volume and fades,
as a channel strip's inserts come before its fader. They are written in Rust in the engine (`engine/src/effects.rs`), and
the same code runs in every place the sound is heard: the engine's mix for a render, the native preview a buffer at a
time (studio/ext/moga-native), and the browser through the engine's Wasm build a window at a time (runtime/engine-sound.ts,
as a sound at another speed is). No plugin host is involved.

Each effect's values, with their names, ranges, units and defaults, are one table (`engine/format/src/sound_effects.rs`)
that the format checks a node against (an unknown value, one out of range, or keys on a value that holds one for the
whole sound are refused) and that `list_sound_effects` answers in the fields of a Web Audio Modules parameter
descriptor, so an agent reads them as a plugin host reads a plugin's. Nothing depends on WAM. A value is keyed like any
node's (`set_param` on the effect's id); the track samples a keyed one 60 times a second, and a filter takes its
coefficients again every 32 samples while one moves.

The filters are the Audio EQ Cookbook's second-order sections (Butterworth for the high- and low-pass, 12 dB/oct a
section). The dynamics follow a stereo-linked peak level smoothed by attack and release (a feed-forward design, as in
Giannoulis, Massberg and Reiss 2012); the compressor has a soft knee and makeup gain; the gate holds open for `hold`
after the level falls; the de-esser turns a high shelf down by as much as the band above its frequency passes its
threshold (a dynamic EQ, so the rest of the voice is untouched); de-hum notches the mains frequency and its harmonics.
The limiter is the master's true-peak limiter, so a sound with one is late by its look-ahead, which the mixer reads
ahead for: nothing moves later. The reverb is Freeverb's design (Jezar at Dreampoint, public domain: eight damped
feedback combs into four all-passes per side, the right side's delays a little longer), its lengths taken to 48 kHz;
`size` sets the combs' feedback, `damping` their low-pass, `width` how much each side hears the other, `mix` the share
of the room, and `predelay` how long before the room answers. Its tail rings on past the end of its sound, as a
channel's reverb insert does in a mixer: the sound is heard for as long again as its largest room takes to fall 80 dB
after its pre-delay (`ring` in engine/format sound_effects.rs, which the track writes on the sound as `tail`), at the
level it ended with, so a fade-out fades the room with it. The export's mix, the native preview and the browser's all
play that long.

A preview starts in the middle of a sound: a window in the browser, a seek natively. Each runs the sound's effects from
a second before (`PREROLL`), or, with a reverb, as long before as its room takes to fall 80 dB (`preroll`: some 9 s for
the largest), so a filter's ring and a compressor's release are as the whole mix has them there; tests
hold a window and a seek to the whole mix within 1e-4. A mix without the engine (the ffmpeg fallback) refuses a sound
with effects rather than leave them out.

<a id="voice-effects"></a>

**Effects that change how a voice sounds, for a line that should stand out.** A talking-head edit often makes one line
funny or loud: higher, lower, a robot, over a telephone or a megaphone, echoing. These are four more effects of the same
chain (`engine/src/voice.rs`), so they are keyed, previewed and rendered as the others: `<PitchShift>` moves the pitch
by `semitones` (±24) and keeps the speed, by the studio harmonizer's delay-line design (two heads sweeping a 40 ms
window, faded in and out with sin², each lined up with the other by correlation over 10 ms when it starts again, as
WSOLA lines grains up, so they do not cancel); it moves formants with the pitch, which is the chipmunk or giant voice
wanted here, and costs two reads a frame. `<RingModulator>` multiplies the sound by a sine at `frequency` (the Daleks'
30 Hz robot). `<Echo>` repeats it `time` later, each `feedback` as loud, and rings on past the sound's end as a reverb
does (`ring`). `<Distortion>` drives it `drive` dB into a tanh soft clip, brought back down by half the drive. A
telephone or a megaphone is the band a cheap speaker passes (`<HighPass>` and `<LowPass>`, 24 dB/oct) with a
distortion; `add_sound_effect` lists these recipes. To change one line, the sound is split there first, so only that
piece carries them. A formant-keeping shift (a voice an octave up that is still a person) and a vocoder's robot need a
spectral model and are left for later.

**Picked by name, on the clip, without a mixer panel or a wire.** Most people want a voice, not a recipe, so the six
voices (chipmunk, giant, robot, telephone, megaphone, a hall's echo) are named once, in `core/voice-presets.ts`, and put
on a sound in one edit, one undo: `add_voice_preset` for an agent, a clip's right-click menu (变声, and 添加音效 for any one
effect) in the timeline and in the tab column for a person (`studio/features/sound-menu.ts`). A sound-wave button on the clip's row in
the tab column, for a person who does not know the menu is there (`effect-add.tsx`), opens the palette on the sound
cards instead (`palette-sounds.ts`, 2026-12-20 for VeReach: a name alone does not say what an effect sounds like): each
voice, and each effect with values a person hears (`core/sound-presets.ts`: a low-pass at its 12 kHz default changes
little), plays one test sound as it is and with the effect, mixed by the engine itself (`scripts/sound-previews.ts`), so
what is heard is what is added. Enter adds the card to the clip, a card dragged onto a clip adds it there, and the
effects that mend a sound (gate, de-esser, de-hum, limiter, noise reduction) stay in the menu: on a clean sample they
have nothing to hear. What a person then tunes is
the clip's own rows: each effect under its clip, as a layer's nodes are under it, opened on every value it turns at
its default, with the range and unit of its table as a slider, a keyframe button where it keys, and a menu that takes
it away. There is no separate mixer: a sound's effects belong to the clip, as its volume does, and a line made funny is
a clip split off and given a voice, its values keyed like any other property. Agents and people read the same table
(`list_sound_effects`), so an effect added to the engine reaches the menu, the rows and the agent with nothing copied.

<a id="denoise"></a>

## 10. Noise is taken out once for a whole file, by a speech model

`<Denoise>` takes a voice's noise out with a model trained on speech: DeepFilterNet3 (Schröter, Escalante-B., Rosenkranz
and Maier 2023; MIT or Apache-2.0, code and weights), a full-band deep filter that keeps a voice's highs, by default;
or RNNoise (Valin 2018, BSD-3-Clause), a small recurrent network, as the light one. Both run in Rust on the CPU:
DeepFilterNet3 through tract (`deep-filter-rt`, its inference with current dependencies), RNNoise through
`nnnoiseless`, in `moga-denoise` (engine/denoise), a program apart from moga-gpu so the engine and the app's two builds
of it carry no model runtime.

It is not run as the sound plays. A model looks ahead (DeepFilterNet3 30 ms, RNNoise 10 ms) and costs far more than a
filter, and a voice's noise does not change from one preview to the next, so it is worked out once on the conformed
sound and kept beside it (`out/footage/<file>.pcm/denoise-<model>-<reduce>.f32`, in the footage cache's budget), its
delay taken off so it lines up with the file, as iZotope RX and Resolve's Voice Isolation render a clip before it is
mixed. Everything that mixes the sound reads those samples: a render and the loudness meter (ops/denoise.ts
`soundSamples`), the native preview and the desktop Studio's browser preview through the stage server
(`/sound?src=…&denoise=<model>:<reduce>`). So it comes first in a sound, before the effects that run as it plays; the
format refuses it elsewhere. `reduce` (dB) limits how far anything is lowered, keeping that share of the input, which
sounds less processed than taking all of it. DeepFilterNet3's ONNX files (8 MB, pinned by size and sha256) are
fetched the first time it runs, from MOGA's copy of upstream's bytes on download.trymoga.app, into `<home>/denoise/`;
RNNoise is built into the program. The web version runs the same Rust in the tab (below).

**A long file is never held whole, and runs on the cores it is lent.** The program reads and writes a second at a
time, so it holds its model and a few seconds of sound whatever the file's length. It takes the file out in blocks of
5 minutes, each run in from 2 s before its start with a fresh model (so it sounds there as mid-file) and faded into the
next over 10 ms, on as many threads as the caller lends it (`--threads`); the blocks are the file's, not the cores',
so the result is the same, byte for byte, on any computer and any count. A block's frames are written in place, and
it is done once its seam frames are kept aside (`<out>.part.seams/<k>`), so a run that is stopped picks up from the
blocks it finished. A block whose two channels are the same throughout (a mono recording conformed to stereo) runs
the model once for both: the same result, at half the work for RNNoise and two thirds for DeepFilterNet3, which
batches its channels. Blocks of a minute ran a fresh model too often: DeepFilterNet3 takes tens of seconds to lower
the quietest stretches as far as it does mid-file (their lowest tenth 4 dB higher over a 10-minute file), and running
in from 10 s instead of 2 did not close that; at 5 minutes the file's quietest stretches end where one pass leaves
them (−61.9 against −62.6 dB). On this container (4 cores) a 10-minute stereo recording with noise took:

|                | One pass (before) | Mono-alike channels run once | Blocks, 2 threads |
| -------------- | ----------------- | ---------------------------- | ----------------- |
| DeepFilterNet3 | 44.5 s, 47 MB     | 32.5 s                       | 23.2 s, 72 MB     |
| RNNoise        | 7.0 s, 13 MB      | 3.6 s                        | 3.6 s, 14 MB      |

**It is a job, lent memory and threads by who waits on it (ops/denoise-job.ts, docs/decisions/resources.md).** A
render, an export's mix and the loudness meter need the sound now: they borrow its memory as part of that work
(`asked`) and take no place in the heavy-job queue, which a render holds. A preview does not wait: the stage server's
`/sound` answers the sound as recorded (as long, frame for frame) with `x-moga-denoise: making`, and starts the job
in the queue proxies and transcriptions share (`later`), so it never starts during a render or a gesture and gives
its memory back when a more pressing borrowing asks, stopping after the block it is on. The native preview asks again
every 2 s and reads its windows again once it is done; the browser preview fetches it again 3 s on. A render that
comes to need a sound a preview's job is working on waits on that job, which from then on is the render's. The
program runs below the Studio in priority, its threads lowered as the engine's decoders are (engine/cpu, shared by
both), and is given two threads, what a job of that queue is counted for, until #2103 sizes it from the device's
share.

**The web version takes it out in the tab, the same way (web/src/denoise-job.ts).** The tab decodes a sound itself
(web/src/sound-decode.ts, WebCodecs through mediabunny, as the speech model reads it) a stretch at a time into browser
storage, never whole in memory (an hour is 1.4 GB), and its stage server answers `/sound` from there as the desktop's
does. The denoiser's Wasm build (engine/denoise/pkg, `node scripts/engine-wasm.ts denoise`, its matrix kernels in Wasm
SIMD) runs in a worker of its own, so MOGA's worker, which answers the Studio and the stage, is never held while a
network works; MOGA's worker reads the conformed sound a second at a time, hands it over, and writes what comes back in
place in browser storage, block by block as the program does, and lets the worker go a minute after its last run. A
tab has no processes or proxies to share the computer with, so there are no accounts: one sound at a time, in the
order asked. The samples are moga-denoise's to float rounding (below −90 dB, test/web-denoise.test.ts), the preview
plays the sound as recorded until they are done, and the tab's export mixes them as the desktop's does. The Wasm is
fetched the first time a sound is taken out (4.6 MB compressed), and DeepFilterNet3's files are kept in the browser's
cache (`moga-denoise`). On this container, in Node's V8 on one thread, a 10-minute stereo recording took 110 s with
DeepFilterNet3 (2.5× the program's one pass, a second's work at most 0.26 s) and 7.5 s with RNNoise.

<a id="ducking"></a>

## 11. Music ducked under speech is written into its volume

`duck_music` lowers music while someone speaks by writing keys into the music's own `volume`, not by a sidechain that
runs while it plays. A mix is balanced once and then left alone, so the dip is a curve a person sees on the timeline,
moves a key of, and hears the same in the preview and every render, as Premiere's Auto Ducking and Resolve's
Fairlight ducking write keyframes. Where the voice speaks comes from its transcript's segments when it has one, or from
its level: the stretches above half way between its noise floor and its speech (core/quiet.ts, as `find_silence`
finds pauses), pauses under 0.3 s joined and clicks under 0.1 s left out. The music goes down `by` dB (default −12)
over `attack` (0.15 s) ending where speech starts, stays down `hold` (0.3 s) after it stops, and comes back up over
`release` (0.4 s); speech closer than a full fall and rise stays under one dip, so the music does not pump in short
pauses (core/duck.ts).

The dip multiplies the volume the music had, key by key, so a fade or swell under it is kept. That volume is kept in
`duckedFrom` on the element, which nothing plays: ducking again (another depth, another voice) starts from it rather
than dipping a dip, and `off` puts it back. The keys are written on the clock the volume is read on, the music's
parent's: the compiled sound carries that clock's film second at 0 (`clock`), and a sound at another speed is refused
until the dip is laid along its time map.

## Ownership

- This work owns `engine/src/media`, `engine/src/encode`, `engine/src/apple_surface.rs`, `engine/src/pictures.wgsl`
  and the picture path in `gpu.rs` (`Kind::Picture`, its textures), `moga-media`, `media-check.ts`,
  `encode-compare.ts`, and `ops/render.ts`'s engine route.
- The engine work owns everything else in `engine/` and how its window enters the Studio.
- The live-or-bake work owns the baked frames' file (`ops/preview-rgba.ts`, MOG2).
- Frame time (section 5) is this work's on both sides: `engine/format/src/time.rs`, `still_frames`, and in TypeScript
  `framesOf`, compile's `toFrames` and `fps` in the schema; the time evaluation work uses them. Its rule for read-ahead, which the engine
  mirrors: keep a running average of how long one read takes, and while playing start reads only for frames at least
  that far ahead of the playhead; drop reads for frames the playhead has passed.

## Backlog (in order)

1. ~~Zero-copy decode on Apple~~ (section 2).
2. ~~**Sound in export.**~~ Mixed by the engine and put beside the finished picture by ffmpeg
   ([gpu-engine.md](gpu-engine.md), "Sound beside the picture").
3. ~~**`render` through the engine**~~ (section 4, opt-in) ~~and the CRF to Quality mapping~~. Measured on the Mac
   mini at 1080p60 over `examples/sample` el-ch1..3 and the transitions slideshow (transitions removed), each against a
   lossless reference: the Quality whose VMAF equals libx264's at CRF 16 to 32 lies on Q = 1.077 − 0.021·CRF within
   0.009, so final (CRF 18) is 0.70 as before and draft (CRF 26) drops from 0.60 to 0.53, about 25 % fewer bytes at
   the same fidelity. At equal VMAF VideoToolbox spends about 20 % more bytes than libx264 (27 % on the el films); that
   is the encoder, not the mapping. Oddities seen: the slideshow at Quality 0.33 to 0.35 writes a file larger than at
   0.75, and its PSNR sticks near 55 dB from 0.55 to 0.65 (a few poorly coded frames) while VMAF stays smooth.
4. ~~**Decode ahead**~~ (section 3): exports draw the same frames, byte for byte, as before.
5. ~~**Pre-roll cuts**~~ (section 3): the preview asks for a clip's first frames a second before it comes into view, so a cut never waits on a seek.
6. **Windows hardware encode** (done, zero-copy included): `encode/windows.rs` writes H.264 or HEVC (Main, Main 10
   for HDR10) through Media Foundation's sink writer and the GPU's own MFT (NVIDIA's on BEAR-PC),
   in every colour space a video is written in: Display P3 is tagged P3-D65 (`MFVideoPrimaries_Display_P3`, 13, newer
   than the bindings) with BT.709's curve and matrix, as Apple writes it (until #1525 it fell to libx264/libx265). The
   sink writer puts those tags in `colr`, but NVIDIA's MFTs write their own VUI and leave P3's primaries and HLG's
   transfer 0 (reserved), which players read first: every finished file's SPS colour description is set in place to
   its colour space's codes (`encode/vui.rs`, H.264 and HEVC);
   a computer with only Microsoft's software encoder is left to ffmpeg. The CRF maps to the MFT's quality (0 to 100) by
   q = 128 − 3.4·CRF, fitted on BEAR-PC against libx264 by VMAF (within 0.9 VMAF and 8 % of its bytes, CRF 14 to 28);
   VideoToolbox's line spent 1.9× the bytes there. The sink writer's own index-first option fails the file, so the index
   is moved in front afterwards (`encode/faststart.rs`), with HDR10's static metadata (`mdcv`, `clli`) added to the HEVC
   entry, which Media Foundation's encoders do not write. Exports that read planes back keep three copies in flight
   (`encode/readback.rs`): the GPU works on while the encoder takes a frame. On BEAR-PC (RTX 3090) a 4 s motion film
   exports at about 328 fps (libx264 224) and a 10 s film of 1080p cuts at 82 (libx264 72); the 27 to 77 fps swing first
   seen on the cuts was the computer's load, not NVENC (20 quiet runs held 71 to 80). Where the cuts' time goes
   (`moga-gpu --json` stages): uploading each decoded 8 MB BGRA frame (`write_texture`, 3 ms), then the encoder's
   submit (3.5 ms). Clips now decode into buffers of frames let go (`Pool`): a new 8 MB buffer a frame, freed on the
   drawing thread, had cost it 1.7 ms, and a cut's longest wait in the preview fell from 21 to 13 ms. Zero-copy encode
   (#2239): where wgpu's device is on the decoders' GPU, the planes are D3D11 textures of the decoders' device, shared
   by NT handle and opened by wgpu (Vulkan or D3D12) for writing, as decoded frames are opened for reading; a compute
   shader there copies them, code value for code value, into an NV12 or P010 texture from Media Foundation's sample
   allocator, and the sink writer, given the same DXGI device manager, hands that to the MFT (`encode/d3d11.rs`). Three
   pairs of planes are in flight, as with the copies back; each side waits for the other on the CPU (wgpu's submission
   before the pack, a D3D11 fence before wgpu writes a pair again). Before, a 4K frame spent 3.2 to 3.6 ms copying the
   planes into the sink writer's memory buffer, 85 to 90 % of its submit. On BEAR-PC (RTX 3090, Vulkan, 300 frames,
   medians of 3 alternated runs) the motion film exports at 533 fps against 408 read back (1080p H.264), 771 against
   520 (HEVC), 154 against 121 (4K H.264) and 232 against 161 (4K HEVC); the decoded frames are the same, bit for bit
   (the files differ in 6 bytes of the MP4 header, its creation times by their place). 4K H.264 now keeps NVENC at about 95 %, its ceiling, and the
   export's CPU time halved. The film of cuts barely moves (157 against 151 fps): its frames wait on decoding and
   seeks. Read back remains for a renderer on another GPU or one that cannot open shared textures, an input format the
   GPU cannot write by compute shader, and `MOGA_ZERO_COPY=off`. Next, by the numbers: decode to NV12 (3 MB
   instead of 8 to upload, no CPU colour conversion in Media Foundation) and convert on the GPU.
7. **Hardware first on Linux and Windows decode.** The rule everywhere: the platform's hardware decoder and encoder
   first, software only for what the hardware cannot do. On Linux (measured on a Dell G15: i7-11800H, RTX 3060,
   ffmpeg 8.0.1) the ffmpeg process could not get there: every seek started a process, 150 ms in software and 400 to
   550 ms with CUDA or VA-API, which set up their device in each one, so an export of a film of cuts fell from 66 to
   47 fps with NVDEC though its CPU fell from 900 % to 360 %, and VA-API hung with three clips seeking at once. One
   NVDEC stream also decodes slower than eight cores (1080p 550 against 850 fps): the hardware's gain is the CPU it
   leaves to the encoder, and it pays only with a decoder kept open. So Linux decodes in process (`libav.rs`, the
   `libav` feature, linking the system's libavcodec): a demuxer and decoder kept open a clip, a seek a jump to the key
   frame before (open 134 → 17 ms, a shuffled seek's median 123 → 71 ms in the cloud container, software), and one
   hardware device for the process shared by every clip, CUDA where NVIDIA's driver is loaded and VA-API elsewhere
   (`MOGA_HWDEC=cuda|vaapi|off`), six regular sessions and up to three for preview cuts. Frames are copied back as NV12, or P010 for 10 bits (what WeftCut ships; FilmCraft reads VA-API pictures back too, and neither imports them
   into the GPU yet): VA-API on Intel and AMD, NVDEC on NVIDIA, for 8-bit H.264 and HEVC (Main 10 where the GPU has
   it); AV1, VP9, H.264 High 10 and 4:2:2 stay in software. Encode tries NVENC, then VA-API, then libx264 (`encode/ffmpeg.rs`, still one ffmpeg process an export, which costs
   nothing measurable): on the G15 a film of cuts exports at 129 fps with NVENC against 121 with libx264, on about one
   core instead of five and a half, and HEVC at 126 against libx265's 38. NVENC's cq is fitted to x264's and x265's
   CRF by VMAF (cq = 5.86 + 0.954·CRF for H.264, 1.73 + 1.029·CRF for HEVC), with its own rate ceiling lifted (left
   unset it capped HEVC at about 10 Mbps, 7 dB under x265 at CRF 18). VA-API encode is not yet measured (#1211). Lessons from
   both: a decoder that fails mid-clip hands over to software (FilmCraft's `HybridDecoder`); a probe can promise more
   than the driver does, so a failed open retries in software; VA-API copy-back needs libva 2.21 or later; render-node
   numbers change between boots, so enumerate them; a test passes only when it confirms the hardware lane really
   engaged. Windows decodes on the GPU too (`media/windows.rs`): the source reader is handed a DXGI device manager over
   one D3D11 device the process shares, made on a thread of its own as the backend is (190 ms on BEAR-PC), and each
   NV12 frame is copied from the decoder's texture into one the CPU maps (0.8 ms at 1080p; locking the sample's buffer
   took 7). A frame counts as hardware only from a texture bound to the decoder: Media Foundation decodes a clip DXVA
   refuses (5120×2880 H.264 on the RTX 3090) in software and still hands it over as a texture, so such a clip, one
   whose decoder fails, and one put out as RGB32 (turned, or full range) decode in software as before; six regular
   sessions plus up to three for preview cuts, `MOGA_HWDEC=off` for none. On BEAR-PC the film of cuts exports at 150 to 156 fps
   against 131 to 140, on 1.3 to 1.5 cores instead of 4.3 to 4.9, the file byte for byte the same; the preview plays
   it at 120 fps with a cut's p95 wait unchanged at 2.1 ms, on half a core instead of 1.3. A shuffled seek in a 1080p
   clip is slower on the GPU (p90 80 ms against 66), in 4K faster (median 95 against 120). Zero-copy on Linux (a
   dmabuf imported into Vulkan) waits for the same wgpu-hal import Android needs.
8. **Integer ticks and fractional frame rates** (section 5): done but for evaluation taking (frame, rate), which is the
   time evaluation work's. Apple exports carry a timecode track from 00:00:00:00, drop-frame at NTSC rates, as the
   ffmpeg path does: AVAssetWriter writes it into a .mov; into an .mp4, which it refuses one, `encode/timecode.rs` adds
   it after the file is written, laid out as ffmpeg's muxer writes it.
9. **Smaller fixes**: ~~Media Foundation's slow open~~ (`moga-media`'s open, BEAR-PC, a cold process: 110 to 180 ms
   down to 52 to 84 in software). Most of it was Media Foundation's own first use in a process, loading the source,
   the decoder and the video processor; the reader now asks for NV12 or RGB32 once, from the stored type, instead of
   RGB32 and then NV12 (the video processor loaded and set up for nothing: 80 to 130 ms), and reads the samples'
   times on a second thread while the decoder is set up. What is left is Media Foundation's: about 25 ms to make the
   first reader, the decoder's first set-up, and the sample scan, which reads the whole file (about 1 ms a MB: 10 ms
   for 10 s of 1080p, 250 to 450 ms for two minutes) and could read the MP4 index instead. On the GPU a cold process
   also waits for the D3D11 device, unless the backend was made long enough before (a player or an export is).
   ~~Mipmaps for footage drawn much smaller than its size~~ (a picture drawn at under half its size gets a mip chain,
   area-averaged, and is sampled at the level two texels to a pixel; at half its size or more nothing changes);
   ~~a colour reference for AVFoundation against
   ffmpeg~~ (done, #1256): AVFoundation turned every frame into BGRA its own way (its matrix guessed for an untagged
   clip, BT.709 from 720 lines where ffmpeg takes BT.601; its own chroma filter and range handling). It now reads the
   decoder's own planes (losslessly compressed ones asked for plain) and the GPU turns them into RGB with the clip's
   tagged matrix, untagged BT.601 as ffmpeg (a ProRes clip's matrix from its frame header, as ffmpeg reads it):
   8-bit 4:2:0 in limited range as `Layout::Nv12`, the ffmpeg backend's planes and sums; any other depth, range or
   subsampling as RGBA with its chroma spread as swscale spreads it, which is what the ffmpeg backend sends for those.
   That was first swscale's default (a pair of pixels sharing a value), the one in the table. The ffmpeg backend then
   went over to chroma at full resolution (`full_chroma_int`, 5bc60cc8d) while this one stayed, and the two were 29–32 dB
   apart on the test pattern (#2139); both now filter it at every pixel, bicubic, sited as the clip's tags say
   (`yuv::Chroma::Bicubic`): worst frame by `media-check.ts --against ffmpeg` 63.1 dB for ProRes, 77.5 for HEVC Main 10
   and 73.7 for full range, the rest exact as before; PQ and HLG HEVC 53 dB in the tests. Worst frame
   on the Mac mini (M2 Pro), `moga-media` over 60–240 stills, against ffmpeg's stills and against the ffmpeg backend
   (`--against ffmpeg`, both turned into RGB as the engine turns them; `engine/media-check.ts --against ffmpeg`), and a
   frame drawn into an sRGB frame by `moga-gpu` with each backend:

   | clip (640–1920 wide, testsrc2)        | before: stills | before: drawn vs ffmpeg | after: layout | after: stills | after: vs ffmpeg | after: drawn |
   | ------------------------------------- | -------------- | ----------------------- | ------------- | ------------- | ---------------- | ------------ |
   | H.264 BT.709, B-frames (`h264-30`)    | 27.4           | 32.7                    | NV12 BT.709   | 30.1          | exact            | exact        |
   | H.264 BT.709, 24 fps (`h264-24`)      | 26.6           | 32.0                    | NV12 BT.709   | 29.5          | exact            | exact        |
   | HEVC BT.709 1080p (`hevc-60`)         | 29.6           | 34.6                    | NV12 BT.709   | 32.3          | exact            | exact        |
   | ProRes 422 10-bit (`prores-25`)       | 29.5           | 31.1                    | RGBA          | 45.2          | 45.2             | 46.5         |
   | phone video on its side (`turned-30`) | 25.9           | 30.9                    | NV12 BT.709   | 28.7          | exact            | exact        |
   | HEVC Main 10 SDR (`hevc10-30`)        | 31.2           | 32.7                    | RGBA          | 45.6          | 45.6             | 46.9         |
   | H.264 full range (`full-30`)          | 28.3           | 29.9                    | RGBA          | 57.7          | 57.7             | 59.0         |
   | H.264 untagged 720p (`untagged-30`)   | 22.9           | 24.9                    | NV12 BT.601   | 31.4          | exact            | exact        |

   The 28–32 dB left against ffmpeg's stills is the engine's own chroma filter for NV12 (bilinear on the GPU, on every
   platform) against swscale's on the test pattern's sharp coloured edges; the ffmpeg backend's NV12 is as far. A
   1080p HEVC clip draws at 569 frames/s with `--repeat` (395 before: AVFoundation's BGRA conversion is gone), and a
   seek is 5–13 ms (7–20 before).

10. **The engine's own working colour space.** The engine writes BT.709 at TV range, tagged in full; the Chromium route
    (full-range BT.601, untagged) is left as it is, since export leaves Chromium. Beyond Chromium's 8-bit sRGB capture,
    the engine can blend in linear light (gradients, transparency and blur without the grey dip), draw in Display P3,
    and write 10-bit HDR (BT.2020 PQ or HLG, in HEVC or ProRes), with footage converted from its own tags. It changes
    how films look, so preview and export switch together on the wgpu line.
11. **Later, with mobile**: MediaCodec decode and encode on Android, the iOS app's use of the Apple backends.
12. **Linux packages** (#1257; the owner's call, 2026-12-13): a person installs MOGA and configures nothing.
    - **Done: the app carries its own FFmpeg.** `scripts/linux-ffmpeg.sh` builds FFmpeg and what it links from pinned
      sources under the LGPL, with NVDEC, NVENC and VA-API and no x264 or x265 (CI job `linux-ffmpeg`). `moga-gpu` and
      the Studio link its decoders (`libav-static`), and `bin/ffmpeg` is the same build. NVIDIA's libcuda and libnvcuvid
      are opened at run time and need driver 470 or later; Intel and AMD go through the VA-API driver of the system's
      Mesa or intel-media-driver, looked for where Debian, Fedora and Arch put it. With no device, an old driver or a
      failure, software. A driver updated but not yet loaded (NVML "version mismatch") says to restart and decodes in
      software meanwhile.
    - **H.264 with no GPU encoder is OpenH264's**, chosen by asking the ffmpeg which encoders it has, so a system
      ffmpeg with x264 still uses that. OpenH264 has no constant quality: its quantizer is held instead, at
      `1.2 × CRF − 4.5`, fitted to x264's VMAF on four 1080p clips, for 1.1 to 1.6 times the bytes (0.3 to 0.7 on a
      noisy one). It takes no picture over 4096×2304 (9,437,184 pixels in
      whole 16×16 blocks, any shape), so such an export stops first and says to use a smaller size. H.265 needs a GPU encoder and says so.
    - **Next**, in order: an AppImage on GitHub Releases behind the Studio's own updater (0008-studio-updates.md); then a
      signed apt repository (.deb from CI, updates left to apt, the in-app updater off); then Flathub.
