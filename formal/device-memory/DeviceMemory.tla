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

\* Fixed-cap admission for two cooperating borrowers. A read gives no entitlement.
\* 0 idle, 1 snapshot taken, 2 visible claim, 3 granted. Either can cancel or die.
Step(x, y, after) ==
    \/ /\ x = 0 /\ y # 3 /\ after = 1
    \/ /\ x = 1 /\ after = 2
    \/ /\ x = 2 /\ after = (IF y < 2 THEN 3 ELSE 0)
    \/ after = 0
AdmissionInit == /\ engine = 0 /\ mcp = 0
                 /\ cap = 2 /\ window = 1 /\ seen = 0 /\ pending = FALSE
AdmissionNext == /\ UNCHANGED <<cap, window, seen, pending>>
                 /\ \/ /\ Step(engine, mcp, engine') /\ UNCHANGED mcp
                    \/ /\ Step(mcp, engine, mcp') /\ UNCHANGED engine
SingleGrant == ~(engine = 3 /\ mcp = 3)
=====================================================================
