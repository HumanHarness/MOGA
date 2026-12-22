// Steer particles by hand: the direction from the centre is the wind's, the distance is its strength. Hold Shift to keep the
// direction while the strength changes. Select an <Emitter> and drag; letting go writes both as keyframes in one edit.
import { Column, definePanel, Pad, Text, useTarget } from '@moga/panel';

export default definePanel(() => {
  const wind = useTarget({
    direction: { label: 'Direction', min: -180, max: 180, attrs: ['angle', 'rotate'], turn: true },
    strength: { label: 'Strength', min: 0, max: 800, attrs: ['speed', 'wind'] },
  });
  const { min, max } = wind.range.strength;
  const direction = wind.last.direction ?? wind.values.direction ?? 0;
  const strength = wind.last.strength ?? wind.values.strength ?? min;
  const reach = Math.min(1, Math.max(0, (strength - min) / (max - min))) / 2;
  const radians = (direction * Math.PI) / 180;
  return (
    <Column>
      <Pad
        label="Wind"
        disabled={!wind.ready}
        x={0.5 + reach * Math.cos(radians)}
        y={0.5 + reach * Math.sin(radians)}
        onInput={({ x, y, shift }) => {
          const dx = x - 0.5;
          const dy = y - 0.5;
          const far = Math.min(1, 2 * Math.hypot(dx, dy));
          // at the centre there is no direction to read
          const held = shift || far < 0.02;
          wind.preview({
            direction: wind.unwrap('direction', (Math.atan2(dy, dx) * 180) / Math.PI, held),
            strength: min + far * (max - min),
          });
        }}
        onEnd={() => wind.commit()}
      />
      <Text muted>{wind.ready ? `${Math.round(direction)}°  ·  ${Math.round(strength)}` : ''}</Text>
    </Column>
  );
});
