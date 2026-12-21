------------------------ MODULE ShaderSteps ------------------------
EXTENDS Naturals
\* ops/registry/tsx.ts edits the document, even when it will not compile.
\* engine/format/src/format.rs checks reads against earlier steps and
\* accumulates fixed pixels. One unit here stands for half the budget.
CONSTANT Fault
VARIABLES base, soft, source, output, issue

\* Zero is deleted. Three represents a step with conflicting size attributes.
Diagnose(b, s, r, o) ==
  CASE b = 3 -> "base.size"
    [] b # 3 /\ s = 3 -> "soft.size"
    [] b # 3 /\ s # 3 /\ b+s > 2 /\ Fault # "budget" -> "soft.size"
    [] OTHER -> IF s > 0 /\ (b = 0 \/ r # "base") /\ Fault # "order"
                THEN "soft.read"
                ELSE IF o /\ s = 0 /\ Fault # "delete" THEN "output.read"
                ELSE IF ~o /\ b+s > 0 THEN "unused"
                ELSE IF Fault = "legacy" /\ ~o THEN "output.read"
                ELSE "ok"

Init == base = 0 /\ soft = 0 /\ source = "base" /\ output = FALSE /\ issue = "ok"
Edit(b, s, r, o) ==
  base' = b /\ soft' = s /\ source' = r /\ output' = o /\ issue' = Diagnose(b,s,r,o)
Next ==
  \/ \E b \in 0..3 : Edit(b,soft,source,output)
  \/ \E s \in 0..3 : Edit(base,s,source,output)
  \/ \E r \in {"base","self","missing"} : Edit(base,soft,r,output)
  \/ Edit(base,soft,source,~output)
  \/ Edit(1,1,"base",TRUE)
  \/ Edit(0,0,"base",FALSE)

Earlier == issue = "ok" /\ soft > 0 => base > 0 /\ source = "base"
Bounded == issue = "ok" => base + soft <= 2
Located == base <= 2 /\ soft <= 2 /\ base + soft > 2 => issue = "soft.size"
NoDangling == issue = "ok" /\ output => soft > 0
Legacy == ~output /\ base = 0 /\ soft = 0 => issue = "ok"
====================================================================
