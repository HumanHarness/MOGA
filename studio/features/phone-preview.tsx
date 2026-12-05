// A text read full screen on a phone (features/phone.tsx): a document or the tokens, pushed from the stage's card at the
// top and dismissed with the back arrow. What plays is shown by the stage itself (features/phone-stage.tsx).
import { safeArea, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { docItem } from '../store';
import { IconButton } from '../ui/button';
import { closePhonePreview } from './phone-mode';
import { DocStage } from './preview';
import { docTitle } from './tabs';
import { TokensPane } from './tokens';

export function PhonePreview() {
  return (
    <View class="flex-1 bg-surface-container-low" style={{ paddingTop: safeArea().top }} testID="phone-preview">
      <View class="h-(--panel-header) shrink-0 flex-row items-center gap-(--space-1) px-(--space-2)">
        <IconButton icon="chevron-left" label={tr('settings.back')} onPress={closePhonePreview} testID="phone-preview-back" />
        <Text
          class="min-w-0 flex-1 truncate px-(--space-1) text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-foreground"
          testID="phone-preview-title"
        >
          {docItem() ? docTitle(docItem()) : tr('panel.preview')}
        </Text>
      </View>
      <View class="flex-1" style={{ paddingBottom: Math.max(safeArea().bottom, 16) }}>
        <If when={docItem()}>{docItem().startsWith('tokens:') ? <TokensPane /> : <DocStage item={docItem()} />}</If>
      </View>
    </View>
  );
}
