---- MODULE MediaProjects ----
\* Two projects share one space with room for one chunk. Each can choose either
\* content hash. One file is one chunk, so two identical files can both fit.
\* The chunk ledger's own split and sweep races are checked in formal/ledger.
EXTENDS Naturals, FiniteSets

CONSTANTS Recheck, LastReference

Projects == {"A", "B"}
Chunks == {"x", "y"}
Quota == 1

VARIABLES phase, file, refs, stored, local
vars == <<phase, file, refs, stored, local>>

Init ==
  /\ phase = [p \in Projects |-> "idle"]
  /\ file = [p \in Projects |-> "none"]
  /\ refs = [c \in Chunks |-> 0]
  /\ stored = {}
  /\ local = {}

Holders(c) == {p \in Projects : phase[p] \in {"sending", "paused", "linked"} /\ file[p] = c}
Charged == {c \in Chunks : refs[c] > 0}
Fits(c) == Cardinality(Charged \cup {c}) <= Quota

\* Both clients can believe the last slot is available before either request
\* reaches the space. Refusal leaves a project free to ask again later.
Ask(p, c) ==
  /\ phase[p] = "idle" /\ Fits(c)
  /\ phase' = [phase EXCEPT ![p] = "asking"]
  /\ file' = [file EXCEPT ![p] = c]
  /\ UNCHANGED <<refs, stored, local>>

\* SpaceHost.answer serializes the check and the charge (SpaceCore.link).
Reserve(p) ==
  /\ phase[p] = "asking"
  /\ IF Recheck /\ ~Fits(file[p])
     THEN /\ phase' = [phase EXCEPT ![p] = "idle"]
          /\ file' = [file EXCEPT ![p] = "none"]
          /\ UNCHANGED refs
     ELSE /\ phase' = [phase EXCEPT ![p] = "sending"]
          /\ refs' = [refs EXCEPT ![file[p]] = @ + 1]
          /\ UNCHANGED file
  /\ UNCHANGED <<stored, local>>

Put(p) ==
  /\ phase[p] = "sending" /\ file[p] \notin stored
  /\ stored' = stored \cup {file[p]}
  /\ UNCHANGED <<phase, file, refs, local>>

\* Cancellation before or after PUT leaves the reservation until expiry.
PauseOrRetry(p) ==
  /\ phase[p] \in {"sending", "paused"}
  /\ phase' = [phase EXCEPT ![p] = IF @ = "sending" THEN "paused" ELSE "sending"]
  /\ UNCHANGED <<file, refs, stored, local>>

\* keepRoomBytes links before settling the reservation. Either uploader
\* can supply the data for a hash. The net number of references is unchanged.
Link(p) ==
  /\ phase[p] = "sending" /\ file[p] \in stored
  /\ phase' = [phase EXCEPT ![p] = "linked"]
  /\ UNCHANGED <<file, refs, stored, local>>

\* The alarm expires an abandoned upload or the person deletes a project.
Release(p) ==
  /\ phase[p] \in {"paused", "linked"}
  /\ phase' = [phase EXCEPT ![p] = "idle"]
  /\ refs' = [refs EXCEPT ![file[p]] = IF LastReference THEN @ - 1 ELSE 0]
  /\ file' = [file EXCEPT ![p] = "none"]
  /\ local' = local \ {p}
  /\ UNCHANGED stored

Sweep(c) ==
  /\ c \in stored \ Charged
  /\ stored' = stored \ {c}
  /\ UNCHANGED <<phase, file, refs, local>>

\* A fresh download or a local eviction must not affect cloud ownership.
FetchOrEvict(p) ==
  /\ phase[p] = "linked" /\ file[p] \in stored
  /\ local' = IF p \in local THEN local \ {p} ELSE local \cup {p}
  /\ UNCHANGED <<phase, file, refs, stored>>

Next ==
  \/ \E p \in Projects, c \in Chunks : Ask(p, c)
  \/ \E p \in Projects : Reserve(p) \/ Put(p) \/ PauseOrRetry(p) \/ Link(p) \/ Release(p) \/ FetchOrEvict(p)
  \/ \E c \in Chunks : Sweep(c)

Spec == Init /\ [][Next]_vars
WithinQuota == Cardinality(Charged) <= Quota
CountedOnce == \A c \in Chunks : refs[c] = Cardinality(Holders(c))
Readable == \A p \in Projects : phase[p] = "linked" => file[p] \in stored
====
