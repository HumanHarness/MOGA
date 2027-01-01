// A test-only entry: a source package's mark and its kinds as the Marketplace's cards and detail view draw them
// (features/online.tsx), for a package of a skill alone and one of layers with a skill, with no Hub.
import { mount, View } from 'nsh';
import { KindChips } from '../features/online';
import { kindIcon } from '../features/package-kinds';
import { Icon } from '../ui/icon';

const PACKAGES = { skill: { skill: 1 }, layers: { layer: 5, skill: 1 } };

mount(() => (
  <View class="gap-(--space-5) bg-background p-(--space-7)" testID="body">
    {Object.entries(PACKAGES).map(([name, contents]) => (
      <View class="flex-row items-center gap-(--space-3)">
        <View testID={`mark-${name}-${kindIcon('source', contents)}`}>
          <Icon name={kindIcon('source', contents)} size={24} tone="muted-foreground" />
        </View>
        <KindChips c={{ kind: 'source', contents }} testID={`chips-${name}`} />
      </View>
    ))}
  </View>
));
