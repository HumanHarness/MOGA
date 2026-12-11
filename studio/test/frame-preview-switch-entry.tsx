import { mount, platform, Text, View } from 'nsh';
import { SettingsScreen } from '../features/settings';
import { openSettingsAt } from '../features/settings-open';
import { framePreview } from '../features/preview-quality';

openSettingsAt('general');
mount(() => (
  <View class="flex-1">
    <SettingsScreen />
    <Text>{platform.os}</Text>
    <Text>{framePreview() ? 'frames enabled' : 'frames disabled'}</Text>
  </View>
));
