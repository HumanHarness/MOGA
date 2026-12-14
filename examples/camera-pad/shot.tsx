export default (
  <Composition id="overlook" width={1280} height={720} fps={30} duration={4} background="#ffcfaa">
    <Camera id="rig" target={[530, 360, 0]} lens={1200} x={530} y={360} z={1200} focusDistance={1200} />
    <Ellipse id="sun" x={870} y={130} w={560} h={560} z={-1750} fill="#fff1c4" />
    <Ellipse id="haze" x={1300} y={900} w={2600} h={1540} z={-1300} fill="#ee947e" />
    <Ellipse id="ridge" x={-30} y={1200} w={3120} h={1740} z={-1000} fill="#ac647a" />
    <Rect id="water" x={530} y={1720} w={4800} h={2500} z={-460} fill="#454967" />
    <Rect id="glint" x={810} y={536} w={288} h={10} radius={5} z={-420} fill="#ffbc92" />
    <Rect id="shimmer" x={800} y={567} w={145} h={7} radius={3} z={-415} fill="#ffbc92" />
    <Rect id="sparkle" x={820} y={600} w={95} h={6} radius={3} z={-410} fill="#ffbc92" />
    <Ellipse id="rock" x={540} y={515} w={490} h={132} z={-70} fill="#293550" />
    <Ellipse id="islet" x={530} y={508} w={325} h={81} z={-10} fill="#293550" />
    <Rect id="tower" x={530} y={378} w={80} h={210} z={0} fill="#fff1d9" />
    <Rect id="shadow" x={505} y={378} w={30} h={210} z={1} fill="#cd7a61" />
    <Rect id="band" x={530} y={350} w={80} h={45} z={2} fill="#d54632" />
    <Rect id="door" x={530} y={457} w={22} h={51} radius={6} z={3} fill="#293550" />
    <Rect id="rail" x={530} y={270} w={112} h={12} radius={2} z={4} fill="#293550" />
    <Rect id="lamp" x={530} y={237} w={64} h={55} radius={4} z={5} fill="#fff6bb" />
    <Rect id="roof" x={530} y={199} w={86} h={24} radius={10} z={6} fill="#b73535" />
    <Rect id="mast" x={530} y={171} w={5} h={34} z={7} fill="#293550" />
    <Ellipse id="fore-left" x={-400} y={890} w={1700} h={820} z={350} fill="#192941" />
    <Ellipse id="fore-right" x={2070} y={920} w={2150} h={1100} z={480} fill="#162039" />
    <Ellipse id="light" x={530} y={233} w={24} h={24} z={8} fill="#fffef6" />
    <Ellipse id="bush" x={30} y={642} w={360} h={264} z={518} fill="#162039" />
    <Rect id="pines" x={-50} y={570} w={90} h={680} z={520} radius={45} fill="#162039" />
    <Rect id="pine" x={70} y={630} w={66} h={460} z={530} radius={33} fill="#162039" />
  </Composition>
);
