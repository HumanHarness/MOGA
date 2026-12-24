// Model-checks formal/speech-crew/SpeechCrew.tla (a transcription's readers: ops/speech/crew.ts) with TLC, once per
// config, and compares each result with EXPECT; formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // readers come, go, fail and are stopped: every segment is heard or fails
  SpeechCrew: 'pass',
  // a reader that fails takes its segment with it
  LostSegment: 'temporal violated',
  // stopped, what is being read is not failed
  SilentEnd: 'temporal violated',
};

check(here, 'SpeechCrew', EXPECT);
