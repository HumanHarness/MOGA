import { useEffect, useState } from 'react';
import { Film, Shapes, Play, Pause, Sun, Moon, MessageSquarePlus } from 'lucide-react';
import { Theme } from '@astryxdesign/core/theme';
import { Icon } from '@astryxdesign/core/Icon';
import { AppShell } from '@astryxdesign/core/AppShell';
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { Layout } from '@astryxdesign/core/Layout';
import { Toolbar } from '@astryxdesign/core/Toolbar';
import { VStack } from '@astryxdesign/core/VStack';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Button } from '@astryxdesign/core/Button';
import { Slider } from '@astryxdesign/core/Slider';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { TextArea } from '@astryxdesign/core/TextArea';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { mogaTheme } from './theme';
import { Preview } from './Preview';
import { op, onProjectChange, type Asset, type Info, type Lint, type Note, type Target } from './api';

// seconds and the frame number (30 fps), so a note or an agent can name the exact frame
// a language code in its own language: zh → 中文, en → English
const langName = (l: string) => new Intl.DisplayNames([l], { type: 'language' }).of(l) ?? l;
const fmt = (t: number) => `${t.toFixed(2)} s · f${Math.round(t * 30)}`;

export function App() {
  const [mode, setMode] = useState<'light' | 'dark'>(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [info, setInfo] = useState<Info | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [target, setTarget] = useState<Target | null>(null);
  const [version, setVersion] = useState(0);
  const [lang, setLang] = useState('');

  useEffect(() => {
    const refresh = () =>
      Promise.all([op<Info>('info'), op<Asset[]>('list_assets')]).then(([i, a]) => {
        setInfo(i);
        setAssets(a);
        setTarget(
          (cur) => cur ?? (i.compositions[0] ? { kind: 'composition', name: i.compositions[0].name } : a[0] ? { kind: 'asset', name: a[0].name } : null),
        );
      });
    void refresh();
    return onProjectChange(() => {
      void refresh();
      setVersion((v) => v + 1);
    });
  }, []);

  const select = (t: Target) => setTarget(t);
  const isSel = (t: Target) => target?.kind === t.kind && target.name === t.name;

  const nav = (
    <SideNav
      header={<SideNavHeading heading="MOGA" subheading={info?.name ?? ''} />}
      footerIcons={
        <IconButton
          label={mode === 'dark' ? '切换到浅色' : '切换到深色'}
          variant="ghost"
          icon={mode === 'dark' ? <Icon icon={Sun} /> : <Icon icon={Moon} />}
          onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')}
        />
      }
    >
      <SideNavSection title="Compositions">
        {info?.compositions.map((c) => (
          <SideNavItem
            key={c.name}
            label={c.title}
            icon={<Icon icon={Film} />}
            isSelected={isSel({ kind: 'composition', name: c.name })}
            onClick={() => select({ kind: 'composition', name: c.name })}
            endContent={
              <Text type="supporting" hasTabularNumbers>
                {c.duration.toFixed(1)}s
              </Text>
            }
          />
        ))}
      </SideNavSection>
      <SideNavSection title="Assets">
        {assets.map((a) => (
          <SideNavItem
            key={a.name}
            label={a.name}
            icon={<Icon icon={Shapes} />}
            isSelected={isSel({ kind: 'asset', name: a.name })}
            onClick={() => select({ kind: 'asset', name: a.name })}
          />
        ))}
      </SideNavSection>
    </SideNav>
  );

  return (
    <Theme theme={mogaTheme} mode={mode}>
      <AppShell sideNav={nav} variant="surface">
        {target && (
          <Viewer
            key={`${target.kind}:${target.name}`}
            target={target}
            mode={mode}
            langs={info?.langs ?? []}
            lang={lang || info?.langs[0] || ''}
            onLang={setLang}
            version={version}
            asset={assets.find((a) => a.name === target.name)}
            title={target.kind === 'composition' ? info?.compositions.find((c) => c.name === target.name)?.title : target.name}
          />
        )}
      </AppShell>
    </Theme>
  );
}

function Viewer({
  target,
  mode,
  langs,
  lang,
  onLang,
  version,
  asset,
  title,
}: {
  target: Target;
  mode: 'light' | 'dark';
  langs: string[];
  lang: string;
  onLang: (l: string) => void;
  version: number;
  asset?: Asset;
  title?: string;
}) {
  const isComp = target.kind === 'composition';
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(!isComp);
  const [duration, setDuration] = useState(1);
  const [lint, setLint] = useState<Lint | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    op<Lint>('lint', { [target.kind]: target.name, ...(lang && lang !== langs[0] ? { lang } : {}) }).then(setLint, () => setLint(null));
    if (isComp) op<Note[]>('list_notes', { composition: target.name, status: 'open' }).then(setNotes);
  }, [target, version, isComp, lang, langs]);

  const status = !lint
    ? { v: 'neutral' as const, s: '检查中' }
    : lint.errors
      ? { v: 'error' as const, s: `${lint.errors} 个错误` }
      : lint.warnings
        ? { v: 'warning' as const, s: `${lint.warnings} 个提醒` }
        : { v: 'success' as const, s: '检查通过' };

  const addNote = async () => {
    if (!draft.trim()) return;
    await op('add_note', { composition: target.name, t: +t.toFixed(3), text: draft.trim() });
    setDraft('');
  };

  return (
    <Layout
      padding={4}
      header={
        <Toolbar
          label="当前项"
          startContent={<Heading level={2}>{title ?? target.name}</Heading>}
          endContent={
            <HStack gap={3} align="center">
              {langs.length > 1 && (
                <SegmentedControl label="画面语言" size="sm" value={lang} onChange={onLang}>
                  {langs.map((l) => (
                    <SegmentedControlItem key={l} value={l} label={langName(l)} />
                  ))}
                </SegmentedControl>
              )}
              <StatusDot variant={status.v} label={status.s} tooltip={lint?.issues.map((i) => `${i.rule}: ${i.message}`).join('\n') || undefined} />
              <Text type="supporting" data-testid="lint-status">
                {status.s}
              </Text>
            </HStack>
          }
        />
      }
      content={
        <VStack gap={3} maxWidth={1280} paddingInlineEnd={4} paddingBlockEnd={4}>
          <Preview
            target={target}
            mode={mode}
            lang={lang === langs[0] ? '' : lang}
            t={t}
            onT={setT}
            playing={playing}
            onPlaying={setPlaying}
            onDuration={setDuration}
            loop={!isComp}
            version={version}
          />
          <HStack gap={2} align="center">
            <IconButton
              label={playing ? '暂停' : '播放'}
              variant="primary"
              icon={playing ? <Icon icon={Pause} /> : <Icon icon={Play} />}
              onClick={() => setPlaying(!playing)}
            />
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
          {isComp ? (
            <VStack gap={2}>
              <TextArea label={`在 ${fmt(t)} 留评审意见`} value={draft} onChange={setDraft} rows={2} width="100%" placeholder="比如：按钮按下太快，晚半拍" />
              <HStack justify="end">
                <Button label="留言" icon={<Icon icon={MessageSquarePlus} />} onClick={addNote} isDisabled={!draft.trim()} />
              </HStack>
              {notes.map((n) => (
                <Button
                  key={n.id}
                  variant="ghost"
                  label={`${fmt(n.t)} · ${n.text}`}
                  onClick={() => {
                    setPlaying(false);
                    setT(n.t);
                  }}
                />
              ))}
            </VStack>
          ) : (
            <VStack gap={1}>
              <Text color="secondary">{asset?.description}</Text>
              <Text type="supporting">{asset?.usedBy.length ? `用在 ${asset.usedBy.join('、')}` : '还没有被任何 composition 使用'}</Text>
            </VStack>
          )}
        </VStack>
      }
    />
  );
}
