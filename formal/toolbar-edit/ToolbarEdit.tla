---- MODULE ToolbarEdit ----
EXTENDS Naturals
CONSTANTS FollowEdits, WaitForStage
VARIABLES project, stage, target, box, still, picture
vars == <<project, stage, target, box, still, picture>>

(* A card at one fixed time stays visible while a second document, or a third
   superseding it, loads. The thumbnail file is named by the frame's content. *)
Init == /\ project = 1 /\ stage = 1 /\ target = 1 /\ box = 1 /\ still = 1 /\ picture = <<1,1>>
Edit == /\ project < 3 /\ project' = project + 1 /\ UNCHANGED <<stage,target,box,still,picture>>
Load == /\ stage # project /\ stage' = project /\ UNCHANGED <<project,target,box,still,picture>>

Refresh == LET next == IF WaitForStage THEN stage ELSE project IN
           /\ FollowEdits /\ target # next /\ target' = next
           /\ box' = 0 /\ still' = 0 /\ UNCHANGED <<project,stage,picture>>
Measure == /\ box = 0 /\ box' = stage /\ UNCHANGED <<project,stage,target,still,picture>>
Render == /\ still = 0 /\ still' = target /\ UNCHANGED <<project,stage,target,box,picture>>
Publish == /\ box # 0 /\ still # 0 /\ box <= target /\ picture # <<box, still>>
           /\ picture' = <<box,still>> /\ UNCHANGED <<project,stage,target,box,still>>

Next == Edit \/ Load \/ Refresh \/ Measure \/ Render \/ Publish
Spec == Init /\ [][Next]_vars /\ WF_vars(Load) /\ WF_vars(Refresh)
             /\ WF_vars(Measure) /\ WF_vars(Render) /\ WF_vars(Publish)
Matching == picture[1] = picture[2]
Latest == [](project = 3 => <>(picture = <<3,3>>))
====
