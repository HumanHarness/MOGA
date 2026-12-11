import { keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { fontItems, reloadTokens, tokenList } from '../features/choices';
import { here, newScope } from '../scope';

const first = here();
const second = newScope('second');
first.run(() => projectId.set('first'));
second.run(() => projectId.set('second'));
const color = () => String(tokenList('main')?.find((t) => t.ref === '{brand.color}')?.value);
keymap.bind(
  {
    f6: () => first.run(reloadTokens),
    f7: () => first.run(() => projectId.set('third')),
  },
  { when: 'always' },
);
mount(() => (
  <View>
    <Text>{first.run(color)}</Text>
    <Text>{second.run(color)}</Text>
    <Text>
      {first.run(() =>
        fontItems('sans')
          .map((f) => f.value)
          .join(','),
      )}
    </Text>
  </View>
));
