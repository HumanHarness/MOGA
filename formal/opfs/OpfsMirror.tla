---------------------------- MODULE OpfsMirror ----------------------------
(***************************************************************************)
(* The web tab's starter project (/moga/project) and its mirror in the     *)
(* browser's storage (OPFS), across operations, mirrors, deletion, a tab   *)
(* ended at any point, and the next start.                                 *)
(*                                                                         *)
(* The promise: the tab always starts again. web/src/store.ts boot() seeds *)
(* a project only when OPFS holds none of its files; otherwise moga.ts     *)
(* start() opens it and reads its moga.json, so a project folder in OPFS   *)
(* with files but no moga.json fails every start ("ENOENT ... moga.json"). *)
(*                                                                         *)
(* One step here is one step in the code that cannot be cut by the tab     *)
(* ending:                                                                 *)
(*  - an operation's write in memory (memfs, web/src/node/fs.ts);         *)
(*  - writing one file to OPFS (store.ts writeOpfs: createWritable puts    *)
(*    its swap file in place on close; the worker moves a whole temporary  *)
(*    file in, opfs-writer.ts), so a file in OPFS is old or new, never cut;*)
(*  - removing a path from OPFS (store.ts removeOpfs, removeEntry          *)
(*    recursive), assumed whole or not at all.                             *)
(* The mirror (store.ts mirrorPaths) takes the touched paths one at a time,  *)
(* so the tab can end between any two of them.                             *)
(***************************************************************************)
EXTENDS FiniteSets

CONSTANTS
    Others,      \* the project's files other than moga.json: a chat (chats/<id>.json), the history (history/commits.jsonl)
    GuardGone,   \* TRUE: an operation refuses to run in a project whose moga.json is gone (moga.ts registry.runOp)
    BootRepairs, \* TRUE: boot writes moga.json again when the folder has files but no moga.json (store.ts boot, #568)
    StopMade,    \* TRUE: deleting the project stops a film being made in its folder (made-in-storage.ts, #3047)
    StopRun,     \* TRUE: and one between two of its files, a part and the next (made-in-storage.ts whileThere, #3089)
    TakesOld,    \* TRUE: the mirror removes what a folder deleted and made again held before (went-before.ts, #3052)
    DirFirst     \* TRUE: the mirror removes what is gone before it writes, a folder before what was in it (store.ts mirrorPaths)

Json == "moga.json"
Film == "film"   \* out/film.mp4, written straight to OPFS as it is encoded (made-in-storage.ts)
Part == "part"   \* a part of an unfinished export, written as the film is (web/src/engine-draw.ts)
Files == {Json, Film, Part} \cup Others
Dir == "dir"   \* the folder itself, touched by fs.rmSync(dir, { recursive: true }) (fs.ts wrap('rmSync'))

VARIABLES
    mem,      \* the project's files in the tab's memory (vol)
    opfs,     \* the project's files in OPFS
    touched,  \* paths written or removed in memory and not mirrored yet (fs.ts touched)
    went,     \* the folder was deleted since the mirror last took it (fs.ts wentAway)
    making,   \* a film is being made: its parts one after another, then the film
    handle,   \* the handle of the file it writes now is open in the project's folder in OPFS
    deleted,  \* the project is deleted and was not made again since the tab started
    tab       \* "off" | "up" | "failed": not started, started, or start failed reading moga.json

vars == <<mem, opfs, touched, went, making, handle, deleted, tab>>

TypeOK ==
    /\ mem \subseteq Files
    /\ opfs \subseteq Files
    /\ touched \subseteq (Files \cup {Dir})
    /\ went \in BOOLEAN
    /\ making \in BOOLEAN
    /\ handle \in BOOLEAN
    /\ deleted \in BOOLEAN
    /\ tab \in {"off", "up", "failed"}

Init ==
    /\ mem = {}
    /\ opfs = {}
    /\ touched = {}
    /\ went = FALSE
    /\ making = FALSE
    /\ handle = FALSE
    /\ deleted = FALSE
    /\ tab = "off"

(* store.ts boot(): every OPFS file is walked; none under project/ means a  *)
(* first visit, and seed() writes moga.json to memory and to OPFS. Then     *)
(* moga.ts start() opens the project (openProject, contextOf), which reads  *)
(* its moga.json.                                                           *)
Boot ==
    /\ tab = "off"
    /\ touched' = {}
    /\ went' = FALSE
    /\ handle' = FALSE
    /\ making' = FALSE         \* a part file left behind is dropped (readStart)
    /\ deleted' = FALSE
    /\ IF opfs = {}
          THEN /\ mem' = {Json}                    \* store.ts seed()
               /\ opfs' = {Json}
               /\ tab' = "up"
          ELSE IF Json \in opfs
                  THEN /\ mem' = opfs              \* read now or when first asked (ensureProject): the same files
                       /\ opfs' = opfs
                       /\ tab' = "up"
                  ELSE IF BootRepairs
                          THEN /\ mem' = opfs \cup {Json}
                               /\ opfs' = opfs \cup {Json}
                               /\ tab' = "up"
                          ELSE /\ UNCHANGED <<mem, opfs>>
                               /\ tab' = "failed"  \* ENOENT: open '/moga/project/moga.json'

(* An operation in the tab's starter context writes one of the project's    *)
(* other files: new_chat (chats/<id>.json), snapshot (history/commits.jsonl).*)
(* moga.ts keeps the starter's context after the project is closed or       *)
(* deleted (onClosed skips dir === PROJECT), so /api/ops still runs there.  *)
WriteOther(f) ==
    /\ tab = "up"
    /\ GuardGone => Json \in mem
    /\ mem' = mem \cup {f}
    /\ touched' = touched \cup {f}
    /\ UNCHANGED <<opfs, went, making, handle, deleted, tab>>

(* rename_project and the like rewrite moga.json in a project that has one. *)
WriteJson ==
    /\ tab = "up"
    /\ Json \in mem
    /\ touched' = touched \cup {Json}
    /\ UNCHANGED <<mem, opfs, went, making, handle, deleted, tab>>

(* An export begins: made-in-storage.ts opens a part file's handle in       *)
(* the project's folder in OPFS, and holds it until the film is whole. The   *)
(* operation that made the project answered once OPFS had its moga.json     *)
(* (background-save.ts), and an export is asked for after that.             *)
MakeFilm ==
    /\ tab = "up"
    /\ Json \in mem
    /\ Json \in opfs
    /\ ~making
    /\ making' = TRUE
    /\ handle' = TRUE
    /\ UNCHANGED <<mem, opfs, touched, went, deleted, tab>>

(* A part is whole and moved into place, as the film is below: until the    *)
(* next file is begun nothing of the export is open.                        *)
PartMade ==
    /\ tab = "up"
    /\ handle
    /\ handle' = FALSE
    /\ mem' = mem \cup {Part}
    /\ opfs' = opfs \cup {Part}
    /\ touched' = touched \cup {Part}
    /\ UNCHANGED <<went, making, deleted, tab>>

(* Its next file, the folder made in OPFS if it is not there.               *)
NextFile ==
    /\ tab = "up"
    /\ making
    /\ ~handle
    /\ handle' = TRUE
    /\ UNCHANGED <<mem, opfs, touched, went, making, deleted, tab>>

(* The film is whole: moved into place in OPFS, a stand-in for it in memory, *)
(* and told as written (the mirror has nothing of it to write). One step:   *)
(* the mirror's lock is held, and a deletion meanwhile is seen before the   *)
(* stand-in is made (made-in-storage.ts moveIn).                          *)
FilmMade ==
    /\ tab = "up"
    /\ handle
    /\ making' = FALSE
    /\ handle' = FALSE
    /\ mem' = mem \cup {Film}
    /\ opfs' = opfs \cup {Film}
    /\ touched' = touched \cup {Film}
    /\ UNCHANGED <<went, deleted, tab>>

(* delete_project with trash false, run from another project (close: true): *)
(* ops/projects.ts deleteProject, fs.rmSync(dir, { recursive: true }).       *)
Delete ==
    /\ tab = "up"
    /\ Json \in mem
    /\ mem' = {}
    /\ touched' = touched \cup {Dir}
    /\ deleted' = TRUE
    /\ went' = TRUE
    /\ making' = (making /\ ~(StopMade /\ (handle \/ StopRun)))
    /\ handle' = (handle /\ ~StopMade)
    /\ UNCHANGED <<opfs, tab>>

(* A project made in the folder again, new_project with the name of the one  *)
(* deleted: its moga.json is written first. For the mirror any folder       *)
(* deleted and made again is the same.                                      *)
MakeAgain ==
    /\ tab = "up"
    /\ deleted
    /\ mem = {}
    /\ mem' = {Json}
    /\ touched' = touched \cup {Json}
    /\ deleted' = FALSE
    /\ UNCHANGED <<opfs, went, making, handle, tab>>

(* store.ts mirrorPaths(), one touched path: a path gone from memory is       *)
(* removed from OPFS (the folder with everything in it); a file is written; *)
(* the folder, when it exists again, has each of its files written, after   *)
(* what OPFS still has of the one before is taken as files gone, each       *)
(* removed on its own (wentBefore). What is gone goes before what is        *)
(* written, and moga.json is written before the rest. A folder a handle is  *)
(* open in is not removed (the browser refuses). A folder there again that  *)
(* could not be read is taken later, its files written meanwhile.           *)
MirrorFile(f) ==
    /\ tab = "up"
    /\ f \in touched
    /\ DirFirst =>
          /\ ~(Dir \in touched /\ mem = {})
          /\ f \in mem => /\ touched \cap Files \subseteq mem
                         /\ (f = Json \/ Json \notin touched)
    /\ opfs' = IF f \in mem THEN opfs \cup {f} ELSE opfs \ {f}
    /\ touched' = touched \ {f}
    /\ UNCHANGED <<mem, went, making, handle, deleted, tab>>

MirrorDir ==
    /\ tab = "up"
    /\ Dir \in touched
    /\ ~(mem = {} /\ handle)
    /\ went' = FALSE
    /\ IF mem = {}
          THEN /\ opfs' = {}
               /\ touched' = touched \ {Dir}
          ELSE /\ opfs' = opfs                     \* listFiles(p): its files, each written as its own path
               /\ touched' = (touched \ {Dir}) \cup mem \cup (IF TakesOld /\ went THEN opfs \ mem ELSE {})
    /\ UNCHANGED <<mem, making, handle, deleted, tab>>

(* The tab ends anywhere: closed, reloaded, killed by iOS. Memory and what  *)
(* was not mirrored are lost.                                               *)
End ==
    /\ tab = "up"
    /\ mem' = {}
    /\ touched' = {}
    /\ went' = FALSE
    /\ making' = FALSE
    /\ handle' = FALSE
    /\ deleted' = FALSE
    /\ tab' = "off"
    /\ UNCHANGED opfs

Next ==
    \/ Boot
    \/ \E f \in Others : WriteOther(f)
    \/ WriteJson
    \/ MakeFilm
    \/ PartMade
    \/ NextFile
    \/ FilmMade
    \/ Delete
    \/ MakeAgain
    \/ \E f \in Files : MirrorFile(f)
    \/ MirrorDir
    \/ End

Spec == Init /\ [][Next]_vars

(* The tab always starts again: no start fails reading moga.json. *)
AlwaysStarts == tab # "failed"

(* What OPFS holds of the project is a project: moga.json with its files, or nothing. *)
NoFolderWithoutJson == opfs # {} => Json \in opfs

(* A deleted project goes from OPFS too once the mirror has caught up. *)
StaysDeleted == (deleted /\ tab = "up" /\ touched = {}) => opfs = {}

(* Once the mirror has caught up, OPFS holds the files memory holds, no more: the next start brings nothing back. *)
SameAsMemory == (tab = "up" /\ touched = {}) => opfs = mem

(* Nothing holds a deleted project's folder in OPFS, so the mirror can remove it. *)
NothingHoldsIt == deleted => ~making
=============================================================================
