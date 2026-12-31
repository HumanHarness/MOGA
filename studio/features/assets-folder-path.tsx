// A folder's path typed, of footage or of code: where no system picker can be asked (Linux, a MOGA on another computer),
// and for the code folder a page from `moga serve` links on its computer.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { addTyped, codePath, linking, typingFootage } from './assets-import';

export function FolderPath() {
  return (
    <If when={linking() || typingFootage()}>
      <View class="flex-row items-center gap-(--space-2) px-(--space-4) pb-(--space-2)">
        <View class="flex-1">
          <TextField
            value={codePath()}
            onChange={codePath.set}
            onSubmit={addTyped}
            autoFocus
            label={tr(typingFootage() ? 'library.footage' : 'library.code_source')}
            placeholder={tr(typingFootage() ? 'library.footage_placeholder' : 'library.code_source_placeholder')}
            testID="codebase-path"
          />
        </View>
        <Button label={tr('library.add')} icon="plus" size="sm" onPress={addTyped} testID="codebase-link" />
      </View>
    </If>
  );
}
