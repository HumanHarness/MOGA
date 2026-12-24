------------------------------ MODULE Formats ------------------------------
EXTENDS Naturals, Sequences, FiniteSets
\* Copies of one project in two formats (docs/decisions/sync.md#formats). Copies edit and convert in any order. A
\* project is its format and the edits in it. An edit measured in one format has no place in the other, and a
\* conversion writes its files whole, so it holds what its copy had.
\* Fault: "none" the code; "take" the room takes a change in any format; "rev" the room takes a conversion of an older
\* revision; "level" a copy merges without bringing both sides to one format.
CONSTANTS Copies, Edits, Fault
VARIABLES room,   \* every revision: [fmt, has]; the last is the project
          shadow, \* per copy, the revision it heard last
          disk,   \* per copy, its files
          flight, \* per copy, its change on its way
          made    \* the edits made so far
vars == <<room, shadow, disk, flight, made>>
None == [t |-> "none"]
Now == room[Len(room)]
Max(a, b) == IF a > b THEN a ELSE b
Init == /\ room = <<[fmt |-> 2, has |-> {}]>>
        /\ shadow = [c \in Copies |-> 1]
        /\ disk = [c \in Copies |-> [fmt |-> 2, has |-> {}]]
        /\ flight = [c \in Copies |-> None]
        /\ made = {}
Edit(c, e) == /\ e \notin made /\ made' = made \cup {e}
              /\ disk' = [disk EXCEPT ![c].has = @ \cup {e}]
              /\ UNCHANGED <<room, shadow, flight>>
Convert(c) == /\ disk[c].fmt = 2 /\ disk' = [disk EXCEPT ![c].fmt = 3]
              /\ UNCHANGED <<room, shadow, flight, made>>
\* Measured from the room's project as this copy has it (Flight.made).
Send(c) == /\ flight[c] = None /\ disk[c] # room[shadow[c]]
           /\ flight' = [flight EXCEPT ![c] = [t |-> "on", rev |-> shadow[c], from |-> room[shadow[c]].fmt, to |-> disk[c].fmt,
                                              add |-> disk[c].has \ room[shadow[c]].has, whole |-> disk[c].has]]
           /\ UNCHANGED <<room, shadow, disk, made>>
\* core/format-version.ts inDate
InDate(m) == /\ Fault = "take" \/ m.from = Now.fmt
             /\ m.to = m.from \/ Fault \in {"take", "rev"} \/ m.rev = Len(room)
Applied(m) == [fmt |-> Max(m.to, Now.fmt),
               has |-> IF m.to > m.from THEN m.whole ELSE IF m.from = Now.fmt THEN Now.has \cup m.add ELSE Now.has]
\* What a copy's files are with the room's project r on them (ops/live-format.ts meet).
Merged(c, r) == LET was == room[shadow[c]]
                    d == disk[c]
                    mine == d.has \ was.has
                IN IF Fault # "level" \/ (d.fmt = was.fmt /\ was.fmt = r.fmt) THEN [fmt |-> Max(d.fmt, r.fmt), has |-> r.has \cup mine]
                   ELSE IF d.fmt > was.fmt THEN [fmt |-> 3, has |-> d.has]
                   ELSE [fmt |-> r.fmt, has |-> r.has]
\* The room answers one change at a time. A refusal says the whole project.
Take(c) == /\ flight[c].t = "on"
           /\ IF InDate(flight[c])
                THEN /\ room' = Append(room, Applied(flight[c]))
                     /\ flight' = [flight EXCEPT ![c] = [t |-> "in", at |-> Len(room) + 1]]
                ELSE /\ flight' = [flight EXCEPT ![c] = [t |-> "refused", at |-> Len(room)]]
                     /\ UNCHANGED room
           /\ UNCHANGED <<shadow, disk, made>>
Hear(c) == /\ shadow[c] < Len(room)
           /\ LET n == shadow[c] + 1
                  answer == flight[c].t = "in" /\ flight[c].at = n
              IN /\ shadow' = [shadow EXCEPT ![c] = n]
                 /\ disk' = [disk EXCEPT ![c] = Merged(c, room[n])]
                 /\ flight' = IF answer THEN [flight EXCEPT ![c] = None] ELSE flight
           /\ UNCHANGED <<room, made>>
\* It comes after every revision before it, on one socket.
Refused(c) == /\ flight[c].t = "refused" /\ shadow[c] >= flight[c].at
              /\ flight' = [flight EXCEPT ![c] = None]
              /\ UNCHANGED <<room, shadow, disk, made>>
Next == \E c \in Copies : Convert(c) \/ Send(c) \/ Take(c) \/ Hear(c) \/ Refused(c) \/ \E e \in Edits : Edit(c, e)
Fair == \A c \in Copies : WF_vars(Send(c)) /\ WF_vars(Take(c)) /\ WF_vars(Hear(c)) /\ WF_vars(Refused(c))
Spec == Init /\ [][Next]_vars /\ Fair
Quiet == \A c \in Copies : flight[c] = None /\ shadow[c] = Len(room) /\ disk[c] = Now
\* Every edit is in the project once nothing is left to send.
Lands == Quiet => Now.has = made
\* The format of a synced project never goes back.
Up == \A i \in 1..(Len(room) - 1) : room[i].fmt <= room[i + 1].fmt
\* A refused change is measured again and taken in the end: nothing is sent for ever.
Settles == <>[]Quiet
=============================================================================
