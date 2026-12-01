import { useEffect, useRef, useState } from 'react';
import { Play, Pause, Sun, Moon, Download, KeyRound, RotateCcw, Monitor } from 'lucide-react';
import { Theme } from '@astryxdesign/core/theme';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout } from '@astryxdesign/core/Layout';
import { LayoutPanel } from '@astryxdesign/core/Layout';
import { Toolbar } from '@astryxdesign/core/Toolbar';
import { VStack } from '@astryxdesign/core/VStack';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Badge } from '@astryxdesign/core/Badge';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Button } from '@astryxdesign/core/Button';
import { Slider } from '@astryxdesign/core/Slider';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Spinner } from '@astryxdesign/core/Spinner';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { mogaTheme } from '../../app/src/theme.ts';
import { context, onChange, op, start } from './moga.ts';
import { exportVideo } from './export.ts';
import { reset } from './store.ts';
import { Preview } from './Preview.tsx';
import { Chat } from './Chat.tsx';
import { ModelDialog } from './ModelDialog.tsx';
import { loadSettings, modelOf, providerOf, ready, type Settings } from './providers.ts';

type Info = { name: string; compositions: { name: string; title: string; duration: number }[] };
type Lint = { errors: number; warnings: number; issues: { rule: string; message: string }[] };
const DESKTOP = 'https://github.com/HumanHarness/MOGA/releases';
const fmt = (t: number) => `${t.toFixed(2)} s`;
/** Hands the person the exported file (a link with download, clicked for them). */
function save(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
}

