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
    DirFirst     \* TRUE: the mirror removes what is gone before it writes, a folder before what was in it (store.ts mirrorPaths)

Json == "moga.json"
Files == {Json} \cup Others
Dir == "dir"   \* the folder itself, touched by fs.rmSync(dir, { recursive: true }) (fs.ts wrap('rmSync'))

VARIABLES
    mem,      \* the project's files in the tab's memory (vol)
    opfs,     \* the project's files in OPFS
    touched,  \* paths written or removed in memory and not mirrored yet (fs.ts touched)
    tab       \* "off" | "up" | "failed": not started, started, or start failed reading moga.json

vars == <<mem, opfs, touched, tab>>

TypeOK ==
    /\ mem \subseteq Files
    /\ opfs \subseteq Files
    /\ touched \subseteq (Files \cup {Dir})
    /\ tab \in {"off", "up", "failed"}

Init ==
    /\ mem = {}
    /\ opfs = {}
    /\ touched = {}
    /\ tab = "off"

(* store.ts boot(): every OPFS file is walked; none under project/ means a  *)
(* first visit, and seed() writes moga.json to memory and to OPFS. Then     *)
(* moga.ts start() opens the project (openProject, contextOf), which reads  *)
(* its moga.json.                                                           *)
Boot ==
    /\ tab = "off"
    /\ touched' = {}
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
    /\ UNCHANGED <<opfs, tab>>

(* rename_project and the like rewrite moga.json in a project that has one. *)
WriteJson ==
    /\ tab = "up"
    /\ Json \in mem
    /\ touched' = touched \cup {Json}
    /\ UNCHANGED <<mem, opfs, tab>>

(* delete_project with trash false, run from another project (close: true): *)
(* ops/projects.ts deleteProject, fs.rmSync(dir, { recursive: true }).       *)
Delete ==
    /\ tab = "up"
    /\ Json \in mem
    /\ mem' = {}
    /\ touched' = touched \cup {Dir}
    /\ UNCHANGED <<opfs, tab>>

(* store.ts mirrorPaths(), one touched path: a path gone from memory is       *)
(* removed from OPFS (the folder with everything in it); a file is written; *)
(* the folder, when it exists again, has each of its files written.         *)
MirrorFile(f) ==
    /\ tab = "up"
    /\ f \in touched
    /\ DirFirst => ~(Dir \in touched /\ mem = {})
    /\ opfs' = IF f \in mem THEN opfs \cup {f} ELSE opfs \ {f}
    /\ touched' = touched \ {f}
    /\ UNCHANGED <<mem, tab>>

MirrorDir ==
    /\ tab = "up"
    /\ Dir \in touched
    /\ IF mem = {}
          THEN /\ opfs' = {}
               /\ touched' = touched \ {Dir}
          ELSE /\ opfs' = opfs                     \* listFiles(p): its files, each written as its own path
               /\ touched' = (touched \ {Dir}) \cup mem
    /\ UNCHANGED <<mem, tab>>

(* The tab ends anywhere: closed, reloaded, killed by iOS. Memory and what  *)
(* was not mirrored are lost.                                               *)
End ==
    /\ tab = "up"
    /\ mem' = {}
    /\ touched' = {}
    /\ tab' = "off"
    /\ UNCHANGED opfs

Next ==
    \/ Boot
    \/ \E f \in Others : WriteOther(f)
    \/ WriteJson
    \/ Delete
    \/ \E f \in Files : MirrorFile(f)
    \/ MirrorDir
    \/ End

Spec == Init /\ [][Next]_vars

(* The tab always starts again: no start fails reading moga.json. *)
AlwaysStarts == tab # "failed"

(* What OPFS holds of the project is a project: moga.json with its files, or nothing. *)
NoFolderWithoutJson == opfs # {} => Json \in opfs
=============================================================================
