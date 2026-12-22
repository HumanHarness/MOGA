// A Marketplace card's download, in place of its 导入 (online.tsx, market-items.tsx): its job (imports.tsx cardJob) with
// how far it has got, the try it is on, stop; and once it failed, why, with a retry.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { LinearProgress } from '../ui/progress';
import { dismiss, fraction, settled, status, stopJob, type Job } from './imports';
import { size } from './sizes';

/** On a narrow card the share comes first, so it shows when the sizes after it are cut off. */
const words = (j: Job) => (j.state === 'downloading' && j.bytes ? `${Math.floor((j.done / j.bytes) * 100)}% · ${size(j.done)} / ${size(j.bytes)}` : status(j));

/** A card's download in place of its 导入: how far it has got (or which try it is on) and stop; once it failed, why,
 * retry and dismiss. `on` and `name` make its test ids: card-download-<on>-<name>. */
export function CardImport(props: { job: () => Job | undefined; on: string; name: string; retry: () => void }) {
  const j = props.job;
  const failed = () => j()?.state === 'failed';
  return (
    <View class="min-w-0 flex-1 gap-(--space-1)" testID={`card-download-${props.on}-${props.name}`}>
      <If when={!failed()}>
        <LinearProgress value={() => (j() ? fraction(j()!) : null)} testID={`card-progress-${props.on}-${props.name}`} />
      </If>
      {/* why it failed takes the card's whole width, its buttons under it */}
      <View class={failed() ? 'gap-(--space-1)' : 'flex-row items-center gap-(--space-2)'}>
        <Text
          class={`min-w-0 tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) ${failed() ? 'line-clamp-4 text-destructive' : 'flex-1 truncate text-muted-foreground'}`}
          testID={`card-status-${props.on}-${props.name}`}
        >
          {/* its download is over and gone: being placed, or the project read again */}
          {j() ? words(j()!) : tr('imports.saving')}
        </Text>
        <If
          when={failed()}
          else={
            <IconButton
              icon="x"
              label={tr('library.online.download_stop')}
              size="sm"
              disabled={!j() || settled(j()!) || j()!.state === 'saving'}
              onPress={() => j() && stopJob(j()!.id)}
              testID={`card-stop-${props.on}-${props.name}`}
            />
          }
        >
          <View class="flex-row justify-end">
            <IconButton
              icon="rotate-ccw-clock"
              label={tr('imports.retry', { name: j()?.name ?? '' })}
              size="sm"
              onPress={props.retry}
              testID={`card-retry-${props.on}-${props.name}`}
            />
            <IconButton
              icon="x"
              label={tr('imports.dismiss', { name: j()?.name ?? '' })}
              size="sm"
              onPress={() => j() && dismiss(j()!.id)}
              testID={`card-dismiss-${props.on}-${props.name}`}
            />
          </View>
        </If>
      </View>
    </View>
  );
}
