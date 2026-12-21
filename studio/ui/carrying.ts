// Something is carried by the hand (an effect card from the palette, features/palette-effects.ts): the bubbles that name
// what the pointer rests on stay away meanwhile, so none opens over the place the card is going (the Mac mini's
// recording, 2026-12-20, had a button's and a progress bar's bubble cover the frame mid-drag).
import { signal } from 'nsh';

export const carrying = signal(false);
