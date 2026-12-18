import { cleanup, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { bind } from '../scope';
import { Button } from '../ui/button';
import { reference } from '../store';
import { showingOriginal } from './media-colour';
import { post, ready } from './preview-stage';

export function previewOriginal(held: boolean) {
  if (untracked(showingOriginal) === held) return;
  showingOriginal.set(held);
  if (untracked(reference) && untracked(ready)) post({ type: 'previewOriginal', held });
}

export function HoldOriginal() {
  const press = bind(() => previewOriginal(true));
  const release = bind(() => previewOriginal(false));
  cleanup(release);
  return (
    <View onMouseLeave={release} onTouchStart={press} onTouchEnd={release} onTouchCancel={release}>
      <Button
        size="sm"
        variant={showingOriginal() ? 'filled' : 'outlined'}
        label={tr('library.log_hold')}
        testID="hold-original"
        onPressDown={press}
        onPressUp={release}
      />
    </View>
  );
}
