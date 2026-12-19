// Model-checks formal/effect-drag/EffectDrag.tla (an effect card carried out of the palette: the palette steps aside
// while it is carried and comes back when it is let go over nothing or the drag is cancelled;
// studio/features/palette-effects.ts, palette.tsx) with TLC, once per config, and compares each result with what the
// config is expected to give (EXPECT below); formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the code: the backdrop takes any card, an ask and a leave look again a little later, an enter hides again
  EffectDrag: 'pass',
  // no destination under the whole window: the hand off a row is over nothing, and the palette comes back mid-drag
  NoCatchAll: 'HiddenWhileCarried violated',
  // only a leave looks again: a card let go before any destination answered leaves the palette unseen, taking no presses
  AskSilent: 'NeverStuckHidden violated',
  // an enter does not hide again: a look before the first enter shows the palette under the hand for the whole drag
  EnterQuiet: 'HiddenWhileCarried violated',
};

check(here, 'EffectDrag', EXPECT);
