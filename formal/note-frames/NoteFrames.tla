----------------------------- MODULE NoteFrames -----------------------------
(***************************************************************************)
(* The frame a note was written on (#1777, ops/registry/note-frames.ts     *)
(* keepNoteFrames): add_note saves the note at once; the frame is rendered *)
(* in the background, written to library/examples/<id>.webp, and the note  *)
(* is saved with `still` naming it if the note is still there; otherwise   *)
(* the picture is removed. delete_note removes the note and the files its  *)
(* copy names (ops/library.ts remove). Both the note and its picture sync  *)
(* live (ops/sync-kinds.ts library/): another device may delete the note   *)
(* from its own copy, which may not name the picture yet.                  *)
(*                                                                         *)
(* The promise: once nothing is rendering or arriving, a picture is kept   *)
(* only for a note that is there (NoOrphanFrame), and a deleted note is    *)
(* not brought back (DeletedStays).                                        *)
(*                                                                         *)
(* Switch: ByPattern (as built, ops/note-frame-files.ts) removes a note's  *)
(* pictures by their names (<id>.webp, <id>-end.webp) wherever a note's    *)
(* deletion is applied, locally (Library.remove) or from the room          *)
(* (reportRemote), not by what that copy's note lists, and drops a picture *)
(* that arrives for a note already deleted. FramesBefore.cfg turns it off: *)
(* NoOrphanFrame breaks.                                                   *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS ByPattern

VARIABLES
  here,      \* this device's note: "none", "plain", "still" (names its picture), "gone" (deleted)
  peer,      \* the other device's copy of the note: "none", "plain", "still", "gone"
  frame,     \* the picture on this device's disk
  peerFrame, \* the picture on the other device's disk
  render,    \* this device's render: "idle", "running", "written"
  out,       \* what this device sent, in order, not yet applied on the other
  back       \* what the other device sent, in order, not yet applied here

vars == <<here, peer, frame, peerFrame, render, out, back>>

Init == /\ here = "none" /\ peer = "none" /\ frame = FALSE /\ peerFrame = FALSE /\ render = "idle" /\ out = <<>> /\ back = <<>>

AddNote == /\ here = "none" /\ here' = "plain" /\ render' = "running"
           /\ out' = Append(out, "plain") /\ UNCHANGED <<peer, frame, peerFrame, back>>

Rendered == /\ render = "running" /\ frame' = TRUE /\ render' = "written" /\ UNCHANGED <<here, peer, peerFrame, out, back>>

\* the note checked and saved with its still, or the picture removed (one step: example() and save() are synchronous)
Keep == /\ render = "written" /\ render' = "idle"
        /\ IF here \in {"plain", "still"}
           THEN /\ here' = "still" /\ out' = out \o <<"frame+", "still">> /\ UNCHANGED frame
           ELSE /\ frame' = FALSE /\ UNCHANGED <<here, out>>
        /\ UNCHANGED <<peer, peerFrame, back>>

\* delete_note on a device (ops/library.ts remove): the note's file and the files its copy names; each removal syncs
DelHere == /\ here \in {"plain", "still"} /\ here' = "gone"
           /\ LET f == frame /\ (here = "still" \/ ByPattern)
              IN /\ frame' = (frame /\ ~f) /\ out' = out \o (IF f THEN <<"frame-", "gone">> ELSE <<"gone">>)
           /\ UNCHANGED <<peer, peerFrame, render, back>>
DelPeer == /\ peer \in {"plain", "still"} /\ peer' = "gone"
           /\ LET f == peerFrame /\ (peer = "still" \/ ByPattern)
              IN /\ peerFrame' = (peerFrame /\ ~f) /\ back' = back \o (IF f THEN <<"frame-", "gone">> ELSE <<"gone">>)
           /\ UNCHANGED <<here, frame, render, out>>

\* applying what the room delivers: a file comes or goes as it did; a note's file deleted is a tombstone that a later
\* save does not undo. ByPattern: a note's deletion takes its pictures with it, and a picture of a note gone is dropped.
Apply(note, pic, m) ==
  CASE m = "gone" -> <<"gone", pic /\ ~ByPattern>>
    [] m = "frame+" -> <<note, ~(ByPattern /\ note = "gone")>>
    [] m = "frame-" -> <<note, FALSE>>
    [] OTHER -> <<IF note = "gone" THEN "gone" ELSE (IF m = "still" \/ note = "still" THEN "still" ELSE "plain"), pic>>

ToPeer == /\ out # <<>> /\ out' = Tail(out)
          /\ LET r == Apply(peer, peerFrame, Head(out)) IN peer' = r[1] /\ peerFrame' = r[2]
          /\ UNCHANGED <<here, frame, render, back>>
ToHere == /\ back # <<>> /\ back' = Tail(back)
          /\ LET r == Apply(here, frame, Head(back)) IN here' = r[1] /\ frame' = r[2]
          /\ UNCHANGED <<peer, peerFrame, render, out>>

Next == AddNote \/ Rendered \/ Keep \/ DelHere \/ DelPeer \/ ToPeer \/ ToHere
Spec == Init /\ [][Next]_vars

Settled == render = "idle" /\ out = <<>> /\ back = <<>>
NoOrphanFrame == Settled => ((frame => here \in {"plain", "still"}) /\ (peerFrame => peer \in {"plain", "still"}))
DeletedStays == [][here = "gone" => here' = "gone"]_vars
=============================================================================
