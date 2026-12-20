------------------------- MODULE ProjectTabs -------------------------
EXTENDS Naturals
CONSTANT Follow
VARIABLES screen, layout, editor, file, title, tab, pin, selected, component,
          pending, kept
vars == <<screen,layout,editor,file,title,tab,pin,selected,component,pending,kept>>

Init == /\ screen = "start" /\ layout = "simple" /\ editor = "jianying"
        /\ file = "" /\ title = "" /\ tab = "" /\ pin = ""
        /\ selected = "" /\ component = "" /\ pending = 0 /\ kept = FALSE

Create == /\ screen = "start" /\ screen' = "look"
          /\ file' = "main" /\ title' = "Main title"
          /\ UNCHANGED <<layout,editor,tab,pin,selected,component,pending,kept>>
Setup == /\ screen \in {"look","choose"}
         /\ \/ /\ screen' = IF screen = "look" THEN "choose" ELSE "look"
               /\ UNCHANGED <<layout,editor>>
            \/ /\ screen = "choose" /\ UNCHANGED screen
               /\ layout' \in {"simple","pro"} /\ editor' \in {"jianying","premiere"}
         /\ UNCHANGED <<file,title,tab,pin,selected,component,pending,kept>>
Finish == /\ screen = "choose" /\ screen' = "studio"
          /\ tab' = file /\ selected' = "tab"
          /\ UNCHANGED <<layout,editor,file,title,pin,component,pending,kept>>

Move(x,to) == IF x = file THEN to ELSE x
Rename == LET to == IF file = "main" THEN "intro" ELSE "main"
          IN /\ file' = to /\ tab' = Move(tab,to)
             /\ pin' = IF Follow THEN Move(pin,to) ELSE pin
             /\ UNCHANGED <<title,selected,component,pending,kept>>
Delete == /\ pending = 0 /\ file' = "" /\ tab' = "" /\ pin' = ""
          /\ kept' = FALSE /\ selected' = IF selected = "tab" THEN "" ELSE selected
          /\ UNCHANGED <<component,title,pending>>
Close == /\ tab # "" /\ pending = 0 /\ tab' = ""
         /\ selected' = IF selected = "tab" THEN "" ELSE selected
         /\ UNCHANGED <<file,title,pin,component,pending,kept>>
Reopen == /\ pin # "" /\ tab' = pin /\ selected' = "tab"
          /\ UNCHANGED <<file,title,pin,component,pending,kept>>
Pin == /\ tab # "" /\ pin' = tab /\ kept' = TRUE
       /\ UNCHANGED <<file,title,tab,selected,component,pending>>
PickComponent == /\ pending = 0 /\ component' = "components/main.tsx" /\ selected' = "component"
                 /\ UNCHANGED <<file,title,tab,pin,pending,kept>>
Untitle == /\ title' = "" /\ UNCHANGED <<file,tab,pin,selected,component,pending,kept>>
Edit == /\ selected = "tab" /\ pending < 2 /\ pending' = pending + 1
        /\ UNCHANGED <<file,title,tab,pin,selected,component,kept>>
Answer == /\ pending > 0 /\ pending' = pending - 1
          /\ UNCHANGED <<file,title,tab,pin,selected,component,kept>>
Studio == /\ screen = "studio" /\ file # "" /\ UNCHANGED <<screen,layout,editor>>
          /\ (Rename \/ Delete \/ Close \/ Reopen \/ Pin \/ PickComponent \/ Untitle \/ Edit \/ Answer)
Next == Create \/ Setup \/ Finish \/ Studio
Spec == Init /\ [][Next]_vars
Current == /\ tab \in {"",file} /\ pin \in {"",file} /\ (kept <=> pin # "")
           /\ (selected = "tab" => tab # "") /\ (pending > 0 => selected = "tab")
           /\ (selected = "component" => component = "components/main.tsx")
Label(path) == IF path = component THEN "main" ELSE IF title = "" THEN path ELSE title
Titles == /\ (tab # "" => Label(tab) = IF title = "" THEN file ELSE title)
          /\ (pin # "" => Label(pin) = IF title = "" THEN file ELSE title)
          /\ (component # "" => Label(component) = "main")
=============================================================================
