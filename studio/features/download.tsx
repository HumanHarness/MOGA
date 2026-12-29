// The web version's way to the desktop app: a highlighted switch at the foot of the Control Rail, above Settings, with
// the mark of the system the page runs on (macOS, Windows or Linux) and that system named under it. The desktop app is
// where Claude Code and Codex subscriptions, rendering and references work.
import { Image, openUrl, Text, token, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import mac from '../os/mac.svg';
import windows from '../os/windows.svg';
import linux from '../os/linux.svg';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';

export const RELEASES = 'https://github.com/HumanHarness/MOGA/releases/latest';
type Os = 'mac' | 'windows' | 'linux';
// Apple's mark is one colour and takes the button's; Windows and Linux keep their own colours. Every mark is drawn on
// a square canvas (os/*.svg viewBox), or the image would be cropped to the square it is shown in
const OS: Record<Os, { mark: typeof mac; name: string; tint: boolean }> = {
  mac: { mark: mac, name: 'macOS', tint: true },
  windows: { mark: windows, name: 'Windows', tint: false },
  linux: { mark: linux, name: 'Linux', tint: false },
};

/** The system the page runs on, from the browser's own description of it; phones and the unknown get macOS. */
export function osOf(ua: string): Os {
  if (/windows/i.test(ua)) return 'windows';
  if (/linux|x11|cros/i.test(ua) && !/android/i.test(ua)) return 'linux';
  return 'mac';
}

export function DownloadApp() {
  const os = OS[osOf((globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? '')];
  return (
    <Press
      onPress={() => void openUrl(RELEASES).catch(() => {})}
      accessibilityLabel={tr('download.label', { os: os.name })}
      tooltip={
        <Hint rail testID="rail-tip-download">
          {tr('download.tooltip', { os: os.name })}
        </Hint>
      }
      class="group mb-(--space-1) items-center gap-(--space-1) py-(--space-2)"
      testID="rail-download"
    >
      <View class="h-10 w-14 items-center justify-center rounded-(--radius-lg) bg-primary shadow-sm group-hover:opacity-90">
        <Image src={os.mark} style={{ width: 20, height: 20, ...(os.tint ? { tintColor: token('primary-foreground') } : {}) }} />
      </View>
      <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-semibold text-primary">{tr('download.button')}</Text>
      <Text class="-mt-(--space-1) text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{os.name}</Text>
    </Press>
  );
}
