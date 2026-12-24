----------------------------- MODULE FrameSupply -----------------------------
(***************************************************************************)
(* One frame of a composition with an <Html> page in it, as it travels     *)
(* from its parts to the screen, the caches and an export, across edits    *)
(* (docs/decisions/frame-supply.md#frames). The parts each have a model of *)
(* their own (formal/frame-disk, formal/bake-cache, formal/play-clock,     *)
(* formal/page-cache); this one is what holds when they are put together.  *)
(* It stands for:                                                          *)
(*  - the page asked of the outside renderer and its answer, on the        *)
(*    desktop (studio/ext/moga-native/src/pages.rs want, take;             *)
(*    engine/src/outside/handed.rs hand, frame) and in the web version     *)
(*    (runtime/engine-serve.ts exactly, bring);                            *)
(*  - the frame drawn and kept (studio/ext/moga-native/src/stage.rs        *)
(*    render; engine/src/frame_cache.rs paint, show, give_way);            *)
(*  - the frame baked off the drawing path (runtime/engine-bake.ts frame,  *)
(*    show);                                                               *)
(*  - the frame written to disk and read back (engine/src/frame_cache/     *)
(*    disk.rs keep, take_loaded; ops/engine-baked.ts putBakedFrame;        *)
(*    web/src/serve-baked.ts; runtime/engine-stage.ts and                  *)
(*    runtime/app-fetch.ts askApp, which carry the request in a tab);      *)
(*  - an export drawing beside the preview (engine/src/outside/cache.rs    *)
(*    read: an export never takes a preview's frame).                      *)
(*                                                                         *)
(* A generation is everything a frame's pixels depend on at one moment:    *)
(* an edit, a tune, a replaced file or a switched composition makes the    *)
(* next one. A key names a generation; a frame is right for a key when     *)
(* its document and its page are both that generation's.                   *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. A frame the screen calls exact is the current generation's, page    *)
(*     included (ShownHonest). A frame with its page late may be shown,    *)
(*     marked as not exact; it is never reported, kept or exported.        *)
(*  2. Every frame kept in memory or whole on disk is right for its key    *)
(*     (CacheSound, DiskSound): no old generation under a new key, no      *)
(*     frame missing its page, no damaged file.                            *)
(*  3. A key is counted as written only for a write the store took          *)
(*     (AckIsReal).                                                        *)
(*  4. An export's frame is its own generation's, drawn for an export      *)
(*     (ExportExact), whatever the preview kept meanwhile.                 *)
(*  5. Once edits stop the screen settles on the exact frame (Settles,     *)
(*     liveness).                                                          *)
(*                                                                         *)
(* Each switch turns one part of the design off:                           *)
(*   Tagged     a page's answer names the generation it was asked for, and *)
(*              one for another generation is dropped (not: matched by     *)
(*              page and frame number alone, as pages.rs does today)       *)
(*   Reask      dropping an answer wakes the view, which asks again        *)
(*   Whole      a frame is kept or baked only with every page at its time  *)
(*              (not: whatever exactly() gave back, as engine-bake.ts)     *)
(*   KeyAtStart a bake is kept under the key it started with (not: against *)
(*              the frame asked for when it ends, as engine-bake.ts after  *)
(*              its PUT)                                                   *)
(*   Receipt    a write counts once the store says it holds those bytes    *)
(*              (not: on any answer that is not an error, as a PUT carried *)
(*              as a GET is answered today)                                *)
(*   Verify     a file read back is checked before it is used              *)
(*   Atomic     a file is written beside its name and moved into place     *)
(*   ExportOwn  an export draws its own frames (not: takes what the        *)
(*              preview kept)                                              *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  MaxGen,     \* edits at most
  Crashes,    \* times the preview's process dies
  Rots,       \* times a file on disk is damaged
  Losses,     \* times a write's bytes are lost on the way
  Tagged, Reask, Whole, KeyAtStart, Receipt, Verify, Atomic, ExportOwn

Gens == 0..MaxGen
None == MaxGen + 1          \* no generation: nothing there
Junk == MaxGen + 2          \* bytes that are no frame
Val == 0..Junk
NoFrame == [key |-> None, doc |-> None, page |-> None]

VARIABLES
  gen,        \* the generation the document is at
  dirty,      \* the view has been woken and not drawn since
  page,       \* the page frame held: `of` the generation it really shows, `as` the one it is taken for
  flight,     \* the generation a page ask is out for, or None
  screen,     \* what is shown: its document and page generations, `at` when it was drawn, whether it is called exact
  mem,        \* the whole frame kept in memory
  bake,       \* a bake off the drawing path: its key and what it drew
  disk,       \* per key: none, part, whole or rot, and what the file shows
  wr,         \* a write on its way: idle, sent, stored or lost
  acked,      \* keys counted as written
  exp,        \* an export: its generation and the frame it wrote
  full,       \* the frame an export kept, which a preview may take
  crashed, rotted, lost
vars == <<gen, dirty, page, flight, screen, mem, bake, disk, wr, acked, exp, full, crashed, rotted, lost>>

Right(f) == f.doc = f.key /\ f.page = f.key
Blank == [doc |-> None, page |-> None, at |-> None, exact |-> FALSE]

Init ==
  /\ gen = 0 /\ dirty = TRUE
  /\ page = [of |-> None, as |-> None] /\ flight = None
  /\ screen = Blank /\ mem = NoFrame
  /\ bake = [on |-> FALSE, key |-> None, doc |-> None, page |-> None]
  /\ disk = [k \in Gens |-> [s |-> "none", doc |-> None, page |-> None]]
  /\ wr = [ph |-> "idle", key |-> None, doc |-> None, page |-> None]
  /\ acked = {}
  /\ exp = [ph |-> "idle", snap |-> None, doc |-> None, page |-> None, own |-> FALSE]
  /\ full = NoFrame
  /\ crashed = 0 /\ rotted = 0 /\ lost = 0

\* an edit, a tune, a replaced file, another composition
Edit ==
  /\ gen < MaxGen
  /\ gen' = gen + 1 /\ dirty' = TRUE
  /\ UNCHANGED <<page, flight, screen, mem, bake, disk, wr, acked, exp, full, crashed, rotted, lost>>

\* the page's answer lands, however late
PageAnswer ==
  /\ flight # None
  /\ flight' = None
  /\ IF Tagged
       THEN IF flight = gen
              THEN page' = [of |-> flight, as |-> flight] /\ dirty' = TRUE
              ELSE page' = page /\ dirty' = (dirty \/ Reask)
       ELSE page' = [of |-> flight, as |-> gen] /\ dirty' = TRUE
  /\ UNCHANGED <<gen, screen, mem, bake, disk, wr, acked, exp, full, crashed, rotted, lost>>

\* drawn with every page at its time: shown as exact and kept
DrawWhole ==
  /\ dirty /\ page.as = gen
  /\ dirty' = FALSE
  /\ screen' = [doc |-> gen, page |-> page.of, at |-> gen, exact |-> TRUE]
  /\ mem' = [key |-> gen, doc |-> gen, page |-> page.of]
  /\ UNCHANGED <<gen, page, flight, bake, disk, wr, acked, exp, full, crashed, rotted, lost>>

\* drawn with the page late: shown, said to be not exact, the page asked for; kept only with Whole off
DrawPart ==
  /\ dirty /\ page.as # gen
  /\ dirty' = FALSE
  /\ screen' = [doc |-> gen, page |-> page.of, at |-> gen, exact |-> FALSE]
  /\ flight' = IF flight = None THEN gen ELSE flight
  /\ mem' = IF Whole THEN mem ELSE [key |-> gen, doc |-> gen, page |-> page.of]
  /\ UNCHANGED <<gen, page, bake, disk, wr, acked, exp, full, crashed, rotted, lost>>

\* a frame kept, by the preview or by an export, shown again
ShowKept ==
  /\ \/ mem.key = gen /\ screen' = [doc |-> mem.doc, page |-> mem.page, at |-> gen, exact |-> TRUE]
     \/ full.key = gen /\ screen' = [doc |-> full.doc, page |-> full.page, at |-> gen, exact |-> TRUE]
  /\ dirty' = FALSE
  /\ UNCHANGED <<gen, page, flight, mem, bake, disk, wr, acked, exp, full, crashed, rotted, lost>>

\* a bake off the drawing path starts: it names its key and takes the parts as they are
BakeStart ==
  /\ ~bake.on
  /\ Whole => page.as = gen
  /\ bake' = [on |-> TRUE, key |-> gen, doc |-> gen, page |-> IF page.as = gen THEN page.of ELSE None]
  /\ UNCHANGED <<gen, dirty, page, flight, screen, mem, disk, wr, acked, exp, full, crashed, rotted, lost>>

BakeEnd ==
  /\ bake.on
  /\ bake' = [on |-> FALSE, key |-> None, doc |-> None, page |-> None]
  /\ mem' = [key |-> IF KeyAtStart THEN bake.key ELSE gen, doc |-> bake.doc, page |-> bake.page]
  /\ UNCHANGED <<gen, dirty, page, flight, screen, disk, wr, acked, exp, full, crashed, rotted, lost>>

\* stopped for something more pressing: nothing of it is kept
BakeStop ==
  /\ bake.on
  /\ bake' = [on |-> FALSE, key |-> None, doc |-> None, page |-> None]
  /\ UNCHANGED <<gen, dirty, page, flight, screen, mem, disk, wr, acked, exp, full, crashed, rotted, lost>>

\* memory gives way to something more pressing
GiveWay ==
  /\ mem # NoFrame /\ mem' = NoFrame
  /\ UNCHANGED <<gen, dirty, page, flight, screen, bake, disk, wr, acked, exp, full, crashed, rotted, lost>>

WriteStart ==
  /\ wr.ph = "idle" /\ mem # NoFrame /\ mem.key \notin acked
  /\ wr' = [ph |-> "sent", key |-> mem.key, doc |-> mem.doc, page |-> mem.page]
  /\ UNCHANGED <<gen, dirty, page, flight, screen, mem, bake, disk, acked, exp, full, crashed, rotted, lost>>

WriteLand ==
  /\ wr.ph = "sent"
  /\ disk' = [disk EXCEPT ![wr.key] = [s |-> "whole", doc |-> wr.doc, page |-> wr.page]]
  /\ wr' = [wr EXCEPT !.ph = "stored"]
  /\ UNCHANGED <<gen, dirty, page, flight, screen, mem, bake, acked, exp, full, crashed, rotted, lost>>

\* the bytes never reach the store: a full disk, a quota, a request that lost its body
WriteLost ==
  /\ wr.ph = "sent" /\ lost < Losses
  /\ wr' = [wr EXCEPT !.ph = "lost"] /\ lost' = lost + 1
  /\ UNCHANGED <<gen, dirty, page, flight, screen, mem, bake, disk, acked, exp, full, crashed, rotted>>

\* the answer: with Receipt it counts only when the store took these bytes; without, whenever a file of that name
\* answers at all
WriteAnswer ==
  /\ wr.ph \in {"stored", "lost"}
  /\ LET ok == wr.ph = "stored" \/ (~Receipt /\ disk[wr.key].s # "none")
     IN acked' = IF ok THEN acked \cup {wr.key} ELSE acked
  /\ wr' = [ph |-> "idle", key |-> None, doc |-> None, page |-> None]
  /\ UNCHANGED <<gen, dirty, page, flight, screen, mem, bake, disk, exp, full, crashed, rotted, lost>>

\* a file is damaged where it lies
Rot(k) ==
  /\ rotted < Rots /\ disk[k].s = "whole"
  /\ disk' = [disk EXCEPT ![k] = [s |-> "rot", doc |-> Junk, page |-> Junk]]
  /\ rotted' = rotted + 1
  /\ UNCHANGED <<gen, dirty, page, flight, screen, mem, bake, wr, acked, exp, full, crashed, lost>>

\* read back for the frame wanted now: a file that does not check is removed and forgotten
Read ==
  /\ mem.key # gen /\ disk[gen].s # "none"
  /\ IF disk[gen].s = "whole" \/ ~Verify
       THEN mem' = [key |-> gen, doc |-> disk[gen].doc, page |-> disk[gen].page] /\ UNCHANGED <<disk, acked>>
       ELSE /\ disk' = [disk EXCEPT ![gen] = [s |-> "none", doc |-> None, page |-> None]]
            /\ acked' = acked \ {gen} /\ UNCHANGED mem
  /\ UNCHANGED <<gen, dirty, page, flight, screen, bake, wr, exp, full, crashed, rotted, lost>>

\* the preview's process dies: what it held in memory is gone, a write on its way is cut
Crash ==
  /\ crashed < Crashes
  /\ crashed' = crashed + 1
  /\ disk' = IF wr.ph = "sent" /\ ~Atomic /\ disk[wr.key].s = "none"
               THEN [disk EXCEPT ![wr.key] = [s |-> "part", doc |-> Junk, page |-> Junk]] ELSE disk
  /\ wr' = [ph |-> "idle", key |-> None, doc |-> None, page |-> None]
  /\ mem' = NoFrame /\ acked' = {} /\ screen' = Blank /\ dirty' = TRUE
  /\ page' = [of |-> None, as |-> None] /\ flight' = None
  /\ bake' = [on |-> FALSE, key |-> None, doc |-> None, page |-> None]
  /\ UNCHANGED <<gen, exp, full, rotted, lost>>

ExportStart ==
  /\ exp.ph = "idle"
  /\ exp' = [ph |-> "run", snap |-> gen, doc |-> None, page |-> None, own |-> FALSE]
  /\ UNCHANGED <<gen, dirty, page, flight, screen, mem, bake, disk, wr, acked, full, crashed, rotted, lost>>

\* the export's frame: drawn by itself, its page waited for; with ExportOwn off, taken from what the preview kept
ExportFrame ==
  /\ exp.ph = "run"
  /\ IF ExportOwn \/ mem = NoFrame
       THEN /\ exp' = [exp EXCEPT !.ph = "done", !.doc = exp.snap, !.page = exp.snap, !.own = TRUE]
            /\ full' = [key |-> exp.snap, doc |-> exp.snap, page |-> exp.snap]
       ELSE /\ exp' = [exp EXCEPT !.ph = "done", !.doc = mem.doc, !.page = mem.page, !.own = FALSE]
            /\ full' = full
  /\ UNCHANGED <<gen, dirty, page, flight, screen, mem, bake, disk, wr, acked, crashed, rotted, lost>>

Next ==
  \/ Edit \/ PageAnswer \/ DrawWhole \/ DrawPart \/ ShowKept
  \/ BakeStart \/ BakeEnd \/ BakeStop \/ GiveWay
  \/ WriteStart \/ WriteLand \/ WriteLost \/ WriteAnswer \/ Read
  \/ (\E k \in Gens : Rot(k)) \/ Crash \/ ExportStart \/ ExportFrame

Spec == Init /\ [][Next]_vars /\ WF_vars(PageAnswer) /\ WF_vars(DrawWhole) /\ WF_vars(DrawPart)

Frame == [key : Gens \cup {None}, doc : Val, page : Val]
TypeOK ==
  /\ gen \in Gens /\ dirty \in BOOLEAN
  /\ page \in [of : Val, as : Val] /\ flight \in Gens \cup {None}
  /\ screen \in [doc : Val, page : Val, at : Val, exact : BOOLEAN]
  /\ mem \in Frame /\ full \in Frame
  /\ bake \in [on : BOOLEAN, key : Val, doc : Val, page : Val]
  /\ disk \in [Gens -> [s : {"none", "part", "whole", "rot"}, doc : Val, page : Val]]
  /\ wr \in [ph : {"idle", "sent", "stored", "lost"}, key : Val, doc : Val, page : Val]
  /\ acked \subseteq Gens
  /\ exp \in [ph : {"idle", "run", "done"}, snap : Val, doc : Val, page : Val, own : BOOLEAN]

ShownHonest == screen.exact => screen.doc = screen.at /\ screen.page = screen.at
CacheSound == mem # NoFrame => Right(mem)
DiskSound == \A k \in Gens : disk[k].s = "whole" => disk[k].doc = k /\ disk[k].page = k
ExportExact == exp.ph = "done" => exp.doc = exp.snap /\ exp.page = exp.snap /\ exp.own
\* a key is newly counted as written only for a write the store took (what happens to the file after is Verify's)
AckIsReal == [][\A k \in Gens : (k \in acked' /\ k \notin acked) => (wr.ph = "stored" /\ wr.key = k)]_vars
\* once nothing changes any more, the screen shows the exact frame
Settles == <>[](screen.exact /\ screen.at = gen)
=============================================================================
