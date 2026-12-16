----------------------------- MODULE Transfer -----------------------------
\* One queued save admitted while the project belonged to the team. The first
\* room turn can return "moved" to the Worker, which then asks the new space.
\* Move.tla covers the internals of a move. Here each room turn is atomic.
\* One old link and a disconnected member may come back in any turn.
EXTENDS Naturals

CONSTANTS CheckOwner, CheckRoom, CheckLatest, CheckLink, CheckJoin
VARIABLES place, policy, room, latest, request, target, retries, result
vars == <<place, policy, room, latest, request, target, retries, result>>

Space == IF place = "personal" THEN "personal" ELSE "team"
Alive == place # "gone"
CanSave == request.person = "owner" \/ Space = "team"
Upgraded == room = "tsx" \/ latest = "tsx"

Init ==
  /\ place = "initial"
  /\ policy = TRUE
  /\ room = "json"
  /\ latest = "json"
  /\ request \in [person : {"owner", "member"}, mode : {"normal", "force", "modern"}]
  /\ target = "team"
  /\ retries = 0
  /\ result = "pending"

\* A move out, a return under a stricter policy, and deletion at any point.
Move ==
  /\ place \in {"initial", "personal"}
  /\ place' = IF place = "initial" THEN "personal" ELSE "returned"
  /\ policy' = FALSE
  /\ UNCHANGED <<room, latest, request, target, retries, result>>
Delete ==
  /\ Alive
  /\ place' = "gone"
  /\ UNCHANGED <<policy, room, latest, request, target, retries, result>>

\* Publication to the live room and private save are separate. Either may
\* be the first place that requires a client capable of reading TSX.
Convert ==
  /\ Alive
  /\ room = "json"
  /\ room' = "tsx"
  /\ UNCHANGED <<place, policy, latest, request, target, retries, result>>
Publish ==
  /\ Alive
  /\ latest = "json"
  /\ latest' = "tsx"
  /\ UNCHANGED <<place, policy, room, request, target, retries, result>>

\* projects.ts save: a retry changes which space is charged. It must also
\* check that the requesting person can still save in the new space.
Retarget ==
  /\ result = "pending"
  /\ Alive /\ target # Space /\ retries < 2
  /\ target' = Space
  /\ retries' = retries + 1
  /\ result' = IF CheckOwner /\ ~CanSave THEN "denied" ELSE "pending"
  /\ UNCHANGED <<place, policy, room, latest, request>>

\* room-meta.ts save: a forced save ignores the base but no other guard.
Refuse ==
  \/ ~Alive
  \/ target # Space
  \/ (request.mode # "force" /\ latest # "json")
  \/ (request.mode # "modern" /\
        ((CheckRoom /\ room = "tsx") \/ (CheckLatest /\ latest = "tsx")))
Commit ==
  /\ result = "pending"
  /\ (~Alive \/ target = Space \/ retries = 2)
  /\ latest' = IF Refuse THEN latest ELSE IF request.mode = "modern" THEN "tsx" ELSE "legacy"
  /\ result' = CASE Refuse -> "denied"
                 [] ~CanSave -> "wrong space"
                 [] Upgraded /\ latest' = "legacy" -> "rollback"
                 [] OTHER -> "saved"
  /\ UNCHANGED <<place, policy, room, request, target, retries>>

\* The link follows the current space's policy. A returning editor must
\* rejoin with current membership, independently of public visibility.
Revisit ==
  /\ result = "pending"
  /\ \/ /\ (~CheckLink \/ (Alive /\ (Space = "personal" \/ policy)))
        /\ result' = "opened"
     \/ /\ (~CheckJoin \/ (Alive /\ Space = "team"))
        /\ result' = "edited"
  /\ UNCHANGED <<place, policy, room, latest, request, target, retries>>

Next == Move \/ Delete \/ Convert \/ Publish \/ Retarget \/ Commit \/ Revisit
Spec == Init /\ [][Next]_vars
Authorized == result # "wrong space"
NoRollback == result # "rollback"
\* Judge admission in the turn of the request. A later deletion does not
\* retroactively invalidate a read or an edit that already completed.
CurrentLink == [][(result = "pending" /\ result' = "opened") =>
                    (Alive /\ (place = "personal" \/ policy))]_vars
CurrentMember == [][(result = "pending" /\ result' = "edited") =>
                      (place \in {"initial", "returned"})]_vars
=============================================================================
