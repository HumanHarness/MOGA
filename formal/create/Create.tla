----------------------------- MODULE Create -----------------------------
\* Making a cloud project (docs/decisions/sync.md#create): the Hub keeps its record (hub/room-meta.ts) and lists it in
\* its space (hub/space-projects.ts), its first save makes it something MOGA can open (ops/cloud.ts cloudOpen reads the
\* newest save, then joins the room), and its room holds what copies change after. Two makers, each a process that can
\* stop at any step (killed, offline, a quota refused) and may or may not come back:
\*   app  MOGA turning live sync on, cloud_save, the CLI and `moga mcp` (ops/cloud.ts cloudSave): create, then save
\*   mcp  the Hub's MCP server (hub/mcp-projects.ts create_project): create, save, then write the room; a save refused
\*        does not stop it writing the room, and the agent may edit the project there after
\* Anyone of the space can open a listed project at any moment, from another device. Four guards, each a constant so a
\* config can turn one off and show what it is for:
\*   BornSaved  a project is listed (and counted against the plan) only by its first save, never by its making
\*   Sweep      a day after it was made, a record never saved is settled (hub/room-meta.ts MetaCore.settle): so a
\*              maker that never comes back leaves nothing behind; a save that comes after is refused, and its maker
\*              makes another project
\*   Keep       ... and settling keeps what its room holds as its first save, which lists it, instead of letting it go
\*   FromRoom   MOGA opens a project with no save from its room instead (the alternative to BornSaved)
EXTENDS Naturals

CONSTANTS BornSaved, Sweep, Keep, FromRoom, MaxTries

Kinds == {"app", "mcp"}

VARIABLES kind, pc, rec, listed, saved, room, tries, failed, lost

vars == <<kind, pc, rec, listed, saved, room, tries, failed, lost>>

Init ==
  /\ kind \in Kinds
  /\ pc = "start"
  /\ rec = "none"
  /\ listed = FALSE
  /\ saved = FALSE
  /\ room = FALSE
  /\ tries = 0
  /\ failed = FALSE
  /\ lost = FALSE

\* POST /v1/projects: the record, and (without BornSaved) the space's list entry
Make ==
  /\ pc = "start"
  /\ rec' = "made"
  /\ listed' = ~BornSaved
  /\ pc' = "save"
  /\ UNCHANGED <<kind, saved, room, tries, failed, lost>>

\* the first save (POST /v1/projects/<id>/snapshots): it lists the project; refused once the record was let go, and
\* the app's maker then makes another project
Save ==
  /\ pc = "save"
  /\ IF rec = "made"
       THEN /\ saved' = TRUE
            /\ listed' = TRUE
            /\ pc' = IF kind = "mcp" /\ ~room THEN "seed" ELSE "done"
       ELSE /\ pc' = IF kind = "app" THEN "start" ELSE "done"
            /\ UNCHANGED <<saved, listed>>
  /\ UNCHANGED <<kind, rec, room, tries, failed, lost>>

\* the MCP server's save is refused (a quota, the Hub busy): it writes the room all the same
Skip ==
  /\ pc = "save" /\ kind = "mcp" /\ ~room
  /\ pc' = "seed"
  /\ UNCHANGED <<kind, rec, listed, saved, room, tries, failed, lost>>

\* the MCP server writes the project's files into its room (Room POST /apply); a room whose record went refuses it
Seed ==
  /\ pc = "seed"
  /\ room' = (rec = "made")
  /\ pc' = "done"
  /\ UNCHANGED <<kind, rec, listed, saved, tries, failed, lost>>

\* the maker stops between its steps: killed, offline, refused, or simply slow
Stop ==
  /\ pc \in {"save", "seed"}
  /\ pc' = "stopped"
  /\ UNCHANGED <<kind, rec, listed, saved, room, tries, failed, lost>>

\* ... and may come back where it stopped (the folder turned on again; open_in_moga's first save for an MCP project)
Resume ==
  /\ pc \in {"stopped", "done"} /\ ~saved /\ tries < MaxTries
  /\ pc' = IF kind = "mcp" /\ saved /\ ~room THEN "seed" ELSE "save"
  /\ tries' = tries + 1
  /\ UNCHANGED <<kind, rec, listed, saved, room, failed, lost>>

\* a day after making (hub/room-meta.ts settle), a record never saved: its room's documents become its first save
\* (Keep), or it is let go. A maker at work saves within seconds, so only one that stopped or gave up is settled; the
\* Hub cannot tell one that is gone from one that comes back later
Settle ==
  /\ Sweep /\ rec = "made" /\ ~saved /\ pc \in {"stopped", "done"}
  /\ IF Keep /\ room
       THEN /\ saved' = TRUE
            /\ listed' = TRUE
            /\ UNCHANGED <<rec, room, lost>>
       ELSE /\ rec' = "gone"
            /\ listed' = FALSE
            /\ room' = FALSE
            /\ lost' = (lost \/ room)
            /\ UNCHANGED saved
  /\ UNCHANGED <<kind, pc, tries, failed>>

\* anyone of the space opens a project its list shows, on another device
Open ==
  /\ listed /\ rec = "made"
  /\ failed' = (failed \/ ~(saved \/ (FromRoom /\ room)))
  /\ UNCHANGED <<kind, pc, rec, listed, saved, room, tries, lost>>

Next == Make \/ Save \/ Skip \/ Seed \/ Stop \/ Resume \/ Settle \/ Open

Spec == Init /\ [][Next]_vars /\ WF_vars(Settle) /\ WF_vars(Save) /\ WF_vars(Seed) /\ WF_vars(Make)

\* safety: a project the list shows always opens
ListedOpens == ~failed
\* safety: what an agent wrote in a project's room is never let go with it
KeepsWork == ~lost
\* liveness: in the end every record kept is a project with a save (none left that nobody can open or that counts
\* against the plan for nothing)
NoGhost == <>[](rec = "made" => saved)
=============================================================================
