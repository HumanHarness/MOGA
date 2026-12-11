// Settings › 账号's Marketplace creator row (hub/creators.ts, hub_creator): only a creator asks for a package to be listed
// on the Marketplace; an invite code from trymoga.app, or the one this computer was unlocked with, makes one.
import { openUrl, signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { op, rpc } from '../api';
import { here } from '../scope';
import { tell } from '../store';

const creatorCode = signal('');
const creatorBusy = signal(false);
const creatorError = signal('');
/** Whether this computer keeps an invite (the beta pass the app was unlocked with), which can make the account a creator. */
const keptInvite = signal(false);

async function becomeCreator(reload: () => Promise<unknown>, code?: string) {
  const w = here();
  creatorBusy.set(true);
  creatorError.set('');
  try {
    await rpc('hub_creator', code ? { code } : {}, w);
    creatorCode.set('');
    await reload();
    w.run(() => tell(tr('account.creator_done')));
  } catch (e) {
    creatorError.set((e as Error).message);
  } finally {
    creatorBusy.set(false);
  }
}

/** Settings → 账号's creator row: only a Marketplace creator asks for a listing; an invite code makes one. */
export function Creator(props: {
  Row: (p: { title: string; body?: string; children?: JSX.Element }) => JSX.Element;
  Labeled: (p: { label: string; children: JSX.Element }) => JSX.Element;
  /** the account signed in is a creator */
  creator: () => boolean;
  /** asks the Hub who is signed in again */
  reload: () => Promise<unknown>;
}) {
  const { Row, Labeled } = props;
  if (!props.creator())
    void op<{ unlocked: boolean }>('beta').then(
      (b) => keptInvite.set(!!b.unlocked),
      () => keptInvite.set(false),
    );
  return (
    <Row title={tr('account.creator_title')} body={tr('account.creator_body')}>
      {props.creator() ? (
        <View class="flex-row items-center gap-(--space-2)" testID="creator-yes">
          <Icon name="circle-check" size={18} tone="primary" />
          <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('account.creator_yes')}</Text>
        </View>
      ) : (
        <View class="gap-(--space-3)" testID="creator-redeem">
          <Labeled label={tr('account.creator_code')}>
            <TextField
              value={creatorCode()}
              onChange={creatorCode.set}
              label={tr('account.creator_code')}
              placeholder="MOGA-XXXX-XXXX"
              onSubmit={() => creatorCode().trim() && void becomeCreator(props.reload, creatorCode().trim())}
              testID="creator-code"
            />
          </Labeled>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.creator_note')}</Text>
          {creatorError() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{creatorError()}</Text> : null}
          <View class="flex-row flex-wrap items-center justify-end gap-(--space-2)">
            <Button
              label={tr('account.creator_apply')}
              icon="external-link"
              variant="text"
              size="sm"
              onPress={() => void openUrl('https://trymoga.app/join').catch(() => {})}
              testID="creator-apply"
            />
            <View class="flex-1" />
            {keptInvite() ? (
              <Button
                label={tr('account.creator_kept')}
                variant="tonal"
                disabled={creatorBusy()}
                onPress={() => void becomeCreator(props.reload)}
                testID="creator-kept"
              />
            ) : null}
            <Button
              label={tr('account.creator_redeem')}
              icon="check"
              disabled={creatorBusy() || !creatorCode().trim()}
              onPress={() => void becomeCreator(props.reload, creatorCode().trim())}
              testID="creator-submit"
            />
          </View>
        </View>
      )}
    </Row>
  );
}
