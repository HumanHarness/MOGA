----------------------------- MODULE Profile -----------------------------
\* A person's profile kept in their space, its name and picture copied to D1's users row for the Marketplace's cards
\* (hub/space-personal.ts, docs/decisions/hub.md#personal-spaces). Only a person the Marketplace shows has a row: one who
\* publishes, redeems a creator's invite, or whom MOGA trusts (the space is told so: `indexed`). The space writes the
\* row, whole, after each change; the write can be lost (the Worker cut off), or land late, after a newer one. Three
\* guards, each a constant so a config can turn one off:
\*   Outbox     the space keeps that the row is owed, and its alarm writes it again until D1 takes it
\*   Stamp      each write carries when the profile changed; D1 keeps a row only from a newer one
\*   TellSpace  publishing tells the space first that the person is on the Marketplace, and the space writes the row;
\*              without it, publishing writes the row itself and the space never learns it owes one
EXTENDS Naturals

CONSTANTS MaxRenames, MaxLoss, Outbox, Stamp, TellSpace

VARIABLES prof, indexed, due, row, msgs, renames, lost, shown

vars == <<prof, indexed, due, row, msgs, renames, lost, shown>>

\* the profile's version is its stamp; 0: D1 has no row
Init ==
  /\ prof = 1 /\ indexed = FALSE /\ due = FALSE /\ row = 0 /\ msgs = {}
  /\ renames = 0 /\ lost = 0 /\ shown = FALSE

\* a rename (or a new picture), in one step of the space; a person with a row owes it the change
Rename ==
  /\ renames < MaxRenames
  /\ prof' = prof + 1
  /\ due' = indexed
  /\ renames' = renames + 1
  /\ UNCHANGED <<indexed, row, msgs, lost, shown>>

\* they publish (or become a creator, or are trusted): on the Marketplace from now. With TellSpace the space is told
\* and owes the row; without it, publishing writes the row itself, as the profile is now
Index ==
  /\ ~shown
  /\ shown' = TRUE
  /\ IF TellSpace
       THEN /\ indexed' = TRUE /\ due' = TRUE /\ UNCHANGED msgs
       ELSE /\ msgs' = msgs \cup {prof} /\ UNCHANGED <<indexed, due>>
  /\ UNCHANGED <<prof, row, renames, lost>>

\* the space writes the row as the profile is now (at once, and by its alarm while it is owed); without Outbox, once
Send ==
  /\ due
  /\ msgs' = msgs \cup {prof}
  /\ due' = IF Outbox THEN due ELSE FALSE
  /\ UNCHANGED <<prof, indexed, row, renames, lost, shown>>

Lose(m) ==
  /\ lost < MaxLoss /\ m \in msgs
  /\ msgs' = msgs \ {m}
  /\ lost' = lost + 1
  /\ UNCHANGED <<prof, indexed, due, row, renames, shown>>

\* D1 takes a write, in any order, again or late: with Stamp only one newer than the row
Land(m) ==
  /\ m \in msgs
  /\ row' = IF Stamp /\ m <= row THEN row ELSE m
  /\ msgs' = msgs \ {m}
  /\ UNCHANGED <<prof, indexed, due, renames, lost, shown>>

\* the space hears D1 took the profile as it is now: owes nothing
Done ==
  /\ due /\ row = prof
  /\ due' = FALSE
  /\ UNCHANGED <<prof, indexed, row, msgs, renames, lost, shown>>

Next == Rename \/ Index \/ Send \/ Done \/ \E m \in msgs : Lose(m) \/ Land(m)

Fair == WF_vars(Send) /\ WF_vars(Done) /\ \A m \in 1..(MaxRenames + 1) : WF_vars(m \in msgs /\ Land(m))

Spec == Init /\ [][Next]_vars /\ Fair

\* safety: D1 never shows a profile newer than the person's (nor one they never had)
NoFuture == row <= prof
\* the card shows the person's profile as it is now, once they are on the Marketplace, and keeps showing it
Settles == <>[](shown => row = prof)
=============================================================================
