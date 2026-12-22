--------------------------- MODULE CacheStrip ---------------------------
EXTENDS Naturals
CONSTANT GuardReplies
VARIABLES live, load, pending, held, green, checked, blue, timer
vars == <<live, load, pending, held, green, checked, blue, timer>>
Frames == {0, 1}
Init == /\ live = TRUE /\ load = 0 /\ pending = {}
        /\ held = {} /\ green = {} /\ checked = {} /\ blue = {} /\ timer = FALSE
Sample == /\ live
          /\ \E s \in SUBSET Frames : held' = s /\ green' = s
          /\ pending' = {load} /\ timer' = TRUE
          /\ UNCHANGED <<live,load,checked,blue>>
Reply(id, files) ==
    IF live /\ pending # {} /\ (GuardReplies => id \in pending) /\ id <= load THEN
        /\ blue' = files /\ checked' = <<id,files>> /\ pending' = {}
        /\ UNCHANGED <<live,load,held,green,timer>>
    ELSE UNCHANGED vars
Reset == /\ live /\ load < 3
         /\ live' \in BOOLEAN /\ load' = load + 1
         /\ pending' = {} /\ held' = {} /\ green' = {}
         /\ checked' = {} /\ blue' = {} /\ timer' = FALSE
Next == Sample \/ Reset \/ (\E id \in 0..3, files \in SUBSET Frames : Reply(id,files))
Evidence == /\ green = held
            /\ (blue = {} \/ checked = <<load,blue>>)
            /\ (~live => (green = {} /\ blue = {} /\ pending = {} /\ ~timer))
=============================================================================
