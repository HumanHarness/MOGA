// Slipping on the timeline (docs/decisions/timeline.md §5): an element that plays a source (a video, a sound, a
// composition it shows) keeps its place and length on the timeline, and shows another stretch of its source; Alt-drag
// in the Studio. Part of the operation registry (DP6); inputs in core/timeline-edit-rpc.ts.
import { rpcOperation, type Operation } from '../operation.ts';
import { editTsx } from './tsx-run.ts';
import { tsxSlipElements } from './tsx-paste.ts';

export const TIMELINE_SLIP_OPERATIONS: Operation[] = [
  rpcOperation('slip_elements', {
    fr: 'FR1',
    description:
      "Slip elements that play a source (a video, a sound, a composition it shows) as an Alt-drag does: each keeps its place and length on the timeline and shows its source from by frames later (negative: earlier), its in moving by as much (times its rate). Refused before the source starts or past its end, for an element that plays no source, a keyframed in, and a locked element or track. base: the version it was worked out on. Answers each element's new in (seconds).",
    mutates: true,
    run: editTsx(tsxSlipElements),
  }),
];
