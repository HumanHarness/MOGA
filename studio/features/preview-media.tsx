// What the preview says about media not in the project yet (media-state.ts): over a composition or an asset whose
// media still come, a chip in the preview's header with how far they have got (what shows them draws once they are in)
// or which did not come, with a retry; and a file's own tab (a video, a picture, a sound still coming) shows its progress until it is in, then
// the file. A file's own tab (a picture, a sound) is here too. Split from preview.tsx.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Icon } from '../ui/icon';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Slider } from '../ui/scrub';
import { fileUrl } from '../api';
import { heard, held, seekSound, sounding, toggleSound } from './listen';
import { isSound } from './tabs';
import { CircularProgress, LinearProgress } from '../ui/progress';
import { mediaFile, reference } from '../store';
import { scopedComputed } from '../scope';
import { bring, mediaState, waiting, type MediaState } from './media-state';
import { size } from './imports';
import { openMissing } from './missing';
import { NoteSpanBar, noteRanges } from './time-chips';
import { PictureRegion } from './picture-region';

const pct = (v: number) => `${Math.floor(Math.min(1, Math.max(0, v)) * 100)}%`;

/** Over a composition or an asset: the media it uses that are not in yet, as a chip in the preview's header beside the
 * refresh ring (stage-refresh.tsx), never a note over the frame, so the frame keeps its place while they come and go.
 * Coming, a ring fills with how far they have got; failed, a press downloads them again (a missing file opens the list
 * of missing files to relink it); only on another device, where. The whole sentence is its hint. */
export function MediaChip() {
  const w = waiting;
  const shows = () => w().coming.length > 0 || w().failed.length > 0 || w().elsewhere.length > 0;
  const missing = () => w().failed.filter((s) => s.phase === 'missing');
  const broke = () => w().failed.filter((s) => s.phase === 'failed');
  const away = () => !w().failed.length && !w().coming.length;
  const sentence = () =>
    w().failed.length
      ? missing().length === w().failed.length
        ? tr('missing.composition_note', { n: w().failed.length })
        : tr('preview.media_failed', { n: w().failed.length })
      : w().coming.length
        ? tr('preview.media_coming', { n: w().coming.length, pct: pct(w().progress) })
        : w().elsewhere.length === 1
          ? `${w().elsewhere[0]!.path.split('/').pop()} · ${onlyOn(w().elsewhere[0]!)}`
          : tr('preview.media_elsewhere', { n: w().elsewhere.length });
  const label = () =>
    w().failed.length
      ? missing().length === w().failed.length
        ? tr('preview.media_chip_missing', { n: w().failed.length })
        : tr('preview.media_chip_failed', { n: w().failed.length })
      : w().coming.length
        ? tr('preview.media_chip_coming', { n: w().coming.length, pct: pct(w().progress) })
        : tr('preview.media_chip_elsewhere', { n: w().elsewhere.length });
  const press = () => {
    if (broke().length) return void bring(broke());
    if (missing().length) openMissing(missing()[0]!.path);
  };
  const action = () => (broke().length ? tr('preview.media_retry') : missing().length ? tr('missing.handle') : '');
  return (
    <If when={shows()}>
      <Chip
        size="sm"
        tone={w().failed.length ? 'bad' : away() ? 'neutral' : 'secondary'}
        icon={w().failed.length ? 'circle-exclamation-point' : away() ? 'cloud-off' : undefined}
        mark={<CircularProgress size={14} value={() => w().progress} track={() => 'surface-container-lowest'} testID="media-chip-progress" />}
        label={label()}
        hint={action() ? tr('preview.media_chip_hint', { what: sentence(), action: action() }) : sentence()}
        onPress={w().failed.length ? press : undefined}
        testID={broke().length ? 'media-retry' : missing().length ? 'media-relink' : 'media-chip'}
      />
    </If>
  );
}

/** The file a media or reference tab shows, while it is not in yet; null once it is (or was never coming). */
export const fileWaiting = scopedComputed((): MediaState | null => {
  const p = mediaFile() || reference();
  const s = p ? mediaState(p) : undefined;
  return s && s.phase !== 'ready' ? s : null;
});

/** Where a file only on another device is, and why (ops/media-machine.ts `elsewhere`). */
function onlyOn(s: MediaState): string {
  const from = s.only?.from ?? '';
  if (s.only?.why === 'over-quota')
    return s.only.need ? tr('preview.media_only_full_need', { from, need: size(s.only.need) }) : tr('preview.media_only_full', { from });
  if (s.only?.why === 'paused') return tr('preview.media_only_paused', { from });
  return tr('preview.media_only_kept', { from });
}

