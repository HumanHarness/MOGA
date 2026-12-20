------------------------ MODULE DeviceMemory ------------------------
EXTENDS Naturals
VARIABLES cap, engine, seen, pending, window, mcp
vars == <<cap, engine, seen, pending, window, mcp>>
Sub(a,b) == IF a > b THEN a-b ELSE 0
Pool == Sub(cap,1)
Left == Sub(Pool, Sub(window,1) + mcp)
Init == /\ cap = 2 /\ engine = 0 /\ seen = 0 /\ pending = FALSE
        /\ window = 1 /\ mcp = 0
Next == \/ /\ cap' \in 0..3 /\ UNCHANGED <<engine, seen, pending, window, mcp>>
        \/ /\ window' \in 0..2 /\ UNCHANGED <<engine, seen, pending, cap, mcp>>
        \/ /\ ~pending /\ Left > 0 /\ engine = 0
           /\ pending' = TRUE /\ seen' = Left
           /\ UNCHANGED <<cap, engine, window, mcp>>
        \/ /\ pending /\ engine' = seen /\ pending' = FALSE
           /\ UNCHANGED <<cap, seen, window, mcp>>
        \/ /\ mcp = 0 /\ Left > engine /\ mcp' = 1
           /\ UNCHANGED <<cap, engine, seen, pending, window>>
        \/ /\ mcp' = 0 /\ UNCHANGED <<cap, engine, seen, pending, window>>
        \/ /\ engine' = 0 /\ pending' = FALSE /\ seen' = 0
           /\ UNCHANGED <<cap, window, mcp>>
ReserveOnce == Left = Sub(cap, (IF window > 1 THEN window ELSE 1) + mcp)
Borrowed == engine <= seen /\ seen <= 2 /\ (pending => engine = 0)
RaceNext == Next /\ UNCHANGED <<cap, window>>
NoOverlap == engine + mcp <= Pool
=====================================================================
