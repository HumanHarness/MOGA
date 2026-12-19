------------------------------ MODULE Export ------------------------------
(***************************************************************************)
(* An export that reads its frames back to memory and writes them with    *)
(* the film's sound (Media Foundation on Windows, ffmpeg's pipe).         *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. The encoder is handed every frame once, in order, though the GPU    *)
(*     finishes the copies back in any order (InOrder, AllFrames).         *)
(*  2. The sound written never runs past the film's end (SoundWithin),    *)
(*     and when the film is done it is all there: from 0 to the film's    *)
(*     end, or to the sound's own end when that comes first, with no gap  *)
(*     (SoundWhole).                                                       *)
(*                                                                         *)
(* The sound comes in samples of any length (a resampled wav's are long,  *)
(* an m4a's short); after each frame it is written up to that frame's     *)
(* end, and at the film's end it is cut there.                            *)
(*                                                                         *)
(* On Windows, an AAC bitrate Media Foundation does not take (it takes 96, *)
(* 128, 160 and 192 kbps) is written by the other route, Rule "mux": the   *)
(* encoder writes the picture alone, then ffmpeg muxes the whole mix       *)
(* (as long as the film, -shortest) beside it (ops/engine-draw.ts          *)
(* MF_AAC_KBPS, ops/sound-mix.ts muxFilmSound). "muxuncut" is that route   *)
(* with the mix not cut at the film's end.                                *)
(*                                                                         *)
(* Code: engine/src/encode/readback.rs (Readback::push, pop: SLOTS copies *)
(* in flight, the oldest waited for and handed over), windows.rs          *)
(* (write_frame, Sound::write, MediaFoundation::finish).                   *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS
    Frames,     \* frames in the film
    Tick,       \* a frame's length, in sound time
    Slots,      \* copies in flight (readback.rs SLOTS)
    Newest,     \* TRUE: pop hands over the newest copy, not the oldest
    Rule        \* "hold": the code; "whole": a sample starting before the frame's end is written whole (before 7ab26e99);
                \* "cut": the sample crossing a frame's end is cut there and the sound ends (before 2c0264da);
                \* "mux": no sound per frame, the whole mix muxed after the picture, cut at the film's end;
                \* "muxuncut": the same, not cut there

End == Frames * Tick

\* the sounds a film may have, as their samples' lengths (a frame is 3): short samples running past the film, long ones
\* (a resampled wav's), a sound shorter than the film, one sample longer than the film, a sample crossing two frames
Sounds == {<<2, 2, 2, 2, 2, 2>>, <<5, 5, 5>>, <<4, 3>>, <<10>>, <<1, 8, 1>>}
Sum(s) == LET f[i \in 0..Len(s)] == IF i = 0 THEN 0 ELSE f[i - 1] + s[i] IN f[Len(s)]
Min(a, b) == IF a < b THEN a ELSE b

VARIABLES
    sound,      \* the film's sound: its sample lengths
    pushed,     \* frames pushed
    flight,     \* the copies in flight, oldest first: <<frame, back from the GPU>>
    handed,     \* the frames the encoder was handed, in order
    next,       \* the next sample to read from the sound
    held,       \* a sample read and held for a later frame (0: none)
    done,       \* the sound has ended (or been cut)
    written,    \* the sound written: <<start, length>> in order
    finished

vars == <<sound, pushed, flight, handed, next, held, done, written, finished>>

Start(i) == Sum(SubSeq(sound, 1, i - 1))

\* Sound::write(until, end), run to its end in one step: the samples it writes, what it holds, whether the sound ended
RECURSIVE Write(_, _, _, _, _, _)
Write(until, end, nx, hd, dn, wr) ==
    IF dn THEN <<nx, hd, dn, wr>>
    ELSE
        LET i == IF hd # 0 THEN hd ELSE nx
        IN IF i > Len(sound) THEN <<nx, 0, TRUE, wr>>
           ELSE
            LET at == Start(i)
                len == sound[i]
                nx2 == IF hd # 0 THEN nx ELSE nx + 1
            IN IF at >= end THEN <<nx2, 0, TRUE, wr>>
               ELSE IF Rule = "hold" /\ at + len > until /\ until < end THEN <<nx2, i, FALSE, wr>>
               ELSE IF Rule = "whole" /\ at >= until THEN <<nx2, i, FALSE, wr>>
               ELSE IF Rule = "cut" /\ at + len > until THEN <<nx2, 0, TRUE, Append(wr, <<at, until - at>>)>>
               ELSE IF at + len > end THEN <<nx2, 0, TRUE, Append(wr, <<at, end - at>>)>>
               ELSE Write(until, end, nx2, 0, FALSE, Append(wr, <<at, len>>))

Infinity == End * 100

\* the route where ffmpeg muxes the sound after the encoder has written the picture alone
Muxed == Rule \in {"mux", "muxuncut"}

Init ==
    /\ sound \in Sounds
    /\ pushed = 0
    /\ flight = <<>>
    /\ handed = <<>>
    /\ next = 1
    /\ held = 0
    /\ done = FALSE
    /\ written = <<>>
    /\ finished = FALSE

\* the oldest (or, wrongly, the newest) copy is waited for and handed to the encoder, which writes the frame and the sound
\* up to its end
Pop ==
    /\ flight # <<>>
    /\ LET k == IF Newest THEN Len(flight) ELSE 1
       IN flight[k][2]
    /\ LET k == IF Newest THEN Len(flight) ELSE 1
           f == flight[k][1]
           \* muxed: the encoder writes no sound
           w == IF Muxed THEN <<next, held, done, written>> ELSE Write((f + 1) * Tick, Infinity, next, held, done, written)
       IN /\ handed' = Append(handed, f)
          /\ flight' = [j \in 1..Len(flight) - 1 |-> IF j < k THEN flight[j] ELSE flight[j + 1]]
          /\ next' = w[1] /\ held' = w[2] /\ done' = w[3] /\ written' = w[4]
    /\ UNCHANGED <<sound, pushed, finished>>

\* a frame is drawn and its copy back queued; with every slot in flight the oldest is popped first
Push ==
    /\ pushed < Frames
    /\ Len(flight) < Slots
    /\ flight' = Append(flight, <<pushed, FALSE>>)
    /\ pushed' = pushed + 1
    /\ UNCHANGED <<sound, handed, next, held, done, written, finished>>

\* the GPU finishes a copy, any of those in flight
Back ==
    /\ \E j \in 1..Len(flight) :
        /\ ~flight[j][2]
        /\ flight' = [flight EXCEPT ![j][2] = TRUE]
    /\ UNCHANGED <<sound, pushed, handed, next, held, done, written, finished>>

\* every frame pushed and handed over: the sound is written to the film's end and cut there (muxed: the whole mix
\* written now, by ffmpeg, cut at the film's end unless "muxuncut")
Finish ==
    /\ pushed = Frames /\ flight = <<>> /\ ~finished
    /\ LET w == IF Rule = "muxuncut" THEN Write(Infinity, Infinity, next, held, done, written) ELSE Write(End, End, next, held, done, written)
       IN next' = w[1] /\ held' = w[2] /\ done' = w[3] /\ written' = w[4]
    /\ finished' = TRUE
    /\ UNCHANGED <<sound, pushed, flight, handed>>

Next == Push \/ Back \/ Pop \/ Finish

Spec == Init /\ [][Next]_vars

InOrder == \A i \in 1..Len(handed) : handed[i] = i - 1

AllFrames == finished => Len(handed) = Frames

SoundWithin == \A i \in 1..Len(written) : written[i][1] + written[i][2] <= End

SoundWhole ==
    finished =>
        /\ \A i \in 1..Len(written) : written[i][1] = IF i = 1 THEN 0 ELSE written[i - 1][1] + written[i - 1][2]
        /\ LET e == IF written = <<>> THEN 0 ELSE written[Len(written)][1] + written[Len(written)][2]
           IN e = Min(Sum(sound), End)
=============================================================================
