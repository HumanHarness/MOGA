import { mount, View } from 'nsh';
import { SettingsScreen } from '../features/settings';
import { openSettingsAt } from '../features/settings-open';

openSettingsAt('general');
mount(() => (
  <View class="flex-1">
    <SettingsScreen />
  </View>
));
