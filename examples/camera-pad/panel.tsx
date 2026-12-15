function panel() {
  const travel = 1200;
  const channels = [
    { attr: 'x', input: 'x', by: 320 },
    { attr: 'z', input: 'y', by: travel },
    { attr: 'focusDistance', input: 'y', by: travel },
  ];
  return <GesturePad version={1} title="Dolly" mapping={{ target: 'Camera', channels }} />;
}
