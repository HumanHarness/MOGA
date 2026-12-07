---------------------------- MODULE ProjectLink ----------------------------
\* A project folder's link to the cloud (ops/project-link.ts, docs/decisions/sync.md#project-link) with its cloud
\* project's life on the Hub (hub/project-life.ts) and the folder's edits. One folder, one cloud project at a time.
\* Two guards, each a constant so a config can turn one off and show what it is for:
\*   Cleanup  a turn-on that made its cloud project and failed deletes it (now, or once the Hub answers: unmade)
\*   Keep     deleting from here forgets what the folder agreed with its room only once the Hub has deleted it, so a
\*            refusal (or a cut-off) back to live still knows which of its edits the room lacks and sends them
CONSTANTS Cleanup, Keep

VARIABLES link, cloud, unsent, agreed, lost

vars == <<link, cloud, unsent, agreed, lost>>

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

TurnOn == /\ link \in {"local", "left"} /\ Go("joining") /\ UNCHANGED <<cloud, unsent, agreed, lost>>
Create == /\ link = "joining" /\ cloud \in {"none", "gone"} /\ cloud' = "live" /\ UNCHANGED <<link, unsent, agreed, lost>>
\* the first save filled it: the room has the folder's files
Joined == /\ link = "joining" /\ cloud = "live" /\ Go("live") /\ agreed' = TRUE /\ unsent' = FALSE /\ UNCHANGED <<cloud, lost>>
JoinFail ==
  /\ link = "joining" /\ Go("local")
  /\ cloud' = IF Cleanup /\ cloud = "live" THEN "deleting" ELSE cloud
  /\ UNCHANGED <<unsent, agreed, lost>>
Edit == /\ link # "joining" /\ unsent' = TRUE /\ UNCHANGED <<link, cloud, agreed, lost>>
Send == /\ link = "live" /\ cloud = "live" /\ agreed /\ unsent /\ unsent' = FALSE /\ UNCHANGED <<link, cloud, agreed, lost>>
\* a copy that does not know what it agreed takes the room's files whole: an edit the room lacks is overwritten
Resync ==
  /\ link = "live" /\ cloud = "live" /\ ~agreed
  /\ agreed' = TRUE /\ lost' = (lost \/ unsent) /\ unsent' = FALSE
  /\ UNCHANGED <<link, cloud>>
Leave == /\ link = "live" /\ Go("leaving") /\ agreed' = (agreed /\ Keep) /\ UNCHANGED <<cloud, unsent, lost>>
HubMarks == /\ link = "leaving" /\ cloud = "live" /\ cloud' = "deleting" /\ UNCHANGED <<link, unsent, agreed, lost>>
HubRefuses == /\ link = "leaving" /\ cloud = "live" /\ Go("live") /\ UNCHANGED <<cloud, unsent, agreed, lost>>
\* leaving more than 10 minutes: cut off, live again
Stale == /\ link = "leaving" /\ Go("live") /\ UNCHANGED <<cloud, unsent, agreed, lost>>
HubDone == /\ cloud = "deleting" /\ cloud' = "gone" /\ UNCHANGED <<link, unsent, agreed, lost>>
Left == /\ link = "leaving" /\ cloud = "gone" /\ Go("local") /\ agreed' = FALSE /\ UNCHANGED <<cloud, unsent, lost>>
\* the room says deleted: the folder keeps its files (and its unsent edits) as a project of its own
Told == /\ link = "live" /\ cloud \in {"deleting", "gone"} /\ Go("left") /\ agreed' = FALSE /\ UNCHANGED <<cloud, unsent, lost>>
Seen == /\ link = "left" /\ Go("local") /\ UNCHANGED <<cloud, unsent, agreed, lost>>

Next == TurnOn \/ Create \/ Joined \/ JoinFail \/ Edit \/ Send \/ Resync \/ Leave \/ HubMarks \/ HubRefuses \/ Stale
        \/ HubDone \/ Left \/ Told \/ Seen

Spec == Init /\ [][Next]_vars /\ WF_vars(HubDone) /\ WF_vars(Left) /\ WF_vars(Told) /\ WF_vars(Send) /\ WF_vars(Resync)
        /\ WF_vars(HubMarks \/ HubRefuses \/ Stale)

TypeOK == link \in States /\ cloud \in {"none", "live", "deleting", "gone"}
\* no edit is ever overwritten
NoLostEdit == ~lost
\* a cloud project nobody links to does not stay: it takes no space and shows in no list for good
NoOrphan == <>[](cloud = "live" => link \in {"joining", "live", "leaving"})
=============================================================================
