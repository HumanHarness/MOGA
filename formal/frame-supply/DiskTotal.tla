------------------------------ MODULE DiskTotal ------------------------------
(***************************************************************************)
(* One disk total for every project's caches on a volume                   *)
(* (docs/decisions/frame-supply.md, section 2.5; #2380).                   *)
(*                                                                         *)
(* Every process writes what it draws into the caches of its own project.  *)
(* Before a write it looks at the room left on the volume; now and then one *)
(* process sweeps all the projects' caches down under the total, under a   *)
(* lock whose dead holder is found out. A file read lately is in use.      *)
(*                                                                         *)
(* A file is one unit of the disk. `Of[f]` is the project it belongs to.   *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Files, Projects, Sweepers, Of,
  Disk,        \* units on the volume
  Total,       \* units the caches may hold after a sweep
  Free,        \* units a write must leave free
  MaxOther,    \* units the person's own files may come to take
  ReadsFloor,  \* a write looks at the room left first
  SeesAll,     \* a sweep counts every project's caches, not one's
  LooksAgain,  \* a file is looked at again before it goes
  Breaks,      \* a lock whose holder is gone is taken over
  Locks,       \* one sweep at a time
  MakesRoom,   \* a sweep leaves the room to be left, and room for a write too
  f1, f2, f3, f4, p1, p2

TwoEach == [f \in {f1, f2, f3, f4} |-> IF f \in {f1, f2} THEN p1 ELSE p2]

VARIABLES
  on,      \* files whole on disk
  part,    \* files being written
  used,    \* files in use: read lately
  other,   \* what the person's own files take
  crossed, \* a write of ours went past the room to be left
  hurt,    \* a file in use was let go
  holder,  \* who holds the lock, or "none"
  plan,    \* what each sweeper has chosen to let go
  state    \* "idle", "sweeping" or "dead", of each sweeper

vars == <<on, part, used, other, crossed, hurt, holder, plan, state>>

Taken == Cardinality(on \cup part) + other

TypeOK ==
  /\ on \subseteq Files /\ part \subseteq Files /\ on \cap part = {}
  /\ used \subseteq on
  /\ other \in 0..MaxOther
  /\ holder \in Sweepers \cup {"none"}
  /\ plan \in [Sweepers -> SUBSET Files]
  /\ state \in [Sweepers -> {"idle", "sweeping", "dead"}]

Init ==
  /\ on = {} /\ part = {} /\ used = {} /\ other = 0
  /\ crossed = FALSE /\ hurt = FALSE
  /\ holder = "none"
  /\ plan = [s \in Sweepers |-> {}]
  /\ state = [s \in Sweepers |-> "idle"]

Write(f) ==
  /\ f \notin on \cup part
  /\ Taken < Disk
  /\ ReadsFloor => Taken + 1 + Free <= Disk
  /\ part' = part \cup {f}
  /\ crossed' = (crossed \/ Taken + 1 + Free > Disk)
  /\ UNCHANGED <<on, used, other, hurt, holder, plan, state>>

(* Written whole, then moved to its name: it is in use, having just been drawn. *)
Publish(f) ==
  /\ f \in part
  /\ part' = part \ {f} /\ on' = on \cup {f} /\ used' = used \cup {f}
  /\ UNCHANGED <<other, crossed, hurt, holder, plan, state>>

(* The writer is gone: what it left is found out and removed. *)
LeftBehind(f) ==
  /\ f \in part
  /\ part' = part \ {f}
  /\ UNCHANGED <<on, used, other, crossed, hurt, holder, plan, state>>

Read(f) ==
  /\ f \in on \ used
  /\ used' = used \cup {f}
  /\ UNCHANGED <<on, part, other, crossed, hurt, holder, plan, state>>

Rest(f) ==
  /\ f \in used
  /\ used' = used \ {f}
  /\ UNCHANGED <<on, part, other, crossed, hurt, holder, plan, state>>

(* The person's own files grow: never ours to refuse. *)
Others ==
  /\ other < MaxOther /\ Taken < Disk
  /\ other' = other + 1
  /\ UNCHANGED <<on, part, used, crossed, hurt, holder, plan, state>>

(* What the caches may hold: the total, or less where the volume is short. *)
Allowed ==
  LET keep == Free + (IF MakesRoom THEN 1 ELSE 0)
      short == IF Taken + keep > Disk THEN Taken + keep - Disk ELSE 0
      held == Cardinality(on)
      room == IF held > short THEN held - short ELSE 0
  IN IF room < Total THEN room ELSE Total

Over == Cardinality(on) > Allowed

Seen(p) == IF SeesAll THEN on ELSE {f \in on : Of[f] = p}

Choose(s, p) ==
  /\ state[s] = "idle"
  /\ ~Locks \/ holder = "none"
  /\ Cardinality(Seen(p)) > Allowed
  /\ \E go \in SUBSET (Seen(p) \ used) :
       /\ go # {}
       /\ Cardinality(go) <= Cardinality(Seen(p)) - Allowed
       /\ plan' = [plan EXCEPT ![s] = go]
  /\ holder' = IF Locks THEN s ELSE holder
  /\ state' = [state EXCEPT ![s] = "sweeping"]
  /\ UNCHANGED <<on, part, used, other, crossed, hurt>>

(* A person empties one project's caches, or all: a sweep down to nothing of what they named. *)
Empty(s, named) ==
  /\ state[s] = "idle"
  /\ ~Locks \/ holder = "none"
  /\ LET go == {f \in on \ used : Of[f] \in named}
     IN go # {} /\ plan' = [plan EXCEPT ![s] = go]
  /\ holder' = IF Locks THEN s ELSE holder
  /\ state' = [state EXCEPT ![s] = "sweeping"]
  /\ UNCHANGED <<on, part, used, other, crossed, hurt>>

LetGo(s, f) ==
  /\ state[s] = "sweeping" /\ f \in plan[s]
  /\ plan' = [plan EXCEPT ![s] = @ \ {f}]
  /\ IF f \in on /\ (~LooksAgain \/ f \notin used)
     THEN /\ on' = on \ {f} /\ used' = used \ {f}
          /\ hurt' = (hurt \/ f \in used)
     ELSE UNCHANGED <<on, used, hurt>>
  /\ UNCHANGED <<part, other, crossed, holder, state>>

Finish(s) ==
  /\ state[s] = "sweeping" /\ plan[s] = {}
  /\ state' = [state EXCEPT ![s] = "idle"]
  /\ holder' = IF holder = s THEN "none" ELSE holder
  /\ UNCHANGED <<on, part, used, other, crossed, hurt, plan>>

(* One process may end mid-sweep: another is left to go on. *)
Die(s) ==
  /\ state[s] = "sweeping"
  /\ \A t \in Sweepers : state[t] # "dead"
  /\ state' = [state EXCEPT ![s] = "dead"]
  /\ plan' = [plan EXCEPT ![s] = {}]
  /\ UNCHANGED <<on, part, used, other, crossed, hurt, holder>>

Break ==
  /\ Breaks /\ holder # "none" /\ state[holder] = "dead"
  /\ holder' = "none"
  /\ UNCHANGED <<on, part, used, other, crossed, hurt, plan, state>>

Next ==
  \/ \E f \in Files : Write(f) \/ Publish(f) \/ LeftBehind(f) \/ Read(f) \/ Rest(f)
  \/ Others \/ Break
  \/ \E s \in Sweepers : Finish(s) \/ Die(s)
       \/ (\E p \in Projects : Choose(s, p) \/ Empty(s, {p})) \/ Empty(s, Projects) \/ (\E f \in Files : LetGo(s, f))

Fair ==
  /\ WF_vars(Break)
  /\ \A s \in Sweepers :
       /\ SF_vars(\E p \in Projects : Choose(s, p))
       /\ WF_vars(\E f \in Files : LetGo(s, f))
       /\ WF_vars(Finish(s))

Spec == Init /\ [][Next]_vars /\ Fair

(* No write of ours takes the room to be left. *)
RoomLeft == ~crossed
(* Nothing in use goes. *)
UseSpared == ~hurt
(* Two sweeps never let go of twice what is over. *)
OneSweep == Cardinality({s \in Sweepers : state[s] = "sweeping"}) <= 1

(* Once people stop reading and writing, the caches come down to what they may hold. *)
Quiet == part = {} /\ used = {}
Settles == <>[]Quiet => []<>~Over
(* And a new file has room again while the caches hold one nobody uses: writes stop short of the room to be left, so a
   sweep that waits for it to be taken never comes. *)
KeepsTaking == <>[]Quiet => []<>(on = {} \/ Taken + 1 + Free <= Disk)
=============================================================================