export function App() {
  const [mode, setMode] = useState<'light' | 'dark'>(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [booted, setBooted] = useState<'starting' | 'ready' | string>('starting');
  const [info, setInfo] = useState<Info | null>(null);
  const [composition, setComposition] = useState('');
  const [version, setVersion] = useState(0);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [modelOpen, setModelOpen] = useState(false);
  const wide = useMediaQuery('(min-width: 960px)');

  useEffect(() => {
    start().then(
      () => setBooted('ready'),
      (e: Error) => setBooted(e.message),
    );
  }, []);
  useEffect(() => {
    if (booted !== 'ready') return;
    const refresh = () =>
      op<Info>('info').then((i) => {
        setInfo(i);
        setComposition((cur) => (cur && i.compositions.some((c) => c.name === cur) ? cur : (i.compositions[0]?.name ?? '')));
      });
    void refresh();
    return onChange(() => {
      void refresh();
      setVersion((v) => v + 1);
    });
  }, [booted]);

  const ok = ready(settings);
  const header = (
    <Toolbar
      label="MOGA"
      dividers={['bottom']}
      startContent={
        <HStack gap={2} align="center">
          <Heading level={1}>MOGA</Heading>
          <Badge variant="info" label="网页试用 · 不用安装" />
        </HStack>
      }
      endContent={
        <HStack gap={2} align="center">
          <Button
            label={ok ? `${providerOf(settings).label} · ${modelOf(settings)}` : '选择模型'}
            variant={ok ? 'secondary' : 'primary'}
            icon={<Icon icon={KeyRound} />}
            onClick={() => setModelOpen(true)}
            data-testid="model-button"
          />
          <Button label="下载桌面版" variant="ghost" icon={<Icon icon={Monitor} />} href={DESKTOP} />
          <IconButton
            label={mode === 'dark' ? '切换到浅色' : '切换到深色'}
            variant="ghost"
            icon={<Icon icon={mode === 'dark' ? Sun : Moon} />}
            onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')}
          />
        </HStack>
      }
    />
  );

  const body =
    booted === 'starting' || !info ? (
      <VStack align="center" justify="center" height="100%" gap={2}>
        <Spinner size="lg" label="正在准备样例工程…" />
      </VStack>
    ) : booted !== 'ready' ? (
      <VStack padding={6}>
        <Text>没能启动：{booted}</Text>
      </VStack>
    ) : null;

  const chat = composition ? <Chat composition={composition} ready={ok} onNeedKey={() => setModelOpen(true)} /> : null;
  const stage = composition ? (
    <Stage composition={composition} title={info?.compositions.find((c) => c.name === composition)?.title ?? composition} mode={mode} version={version}>
      {(info?.compositions.length ?? 0) > 1 && (
        <Selector
          label="合成"
          isLabelHidden
          size="sm"
          variant="secondary"
          value={composition}
          options={info!.compositions.map((c) => ({ value: c.name, label: c.title }))}
          onChange={(v) => v && setComposition(v)}
        />
      )}
    </Stage>
  ) : null;

  return (
    <Theme theme={mogaTheme} mode={mode}>
      <Layout
        header={header}
        start={
          body || !wide ? undefined : (
            <LayoutPanel width={420} hasDivider label="对话">
              {chat}
            </LayoutPanel>
          )
        }
        content={
          body ?? (
            <VStack gap={4} padding={4} isScrollable>
              {stage}
              {!wide && chat}
            </VStack>
          )
        }
      />
      {modelOpen && <ModelDialog isOpen={modelOpen} onClose={() => setModelOpen(false)} settings={settings} onSave={setSettings} />}
    </Theme>
  );
}

function Stage({
  composition,
  title,
  mode,
  version,
  children,
}: {
  composition: string;
  title: string;
  mode: 'light' | 'dark';
  version: number;
  children?: React.ReactNode;
}) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(1);
  const [checked, setChecked] = useState<{ key: string; lint: Lint | null } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [video, setVideo] = useState<{ url: string; name: string; note: string } | null>(null);
  const abort = useRef<AbortController | null>(null);

  // the rules on what is on stage now; until they answer, the dot says it is checking
  const key = `${composition}@${version}`;
  useEffect(() => {
    const done = (lint: Lint | null) => setChecked({ key, lint });
    op<Lint>('lint', { composition }).then(done, () => done(null));
  }, [key, composition]);
  const lint = checked?.key === key ? checked.lint : null;

  const status = !lint
    ? { v: 'neutral' as const, s: '检查中' }
    : lint.errors
      ? { v: 'error' as const, s: `${lint.errors} 个错误` }
      : lint.warnings
        ? { v: 'warning' as const, s: `${lint.warnings} 个提醒` }
        : { v: 'success' as const, s: '检查通过' };

  const doExport = async () => {
    setPlaying(false);
    setVideo(null);
    abort.current = new AbortController();
    setProgress({ done: 0, total: 1 });
    try {
      const r = await exportVideo(
        context().project,
        { composition },
        { theme: mode, height: 1080, signal: abort.current.signal, onProgress: (done, total) => setProgress({ done, total }) },
      );
      setVideo({ url: URL.createObjectURL(r.blob), name: `${composition}.${r.ext}`, note: `${r.frames} 帧，用了 ${r.seconds.toFixed(0)} 秒` });
    } catch (e) {
      setVideo({ url: '', name: '', note: (e as Error).message });
    } finally {
      setProgress(null);
    }
  };

  return (
    <VStack gap={3}>
      <HStack gap={2} align="center" justify="between" wrap="wrap">
        <HStack gap={2} align="center">
          <Heading level={2}>{title}</Heading>
          {children}
        </HStack>
        <HStack gap={2} align="center">
          <StatusDot variant={status.v} label={status.s} tooltip={lint?.issues.map((i) => `${i.rule}: ${i.message}`).join('\n') || undefined} />
          <Text type="supporting" data-testid="lint-status">
            {status.s}
          </Text>
        </HStack>
      </HStack>
      <Preview composition={composition} mode={mode} t={t} onT={setT} playing={playing} onPlaying={setPlaying} onDuration={setDuration} version={version} />
      <HStack gap={2} align="center">
        <IconButton label={playing ? '暂停' : '播放'} variant="primary" icon={<Icon icon={playing ? Pause : Play} />} onClick={() => setPlaying(!playing)} />
        <Slider
          label="时间"
          isLabelHidden
          value={t}
          min={0}
          max={Math.max(duration - 1 / 30, 0.01)}
          step={1 / 30}
          valueDisplay="none"
          width="100%"
          onChange={(v: number) => {
            setPlaying(false);
            setT(v);
          }}
        />
        <Text type="code" hasTabularNumbers textWrap="nowrap" data-testid="clock">
          {fmt(t)}
        </Text>
      </HStack>
      <HStack gap={2} align="center" justify="between" wrap="wrap">
        <Button label="重新开始" variant="ghost" size="sm" icon={<Icon icon={RotateCcw} />} clickAction={async () => (await reset(), location.reload())} />
        {progress ? (
          <HStack gap={2} align="center">
            <VStack width={220}>
              <ProgressBar label="导出中" value={progress.done} max={progress.total} hasValueLabel />
            </VStack>
            <Button label="取消" size="sm" onClick={() => abort.current?.abort()} />
          </HStack>
        ) : (
          <HStack gap={2} align="center">
            {video?.url && (
              <Button label={`下载 ${video.name}`} variant="secondary" icon={<Icon icon={Download} />} onClick={() => save(video.url, video.name)} />
            )}
            <Button label="导出视频" variant="primary" icon={<Icon icon={Download} />} onClick={doExport} data-testid="export" />
          </HStack>
        )}
      </HStack>
      {video && <Text type="supporting">{video.note}</Text>}
    </VStack>
  );
}
