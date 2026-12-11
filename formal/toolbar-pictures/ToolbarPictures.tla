---- MODULE ToolbarPictures ----
EXTENDS Naturals
CONSTANTS MatchInputs, RetireCuts
VARIABLES wanted, still, boxes, pending, picture
vars == <<wanted, still, boxes, pending, picture>>
Empty == <<0, 0>>

Init == /\ wanted = 1 /\ still = 0 /\ boxes = 0
        /\ pending = {} /\ picture = Empty

(* A note changes start or theme while its selection toolbar stays mounted.
   The card is cleared; old stills, measurements and replies can outlive it. *)
Change == /\ wanted = 1 /\ wanted' = 2 /\ picture' = Empty
          /\ UNCHANGED <<still, boxes, pending>>

Still == /\ still # wanted /\ still' = wanted
         /\ UNCHANGED <<wanted, boxes, pending, picture>>
Measure == /\ boxes # wanted /\ boxes' = wanted
            /\ UNCHANGED <<wanted, still, pending, picture>>

(* A cache hit and an asynchronous crop have the same inputs. The code
   stops requesting a crop for an element once it has a picture. *)
Issue == /\ picture = Empty /\ still # 0 /\ boxes # 0
         /\ ~MatchInputs \/ (still = wanted /\ boxes = wanted)
         /\ <<wanted, still, boxes>> \notin pending
         /\ pending' = pending \cup {<<wanted, still, boxes>>}
         /\ UNCHANGED <<wanted, still, boxes, picture>>
Reply(c) == /\ c \in pending /\ pending' = pending \ {c}
            /\ picture' = IF RetireCuts /\ c[1] # wanted THEN picture ELSE <<c[2], c[3]>>
            /\ UNCHANGED <<wanted, still, boxes>>
Deliver == \E c \in pending : Reply(c)
Next == Change \/ Still \/ Measure \/ Issue \/ Deliver
Spec == Init /\ [][Next]_vars /\ WF_vars(Still) /\ WF_vars(Measure)
             /\ WF_vars(Issue) /\ WF_vars(Deliver)

OwnPicture == picture = Empty \/ picture = <<wanted, wanted>>
Finishes == [](wanted = 2 => <>(picture = <<2, 2>>))
====
