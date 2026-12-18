---------------------------- MODULE ProjectLink ----------------------------
\* A project folder's link to the cloud (ops/project-link.ts, docs/decisions/sync.md#project-link) with its cloud
\* project's life on the Hub (hub/project-life.ts) and the folder's edits. One folder, one cloud project at a time.
\* Three guards, each a constant so a config can turn one off and show what it is for:
\*   Cleanup  a turn-on that made its cloud project and failed deletes it (now, or once the Hub answers: unmade)
\*   Answered the pending deletion (sync/unmade.json) is let go only when the Hub answered: deleted, or 404 for a
\*            project already gone (hubStatus in deleteUnmade). Without it, a try that never reached the Hub can read
\*            as not-found (#1917: an offline error names the Hub's address, whose port may hold 404)
\*   Keep     deleting from here forgets what the folder agreed with its room only once the Hub has deleted it, so a
\*            refusal (or a cut-off) back to live still knows which of its edits the room lacks and sends them
\* and two facts about where the folder is open (the host: the app, `moga serve`, a browser tab), also constants:
\*   JoinOnSave  a save that makes the folder a cloud project joins its room then (cloud_save calls resumeLiveSync)
\*   Tick        the host looks again every few seconds and joins the room of a cloud project it has open (keepLive:
\*               the desktop app and `moga serve`; the web version has none)
CONSTANTS Cleanup, Answered, Keep, JoinOnSave, Tick

VARIABLES link, cloud, unsent, agreed, lost, inRoom, orphan, listed

vars == <<link, cloud, unsent, agreed, lost, inRoom, orphan, listed>>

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
  /\ orphan = "none"      \* the cloud project a failed turn-on made: none, live (on the Hub), gone
  /\ listed = FALSE       \* its id is in sync/unmade.json, to delete when the Hub answers (deleteUnmade)

TurnOn == /\ link \in {"local", "left"} /\ Go("joining") /\ UNCHANGED <<cloud, unsent, agreed, lost, inRoom, orphan, listed>>
Create == /\ link = "joining" /\ cloud \in {"none", "gone"} /\ cloud' = "live" /\ UNCHANGED <<link, unsent, agreed, lost, inRoom, orphan, listed>>
\* the first save filled it: the room has the folder's files, and live_sync joins it (setLiveSync begin)
Joined == /\ link = "joining" /\ cloud = "live" /\ Go("live") /\ agreed' = TRUE /\ unsent' = FALSE /\ inRoom' = TRUE
          /\ UNCHANGED <<cloud, lost, orphan, listed>>
\* the other way in: cloud_save on a folder never in the cloud (新建工程 in the cloud, studio/features/home-new.tsx).
\* It makes and fills the cloud project in one operation and binds the folder, which then reads as live (linkOf derives
\* it from the binding; no move of PROJECT_LINK is made, so this is local to live as the table's local, joining, live
\* collapsed into one step). Whether its room is joined now is JoinOnSave
Saved ==
  /\ link = "local" /\ cloud \in {"none", "gone"}
  /\ link' = "live" /\ cloud' = "live" /\ agreed' = TRUE /\ unsent' = FALSE /\ inRoom' = JoinOnSave
  /\ UNCHANGED <<lost, orphan, listed>>
\* the host joins the room of a cloud project it has open and has not joined (keepLive's tick, resumeLiveSync)
Resume == /\ Tick /\ link = "live" /\ cloud = "live" /\ ~inRoom /\ inRoom' = TRUE /\ UNCHANGED <<link, cloud, unsent, agreed, lost, orphan, listed>>
\* the cloud project it made becomes the orphan, listed to delete (Cleanup); the folder is bound to nothing. One orphan
\* at a time bounds the model: a join fails again only once the last orphan is gone
JoinFail ==
  /\ link = "joining" /\ Go("local")
  /\ cloud = "live" => orphan # "live"
  /\ orphan' = IF cloud = "live" THEN "live" ELSE orphan
  /\ listed' = IF cloud = "live" THEN Cleanup ELSE listed
  /\ cloud' = IF cloud = "live" THEN "none" ELSE cloud
  /\ UNCHANGED <<unsent, agreed, lost, inRoom>>
\* deleteUnmade, now and on keepLive's tick: the Hub deletes it and says so
Deleted == /\ listed /\ orphan = "live" /\ orphan' = "gone" /\ listed' = FALSE /\ UNCHANGED <<link, cloud, unsent, agreed, lost, inRoom>>
\* the Hub deleted it and the answer was lost (a cut socket): still listed
Unheard == /\ listed /\ orphan = "live" /\ orphan' = "gone" /\ UNCHANGED <<link, cloud, unsent, agreed, lost, inRoom, listed>>
\* the Hub answers 404: nothing left to delete
NotFound == /\ listed /\ orphan = "gone" /\ listed' = FALSE /\ UNCHANGED <<link, cloud, unsent, agreed, lost, inRoom, orphan>>
\* the try never reached the Hub (offline, a timeout): with Answered it changes nothing; without, its error may read as
\* not-found and the deletion is dropped
Offline == /\ listed /\ ~Answered /\ listed' = FALSE /\ UNCHANGED <<link, cloud, unsent, agreed, lost, inRoom, orphan>>
Edit == /\ link # "joining" /\ unsent' = TRUE /\ UNCHANGED <<link, cloud, agreed, lost, inRoom, orphan, listed>>
\* only a copy in its room sends
Send == /\ link = "live" /\ cloud = "live" /\ inRoom /\ agreed /\ unsent /\ unsent' = FALSE /\ UNCHANGED <<link, cloud, agreed, lost, inRoom, orphan, listed>>
\* a copy that does not know what it agreed takes the room's files whole: an edit the room lacks is overwritten
Resync ==
  /\ link = "live" /\ cloud = "live" /\ inRoom /\ ~agreed
  /\ agreed' = TRUE /\ lost' = (lost \/ unsent) /\ unsent' = FALSE
  /\ UNCHANGED <<link, cloud, inRoom, orphan, listed>>
Leave == /\ link = "live" /\ Go("leaving") /\ agreed' = (agreed /\ Keep) /\ UNCHANGED <<cloud, unsent, lost, inRoom, orphan, listed>>
HubMarks == /\ link = "leaving" /\ cloud = "live" /\ cloud' = "deleting" /\ UNCHANGED <<link, unsent, agreed, lost, inRoom, orphan, listed>>
HubRefuses == /\ link = "leaving" /\ cloud = "live" /\ Go("live") /\ UNCHANGED <<cloud, unsent, agreed, lost, inRoom, orphan, listed>>
\* leaving more than 10 minutes: cut off, live again
Stale == /\ link = "leaving" /\ Go("live") /\ UNCHANGED <<cloud, unsent, agreed, lost, inRoom, orphan, listed>>
HubDone == /\ cloud = "deleting" /\ cloud' = "gone" /\ UNCHANGED <<link, unsent, agreed, lost, inRoom, orphan, listed>>
Left == /\ link = "leaving" /\ cloud = "gone" /\ Go("local") /\ agreed' = FALSE /\ inRoom' = FALSE /\ UNCHANGED <<cloud, unsent, lost, orphan, listed>>
\* the room says deleted: the folder keeps its files (and its unsent edits) as a project of its own
Told == /\ link = "live" /\ cloud \in {"deleting", "gone"} /\ Go("left") /\ agreed' = FALSE /\ inRoom' = FALSE /\ UNCHANGED <<cloud, unsent, lost, orphan, listed>>
Seen == /\ link = "left" /\ Go("local") /\ UNCHANGED <<cloud, unsent, agreed, lost, inRoom, orphan, listed>>

Next == TurnOn \/ Create \/ Joined \/ Saved \/ Resume \/ JoinFail \/ Deleted \/ Unheard \/ NotFound \/ Offline \/ Edit \/ Send \/ Resync \/ Leave \/ HubMarks \/ HubRefuses \/ Stale
        \/ HubDone \/ Left \/ Told \/ Seen

Spec == Init /\ [][Next]_vars /\ WF_vars(HubDone) /\ WF_vars(Left) /\ WF_vars(Told) /\ WF_vars(Send) /\ WF_vars(Resync) /\ WF_vars(Resume)
        /\ WF_vars(HubMarks \/ HubRefuses \/ Stale) /\ WF_vars(Deleted \/ NotFound)

TypeOK == link \in States /\ cloud \in {"none", "live", "deleting", "gone"} /\ orphan \in {"none", "live", "gone"} /\ listed \in BOOLEAN
\* no edit is ever overwritten
NoLostEdit == ~lost
\* a cloud project nobody links to does not stay: it takes no space and shows in no list for good
\* (and the one a failed turn-on made is deleted in the end, however often turning on fails again)
NoOrphan == <>[](cloud = "live" => link \in {"joining", "live", "leaving"}) /\ [](orphan = "live" => <>(orphan = "gone"))
\* a cloud project a failed turn-on made stays listed to delete until the Hub has deleted it
Pending == Cleanup /\ orphan = "live" => listed
\* a folder that is a live cloud project is in its room in the end: the rail says live, not offline, and its edits go
\* (the room told of its deletion, or deleting it from here, ends that)
InRoom == [](link = "live" /\ cloud = "live" => <>(inRoom \/ link # "live" \/ cloud # "live"))
\* and every edit made there reaches the room
Delivered == [](unsent /\ link = "live" /\ cloud = "live" => <>(~unsent \/ link # "live" \/ cloud # "live"))
=============================================================================
