// A track's clip's face on a track composition's timeline (docs/decisions/timeline.md §7.4, the title-bar style picked
// from the prototypes): a strip of its kind's colour along its top holds its icon, name and small marks, and what it
// shows sits under it: a video's stills, an image's picture, a text's words. A track too low for both (the small
// height) keeps only the strip. A layer row's clip keeps its flat bar.
import { Image, Text, View } from 'nsh';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { fileUrl, viewable } from '../api';
import type { Look } from '../ui/labels';
import { ROW_GAP } from './timeline-folder';
import { ClipStills } from './timeline-stills';

/** The strip along a clip's top (px), when the clip is tall enough for something under it. */
export const CLIP_HEAD = 16;
/** Under the strip, less than this (px) is left empty, the clip all strip: a still or a line of words lower than it
 * cannot be read (10 px of stills, what a 32 px track left, showed only smudges). */
const BODY_MIN = 20;

/** How a track's clip of a lane `lane` px tall is split: its strip's height and what is left under it (0: none). */
export function faceOf(lane: number): { head: number; body: number } {
  const h = lane - ROW_GAP;
  return h - CLIP_HEAD >= BODY_MIN ? { head: CLIP_HEAD, body: h - CLIP_HEAD } : { head: h, body: 0 };
}

/** What a track's clip shows under its strip, `height` px tall: a video's stills (timeline-stills.tsx), an image's
 * picture repeated along it, a text's words in its colour; else nothing, its colour alone. */
export function ClipBody(props: {
  clip: RowClip;
  x: (t: number) => number;
  start: () => number;
  end: () => number;
  height: number;
  look: Look;
  picked: boolean;
}) {
  const c = props.clip;
  const width = () => Math.max(0, props.x(props.end()) - props.x(props.start()));
  if (c.src && c.plays) return <ClipStills clip={c} x={props.x} start={props.start} end={props.end} height={props.height} />;
  if (c.picture) {
    // as wide as a 16:9 frame that high, as many as fit (the last one cut)
    const tile = Math.max(16, Math.round((props.height * 16) / 9));
    const url = viewable(fileUrl(c.picture));
    return (
      <View class="absolute top-0 bottom-0 left-0 right-0 flex-row overflow-hidden" style={{ pointerEvents: 'none' }} testID={`timeline-picture-${c.element}`}>
        {Array.from({ length: Math.min(64, Math.ceil(width() / tile)) }, () => (
          <View class="h-full shrink-0 overflow-hidden" style={{ width: tile }}>
            <Image src={url} class="h-full w-full object-cover opacity-85" />
          </View>
        ))}
      </View>
    );
  }
  if (c.text)
    return (
      <View class="absolute top-0 bottom-0 left-0 right-0 justify-center overflow-hidden px-(--space-2)" style={{ pointerEvents: 'none' }}>
        <Text
          class={`truncate font-semibold tabular-nums ${props.picked ? 'text-background' : props.look.on}`}
          style={{
            fontSize: Math.max(11, Math.min(20, Math.round(props.height * 0.5))),
            lineHeight: Math.max(13, Math.min(24, Math.round(props.height * 0.6))),
          }}
          testID={`timeline-words-${c.element}`}
        >
          {c.text}
        </Text>
      </View>
    );
  return null;
}
