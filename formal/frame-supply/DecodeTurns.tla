----------------------------- MODULE DecodeTurns -----------------------------
(***************************************************************************)
(* Clips' decoders taking turns (docs/decisions/frame-supply.md#classes).  *)
(* It stands for engine/src/media/ahead.rs `Turns`, `Wanted` and `work`:   *)
(* as many decode at once as the computer has cores, a frame starts only   *)
(* while none due sooner waits, and a decoder waits for its turn with what *)
(* its clip needs, which changes while it waits: the playhead jumps to it, *)
(* or it is closed.                                                        *)
(*                                                                         *)
(*  Reranks  when a change moves the wait to its new place, or ends it     *)
(*           where nothing is wanted any more: "at once", by whoever       *)
(*           changed it; "woken", by the decoder once it runs again;       *)
(*           "never", with its next turn                                   *)
(*  Engine   the clips that decode on the video engine, one frame after    *)
(*           another whatever is asked of it                               *)
(*  OneComing  there, coming cuts decode one at a time                     *)
(*  CutOrder  and the one that comes first goes first                      *)
(*  KeepsPlace  a clip gives that turn back and waits for its cut's next    *)
(*           frame in one step, not once it has handed its frame over      *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Clips, Cap, Reranks, Engine, OneComing, CutOrder, KeepsPlace

\* What a clip needs, most pressing first. Nothing waits below Coming.
Now == 0
OnScreen == 1
Coming == 2
Nothing == 3
Closed == 4

\* The order in which the clips' cuts come.
Cut == CHOOSE f \in [Clips -> 1..Cardinality(Clips)] : \A c, d \in Clips : f[c] = f[d] => c = d
Needs == 0..4

VARIABLES
  need,     \* what each clip needs
  waits,    \* what its decoder waits for a turn with; Nothing: it does not wait
  decoding, \* the clips whose decoder has a turn
  coming,   \* those of them on the engine whose frame was a coming cut's when they took it
  begun,    \* the clips on the engine partway through a coming cut's frames
  gone      \* closed clips whose decoder has ended

vars == <<need, waits, decoding, coming, begun, gone>>

TypeOK ==
  /\ need \in [Clips -> Needs] /\ waits \in [Clips -> 0..3]
  /\ decoding \subseteq Clips /\ gone \subseteq Clips /\ coming \subseteq decoding \cap Engine
  /\ begun \subseteq Engine
  /\ Cardinality(decoding) <= Cap

Init ==
  /\ need = [c \in Clips |-> Nothing] /\ waits = [c \in Clips |-> Nothing]
  /\ decoding = {} /\ coming = {} /\ begun = {} /\ gone = {}

Place(n) == IF n = Closed THEN Nothing ELSE n

\* A clip on screen always wants its next frame; the playhead waits on one, a cut comes, a clip closes. Playing asks
\* for no less than it did: what was asked for is given up by a turn, or by closing.
Want(c, n) ==
  /\ need[c] # Closed /\ (n < need[c] \/ n = Closed)
  /\ need' = [need EXCEPT ![c] = n]
  /\ waits' = IF Reranks = "at once" /\ waits[c] < Nothing THEN [waits EXCEPT ![c] = Place(n)] ELSE waits
  /\ begun' = begun \ {c}
  /\ UNCHANGED <<decoding, coming, gone>>

Wait(c) ==
  /\ c \notin decoding /\ waits[c] = Nothing /\ need[c] < Nothing
  /\ waits' = [waits EXCEPT ![c] = need[c]]
  /\ UNCHANGED <<need, decoding, coming, begun, gone>>

Rerank(c) ==
  /\ Reranks = "woken" /\ waits[c] < Nothing /\ need[c] # waits[c]
  /\ waits' = [waits EXCEPT ![c] = Place(need[c])]
  /\ UNCHANGED <<need, decoding, coming, begun, gone>>

\* A clip on the engine whose cut comes sooner waits for a turn there too.
Overtakes(c) == \E d \in Engine : waits[d] = Coming /\ Cut[d] < Cut[c]

\* With its turn it decodes what the clip needs most by then.
Take(c) ==
  /\ waits[c] < Nothing /\ Cardinality(decoding) < Cap
  /\ \A d \in Clips : waits[d] >= waits[c]
  /\ ~(OneComing /\ c \in Engine /\ waits[c] = Coming /\ coming # {})
  /\ CutOrder /\ c \in Engine /\ waits[c] = Coming => ~Overtakes(c)
  /\ coming' = IF c \in Engine /\ waits[c] = Coming THEN coming \cup {c} ELSE coming
  /\ waits' = [waits EXCEPT ![c] = Nothing]
  /\ decoding' = decoding \cup {c}
  /\ begun' = begun \ {c}
  /\ need' = [need EXCEPT ![c] = IF @ = Closed THEN Closed ELSE Nothing]
  /\ UNCHANGED gone

Give(c) ==
  /\ c \in decoding /\ decoding' = decoding \ {c} /\ coming' = coming \ {c}
  /\ LET more == c \in coming /\ need[c] = Coming IN
       /\ begun' = IF more THEN begun \cup {c} ELSE begun
       /\ waits' = IF more /\ KeepsPlace THEN [waits EXCEPT ![c] = Coming] ELSE waits
  /\ UNCHANGED <<need, gone>>

End(c) ==
  /\ need[c] = Closed /\ c \notin decoding /\ waits[c] = Nothing /\ c \notin gone
  /\ gone' = gone \cup {c}
  /\ UNCHANGED <<need, waits, decoding, coming, begun>>

Next == \E c \in Clips :
  \/ \E n \in {Now, OnScreen, Coming, Closed} : Want(c, n)
  \/ Wait(c) \/ Rerank(c) \/ Take(c) \/ Give(c) \/ End(c)

Spec == Init /\ [][Next]_vars /\ \A c \in Clips :
  /\ WF_vars(Wait(c)) /\ WF_vars(Rerank(c)) /\ SF_vars(Take(c)) /\ WF_vars(Give(c)) /\ WF_vars(End(c))

\* A turn goes to nobody while another decoder waits whose clip needs its frame sooner.
SoonestFirst == [][\A c \in Clips : (c \in decoding' \ decoding) =>
  \A d \in Clips : waits[d] < Nothing => need[d] >= need[c]]_vars
\* A frame for the screen finds one frame of a coming cut before it on the engine at most.
OneAhead == Cardinality(coming) <= 1
\* The engine's turn for a coming cut goes to the one that comes first.
SoonestCut == [][\A c \in Clips : (c \in coming' \ coming) => ~Overtakes(c)]_vars
\* No later cut's frame comes between two frames of a coming cut.
ReadThrough == [][\A c \in Clips : (c \in coming' \ coming) => \A d \in begun \ {c} : Cut[c] < Cut[d]]_vars
\* What the playhead waits on is decoded, however much is wanted on screen meanwhile.
PlayheadServed == \A c \in Clips : (need[c] = Now) ~> (need[c] # Now)
\* A closed clip's decoder ends, and does not wait for the others to have nothing to do.
ClosedEnds == \A c \in Clips : (need[c] = Closed) ~> (c \in gone)
================================================================================
