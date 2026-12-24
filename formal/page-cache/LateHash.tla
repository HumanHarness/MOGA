--------------------------- MODULE LateHash ---------------------------
\* A page whose folder is still being hashed when its composition loads: drawn meanwhile and kept nowhere, then kept
\* once the hash comes (studio/ext/moga-native/src/stage.rs `Loader`, pages.rs `Delivery::versioned`). Its files may
\* change at any time, also while a frame of it is drawn.
EXTENDS Naturals
CONSTANT Guard
VARIABLES
  file,    \* what the page's files say now
  known,   \* the hash the stage has: the files it was made of, 0 for none
  owed,    \* the frame shown is asked for
  ask,     \* the ask that is out: 0 for none, else 1 + the hash it was sent with
  drawn,   \* the files the picture of that ask was drawn from, 0 before it is
  kept     \* pairs: the files a kept frame is named for, and those it was drawn from
vars == <<file, known, owed, ask, drawn, kept>>

Init == file = 1 /\ known = 0 /\ owed = TRUE /\ ask = 0 /\ drawn = 0 /\ kept = {}

Edit == /\ file < 3 /\ file' = file + 1
        /\ UNCHANGED <<known, owed, ask, drawn, kept>>

\* the hash comes, or a newer one: every page is owed again, and an answer still on its way is dropped
Told == /\ known # file /\ ~(Guard = "forgotten" /\ known = 0)
        /\ known' = file /\ owed' = TRUE /\ ask' = 0 /\ drawn' = 0
        /\ UNCHANGED <<file, kept>>

Ask == /\ owed /\ ask = 0 /\ ask' = 1 + known /\ drawn' = 0
       /\ UNCHANGED <<file, known, owed, kept>>

Draw == /\ ask # 0 /\ drawn = 0 /\ drawn' = file
        /\ UNCHANGED <<file, known, owed, ask, kept>>

\* the page server names the frame by the files it read; the stage keeps it only under that same name
Answer == /\ ask # 0 /\ drawn # 0
          /\ LET name == ask - 1
             IN kept' = IF name # 0 /\ (drawn = name \/ Guard = "trusted")
                        THEN kept \cup {<<name, drawn>>} ELSE kept
          /\ owed' = FALSE /\ ask' = 0 /\ drawn' = 0
          /\ UNCHANGED <<file, known>>

Next == Edit \/ Told \/ Ask \/ Draw \/ Answer \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Told) /\ WF_vars(Ask) /\ WF_vars(Draw) /\ WF_vars(Answer)

NamedRight == \A k \in kept : k[1] = k[2]
\* once the files stand still, their frame is kept
Kept == <>(<<file, file>> \in kept)
=============================================================================
