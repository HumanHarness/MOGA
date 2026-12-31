// The library of a project with no footage, picture or sound yet: how to bring some in, and what to do with it then.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { SERVED, WEB } from '../api';
import { Button } from '../ui/button';
import { addFootageFolder } from './assets-import';
import { importPicked, importPickedPhotos } from './imports';
import { phone } from './phone-mode';

export function AddFirst() {
  return (
    <View
      class="mx-(--space-2) mt-(--space-1) mb-(--space-2) gap-(--space-3) rounded-(--radius-lg) bg-surface-container-high p-(--space-4)"
      testID="library-first"
    >
      <View class="gap-(--space-1)">
        <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('library.first.title')}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {tr(WEB || SERVED ? 'library.first.drop_files' : 'library.first.drop')}
        </Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('library.first.then')}</Text>
      </View>
      <View class="flex-row flex-wrap gap-(--space-2)">
        <Button
          label={tr('library.first.files')}
          icon="plus"
          size="sm"
          onPress={() => void (phone() ? importPickedPhotos() : importPicked())}
          testID="library-first-files"
        />
        {phone() ? null : (
          <Button
            label={tr('library.first.folder')}
            icon="folder-plus"
            variant="tonal"
            size="sm"
            onPress={() => void addFootageFolder()}
            testID="library-first-folder"
          />
        )}
      </View>
    </View>
  );
}
