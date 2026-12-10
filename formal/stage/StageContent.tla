----------------------------- MODULE StageContent -----------------------------
(* The content stage after its first paint. Unlike StageHello, ready is not
   the evidence here: pixels and sandbox resources have their own lifetime.

   One revision is one requested load; asset preparation can complete out of
   order. Only the newest may install. A compatible document update can
   repaint the existing sandbox. A structural update may retire it before
   the first successful new paint; remount only when replacement is necessary.
   Model prepared requests separately from mounted sandboxes; preparation is
   not assumed to own a WebGL context. Physical memory is not modeled. *)
EXTENDS Naturals

CONSTANTS MaxRevision, RejectStale, ReuseCompatible, ReleaseRetired

VARIABLES wanted, pending, prepared, compatible, shown, chosen, pixels,
          mounted, resources, replacement, painting, reused, failed

vars == <<wanted, pending, prepared, compatible, shown, chosen, pixels,
          mounted, resources, replacement, painting, reused, failed>>

Init ==
    /\ wanted = 1 /\ pending = {} /\ prepared = {} /\ compatible = {}
    /\ shown = 1 /\ chosen = 1 /\ pixels = 1
    /\ mounted = 1 /\ resources = {1}
    /\ replacement = 0 /\ painting = 0 /\ reused = TRUE /\ failed = {}

Request(same) ==
    /\ wanted < MaxRevision
    /\ wanted' = wanted + 1
    /\ pending' = pending \cup {wanted'}
    /\ compatible' = IF same THEN compatible \cup {wanted'} ELSE compatible
    /\ UNCHANGED <<prepared, shown, chosen, pixels, mounted, resources, replacement, painting, reused, failed>>

Prepare(r) ==
    /\ r \in pending
    /\ pending' = pending \ {r}
    /\ prepared' = IF RejectStale /\ r # wanted THEN prepared ELSE prepared \cup {r}
    /\ UNCHANGED <<wanted, compatible, shown, chosen, pixels, mounted, resources, replacement, painting, reused, failed>>

Discard(r) ==
    /\ r \in prepared /\ r # wanted
    /\ prepared' = prepared \ {r}
    /\ UNCHANGED <<wanted, pending, compatible, shown, chosen, pixels, mounted, resources, replacement, painting, reused, failed>>

NewRevisionCanPaint(r) == r \in prepared /\ (~RejectStale \/ r = wanted)

Repaint(r) ==
    /\ NewRevisionCanPaint(r) /\ replacement = 0 /\ mounted # 0
    /\ r \in compatible
    /\ prepared' = prepared \ {r}
    /\ shown' = r /\ chosen' = wanted /\ pixels' = r
    /\ mounted' = IF ReuseCompatible THEN mounted ELSE r
    /\ resources' = IF ReuseCompatible THEN resources ELSE {r}
    /\ reused' = (mounted' = mounted)
    /\ UNCHANGED <<wanted, pending, compatible, replacement, painting, failed>>

Retire(r) ==
    /\ NewRevisionCanPaint(r) /\ r \notin compatible /\ replacement = 0
    /\ replacement' = r
    /\ resources' = IF ReleaseRetired THEN resources \ {mounted} ELSE resources
    /\ mounted' = 0
    /\ pixels' = 0
    /\ UNCHANGED <<wanted, pending, prepared, compatible, shown, chosen, painting, reused, failed>>

Abandon ==
    /\ replacement # 0 /\ RejectStale /\ replacement # wanted
    /\ replacement' = 0 /\ prepared' = prepared \ {replacement}
    /\ painting' = 0
    /\ resources' = IF ReleaseRetired THEN resources \ {painting} ELSE resources
    /\ UNCHANGED <<wanted, pending, compatible, shown, chosen, pixels, mounted, reused, failed>>

MountReplacement(r) ==
    /\ NewRevisionCanPaint(r)
    /\ mounted = 0 /\ painting = 0
    /\ replacement \in {0, r}
    /\ replacement' = r /\ painting' = r
    /\ resources' = resources \cup {r}
    /\ UNCHANGED <<wanted, pending, prepared, compatible, shown, chosen, pixels, mounted, reused, failed>>

FinishPaint(r) ==
    /\ NewRevisionCanPaint(r) /\ painting = r
    /\ prepared' = prepared \ {r}
    /\ shown' = r /\ chosen' = wanted /\ pixels' = r /\ mounted' = r
    /\ replacement' = 0 /\ painting' = 0 /\ reused' = TRUE
    /\ UNCHANGED <<wanted, pending, compatible, resources, failed>>

(* A failed current request is terminal. If it failed before retiring the
   old frame, that frame remains shown under its old revision. If it failed
   during replacement, the stage instead reports failure with no new paint. *)
Fail(r) ==
    /\ r \in pending \/ r \in prepared
    /\ pending' = pending \ {r} /\ prepared' = prepared \ {r}
    /\ replacement' = IF replacement = r THEN 0 ELSE replacement
    /\ painting' = IF painting = r THEN 0 ELSE painting
    /\ resources' = IF painting = r /\ ReleaseRetired THEN resources \ {r} ELSE resources
    /\ failed' = failed \cup {r}
    /\ UNCHANGED <<wanted, compatible, shown, chosen, pixels, mounted, reused>>

(* Make readiness and visible pixels separate. Old pixels can remain during
   work even though the requested revision is not yet ready. *)
Phase ==
    CASE wanted \in failed -> "failed"
      [] painting # 0 -> "painting"
      [] replacement # 0 -> "replacing"
      [] wanted \in pending -> "preparing"
      [] wanted \in prepared -> "prepared"
      [] OTHER -> "showing"

Next ==
    \/ \E same \in BOOLEAN : Request(same)
    \/ \E r \in 2..MaxRevision : Prepare(r) \/ Discard(r) \/ Repaint(r) \/ Retire(r) \/ MountReplacement(r) \/ FinishPaint(r) \/ Fail(r)
    \/ Abandon

Spec == Init /\ [][Next]_vars

PhaseCoherent ==
    /\ (Phase = "showing" => wanted = shown /\ pixels = shown /\ mounted # 0)
    /\ (Phase \in {"replacing", "painting"} => mounted = 0)
    /\ (wanted \in failed => shown # wanted)
NewestPaintOnly == shown = chosen
KeepsCompatibleFrame == reused

HasPaintWithFrame == mounted # 0 => pixels = shown
RetiredResourcesReleased == resources = ({mounted, painting} \ {0})
=============================================================================
