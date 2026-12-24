// <text-field> (packages/m3e/m3e-text-field), written by generate/m3e-ui.ts: M3's filled and outlined text fields.
// `focused` (0 → 1) floats the label and colours the outline, `typed` (0 → 1) types the value in, and the caret blinks
// on `phase` (seconds) while it has focus. Below 0 they play on the layer's own clock: focused at 0.4 s, typing from
// 0.9 s at ten characters a second. `icon` is a leading Lucide icon by name (see icon.tsx). The outlined field's label
// sits on a surface-coloured patch over its outline, as the stage's does.
import TextFieldTextField from './text-field/text-field.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

export const params = {
  variant: { type: 'string', default: 'outlined', group: 'Look' },
  label: { type: 'string', default: 'Bot 名字', group: 'Text', translate: true },
  value: { type: 'string', default: '测试工程师', group: 'Text', translate: true },
  typed: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  focused: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  phase: { type: 'number', default: -1, group: 'State' },
  supporting: { type: 'string', default: '', group: 'Text', translate: true },
  icon: { type: 'string', default: '', group: 'Text' },
  width: { type: 'number', default: 280, min: 0, group: 'Look' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="root">
    <TextFieldTextField
      id="text-field"
      focused={focused}
      icon={icon}
      label={label}
      phase={phase}
      scale={zoom}
      supporting={supporting}
      typed={typed}
      value={value}
      variant={variant}
      width={width}
    />
  </Group>
);
