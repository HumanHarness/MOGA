import { useEffect, useEffectEvent, useState } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { VStack } from '@astryxdesign/core/VStack';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { PROVIDERS, baseUrlOf, keyOf, listModels, modelOf, providerOf, saveSettings, type ProviderId, type Settings } from './providers.ts';

// Pick a provider, paste its key, pick a model: the same shape as the desktop's provider settings and ClipCombo's.
export function ModelDialog({
  isOpen,
  onClose,
  settings,
  onSave,
}: {
  isOpen: boolean;
  onClose: () => void;
  settings: Settings;
  onSave: (s: Settings) => void;
}) {
  const [s, setS] = useState(settings);
  const [fetched, setFetched] = useState<{ key: string; models: string[] } | null>(null);
  const p = providerOf(s);

  // the models this key can use, read from the provider once a key is in (the dialog is mounted fresh on each open)
  const key = `${s.provider}|${keyOf(s) ?? ''}|${s.customUrl ?? ''}`;
  const canList = !!keyOf(s) && !!baseUrlOf(s);
  const list = useEffectEvent(() => listModels(s));
  useEffect(() => {
    if (!canList) return;
    let live = true;
    const t = setTimeout(() => list().then((models) => live && setFetched({ key, models })), 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key, canList]);
  const models = fetched?.key === key ? fetched.models : p.models;
  const loading = canList && fetched?.key !== key;

  const set = (patch: Partial<Settings>) => setS((cur) => ({ ...cur, ...patch }));
  const model = modelOf(s);
  const options = [...new Set([model, ...models].filter(Boolean))];

  return (
    <Dialog isOpen={isOpen} onOpenChange={(o) => !o && onClose()} width={480} purpose="form">
      <DialogHeader title="选择模型" onOpenChange={(o) => !o && onClose()} subtitle="用你自己的 key，Agent 才能动手改视频。key 只存在这个浏览器里。" />
      <VStack gap={4} padding={4}>
        <Selector
          label="模型服务"
          value={s.provider}
          options={PROVIDERS.map((x) => ({ value: x.id, label: x.label }))}
          onChange={(v) => v && set({ provider: v as ProviderId })}
          width="100%"
          data-testid="provider"
        />
        <Text color="secondary">{p.hint}</Text>
        {s.provider === 'custom' && (
          <TextInput
            label="接口地址"
            value={s.customUrl ?? ''}
            onChange={(v) => set({ customUrl: v })}
            placeholder="https://example.com/v1"
            type="url"
            width="100%"
          />
        )}
        <TextInput
          label="API key"
          type="password"
          value={s.keys[s.provider] ?? ''}
          onChange={(v) => set({ keys: { ...s.keys, [s.provider]: v } })}
          placeholder="粘贴你的 key"
          width="100%"
          autoComplete="off"
          description={p.keyUrl ? `在 ${new URL(p.keyUrl).host} 创建` : undefined}
        />
        <Selector
          label="模型"
          value={model}
          options={options.map((m) => ({ value: m, label: m }))}
          onChange={(v) => v && set({ models: { ...s.models, [s.provider]: v } })}
          hasSearch={options.length > 8}
          isLoading={loading}
          width="100%"
        />
        <CheckboxInput
          label="在这台电脑上记住 key"
          description="不勾选时，关掉标签页 key 就会忘掉。"
          value={s.remember}
          onChange={(v) => set({ remember: v })}
        />
        <HStack gap={2} justify="end">
          {p.keyUrl && <Button label="去拿 key" variant="ghost" href={p.keyUrl} />}
          <Button label="取消" variant="secondary" onClick={onClose} />
          <Button
            label="保存"
            variant="primary"
            isDisabled={!keyOf(s) || !model}
            onClick={() => {
              saveSettings(s);
              onSave(s);
              onClose();
            }}
          />
        </HStack>
      </VStack>
    </Dialog>
  );
}
