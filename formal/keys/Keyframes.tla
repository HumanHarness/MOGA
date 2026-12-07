---------------------------- MODULE Keyframes ----------------------------
\* Keyframes under live sync (docs/decisions/sync.md#keyframes): several copies of a project edit the keyframes of one
\* element at once (a value's keyframe set, moved, eased or removed in the Studio, or set_param from an agent: each
\* rewrites that value's segments in the element's `anim`), and undo their own edits; each sends what it changed to
\* the room as changes (core/sync-patch.ts diff), the room applies them in the order they arrive (hub/room.ts
\* RoomCore.answer "change") and sends them to every copy, and each copy applies what the room sent on its shadow and
\* keeps what it changed meanwhile on top (ops/live-copy.ts applyRemote, flush).
\*
\* The element's `anim` is a function from its keyed values (Props) to that value's keyframes (one of Values stands
\* for a whole list of stops). A change carries a patch: the values it sets, a function from some of Props.
\*
\* How a change says what it changed is what is checked. A copy in Old says it as before: `anim` is an array of
\* segments with no id, so any edit of it is a set of the whole array (every value's keyframes). A copy not in Old says
\* it per value (`@<prop>`: that value's segments). An old copy hears from a new room the whole array as it is after
\* the change (the room translates; hub/room.ts legacy), and an old copy's whole array is applied as it is.
\* Undo (ops/history.ts apply) takes back a commit's own changes on top of what is on disk, measured the same way.
\*
\* Properties:
\*   Agree  when nothing is on its way and no copy has anything to send, every copy has the room's keyframes.
\*   Kept   ... and each value's keyframes are what the last change the room applied that edited that value made them:
\*          an edit of one value's keyframes (or an undo of one) never puts back another value's keyframes as this
\*          copy last saw them. Checked against ghost `want`: per value, what the edit the room applied last meant.
\* Socket drops and reconnects are formal/sync/Room.tla's: how a change is said does not change them.
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Copies, Props, Values, Old, MaxEdits, Undo

VARIABLES
  files,    \* the room's keyframes (RoomCore.files)
  up,       \* per copy: changes on their way to the room, in order
  down,     \* per copy: what the room sent, on its way, in order
  shadow,   \* per copy: the room's keyframes as this copy last heard them (LiveSync.shadow)
  local,    \* per copy: the keyframes on this copy's disk
  waiting,  \* per copy: a change on its way, not yet answered (Link sending)
  sent,     \* per copy: the patch that change carries (Link flight)
  touched,  \* ghost, per copy: the values it edited since its last change was sent
  want,     \* ghost: per value, its keyframes as the edit the room applied last left them
  lastEdit, \* per copy: its last edit, for undo (the commit's sides and the value it edited); none: [p |-> "none"]
  edits

vars == <<files, up, down, shadow, local, waiting, sent, touched, want, lastEdit, edits>>

Zero == [p \in Props |-> CHOOSE v \in Values : TRUE]
None == [p |-> "none"]
Empty == [p \in {} |-> 0]

\* core/sync-patch.ts diff: what turns a into b, as a copy says it (old: the whole array, when anything differs)
Diff(c, a, b) ==
  IF c \in Old THEN IF a = b THEN Empty ELSE b
  ELSE [p \in {q \in Props : a[q] # b[q]} |-> b[p]]
\* core/sync-patch.ts apply
Apply(x, d) == [p \in Props |-> IF p \in DOMAIN d THEN d[p] ELSE x[p]]

Init ==
  /\ files = Zero
  /\ up = [c \in Copies |-> <<>>] /\ down = [c \in Copies |-> <<>>]
  /\ shadow = [c \in Copies |-> Zero] /\ local = [c \in Copies |-> Zero]
  /\ waiting = [c \in Copies |-> FALSE] /\ sent = [c \in Copies |-> Empty]
  /\ touched = [c \in Copies |-> {}] /\ want = Zero
  /\ lastEdit = [c \in Copies |-> None] /\ edits = 0

\* set_param (or the Studio's keyframe popover closing): one value's keyframes rewritten on this copy's disk, the
\* element's other segments as they are there (ops/registry/elements.ts: anim filtered by prop, that prop's appended)
Edit(c, p, v) ==
  /\ edits < MaxEdits /\ local[c][p] # v
  /\ local' = [local EXCEPT ![c][p] = v]
  /\ touched' = [touched EXCEPT ![c] = @ \cup {p}]
  /\ lastEdit' = [lastEdit EXCEPT ![c] = [before |-> local[c], after |-> [local[c] EXCEPT ![p] = v], p |-> p]]
  /\ edits' = edits + 1
  /\ UNCHANGED <<files, up, down, shadow, waiting, sent, want>>

\* history.undo of this copy's last edit: on disk unchanged since, the file as before it; else the commit's own
\* changes taken back on top of what is on disk (diff of its sides, applied)
UndoLast(c) ==
  /\ Undo /\ edits < MaxEdits /\ lastEdit[c] # None
  /\ LET e == lastEdit[c] IN
       /\ local' = [local EXCEPT ![c] = IF local[c] = e.after THEN e.before ELSE Apply(local[c], Diff(c, e.after, e.before))]
       /\ touched' = [touched EXCEPT ![c] = @ \cup {e.p}]
  /\ lastEdit' = [lastEdit EXCEPT ![c] = None]
  /\ edits' = edits + 1
  /\ UNCHANGED <<files, up, down, shadow, waiting, sent, want>>

\* LiveSync.flush: what differs from the shadow, one change at a time; the values this copy edited and still holds
\* other than the room are what the change means (ghost)
Flush(c) ==
  /\ ~waiting[c] /\ local[c] # shadow[c]
  /\ LET d == Diff(c, shadow[c], local[c])
         meant == {p \in touched[c] : local[c][p] # shadow[c][p]}
     IN /\ up' = [up EXCEPT ![c] = Append(@, [d |-> d, meant |-> [p \in meant |-> local[c][p]]])]
        /\ sent' = [sent EXCEPT ![c] = d]
  /\ waiting' = [waiting EXCEPT ![c] = TRUE]
  /\ touched' = [touched EXCEPT ![c] = {}]
  /\ UNCHANGED <<files, down, shadow, local, want, lastEdit, edits>>

\* RoomCore "change": applied, numbered, sent to every copy; an old copy hears the whole array as it is now
Take(c) ==
  /\ up[c] # <<>>
  /\ LET m == Head(up[c])
         now == Apply(files, m.d)
         say(k) == IF k \in Old /\ DOMAIN m.d # {} THEN now ELSE m.d
     IN /\ files' = now
        /\ up' = [up EXCEPT ![c] = Tail(@)]
        /\ down' = [k \in Copies |-> Append(down[k], [d |-> say(k), by |-> c])]
        /\ want' = [p \in Props |-> IF p \in DOMAIN m.meant THEN m.meant[p] ELSE want[p]]
  /\ UNCHANGED <<shadow, local, waiting, sent, touched, lastEdit, edits>>

\* LiveSync.applyRemote: what changed here is measured from the shadow with this copy's change on its way; the room's
\* change goes on the shadow; this copy's change on its way (unless this is its answer) and what changed here go on top
Hear(c) ==
  /\ down[c] # <<>>
  /\ LET m == Head(down[c])
         answered == m.by = c /\ waiting[c]
         base == Apply(shadow[c], sent[c])
         mine == Diff(c, base, local[c])
         sh == Apply(shadow[c], m.d)
         next == Apply(IF answered THEN sh ELSE Apply(sh, sent[c]), mine)
     IN /\ down' = [down EXCEPT ![c] = Tail(@)]
        /\ shadow' = [shadow EXCEPT ![c] = sh]
        /\ local' = [local EXCEPT ![c] = next]
        /\ waiting' = [waiting EXCEPT ![c] = IF answered THEN FALSE ELSE @]
        /\ sent' = [sent EXCEPT ![c] = IF answered THEN Empty ELSE @]
  /\ UNCHANGED <<files, up, touched, want, lastEdit, edits>>

Next ==
  \/ \E c \in Copies, p \in Props, v \in Values : Edit(c, p, v)
  \/ \E c \in Copies : UndoLast(c) \/ Flush(c) \/ Take(c) \/ Hear(c)

Spec == Init /\ [][Next]_vars

Quiet == \A c \in Copies : up[c] = <<>> /\ down[c] = <<>> /\ ~waiting[c] /\ local[c] = shadow[c]

Agree == Quiet => \A c \in Copies : local[c] = files
Kept == Quiet => files = want
=============================================================================
