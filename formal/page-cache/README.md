# Page textures

Run `node formal/page-cache/check.mjs` with Node and Java.

- `PageTextures` follows the target keys (a texture, or the page server's memory) held in `engine/src/outside/cache.rs` through one or two asks per frame. It assumes each target has one unchanged name in that frame and the writer owns its copy at frame end. `Retained` holds the keys into idle. `Early` drops them before the second ask.
- `PageTargets` follows a browser shared by a bake and two preview targets in `engine/src/outside/cef.rs`. It checks that a preview reporting a fresh frame has written that frame into its own target. `MarkerOnly` reuses another target's marker. A successful repaint is one step here. Scheduling, failed paints and actual pixels are outside this model.

The Rust cache tests exercise randomized frame batches, into textures and into memory, and read the pixels.
The CEF test in `engine/tests/outside_cef.rs` asks a real browser for the
same picture after a bake and two target changes.

The page server in `server/pages.ts` releases an idle browser after all
requests finish. `PageIdle` covers two clients and shutdown. Its controls
leave an old timer armed, arm while another client is waiting, or never
retire an idle server. The relay monkey test in `test/pages-relay.test.ts`
uses a virtual clock and also checks overlapping retirement and restart.

`PageWarm` plays a film from its kept frames, which asks for no page, against
that release: its pages are asked for now and then all the same, so an edit
finds them open, and at rest the browser still goes. `NeverAsked` leaves them
to the timer, and `AskedLate` asks less often than it waits.

`PageShown` edits a composition, or moves its playhead, while a page draws.
The page goes on showing its last picture, which is never taken for the new
one. `Cleared` empties the page until the new one comes and `OldTaken` keeps
the old one as if it were right. A page whose size changed is outside it.

`ExactDraw` models the first page error in a three-frame export in
`engine/src/bin/moga-gpu.rs`. `Deferred` allows a failed frame into readback
or encoding. The CEF test `a_failed_page_stops_the_encode_at_its_first_bad_frame`
checks the named error and the absence of a successful encode report.

`PageDrain` models normal EOF on Windows with a writer running behind
acknowledged bakes. `DropPending` exits while frames are still queued.
It assumes successful writes, room for the files and no forced kill.
The texture monkey checks distinct names before dropping the cache, and
the CEF integration test checks the directory after the server exits.

`PageEdit` follows a page's files edited, and edited back, before, while and after its browser opens it and draws.
A frame shows the files as they are when nothing changed while it was drawn, and one kept is what its name says.
`KeptOpen` does not tell the browser of an edit, so it goes on showing the page it opened. `NamedBefore` keeps a
frame without looking at the files again once it is drawn. `OpenAfter` looks, but leaves the page open that may have
been read in between. Files edited and edited back within one drawing are outside it.
`page_edit_monkey_never_shows_or_keeps_the_page_as_it_was` in `engine/src/outside/cache.rs` runs the same steps on the
code.

`BrowserStart` covers the first cache miss, successful and failed browser
starts, and disk hits after either outcome. `EagerBrowser` starts on a hit
and `RetryBrowser` attempts to initialize CEF twice in one process.

- `Sequence` models two contributing pages and media, one outstanding request,
  interruption, resumption and close. `WrongEpoch` accepts an old reply and
  `OnePage` accepts partial evidence. The model checks admission and cleanup.
  It abstracts transport, actual pixels, memory sizes and rendering time.
- `Apart` plays two pages in every film frame, one of which seldom gives its
  frame in time. The quick one is there at its own frame, through a film frame
  in which the page server gives nothing. `Together` asks both for the first
  frame that lacks either, so the slow page holds the quick one at the
  playhead. How long an answer takes is counted in answers, not in time.
- `Steps` plays one page asked for several film frames at a time, in ticks of time: the trip of an ask, a first frame
  that takes longer, a page quicker or slower than the film, and one jump. A quick page is there at every frame, a
  slow one stays within three of the film, a page is never sent back to a frame before one it drew, no frame of
  before the jump is taken after it, and at most one is drawn for nobody. `StepsOne` names one frame an ask,
  `StepsAll` passes over none, `StepsAgain` asks again for frames passed over, `StepsLate` takes what was asked for
  before the jump, and `StepsDeaf` draws the whole ask after it. Several pages and memory are outside it.
  `random_playing_seeking_and_answers_never_take_a_frame_that_is_not_whole` in `studio/ext/moga-native/src/pages.rs`
  and the relay's random test in `test/pages-relay.test.ts` run the same steps on the code.
- `LateHash` follows a page whose folder is still being hashed as its
  composition loads, with its files changing at any moment. A frame is kept
  only under the files it was drawn from, and is kept once the hash has come
  and the files stand still. `Trusted` keeps a frame under the name it was
  asked for without looking at what the page server read; `Forgotten` never
  asks for the hash again. How long the hash takes is outside this model.

The seeded test in `studio/ext/moga-native/src/pages.rs` plays, stops, seeks
and edits against a page server that answers whole, late, in part or never, two pages
each on their own.
