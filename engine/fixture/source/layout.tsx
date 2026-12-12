// Layout: a row hugs what it holds, measured as drawn. The pill grows between the words and parts them; the
// bubble is a row around a text; a column stacks rows.
export default (
  <Composition id="layout" width={1280} height={720} fps={30} duration={3} background="#f7f8fd">
    <Row id="headline" x={640} y={200} gap={24}>
      <Text id="before" text="读出它的" size={96} weight={600} color="#08090a" />
      <Rect
        id="pill"
        w={[
          { at: 0, value: 0 },
          { at: 1.5, value: 320 },
        ]}
        h={108}
        radius={54}
        fill="#0f9d63"
      />
      <Text id="after" text="品味" size={96} weight={600} color="#08090a" />
    </Row>
    <Column id="chat" x={640} y={480} gap={16} align="start">
      <Row id="bubble" padding={20} paddingX={28} radius={28} fill="#e6e9fb">
        <Text id="q" text="Which one feels warmer?" size={36} weight={500} color="#1b1b21" />
      </Row>
      <Row id="reply" padding={20} paddingX={28} radius={28} fill="#0f9d63" gap={12}>
        <Ellipse id="dot" w={20} h={20} fill="#ffffff" />
        <Text id="a" text="The second, by a mile." size={36} weight={500} color="#ffffff" />
      </Row>
    </Column>
  </Composition>
);
