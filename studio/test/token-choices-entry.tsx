import { keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { fontItems, reloadTokens, tokenList } from '../features/choices';
import { drafts, holdToken, putToken } from '../features/held-token';
import { focusScope, here, newScope } from '../scope';

const first = here();
const second = newScope('second');
first.run(() => projectId.set('first'));
second.run(() => projectId.set('second'));
const color = () => String(tokenList('main')?.find((t) => t.ref === '{brand.color}')?.value);
const brand = () => tokenList('main')!.find((t) => t.ref === '{brand.color}')!;
keymap.bind(
  {
    f6: () => first.run(reloadTokens),
    f7: () => first.run(() => projectId.set('third')),
    f8: () => first.run(() => holdToken(brand(), { value: 'orange' })),
    f9: () => {
      first.run(() => void putToken(brand(), { value: 'blue' }));
      focusScope(second);
    },
  },
  { when: 'always' },
);
mount(() => (
  <View>
    <Text>{first.run(color)}</Text>
    <Text>{second.run(color)}</Text>
    <Text>{String(first.run(() => drafts()['{brand.color}']?.value ?? 'released'))}</Text>
    <Text>
      {first.run(() =>
        fontItems('sans')
          .map((f) => f.value)
          .join(','),
      )}
    </Text>
  </View>
));
