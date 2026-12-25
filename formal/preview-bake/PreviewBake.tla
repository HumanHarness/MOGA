---------------------------- MODULE PreviewBake ----------------------------
\* The web preview's baked frames across edits, undos and reloads (runtime/engine-bake.ts, `nameOf`, `find`, `bake`).
\* A film of Frames, each drawing one of Pictures; a frame baked is kept in storage under the name of what it draws.
\* While the preview rests, frames are looked up in storage, then those of heavy seconds are baked; an edit or a reload
\* can come between any two steps of either. So:
\*
\*   Right   a frame shown from storage is the picture the film draws there now
\*   Found   once the film has been looked through, every frame whose picture was in storage is known, whatever
\*           happened before: baked in an earlier session, before an edit, or before an undo
\*
\* Name = "session": a name holds something of the session too, as before #2899, and Found fails.
\* Look = "heavy": only heavy frames are looked up, as before #2899, and Found fails.
\* Clear = FALSE: an edit leaves what was known, and Right fails.
\* Late = "keep": an answer that comes after an edit is taken, and Right fails.
EXTENDS Naturals, FiniteSets

CONSTANTS Frames, Pictures, Sessions, Name, Look, Clear, Late

None == [pic |-> 0, of |-> 0]

VARIABLES
  film,     \* what each frame draws
  session,  \* reloads so far
  store,    \* names in storage
  known,    \* each frame's name found or baked in this session, or None
  looked,   \* frames looked up since the film last changed, and not in storage then
  heavy,    \* frames of heavy seconds
  asked,    \* a frame being looked up or baked, with the name it had when it was asked for, or none
  resting

vars == <<film, session, store, known, looked, heavy, asked, resting>>

NameOf(f) == [pic |-> film[f], of |-> IF Name = "session" THEN session + 1 ELSE 1]
Idle == [frame |-> 0, name |-> None, step |-> "idle"]

Init == /\ film \in [Frames -> Pictures] /\ session = 0 /\ store = {} /\ known = [f \in Frames |-> None]
        /\ looked = {} /\ heavy = {} /\ asked = Idle /\ resting = FALSE

Play(f) == /\ known[f] = None /\ heavy' = heavy \cup {f} /\ resting' = FALSE
           /\ asked' = Idle /\ UNCHANGED <<film, session, store, known, looked>>
Rest == ~resting /\ resting' = TRUE /\ UNCHANGED <<film, session, store, known, looked, heavy, asked>>

\* what an edit or an undo leaves of what was known
Changed(new) == /\ film' = new /\ resting' = FALSE
                /\ known' = IF Clear THEN [f \in Frames |-> None] ELSE known
                /\ looked' = {}
                /\ asked' = IF Late = "keep" THEN asked ELSE Idle
Edit(f, p) == film[f] # p /\ Changed([film EXCEPT ![f] = p]) /\ UNCHANGED <<session, store, heavy>>
Reload == /\ session < Sessions /\ session' = session + 1 /\ known' = [f \in Frames |-> None] /\ looked' = {}
          /\ heavy' = {} /\ asked' = Idle /\ resting' = FALSE /\ UNCHANGED <<film, store>>

ToLook == {f \in Frames \ looked : known[f] = None /\ (Look = "all" \/ f \in heavy)}
Ask(f) == /\ resting /\ asked = Idle /\ f \in ToLook
          /\ asked' = [frame |-> f, name |-> NameOf(f), step |-> "look"]
          /\ UNCHANGED <<film, session, store, known, looked, heavy, resting>>
Answer == /\ asked.step = "look"
          /\ IF asked.name \in store
             THEN known' = [known EXCEPT ![asked.frame] = asked.name] /\ looked' = looked
             ELSE known' = known /\ looked' = looked \cup {asked.frame}
          /\ asked' = Idle /\ UNCHANGED <<film, session, store, heavy, resting>>

\* a heavy frame not in storage is drawn and written
Bake(f) == /\ resting /\ asked = Idle /\ ToLook = {} /\ f \in heavy /\ known[f] = None
           /\ asked' = [frame |-> f, name |-> NameOf(f), step |-> "bake"]
           /\ UNCHANGED <<film, session, store, known, looked, heavy, resting>>
Write == /\ asked.step = "bake" /\ store' = store \cup {asked.name}
         /\ known' = [known EXCEPT ![asked.frame] = asked.name]
         /\ asked' = Idle /\ UNCHANGED <<film, session, looked, heavy, resting>>

\* the site's budget lets a frame go: shown, it is found gone, drawn and baked again
LetGo(n) == n \in store /\ store' = store \ {n} /\ known' = [f \in Frames |-> IF known[f] = n THEN None ELSE known[f]]
            /\ looked' = looked \cup {f \in Frames : known[f] = n}
            /\ UNCHANGED <<film, session, heavy, asked, resting>>

Next == Rest \/ Answer \/ Write \/ Reload \/ (\E f \in Frames : Play(f) \/ Ask(f) \/ Bake(f) \/ \E p \in Pictures : Edit(f, p))
        \/ \E n \in store : LetGo(n)
Spec == Init /\ [][Next]_vars

Right == \A f \in Frames : known[f] # None => known[f].pic = film[f]
\* a frame another frame's bake put in storage since it was looked up is found when it is baked
Found == (resting /\ asked = Idle /\ ToLook = {} /\ heavy = {}) =>
           \A f \in Frames : (\E n \in store : n.pic = film[f]) => known[f] # None
=============================================================================
