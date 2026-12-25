// A test-only entry: the launch over an app whose project has loaded once the test presses `loaded`.
import { mount, View } from 'nsh';
import { Splash, splashReady } from '../features/splash';
import { Button } from '../ui/button';

mount(() => (
  <View class="flex-1 bg-background">
    <Button label="loaded" onPress={splashReady} testID="loaded" />
    <Splash />
  </View>
));
