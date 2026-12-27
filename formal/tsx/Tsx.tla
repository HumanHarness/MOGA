------------------------------- MODULE Tsx -------------------------------
\* A composition in TSX under live sync (docs/decisions/tsx-format.md#recommend): its tree syncs through the room as
\* JSON does (core/sync-patch.ts diff and apply, the room applying changes in the order they arrive, hub/room.ts), and
\* the file on each copy is the tree printed. What is checked is what TSX adds to formal/sync/Room.tla:
\*
\*   - A file that does not parse (a person typing, an agent half way through) is held on its copy (ops/live-tsx.ts):
\*     sync takes the file to be the tree it last had, sends nothing of it and writes nothing over it; the room's
\*     changes meanwhile go to that tree. Edits go on in the file while it does not parse.
\*   - Once it parses, what changed in it is measured from the tree its edit started from and put on top of the tree
\*     as it is now (Rebase).
\*   - Several copies add an element under the same id (agents name elements: `title`): the item is new on its copy
\*     (`add`), and where the id is taken it goes in beside the other under a free id (AddFree). The copy that added it
\*     gives it that id in what it measures its own changes between too, so an edit it made to it after adding it goes
\*     to it and not to the other element (Move, LiveSync.measure).
\*   - An element removed and made again under its id is another element: the room stamps each element it adds with
\*     when it was born, and a change to an element, or its removal, says the stamp it saw; one made to the element
\*     before is dropped (Born, core/sync-patch.ts BORN).
\*
\* The tree is a function from ids to an element or Absent; an element has the tag of the edit that made it (its
\* identity, which the model's checks follow across a change of id) and one value. Socket drops and restarts are
\* Room.tla's; how a file is read does not change them.
\*
\* Properties:
\*   Agree      when nothing is on its way, nothing parses badly and nothing is to send, every copy holds the room's tree
\*   NoLostAdd  ... and every element added and not deleted is in the room
\*   Meant      a copy only ever sends what it changed: no change it sends sets an element it did not touch back to
\*              what it was (a change heard while the file did not parse, undone on its way out)
\*   NoLostEdit an edit made in a copy's file is never written over before it was sent (while it did not parse too)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Copies, Ids, Values, MaxEdits, MaxAdds, Hold, Rebase, AddFree, Move, Born, KeepNew

Absent == [tag |-> 0, v |-> 0, born |-> 0]
\* the same element with the same value (its birth stamp aside: a copy's own add has none until the room's answer)
Eq(x, y) == x.tag = y.tag /\ x.v = y.v
None == [i \in {} |-> Absent]
Empty == [i \in Ids |-> Absent]

VARIABLES
  room,     \* the room's tree
  up, down, \* per copy: changes on their way to the room, and what the room sent on its way here, in order
  shadow,   \* per copy: the room's tree as this copy last heard it
  local,    \* per copy: what the file on disk means (also while it does not parse)
  broken,   \* per copy: the file on disk does not parse
  last,     \* per copy: the tree sync takes the file to be (TsxFiles.last)
  from,     \* per copy: while held, the tree its edit started from (TsxFiles.from); None otherwise
  hmoves,   \* per copy: while held, elements this copy added that went in under another id meanwhile (TsxFiles.moves)
  waiting, sent,
  touched,  \* ghost, per copy: tags it edited since its last change was sent
  unsent,   \* ghost, per copy: tag |-> the value an edit here gave it, not yet sent
  adds, dels, \* ghost: tags added, tags deleted
  meant,    \* ghost: FALSE once a copy sent a change to an element it did not touch
  lost,     \* ghost: TRUE once an edit not yet sent was written over
  tags, edits

vars == <<room, up, down, shadow, local, broken, last, from, hmoves, waiting, sent, touched, unsent, adds, dels, meant, lost, tags, edits>>

Present(t, i) == t[i] # Absent
TagAt(t, i) == t[i].tag

\* core/sync-patch.ts diff: per id, a whole element (made or removed; `add` when new), its value, or (another element
\* made under the id of one removed, which diff says as every attribute set) all of it where it still is
Diff(a, b) ==
  [i \in {j \in Ids : ~Eq(a[j], b[j])} |->
     IF Present(a, i) /\ Present(b, i) /\ a[i].tag # b[i].tag THEN [k |-> "put", e |-> b[i], b |-> a[i].born]
     ELSE IF Present(a, i) /\ Present(b, i) THEN [k |-> "set", v |-> b[i].v, b |-> a[i].born]
     ELSE IF Present(b, i) THEN [k |-> "add", e |-> b[i], b |-> 0]
     ELSE [k |-> "del", b |-> a[i].born]]

Free(t) == {j \in Ids : ~Present(t, j)}
\* core/sync-patch.ts apply of one id's change: a value set on a removed element is dropped; an add where the id holds
\* another element goes to the first free id (AddFree) or over it (before)
ApplyOne(t, i, c) ==
  \* a change to the element born at another revision than the one there now (removed and made again under its id
  \* meanwhile) is dropped (Born); 0: the change's copy had not yet heard the room's stamp
  IF Born /\ c.k \in {"del", "set", "put"} /\ c.b # 0 /\ Present(t, i) /\ t[i].born # 0 /\ t[i].born # c.b THEN t
  ELSE IF c.k = "del" THEN [t EXCEPT ![i] = Absent]
  ELSE IF c.k = "set" THEN IF Present(t, i) THEN [t EXCEPT ![i].v = c.v] ELSE t
  ELSE IF c.k = "put" THEN IF Present(t, i) THEN [t EXCEPT ![i] = [c.e EXCEPT !.born = t[i].born]] ELSE t
  ELSE IF ~Present(t, i) \/ Eq(t[i], c.e) \/ ~AddFree THEN [t EXCEPT ![i] = c.e]
  ELSE IF \E j \in Ids : Eq(t[j], c.e) THEN t
  ELSE IF Free(t) = {} THEN t
  ELSE LET j == CHOOSE j \in Free(t) : \A k \in Free(t) : j <= k IN [t EXCEPT ![j] = c.e]

RECURSIVE ApplyIds(_, _, _)
ApplyIds(t, d, todo) ==
  IF todo = {} THEN t
  ELSE LET i == CHOOSE i \in todo : \A k \in todo : i <= k
       IN ApplyIds(ApplyOne(t, i, d[i]), d, todo \ {i})
Apply(t, d) == ApplyIds(t, d, DOMAIN d)

\* LiveSync.measure: elements this copy added, each moved from the id it had to the id it has now (both by content,
\* core/sync-moved.ts movedAdds), all at once; what was at an id one moves to goes (the room removed it, or it is
\* another of these), unless `ref` has nothing there: then it was added here since, and stays under a free id (KeepNew).
\* ms is a set of <<from, to, element>>, applied to t where t still has the element at `from`
\* the same, keeping the element as it is in t (edited since it was sent) and judging only by `ref`
RelabelBy(ref, t, ms) ==
  LET ok == IF Move THEN {m \in ms : Eq(ref[m[1]], m[3])} ELSE {}
      moved == [i \in Ids |-> IF \E m \in ok : m[2] = i THEN t[(CHOOSE m \in ok : m[2] = i)[1]]
                             ELSE IF \E m \in ok : m[1] = i THEN Absent ELSE t[i]]
      new == IF KeepNew THEN {i \in Ids : Present(t, i) /\ ~Present(ref, i) /\ \E m \in ok : m[2] = i} ELSE {}
      RECURSIVE Beside(_, _)
      Beside(u, todo) ==
        IF todo = {} THEN u
        ELSE LET i == CHOOSE i \in todo : \A k \in todo : i <= k
                 free == {j \in Free(u) \cap Free(ref) \cap Free(t) : ~\E m \in ok : m[2] = j}
             IN IF free = {} THEN Beside(u, todo \ {i})
                ELSE Beside([u EXCEPT ![CHOOSE j \in free : \A k \in free : j <= k] = t[i]], todo \ {i})
  IN Beside(moved, new)
\* a held file's moves, in the order they came: the tree its edit started from and the file, moved alike
RECURSIVE HeldPair(_, _, _)
HeldPair(f, l, ms) == IF ms = <<>> THEN <<f, l>>
                      ELSE HeldPair(RelabelBy(f, f, Head(ms)), RelabelBy(f, l, Head(ms)), Tail(ms))

\* what sync takes the file to be (TsxFiles.read): held, the tree it last had; parsing again after being held, what
\* changed in it since the tree its edit started from, on top of the tree it has now
View(c) ==
  IF broken[c] THEN last[c]
  ELSE IF from[c] # None /\ Rebase THEN LET p == HeldPair(from[c], local[c], hmoves[c]) IN Apply(last[c], Diff(p[1], p[2]))
  ELSE local[c]
\* the tree a held file's edit started from, after this read
FromAfter(c) == IF broken[c] THEN (IF from[c] = None THEN last[c] ELSE from[c]) ELSE None

Init ==
  /\ room = Empty
  /\ up = [c \in Copies |-> <<>>] /\ down = [c \in Copies |-> <<>>]
  /\ shadow = [c \in Copies |-> Empty] /\ local = [c \in Copies |-> Empty] /\ last = [c \in Copies |-> Empty]
  /\ broken = [c \in Copies |-> FALSE] /\ from = [c \in Copies |-> None] /\ hmoves = [c \in Copies |-> <<>>]
  /\ waiting = [c \in Copies |-> FALSE] /\ sent = [c \in Copies |-> None]
  /\ touched = [c \in Copies |-> {}] /\ unsent = [c \in Copies |-> [t \in {} |-> 0]]
  /\ adds = {} /\ dels = {} /\ meant = TRUE /\ lost = FALSE /\ tags = 0 /\ edits = 0

Edited(c, tag, v) ==
  /\ touched' = [touched EXCEPT ![c] = @ \cup {tag}]
  /\ unsent' = [unsent EXCEPT ![c] = [t \in DOMAIN @ \cup {tag} |-> IF t = tag THEN v ELSE @[t]]]
  /\ edits' = edits + 1

\* an element added in the file, under the id every agent picks first (the smallest free here; an id an element was
\* removed from too, once the room has it removed: one removed and made again before this copy sent that is, to sync,
\* that element changed, keeping its birth, as in a JSON file)
Add(c) ==
  /\ edits < MaxEdits /\ tags < MaxAdds /\ Free(local[c]) \cap Free(last[c]) \cap Free(shadow[c]) # {}
  /\ LET ok == Free(local[c]) \cap Free(last[c]) \cap Free(shadow[c])
         i == CHOOSE i \in ok : \A k \in ok : i <= k
         tag == tags + 1
     IN /\ local' = [local EXCEPT ![c][i] = [tag |-> tag, v |-> CHOOSE v \in Values : TRUE, born |-> 0]]
        /\ tags' = tag /\ adds' = adds \cup {tag}
        /\ Edited(c, tag, CHOOSE v \in Values : TRUE)
  /\ UNCHANGED <<room, up, down, shadow, broken, last, from, hmoves, waiting, sent, dels, meant, lost>>

Set(c, i, v) ==
  /\ edits < MaxEdits /\ Present(local[c], i) /\ local[c][i].v # v
  /\ local' = [local EXCEPT ![c][i].v = v]
  /\ Edited(c, local[c][i].tag, v)
  /\ UNCHANGED <<room, up, down, shadow, broken, last, from, hmoves, waiting, sent, adds, dels, meant, lost, tags>>

\* a copy deletes an element it added (so an element added and not deleted is one someone keeps)
Del(c, i) ==
  /\ edits < MaxEdits /\ Present(local[c], i)
  /\ local' = [local EXCEPT ![c][i] = Absent]
  /\ dels' = dels \cup {local[c][i].tag}
  /\ touched' = [touched EXCEPT ![c] = @ \cup {local[c][i].tag}]
  /\ unsent' = [unsent EXCEPT ![c] = [t \in DOMAIN @ \ {local[c][i].tag} |-> @[t]]]
  /\ edits' = edits + 1
  /\ UNCHANGED <<room, up, down, shadow, broken, last, from, hmoves, waiting, sent, adds, meant, lost, tags>>

\* the file stops parsing (a person starts typing), and parses again
Break(c) == /\ ~broken[c] /\ edits < MaxEdits /\ broken' = [broken EXCEPT ![c] = TRUE] /\ edits' = edits + 1
            /\ UNCHANGED <<room, up, down, shadow, local, last, from, hmoves, waiting, sent, touched, unsent, adds, dels, meant, lost, tags>>
Fix(c) == /\ broken[c] /\ broken' = [broken EXCEPT ![c] = FALSE]
          /\ UNCHANGED <<room, up, down, shadow, local, last, from, hmoves, waiting, sent, touched, unsent, adds, dels, meant, lost, tags, edits>>

\* the tag a change at id i is about: the element it sets or adds, else the one it removes
About(d, i, before, after) == IF d[i].k = "del" THEN before[i].tag ELSE IF d[i].k \in {"add", "put"} THEN d[i].e.tag ELSE after[i].tag

\* LiveSync.flush: the file read (a file parsing again written canonically), what differs from the shadow sent
Flush(c) ==
  /\ ~waiting[c]
  /\ LET v == View(c) d == Diff(shadow[c], v) IN
       /\ d # None
       /\ up' = [up EXCEPT ![c] = Append(@, [d |-> d, by |-> c])]
       /\ sent' = [sent EXCEPT ![c] = d]
       /\ meant' = (meant /\ \A i \in DOMAIN d : About(d, i, shadow[c], v) \in touched[c])
       /\ last' = [last EXCEPT ![c] = v]
       /\ from' = [from EXCEPT ![c] = FromAfter(c)]
       /\ hmoves' = [hmoves EXCEPT ![c] = IF broken[c] THEN @ ELSE <<>>]
       /\ local' = [local EXCEPT ![c] = IF broken[c] THEN @ ELSE v]
  /\ waiting' = [waiting EXCEPT ![c] = TRUE]
  /\ touched' = [touched EXCEPT ![c] = IF broken[c] THEN @ ELSE {}]
  /\ unsent' = [unsent EXCEPT ![c] = IF broken[c] THEN @ ELSE [t \in {} |-> 0]]
  /\ UNCHANGED <<room, down, shadow, broken, adds, dels, lost, tags, edits>>

\* RoomCore "change": stamped, applied, sent to every copy
Take(c) ==
  /\ up[c] # <<>>
  /\ LET m == Head(up[c])
         \* each element added stamped with when it was born (the room's revision; here its tag, as unique)
         d == [i \in DOMAIN m.d |-> IF m.d[i].k = "add" THEN [m.d[i] EXCEPT !.e.born = m.d[i].e.tag] ELSE m.d[i]]
     IN
       /\ room' = Apply(room, d)
       /\ up' = [up EXCEPT ![c] = Tail(@)]
       /\ down' = [k \in Copies |-> Append(down[k], [m EXCEPT !.d = d])]
  /\ UNCHANGED <<shadow, local, broken, last, from, hmoves, waiting, sent, touched, unsent, adds, dels, meant, lost, tags, edits>>

\* LiveSync.applyRemote: what changed here measured from the shadow with this copy's change on its way; the room's
\* change on the shadow; this copy's change on its way (unless this is its answer) and what changed here on top; the
\* file written, unless it is held (Hold)
Hear(c) ==
  /\ down[c] # <<>>
  /\ LET m == Head(down[c])
         answered == m.by = c /\ waiting[c]
         v == View(c)
         sh == Apply(shadow[c], m.d)
         landed == IF answered THEN sh ELSE Apply(sh, sent[c])
         before == Apply(shadow[c], sent[c])
         \* where each element this copy's change on its way added was, and is now (movedAdds)
         moves == {<<p, q, e>> \in Ids \X Ids \X {sent[c][i].e : i \in {k \in DOMAIN sent[c] : sent[c][k].k = "add"}} :
                     p # q /\ Eq(before[p], e) /\ Eq(landed[q], e)}
         base == RelabelBy(before, before, moves)
         mine == Diff(base, RelabelBy(before, v, moves))
         next == Apply(landed, mine)
         held == broken[c] /\ Hold
         disk == IF held THEN local[c] ELSE next
     IN /\ down' = [down EXCEPT ![c] = Tail(@)]
        /\ shadow' = [shadow EXCEPT ![c] = sh]
        /\ last' = [last EXCEPT ![c] = next]
        /\ from' = [from EXCEPT ![c] = IF held THEN FromAfter(c) ELSE None]
        /\ hmoves' = [hmoves EXCEPT ![c] = IF held /\ moves # {} THEN Append(@, moves) ELSE IF held THEN @ ELSE <<>>]
        /\ local' = [local EXCEPT ![c] = disk]
        /\ broken' = [broken EXCEPT ![c] = held]
        \* the edits here not yet sent, as a change: the person's file against what sync took it to be
        /\ LET pend == IF broken[c] THEN Diff(last[c], local[c]) ELSE mine
               ptags == {About(pend, i, IF broken[c] THEN last[c] ELSE base, IF broken[c] THEN local[c] ELSE v) : i \in DOMAIN pend}
           IN lost' = (lost \/ \E t \in DOMAIN unsent[c] \cap ptags :
                      /\ \E i \in Ids : Present(next, i) /\ next[i].tag = t
                      /\ ~\E i \in Ids : Present(disk, i) /\ disk[i].tag = t /\ disk[i].v = unsent[c][t])
        /\ waiting' = [waiting EXCEPT ![c] = IF answered THEN FALSE ELSE @]
        /\ sent' = [sent EXCEPT ![c] = IF answered THEN None ELSE @]
  /\ UNCHANGED <<room, up, touched, unsent, adds, dels, meant, tags, edits>>

\* a file parsing again is read with nothing to send (its edits undone): written canonically, no longer held
Read(c) ==
  /\ ~broken[c] /\ from[c] # None /\ Diff(shadow[c], View(c)) = None
  /\ last' = [last EXCEPT ![c] = View(c)]
  /\ local' = [local EXCEPT ![c] = View(c)]
  /\ from' = [from EXCEPT ![c] = None]
  /\ hmoves' = [hmoves EXCEPT ![c] = <<>>]
  /\ UNCHANGED <<room, up, down, shadow, broken, waiting, sent, touched, unsent, adds, dels, meant, lost, tags, edits>>

Next ==
  \/ \E c \in Copies : Add(c) \/ Break(c) \/ Fix(c) \/ Flush(c) \/ Read(c) \/ Take(c) \/ Hear(c)
  \/ \E c \in Copies, i \in Ids, v \in Values : Set(c, i, v)
  \/ \E c \in Copies, i \in Ids : Del(c, i)

\* every copy ends up reading its file and hearing the room (the file parses again in the end)
Spec == Init /\ [][Next]_vars

Quiet == \A c \in Copies : up[c] = <<>> /\ down[c] = <<>> /\ ~waiting[c] /\ ~broken[c] /\ from[c] = None /\ local[c] = shadow[c]

Agree == Quiet => \A c \in Copies : local[c] = room
NoLostAdd == Quiet => \A t \in adds \ dels : \E i \in Ids : Present(room, i) /\ room[i].tag = t
Meant == meant
NoLostEdit == ~lost
=============================================================================