/** A file's own tab while it comes: its kind, name, how far it has got, or why it did not come with a retry. */
export function MediaWait() {
  const s = () => fileWaiting()!;
  const name = () => s().path.split('/').pop() ?? s().path;
  const failed = () => s().phase === 'failed' || s().phase === 'missing';
  const away = () => s().phase === 'elsewhere';
  const icon = () => (failed() ? 'circle-exclamation-point' : away() ? 'cloud-off' : s().kind === 'video' ? 'film' : s().kind === 'audio' ? 'music' : 'image');
  return (
    <View class="flex-1 items-center justify-center px-(--space-7) pb-(--space-3)" testID="media-wait">
      <View class="w-full max-w-120 gap-(--space-4) rounded-(--radius-xl) bg-surface-container p-(--space-6)">
        <View class="flex-row items-center gap-(--space-4)">
          <Icon name={icon()} size={24} tone={failed() ? 'bad-foreground' : 'primary'} />
          <View class="flex-1 gap-(--space-1)">
            <Text class="truncate text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">{name()}</Text>
            <Text
              class={`tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) ${failed() ? 'text-destructive' : 'text-muted-foreground'}`}
              testID="media-wait-status"
            >
              {s().phase === 'missing'
                ? tr('preview.media_missing')
                : away()
                  ? onlyOn(s())
                  : s().phase === 'failed'
                    ? tr('preview.media_file_failed', { why: s().error ?? '' })
                    : s().uploading && s().size
                      ? tr('preview.media_file_uploading', { from: s().uploading!.from ?? '', pct: pct(s().uploading!.done / s().size) })
                      : s().phase === 'downloading' && s().size
                        ? tr('preview.media_file_downloading', {
                            done: size(s().received ?? 0),
                            size: size(s().size),
                            pct: pct((s().received ?? 0) / s().size),
                          })
                        : tr('preview.media_file_coming', { size: size(s().size) })}
            </Text>
          </View>
          <If when={s().phase === 'missing'}>
            <Button label={tr('missing.handle')} variant="tonal" size="sm" onPress={() => openMissing(s().path)} testID="media-wait-relink" />
          </If>
          <If when={s().phase === 'failed'}>
            <Button label={tr('preview.media_retry')} variant="tonal" size="sm" onPress={() => void bring([s()])} testID="media-wait-retry" />
          </If>
        </View>
        <If when={!failed() && !away()}>
          <LinearProgress value={() => (s().size ? (s().uploading?.done ?? s().received ?? 0) / s().size : null)} testID="media-wait-progress" />
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('preview.media_file_then')}</Text>
        </If>
        <If when={away()}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="media-wait-then">
            {s().only?.why === 'over-quota' ? tr('preview.media_only_then_full') : tr('preview.media_only_then', { from: s().only?.from ?? '' })}
          </Text>
        </If>
      </View>
    </View>
  );
}

const clockOf = (t: number) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '–:––');

/** A picture under media/ fills the room it has, whole; a sound gets a play button and where it is, to listen to; one
 * still coming in shows how far it has got instead. */
export function MediaStage(props: { path: string }) {
  const name = () => props.path.slice(props.path.lastIndexOf('/') + 1);
  const mine = () => held() === props.path;
  const t = () => (mine() ? heard().t : 0);
  const d = () => (mine() ? heard().d : NaN);
  return (
    <If when={!fileWaiting()} else={<MediaWait />}>
      <View class="flex-1 items-center justify-center px-(--space-7) pb-(--space-3)" testID="media-stage">
        {isSound(props.path) ? (
          <View class="w-full max-w-120 gap-(--space-4) rounded-(--radius-xl) bg-surface-container p-(--space-6)" testID="media-sound">
            <View class="flex-row items-center gap-(--space-4)">
              <IconButton
                icon={sounding() === props.path ? 'pause' : 'play'}
                label={`${sounding() === props.path ? tr('preview.pause') : tr('preview.play')} ${name()}`}
                variant="filled"
                onPress={() => toggleSound(props.path)}
                testID="media-play"
              />
              <View class="flex-1 gap-(--space-1)">
                <Text class="truncate text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">{name()}</Text>
                <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="media-time">
                  {`${clockOf(t())} / ${clockOf(d())}`}
                </Text>
              </View>
            </View>
            {/* the comment's stretch on the sound's own clock, lit and with its ends, as on a composition's play bar */}
            <View class="flex-row items-center">
              <Slider
                value={t()}
                min={0}
                max={Number.isFinite(d()) ? d() : 1}
                step={0.1}
                onChange={(v) => seekSound(props.path, v)}
                time
                label={tr('preview.heard')}
                text={clockOf(t())}
                ranges={noteRanges()}
              />
              <If when={Number.isFinite(d())}>
                <NoteSpanBar from={0} to={d()} />
              </If>
            </View>
          </View>
        ) : (
          // a box drawn on it circles the part a comment is about (picture-region.tsx)
          <PictureRegion src={fileUrl(props.path)} name={name()} />
        )}
      </View>
    </If>
  );
}
