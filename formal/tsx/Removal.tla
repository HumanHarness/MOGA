------------------------ MODULE Removal ------------------------
\* One copy removes an element while another, not having heard it, takes one
\* or two steps with the same element (#2647, core/tsx-refactor.ts followMove,
\* removing, escaped). A rename or a move is one relocation; a group has the
\* element inside a new one, which no relocation says; or the other removes it
\* too, alone or with an element of the same name made elsewhere before. The
\* removing copy hears the steps one by one, or, away for long, only the
\* project after them.
EXTENDS Naturals, Sequences
CONSTANT Policy
VARIABLES place, birth, rev, log, twin, removed, heard, at, stamp, open, told, away
vars == <<place, birth, rev, log, twin, removed, heard, at, stamp, open, told, away>>
Steps == {"relocate", "group", "remove", "twin"}
Init ==
  /\ place = 1 /\ birth = 1 /\ rev = 1 /\ log = <<>> /\ twin = 0
  /\ removed = FALSE /\ heard = 1 /\ at = 1 /\ stamp = 1 /\ open = TRUE /\ told = FALSE
  /\ away \in BOOLEAN

\* place 0: gone. Every step that puts it elsewhere gives it a new birth.
Peer(s) ==
  /\ rev < 3 /\ open
  /\ place # 0
  /\ s = "twin" => twin = 0
  /\ rev' = rev + 1
  /\ place' = CASE s = "remove" -> 0 [] s = "twin" -> place [] OTHER -> place + 1
  /\ birth' = IF s \in {"relocate", "group"} THEN rev + 1 ELSE birth
  /\ twin' = IF s = "twin" THEN rev + 1 ELSE twin
  /\ log' = Append(log, [step |-> s, from |-> place, was |-> birth, to |-> place', birth |-> birth', twin |-> twin'])
  /\ UNCHANGED <<removed, heard, at, stamp, open, told, away>>

\* The removal names the element's place and birth as its copy has them.
Remove == /\ ~removed /\ removed' = TRUE
          /\ UNCHANGED <<place, birth, rev, log, twin, heard, at, stamp, open, told, away>>

\* An element of its name, born since the project this copy last had.
Seen(p, b, t) == (p # 0 /\ b > heard) \/ t > heard
Hear ==
  /\ removed /\ ~away /\ heard < rev
  /\ LET e == log[heard]
         mine == at = e.from /\ stamp = e.was
         follows == mine /\ e.step = "relocate" /\ Policy # "before"
     IN /\ at' = IF follows THEN e.to ELSE at
        /\ stamp' = IF follows THEN e.birth ELSE stamp
        /\ told' = (told \/ (Policy = "live" /\ mine /\ ~follows /\ e.step # "twin" /\ Seen(e.to, e.birth, e.twin)))
  /\ heard' = heard + 1
  /\ UNCHANGED <<place, birth, rev, log, twin, removed, open, away>>
HearWhole ==
  /\ removed /\ away /\ heard < rev
  /\ told' = (told \/ (Policy = "live" /\ ~(place = at /\ birth = stamp) /\ Seen(place, birth, twin)))
  /\ heard' = rev
  /\ UNCHANGED <<place, birth, rev, log, twin, removed, at, stamp, open, away>>

\* The room applies it, following the relocations the copy had not heard when it sent.
Land ==
  /\ removed /\ open /\ heard = rev
  /\ open' = FALSE
  /\ place' = IF place = at /\ birth = stamp THEN 0 ELSE place
  /\ UNCHANGED <<birth, rev, log, twin, removed, heard, at, stamp, told, away>>
Spec == Init /\ [][(\E s \in Steps : Peer(s)) \/ Remove \/ Hear \/ HearWhole \/ Land]_vars

\* The element is gone, or its copy was told it is not.
NoSilentLoss == ~open /\ place # 0 => told
\* Nothing is said where the element only moved or was removed. Away, a namesake made
\* meanwhile cannot be told from it.
NoFalseAlarm == ~open /\ ~away /\ (\A i \in DOMAIN log : log[i].step # "group") => ~told
\* A relocation alone never leaves it there.
Follows == ~open /\ ~away /\ (\A i \in DOMAIN log : log[i].step # "group") => place = 0
=================================================================
