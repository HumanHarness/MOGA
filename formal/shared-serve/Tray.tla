------------------------------- MODULE Tray -------------------------------
(***************************************************************************)
(* What closing the last window of the app does                            *)
(* (docs/decisions/shared-serve.md#tray; studio/features/last-window.ts,   *)
(* studio/features/tray.tsx, studio/features/export.tsx).                  *)
(*                                                                         *)
(* The app gives its videos to the serve one after another, so they end    *)
(* with the app. The serve is nobody's child: an agent's work there goes   *)
(* on without it. Closing the last window asks the serve what it is used   *)
(* for, and anything may happen before the answer is acted on.             *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. The app never ends by itself with a video still to be exported      *)
(*     (NoneLost), nor with a window open (NotUnderAWindow).               *)
(*  2. Without a window and with nothing being done, it ends (Ends).       *)
(*                                                                         *)
(* Switches, each one guard of the design turned off:                      *)
(*  Fresh   the videos and the windows are looked at again once the serve  *)
(*          has answered; off, as they were when it was asked              *)
(*  Keeps   the closed window's exports go on; off, they end with it, as   *)
(*          before this                                                    *)
(*                                                                         *)
(* Left out: the person quitting (they are asked), a serve that does not   *)
(* answer, the Mac, where nothing but the person quits the app, and what   *)
(* is said: test/last-window-monkey.test.ts walks those.                   *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Fresh, Keeps, Opens, Videos

VARIABLES windows, videos, others, asked, app, opened, made, lost

vars == <<windows, videos, others, asked, app, opened, made, lost>>

None == [for |-> "none", windows |-> 0, videos |-> 0, others |-> FALSE]

TypeOK ==
  /\ windows \in 0..(Opens + 1)
  /\ videos \in 0..Videos
  /\ others \in BOOLEAN
  /\ asked \in [for : {"none", "close", "look"}, windows : 0..(Opens + 1), videos : 0..Videos, others : BOOLEAN]
  /\ app \in {"on", "ended", "endedUnder"}
  /\ opened \in 0..Opens
  /\ made \in 0..Videos
  /\ lost \in BOOLEAN

Init ==
  /\ windows = 1
  /\ videos = 0
  /\ others = FALSE
  /\ asked = None
  /\ app = "on"
  /\ opened = 0
  /\ made = 0
  /\ lost = FALSE

Open ==
  /\ app = "on" /\ opened < Opens
  /\ windows' = windows + 1
  /\ opened' = opened + 1
  /\ UNCHANGED <<videos, others, asked, app, made, lost>>

(* One of several closes at once. *)
CloseOne ==
  /\ app = "on" /\ windows > 1
  /\ windows' = windows - 1
  /\ UNCHANGED <<videos, others, asked, app, opened, made, lost>>

Export ==
  /\ app = "on" /\ windows > 0 /\ made < Videos
  /\ videos' = videos + 1
  /\ made' = made + 1
  /\ UNCHANGED <<windows, others, asked, app, opened, lost>>

Exported ==
  /\ app = "on" /\ videos > 0
  /\ videos' = videos - 1
  /\ UNCHANGED <<windows, others, asked, app, opened, made, lost>>

(* An agent connects, a room has something to get. *)
OthersCome ==
  /\ ~others /\ windows > 0
  /\ others' = TRUE
  /\ UNCHANGED <<windows, videos, asked, app, opened, made, lost>>

OthersGo ==
  /\ others
  /\ others' = FALSE
  /\ UNCHANGED <<windows, videos, asked, app, opened, made, lost>>

Ask(for) ==
  /\ app = "on" /\ asked = None
  /\ IF for = "close" THEN windows = 1 ELSE windows = 0
  /\ asked' = [for |-> for, windows |-> windows, videos |-> videos, others |-> others]
  /\ UNCHANGED <<windows, videos, others, app, opened, made, lost>>

SeenWindows == IF Fresh THEN windows ELSE asked.windows
SeenVideos == IF Fresh THEN videos ELSE asked.videos
Idle == SeenVideos = 0 /\ ~asked.others

(* The app ends: what it was still to export is lost. *)
End(left) ==
  /\ app' = IF left > 0 THEN "endedUnder" ELSE "ended"
  /\ lost' = (lost \/ videos > 0)

Close ==
  /\ app = "on" /\ asked.for = "close"
  /\ asked' = None
  /\ IF windows = 0
     THEN UNCHANGED <<windows, videos, app, lost>>
     ELSE /\ windows' = windows - 1
          /\ videos' = IF Keeps \/ windows > 1 THEN videos ELSE 0
          /\ IF SeenWindows = 1 /\ Idle /\ windows = 1
             THEN End(0)
             ELSE /\ app' = app
                  /\ lost' = (lost \/ (~Keeps /\ windows = 1 /\ videos > 0))
  /\ UNCHANGED <<others, opened, made>>

Look ==
  /\ app = "on" /\ asked.for = "look"
  /\ asked' = None
  /\ IF SeenWindows = 0 /\ Idle THEN End(windows) ELSE UNCHANGED <<app, lost>>
  /\ UNCHANGED <<windows, videos, others, opened, made>>

Next ==
  \/ Open \/ CloseOne \/ Export \/ Exported \/ OthersCome \/ OthersGo
  \/ Ask("close") \/ Ask("look") \/ Close \/ Look

Fair ==
  /\ WF_vars(Exported) /\ WF_vars(Close) /\ WF_vars(Look)
  /\ WF_vars(Ask("look"))

Spec == Init /\ [][Next]_vars /\ Fair

NoneLost == ~lost

NotUnderAWindow == app # "endedUnder"

(* Without a window and without others for good, it ends. *)
Ends == <>[](windows = 0 /\ ~others) => <>(app # "on")
=============================================================================
