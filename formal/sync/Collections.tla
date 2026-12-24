--------------------------- MODULE Collections ---------------------------
\* #1592, #1812. Two copies each issue one operation. Either can send before or
\* after hearing the other. The room orders sends, each copy hears the
\* applied patches in revision order, and one copy may lag the other.
\* Only identity and value are checked here. Reply order, tag display order,
\* parsing and the local optimistic overlay are outside this model.
EXTENDS Naturals, Sequences

CONSTANT Whole
Copies == {1, 2}
Keys == {"x", "y"}
\* Lists of names: a note's tags, and an index file's list (library/folders.json's folders, core/sync-index.ts), which
\* stays when it is empty. Maps made as a whole: a locale file, and an index file's table (library/media.json).
Lists == {"tags", "names"}
Maps == {"locale", "table"}
Empty == [k \in Keys |-> 0]   \* 0 is absent, 1 and 2 are distinct values
VARIABLES kind, room, want, copy, sent, events, heard
vars == <<kind, room, want, copy, sent, events, heard>>

Collection(alive, exists, entries) ==
  [alive |-> alive, exists |-> exists, entries |-> entries]
\* Removing the parent note prevents late replies or tags recreating it.
\* Removing a locale file still allows an explicit new file to be created.
Removed == Collection(kind \in Maps, FALSE, Empty)

Init ==
  /\ kind \in {"thread", "tags", "locale", "names", "table"}
  /\ room \in {Collection(TRUE, FALSE, Empty), Collection(TRUE, TRUE, Empty),
               Collection(TRUE, TRUE, [Empty EXCEPT !["x"] = 1]),
               Collection(TRUE, TRUE, [k \in Keys |-> 1])}
  /\ want = room
  /\ copy = [c \in Copies |-> room]
  /\ sent = [c \in Copies |-> [phase |-> "idle"]]
  /\ heard = [c \in Copies |-> 0]
  /\ events = <<>>

\* core/sync-patch.ts. Compare the sender's old and new values. Whole selects
\* the former bug for one kind, leaving the other kinds alone.
Encode(old, result, remove) ==
  LET all == kind = Whole /\ (kind \in Lists \/ ~old.exists)
      keys == {k \in Keys : all \/ old.entries[k] # result[k]}
  IN [remove |-> remove, create |-> ~old.exists, patch |-> [k \in keys |-> result[k]]]

Apply(x, msg) ==
  IF msg.remove THEN Removed
  ELSE IF ~x.alive \/ (kind \in Maps /\ ~x.exists /\ ~msg.create) THEN x
  ELSE LET y == [k \in Keys |-> IF k \in DOMAIN msg.patch THEN msg.patch[k] ELSE x.entries[k]]
       IN Collection(TRUE, kind # "tags" \/ y # Empty, y)

\* Reference semantics use the original operation, independent of its encoding.
Intended(x, op) ==
  IF op.remove THEN Removed
  ELSE IF ~x.alive \/ (kind \in Maps /\ op.existed /\ ~x.exists) THEN x
  ELSE LET y == [x.entries EXCEPT ![op.key] = op.value]
       IN Collection(TRUE, kind # "tags" \/ y # Empty, y)

Send(c, key, value, remove) ==
  LET old == copy[c]
      result == [old.entries EXCEPT ![key] = value]
  IN /\ sent[c].phase = "idle" /\ old.alive
     /\ IF remove THEN kind \notin Maps \/ old.exists
        ELSE /\ result # old.entries
             /\ CASE kind = "thread" -> old.entries[key] = 0 /\ value = 1
                  [] kind \in Lists -> value \in {0, 1}
                  [] kind \in Maps -> TRUE
     /\ sent' = [sent EXCEPT ![c] =
           [phase |-> "sent", key |-> key, value |-> value, existed |-> old.exists,
            remove |-> remove, after |-> result, msg |-> Encode(old, result, remove)]]
     /\ UNCHANGED <<kind, room, want, copy, events, heard>>

\* The room publishes resolved collections to readers that apply plain patches.
\* It must publish its own merged value, not the sender's original collection.
Published(op, result) ==
  IF op.remove \/ (kind \notin Lists /\ op.existed) THEN op.msg
  ELSE [op.msg EXCEPT !.patch = IF Whole = "stale" THEN op.after ELSE result.entries]

Take(c) ==
  /\ sent[c].phase = "sent"
  /\ room' = Apply(room, sent[c].msg)
  /\ want' = Intended(want, sent[c])
  /\ events' = Append(events, Published(sent[c], room'))
  /\ sent' = [sent EXCEPT ![c] = [phase |-> "done"]]
  /\ UNCHANGED <<kind, copy, heard>>

Hear(c) ==
  /\ heard[c] < Len(events)
  /\ copy' = [copy EXCEPT ![c] = Apply(@, events[heard[c] + 1])]
  /\ heard' = [heard EXCEPT ![c] = @ + 1]
  /\ UNCHANGED <<kind, room, want, sent, events>>

Next ==
  \E c \in Copies :
    \/ \E k \in Keys, v \in 0..2 : Send(c, k, v, FALSE)
    \/ Send(c, "x", 0, TRUE)
    \/ Take(c)
    \/ Hear(c)

Kept == room = want
Agree == \A c \in Copies : heard[c] = Len(events) => copy[c] = room
Spec == Init /\ [][Next]_vars
==========================================================================
