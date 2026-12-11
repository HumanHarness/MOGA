---------------------------- MODULE ProjectLink ----------------------------
\* A project folder's link to the cloud (ops/project-link.ts, docs/decisions/sync.md#project-link) with its cloud
\* project's life on the Hub (hub/project-life.ts) and the folder's edits. One folder, one cloud project at a time.
\* Two guards, each a constant so a config can turn one off and show what it is for:
\*   Cleanup  a turn-on that made its cloud project and failed deletes it (now, or once the Hub answers: unmade)
\*   Keep     deleting from here forgets what the folder agreed with its room only once the Hub has deleted it, so a
\*            refusal (or a cut-off) back to live still knows which of its edits the room lacks and sends them
\* and two facts about where the folder is open (the host: the app, `moga serve`, a browser tab), also constants:
\*   JoinOnSave  a save that makes the folder a cloud project joins its room then (cloud_save calls resumeLiveSync)
\*   Tick        the host looks again every few seconds and joins the room of a cloud project it has open (keepLive:
\*               the desktop app and `moga serve`; the web version has none)
CONSTANTS Cleanup, Keep, JoinOnSave, Tick

VARIABLES link, cloud, unsent, agreed, lost, inRoom

vars == <<link, cloud, unsent, agreed, lost, inRoom>>

States == {"local", "joining", "live", "leaving", "left"}
\* PROJECT_LINK (viewing, a link's copy, sends nothing and is left out)
Table == [local |-> {"joining"}, joining |-> {"live", "local"}, live |-> {"leaving", "left"},
          leaving |-> {"local", "live"}, left |-> {"local", "joining"}]

Go(to) == /\ to \in Table[link] /\ link' = to

Init ==
  /\ link = "local"
  /\ cloud = "none"       \* none, live, deleting, gone
  /\ unsent = FALSE       \* edits in the folder its room does not have
  /\ agreed = FALSE       \* the folder knows what it agreed with its room
  /\ lost = FALSE         \* an edit was overwritten by the room's files
  /\ inRoom = FALSE       \* the host's copy of the folder has joined its room (live-sync.ts begin)

TurnOn == /\ link \in {"local", "left"} /\ Go("joining") /\ UNCHANGED <<cloud, unsent, agreed, lost, inRoom>>
Create == /\ link = "joining" /\ cloud \in {"none", "gone"} /\ cloud' = "live" /\ UNCHANGED <<link, unsent, agreed, lost, inRoom>>
\* the first save filled it: the room has the folder's files, and live_sync joins it (setLiveSync begin)
Joined == /\ link = "joining" /\ cloud = "live" /\ Go("live") /\ agreed' = TRUE /\ unsent' = FALSE /\ inRoom' = TRUE
          /\ UNCHANGED <<cloud, lost>>
\* the other way in: cloud_save on a folder never in the cloud (新建工程 in the cloud, studio/features/home-new.tsx).
\* It makes and fills the cloud project in one operation and binds the folder, which then reads as live (linkOf derives
\* it from the binding; no move of PROJECT_LINK is made, so this is local to live as the table's local, joining, live
\* collapsed into one step). Whether its room is joined now is JoinOnSave
Saved ==
  /\ link = "local" /\ cloud \in {"none", "gone"}
  /\ link' = "live" /\ cloud' = "live" /\ agreed' = TRUE /\ unsent' = FALSE /\ inRoom' = JoinOnSave
  /\ UNCHANGED lost
\* the host joins the room of a cloud project it has open and has not joined (keepLive's tick, resumeLiveSync)
Resume == /\ Tick /\ link = "live" /\ cloud = "live" /\ ~inRoom /\ inRoom' = TRUE /\ UNCHANGED <<link, cloud, unsent, agreed, lost>>
JoinFail ==
  /\ link = "joining" /\ Go("local")
  /\ cloud' = IF Cleanup /\ cloud = "live" THEN "deleting" ELSE cloud
  /\ UNCHANGED <<unsent, agreed, lost, inRoom>>
Edit == /\ link # "joining" /\ unsent' = TRUE /\ UNCHANGED <<link, cloud, agreed, lost, inRoom>>
\* only a copy in its room sends
Send == /\ link = "live" /\ cloud = "live" /\ inRoom /\ agreed /\ unsent /\ unsent' = FALSE /\ UNCHANGED <<link, cloud, agreed, lost, inRoom>>
\* a copy that does not know what it agreed takes the room's files whole: an edit the room lacks is overwritten
Resync ==
  /\ link = "live" /\ cloud = "live" /\ inRoom /\ ~agreed
  /\ agreed' = TRUE /\ lost' = (lost \/ unsent) /\ unsent' = FALSE
  /\ UNCHANGED <<link, cloud, inRoom>>
Leave == /\ link = "live" /\ Go("leaving") /\ agreed' = (agreed /\ Keep) /\ UNCHANGED <<cloud, unsent, lost, inRoom>>
HubMarks == /\ link = "leaving" /\ cloud = "live" /\ cloud' = "deleting" /\ UNCHANGED <<link, unsent, agreed, lost, inRoom>>
HubRefuses == /\ link = "leaving" /\ cloud = "live" /\ Go("live") /\ UNCHANGED <<cloud, unsent, agreed, lost, inRoom>>
\* leaving more than 10 minutes: cut off, live again
Stale == /\ link = "leaving" /\ Go("live") /\ UNCHANGED <<cloud, unsent, agreed, lost, inRoom>>
HubDone == /\ cloud = "deleting" /\ cloud' = "gone" /\ UNCHANGED <<link, unsent, agreed, lost, inRoom>>
Left == /\ link = "leaving" /\ cloud = "gone" /\ Go("local") /\ agreed' = FALSE /\ inRoom' = FALSE /\ UNCHANGED <<cloud, unsent, lost>>
\* the room says deleted: the folder keeps its files (and its unsent edits) as a project of its own
Told == /\ link = "live" /\ cloud \in {"deleting", "gone"} /\ Go("left") /\ agreed' = FALSE /\ inRoom' = FALSE /\ UNCHANGED <<cloud, unsent, lost>>
Seen == /\ link = "left" /\ Go("local") /\ UNCHANGED <<cloud, unsent, agreed, lost, inRoom>>

Next == TurnOn \/ Create \/ Joined \/ Saved \/ Resume \/ JoinFail \/ Edit \/ Send \/ Resync \/ Leave \/ HubMarks \/ HubRefuses \/ Stale
        \/ HubDone \/ Left \/ Told \/ Seen

Spec == Init /\ [][Next]_vars /\ WF_vars(HubDone) /\ WF_vars(Left) /\ WF_vars(Told) /\ WF_vars(Send) /\ WF_vars(Resync) /\ WF_vars(Resume)
        /\ WF_vars(HubMarks \/ HubRefuses \/ Stale)

TypeOK == link \in States /\ cloud \in {"none", "live", "deleting", "gone"}
\* no edit is ever overwritten
NoLostEdit == ~lost
\* a cloud project nobody links to does not stay: it takes no space and shows in no list for good
NoOrphan == <>[](cloud = "live" => link \in {"joining", "live", "leaving"})
\* a folder that is a live cloud project is in its room in the end: the rail says live, not offline, and its edits go
\* (the room told of its deletion, or deleting it from here, ends that)
InRoom == [](link = "live" /\ cloud = "live" => <>(inRoom \/ link # "live" \/ cloud # "live"))
\* and every edit made there reaches the room
Delivered == [](unsent /\ link = "live" /\ cloud = "live" => <>(~unsent \/ link # "live" \/ cloud # "live"))
=============================================================================
