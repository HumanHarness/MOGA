import { mount, Text, View } from 'nsh';
import { SettingsScreen } from '../features/settings';
import { openSettingsAt } from '../features/settings-open';
import { enginePreview } from '../features/preview-quality';

openSettingsAt('general');
mount(() => (
  <View class="flex-1">
    <SettingsScreen />
    <Text>{enginePreview() ? 'engine on' : 'engine off'}</Text>
  </View>
));
