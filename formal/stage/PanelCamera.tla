---------------------------- MODULE PanelCamera -----------------------------
(* One paint while a panel changes size. The same camera may have been sent
   at any earlier room size. Compare the Studio's image rectangle in room
   coordinates with the stage's CSS rectangle in the visible mask. *)
EXTENDS Integers
CONSTANTS Framing, MaskRounding, Tolerance
VARIABLES before, room, film, zoom64, cx, cy, painted
geometry == <<before, room, film, zoom64, cx, cy>>
vars == <<geometry,painted>>

(* Fixed-point units keep fractional zooms, centres and both aspect ratios
   in integer arithmetic. Tolerance is in CSS pixels. *)
Unit == 36864
Min(a,b) == IF a < b THEN a ELSE b
Max(a,b) == IF a > b THEN a ELSE b
Clamp(lo,x,hi) == Max(lo,Min(x,hi))
Rooms == {[w |-> w * Unit, h |-> h * Unit] : w \in {191,447,800}, h \in {163,251,480}}
         \cup {[w |-> 11*Unit,h |-> 17*Unit]}
Films == {[w |-> 16, h |-> 9], [w |-> 9, h |-> 16]}
FloorPixel(v) == (v \div Unit) * Unit
CeilPixel(v) == ((v + Unit - 1) \div Unit) * Unit
Mask(v,fit,limit) == IF MaskRounding = "fitted"
                     THEN Min(limit,Max(FloorPixel(v),CeilPixel(fit)))
                     ELSE FloorPixel(Min(v,limit))
(* Divide before multiplying to stay within TLC's integer range. *)
ScaledFloor(v,n,d) == (v \div d)*n + (((v % d)*n) \div d)

(* preview-view.ts frame(): fit the whole film in the room; zoom, then cut
   the visible part. The vertical limit uses the unzoomed film height. *)
Studio(r) ==
  LET fit == Min(r.w * film.h, r.h * film.w)
      h0 == fit \div film.w
      w0 == fit \div film.h
      w == ScaledFloor(w0,zoom64,64)
      h == ScaledFloor(h0,zoom64,64)
      mw == Mask(w,w0,r.w)
      t == Clamp(h0-h, (r.h \div 2) - ((cy*h) \div 4), 0)
      mh == Mask(t+h,h0,r.h)
      coverW == IF MaskRounding = "fitted" THEN Max(w,Max(mw,ScaledFloor(mh,film.w,film.h))) ELSE w
      coverH == IF MaskRounding = "fitted" THEN Max(h,Max(mh,ScaledFloor(mw,film.h,film.w))) ELSE h
      x == IF coverW > mw + (Unit \div 2)
           THEN Clamp(mw-coverW,(mw \div 2)-((cx*coverW) \div 4),0)
           ELSE (mw-coverW) \div 2
      y == IF MaskRounding = "fitted" THEN Clamp(Min(0,mh-coverH),(r.h \div 2)-((cy*coverH) \div 4),0) ELSE t
  IN [mask |-> [w |-> mw,h |-> mh], image |-> [x |-> x,y |-> y,w |-> coverW,h |-> coverH]]

(* host-view.ts framing(): the CSS min() expressions use the actual mask
   in both axes. Its clamp() expressions know only the mask and the camera. *)
Stage(m) ==
  LET fit == Min(m.w * film.h,m.h * film.w)
      w == Max(m.w,Max(ScaledFloor(m.h,film.w,film.h),ScaledFloor(fit \div film.h,zoom64,64)))
      h == Max(m.h,Max(ScaledFloor(m.w,film.h,film.w),ScaledFloor(fit \div film.w,zoom64,64)))
      x == Clamp(m.w-w, (m.w \div 2) - ((cx*w) \div 4), 0)
      y == Clamp(m.h-h, (m.h \div 2) - ((cy*h) \div 4), 0)
  IN [x |-> x, y |-> y, w |-> w, h |-> h]

WidthLimits(r) == r.w * film.h <= r.h * film.w
Init ==
  /\ room \in Rooms /\ film \in Films
  /\ zoom64 \in {65,96,128,512} /\ cx \in 0..4 /\ cy \in 0..4
  /\ before \in IF Framing = "ratio"
                THEN {r \in Rooms : WidthLimits(r) # WidthLimits(room)}
                ELSE {room}
  /\ painted = FALSE
Paint == ~painted /\ painted' = TRUE /\ UNCHANGED geometry
Spec == Init /\ [][Paint]_vars

ImageMatches ==
  ~painted \/
  LET now == Studio(room)
      old == Studio(before)
      d == IF Framing = "ratio" THEN old.mask.w \div Unit ELSE 1
      n == IF Framing = "ratio" THEN now.mask.w \div Unit ELSE 1
      shown == IF Framing = "ratio" THEN old.image ELSE Stage(now.mask)
  IN \A k \in {"x","y","w","h"} :
       LET tolerance == IF MaskRounding = "fitted" /\ k \in {"w","h"} THEN 0 ELSE Tolerance * Unit
       IN /\ ScaledFloor(shown[k],n,d) >= now.image[k] - tolerance
          /\ -ScaledFloor(-shown[k],n,d) <= now.image[k] + tolerance
=============================================================================
