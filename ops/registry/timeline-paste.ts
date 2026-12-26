// Copies of elements on the timeline (docs/decisions/timeline.md §5): a duplicate (⌘D), and a copy pasted at the
// playhead, also into another composition (⌘C, ⌘V). Part of the operation registry (DP6); inputs in
// core/timeline-edit-rpc.ts.
import { rpcOperation, type Operation } from '../operation.ts';
import { editTsx } from './tsx-run.ts';
import { tsxPasteElements } from './tsx-paste.ts';

export const TIMELINE_PASTE_OPERATIONS: Operation[] = [
  rpcOperation('paste_elements', {
    fr: 'FR1',
    description:
      'Copy elements into a composition (the same one, as a duplicate, or another: from), as ⌘D and ⌘C ⌘V on the timeline do: new elements with new ids, their keyframes with them, keeping their times to each other, the earliest at at (seconds; default where the last of them ends). fromVersion reads the source at copy time, even after a cut. Media, assets and nested compositions they use are referenced, never copied. Track compositions: each goes on its own track (or track); one that lands on another element of its track is refused, unless free moves it up to the nearest track free for it (a new track on top when none is), as the Studio pastes, or overwrite takes out what it covers. base: the version it was worked out on. Answers each copy and what overwrite changed.',
    mutates: true,
    run: editTsx(tsxPasteElements),
  }),
];
