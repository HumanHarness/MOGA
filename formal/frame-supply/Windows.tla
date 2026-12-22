------------------------------- MODULE Windows -------------------------------
(***************************************************************************)
(* Several projects open in one app, and what each window's stage may hold *)
(* of the app's memory (docs/decisions/frame-supply.md#windows). Two       *)
(* windows in one process, with one device and one ledger. A window is     *)
(* shown, minimised to the taskbar, or gone (closed, or the app is in the  *)
(* tray with its interface unloaded). One shown window has the focus. A    *)
(* window holds the frame it shows, and frames read ahead of its playhead. *)
(* Nothing of it is built: today every stage asks the one ledger as if it  *)
(* were alone (engine/src/memory.rs).                                      *)
(*                                                                         *)
(* A window covered by another is not a state: it is shown.                *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. No more is held than there is (NoOver).                             *)
(*  2. A shown window always has the frame it shows (ShownKept).           *)
(*  3. A window that is gone holds nothing (GoneHoldsNothing).             *)
(*  4. What a window read ahead is taken from it only when it goes or when *)
(*     nothing is free: minimising throws nothing away (KeptUntilNeeded).  *)
(*  5. A minimised window reads nothing ahead (MinReadsNothing).           *)
(*  6. The window with the focus, playing, gets frames ahead, whatever the *)
(*     others hold (FocusServed).                                          *)
(*                                                                         *)
(* Switches, each one guard of the design turned off:                      *)
(*  Floor    the frame a shown window shows is never taken                 *)
(*  Focus    the focused window takes what another shown window read ahead *)
(*  Release  a window that goes gives everything back                      *)
(*  Lazy     minimising keeps what was read, until someone needs it        *)
(*  Quiet    a minimised window does not read ahead                        *)
(*                                                                         *)
(* Left out: the other processes (an export, the broker: Lending.tla and   *)
(* Broker.tla), sound, sizes (a frame is one unit), a third window, and    *)
(* the hardware decoder's places.                                          *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Budget, Floor, Focus, Release, Lazy, Quiet

W == {"a", "b"}
Other(w) == IF w = "a" THEN "b" ELSE "a"

VARIABLES state, play, focus, frame, ahead

vars == <<state, play, focus, frame, ahead>>

Held == frame["a"] + frame["b"] + ahead["a"] + ahead["b"]
Free == Budget - Held

TypeOK ==
  /\ state \in [W -> {"shown", "min", "gone"}]
  /\ play \in [W -> BOOLEAN]
  /\ focus \in W \cup {"none"}
  /\ frame \in [W -> 0..1]
  /\ ahead \in [W -> 0..Budget]

Init ==
  /\ state = [w \in W |-> "gone"]
  /\ play = [w \in W |-> FALSE]
  /\ focus = "none"
  /\ frame = [w \in W |-> 0]
  /\ ahead = [w \in W |-> 0]

(* The frame a window shows: from what is free, else from what the other  *)
(* read ahead, else (the other minimised) from the frame it kept.          *)
WithFrame(w) ==
  LET v == Other(w) IN
  IF frame[w] = 1 THEN /\ UNCHANGED <<frame, ahead>>
  ELSE IF Free > 0 THEN /\ frame' = [frame EXCEPT ![w] = 1]
                        /\ UNCHANGED ahead
  ELSE IF ahead[w] > 0 THEN /\ frame' = [frame EXCEPT ![w] = 1]
                            /\ ahead' = [ahead EXCEPT ![w] = @ - 1]
  ELSE IF ahead[v] > 0 THEN /\ frame' = [frame EXCEPT ![w] = 1]
                            /\ ahead' = [ahead EXCEPT ![v] = @ - 1]
  ELSE /\ state[v] = "min"
       /\ frame[v] = 1
       /\ frame' = [frame EXCEPT ![w] = 1, ![v] = 0]
       /\ UNCHANGED ahead

(* A project's window is opened, or brought back from the taskbar. *)
Show(w) ==
  /\ state[w] # "shown"
  /\ state' = [state EXCEPT ![w] = "shown"]
  /\ focus' = w
  /\ WithFrame(w)
  /\ UNCHANGED play

FocusAfter(w) == IF focus # w THEN focus
                 ELSE IF state[Other(w)] = "shown" THEN Other(w) ELSE "none"

(* Minimised to the taskbar: it plays on (its sound goes on), draws        *)
(* nothing, and keeps what it has until someone needs it.                  *)
Minimise(w) ==
  /\ state[w] = "shown"
  /\ state' = [state EXCEPT ![w] = "min"]
  /\ focus' = FocusAfter(w)
  /\ ahead' = IF Lazy THEN ahead ELSE [ahead EXCEPT ![w] = 0]
  /\ UNCHANGED <<play, frame>>

(* Closed, or the interface unloaded into the tray: it gives all back. *)
Unload(w) ==
  /\ state[w] # "gone"
  /\ state' = [state EXCEPT ![w] = "gone"]
  /\ focus' = FocusAfter(w)
  /\ play' = [play EXCEPT ![w] = FALSE]
  /\ IF Release THEN /\ frame' = [frame EXCEPT ![w] = 0]
                     /\ ahead' = [ahead EXCEPT ![w] = 0]
     ELSE UNCHANGED <<frame, ahead>>

Point(w) ==
  /\ state[w] = "shown"
  /\ focus # w
  /\ focus' = w
  /\ UNCHANGED <<state, play, frame, ahead>>

Toggle(w) ==
  /\ state[w] # "gone"
  /\ play' = [play EXCEPT ![w] = ~@]
  /\ UNCHANGED <<state, focus, frame, ahead>>

(* A playing window reads a frame ahead: from what is free; else from a   *)
(* minimised window, its read frames first and then the one it kept; else, *)
(* if it has the focus, from what another shown window read ahead.         *)
Fill(w) ==
  LET v == Other(w) IN
  /\ play[w]
  /\ state[w] = "shown" \/ (~Quiet /\ state[w] = "min")
  /\ ahead[w] < Budget - 1
  /\ UNCHANGED <<state, play, focus>>
  /\ \/ /\ Free > 0
        /\ ahead' = [ahead EXCEPT ![w] = @ + 1]
        /\ UNCHANGED frame
     \/ /\ Free = 0
        /\ ahead[v] > 0
        /\ state[v] = "min" \/ (Focus /\ focus = w)
        /\ ahead' = [ahead EXCEPT ![w] = @ + 1, ![v] = @ - 1]
        /\ UNCHANGED frame
     \/ /\ Free = 0
        /\ ahead[v] = 0
        /\ frame[v] = 1
        /\ state[v] = "min" \/ (~Floor /\ focus = w)
        /\ ahead' = [ahead EXCEPT ![w] = @ + 1]
        /\ frame' = [frame EXCEPT ![v] = 0]

Next == \E w \in W : Show(w) \/ Minimise(w) \/ Unload(w) \/ Point(w) \/ Toggle(w) \/ Fill(w)

Spec == Init /\ [][Next]_vars /\ \A w \in W : WF_vars(Fill(w))

NoOver == Held <= Budget

FocusShown == focus # "none" => state[focus] = "shown"

ShownKept == \A w \in W : state[w] = "shown" => frame[w] = 1

GoneHoldsNothing == \A w \in W : state[w] = "gone" => frame[w] = 0 /\ ahead[w] = 0

KeptUntilNeeded ==
  [][\A w \in W : ahead'[w] < ahead[w] => (state'[w] = "gone" \/ Free = 0)]_vars

MinReadsNothing ==
  [][\A w \in W : ahead'[w] > ahead[w] => state[w] = "shown"]_vars

FocusServed ==
  \A w \in W : (focus = w /\ play[w]) ~> (ahead[w] > 0 \/ focus # w \/ ~play[w])
=============================================================================
