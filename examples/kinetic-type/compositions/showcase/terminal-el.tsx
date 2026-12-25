import TypeWriter from '@moga/kinetic-type/type-writer.tsx';

export default () => (
  <Group id="root">
    <TypeWriter
      id="terminal-el"
      cps={16}
      duration={4.2}
      exit="erase"
      keys={[
        '0',
        '0.0673',
        '0.1133',
        '0.1907',
        '0.2822',
        '0.3353',
        '0.3808',
        '0.4725',
        '0.5185',
        '0.5707',
        '0.6262',
        '0.6715',
        '0.7576',
        '0.8214',
        '0.8968',
        '0.9418',
        '0.9857',
      ]}
      look="terminal"
      text="npx -y moga serve"
      x={960}
      y={540}
    />
  </Group>
);
