// A test-only entry: a text's font picker (the tokens tab's), on a project whose fonts list_fonts gives (mocked by
// font-picker.test.tsx): the four the Studio brings, the project's own, then this machine's.
import { mount, signal, View } from 'nsh';
import { projectId } from '../api';
import { fontItems, pickFont } from '../features/choices';
import { Combo } from '../ui/combo';

projectId.set('first');
const value = signal('sans');
mount(() => (
  <View class="h-full w-full bg-background p-(--space-6)">
    <View class="w-80">
      <Combo
        size="sm"
        items={fontItems(value())}
        value={value()}
        onChange={(v) => void pickFont(v).then((ok) => ok && value.set(v))}
        label="Font"
        placeholder="Search fonts"
        empty="No font"
        testID="font"
      />
    </View>
  </View>
));
