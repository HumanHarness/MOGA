// Puts the selected layer on a third or the centre of the picture, one press and one undo. It moves x and y when they are plain
// numbers, and leaves an animated layer alone.
import { Button, Column, definePanel, Row, Text, usePlayhead, useSelection, useTarget } from '@moga/panel';

const THIRDS = [1 / 3, 1 / 2, 2 / 3];

export default definePanel(() => {
  const layer = useSelection();
  const at = usePlayhead();
  const place = useTarget({
    x: { label: 'X', min: 0, max: layer?.width ?? 1920, attrs: ['x'] },
    y: { label: 'Y', min: 0, max: layer?.height ?? 1080, attrs: ['y'] },
  });
  return (
    <Column>
      {THIRDS.map((v) => (
        <Row>
          {THIRDS.map((h) => (
            <Button
              label={`${Math.round(h * 100)} · ${Math.round(v * 100)}`}
              disabled={!place.ready}
              onPress={() => layer && place.set({ x: Math.round(layer.width * h), y: Math.round(layer.height * v) })}
            />
          ))}
        </Row>
      ))}
      <Text muted>{layer ? `${layer.element}  ·  ${at.element.toFixed(2)} s` : ''}</Text>
    </Column>
  );
});
