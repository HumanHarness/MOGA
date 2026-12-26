// A video's own sound on the timeline (docs/decisions/timeline.md#own-sound): muted with its clip (set_layers muted, as
// the clip's menu does), or separated into an element of its own (separate_audio). Part of the operation registry
// (DP6); inputs in core/timeline-edit-rpc.ts.
import { rpcOperation, type Operation } from '../operation.ts';
import { editTsx } from './tsx-run.ts';
import { tsxSeparateAudio } from './tsx-tracks.ts';

export const TIMELINE_AUDIO_OPERATIONS: Operation[] = [
  rpcOperation('separate_audio', {
    fr: 'FR1',
    description:
      "Separate a video's own sound into an audio element of its own (<id>-audio), at the same times and in, with its volume and fades, and mute the video: from then on they move apart. Track compositions: the sound goes on track, else the first track below the video free over its time, else a new track right under it. Layer compositions: a row right below. Refused for what plays no sound of its own (a video at a rate other than 1 plays none), one already muted, a keyframed in, and a locked element or track. base: the version it was worked out on.",
    mutates: true,
    run: editTsx(tsxSeparateAudio),
  }),
];
