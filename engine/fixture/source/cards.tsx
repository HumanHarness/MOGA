// 30 independent opacity groups, ten blurred. Overlap inside every card requires group compositing.
export default (
  <Composition id="cards" width={3840} height={2160} fps={30} duration={1} background="#f8f6fc">
    <Group id="card0" x={(t) => 320 + 60 * t} y={216} opacity={0.75} blur={6}>
      <Rect id="plate0" w={200} h={120} radius={18} fill="#6750a4" />
      <Ellipse id="dot0" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card1" x={(t) => 960 + 60 * t} y={216} opacity={0.75}>
      <Rect id="plate1" w={200} h={120} radius={18} fill="#207664" />
      <Ellipse id="dot1" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card2" x={(t) => 1600 + 60 * t} y={216} opacity={0.75}>
      <Rect id="plate2" w={200} h={120} radius={18} fill="#c94f6d" />
      <Ellipse id="dot2" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card3" x={(t) => 2240 + 60 * t} y={216} opacity={0.75} blur={6}>
      <Rect id="plate3" w={200} h={120} radius={18} fill="#4d5d8f" />
      <Ellipse id="dot3" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card4" x={(t) => 2880 + 60 * t} y={216} opacity={0.75}>
      <Rect id="plate4" w={200} h={120} radius={18} fill="#6750a4" />
      <Ellipse id="dot4" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card5" x={(t) => 3520 + 60 * t} y={216} opacity={0.75}>
      <Rect id="plate5" w={200} h={120} radius={18} fill="#207664" />
      <Ellipse id="dot5" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card6" x={(t) => 320 + 60 * t} y={648} opacity={0.75} blur={6}>
      <Rect id="plate6" w={200} h={120} radius={18} fill="#c94f6d" />
      <Ellipse id="dot6" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card7" x={(t) => 960 + 60 * t} y={648} opacity={0.75}>
      <Rect id="plate7" w={200} h={120} radius={18} fill="#4d5d8f" />
      <Ellipse id="dot7" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card8" x={(t) => 1600 + 60 * t} y={648} opacity={0.75}>
      <Rect id="plate8" w={200} h={120} radius={18} fill="#6750a4" />
      <Ellipse id="dot8" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card9" x={(t) => 2240 + 60 * t} y={648} opacity={0.75} blur={6}>
      <Rect id="plate9" w={200} h={120} radius={18} fill="#207664" />
      <Ellipse id="dot9" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card10" x={(t) => 2880 + 60 * t} y={648} opacity={0.75}>
      <Rect id="plate10" w={200} h={120} radius={18} fill="#c94f6d" />
      <Ellipse id="dot10" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card11" x={(t) => 3520 + 60 * t} y={648} opacity={0.75}>
      <Rect id="plate11" w={200} h={120} radius={18} fill="#4d5d8f" />
      <Ellipse id="dot11" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card12" x={(t) => 320 + 60 * t} y={1080} opacity={0.75} blur={6}>
      <Rect id="plate12" w={200} h={120} radius={18} fill="#6750a4" />
      <Ellipse id="dot12" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card13" x={(t) => 960 + 60 * t} y={1080} opacity={0.75}>
      <Rect id="plate13" w={200} h={120} radius={18} fill="#207664" />
      <Ellipse id="dot13" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card14" x={(t) => 1600 + 60 * t} y={1080} opacity={0.75}>
      <Rect id="plate14" w={200} h={120} radius={18} fill="#c94f6d" />
      <Ellipse id="dot14" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card15" x={(t) => 2240 + 60 * t} y={1080} opacity={0.75} blur={6}>
      <Rect id="plate15" w={200} h={120} radius={18} fill="#4d5d8f" />
      <Ellipse id="dot15" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card16" x={(t) => 2880 + 60 * t} y={1080} opacity={0.75}>
      <Rect id="plate16" w={200} h={120} radius={18} fill="#6750a4" />
      <Ellipse id="dot16" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card17" x={(t) => 3520 + 60 * t} y={1080} opacity={0.75}>
      <Rect id="plate17" w={200} h={120} radius={18} fill="#207664" />
      <Ellipse id="dot17" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card18" x={(t) => 320 + 60 * t} y={1512} opacity={0.75} blur={6}>
      <Rect id="plate18" w={200} h={120} radius={18} fill="#c94f6d" />
      <Ellipse id="dot18" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card19" x={(t) => 960 + 60 * t} y={1512} opacity={0.75}>
      <Rect id="plate19" w={200} h={120} radius={18} fill="#4d5d8f" />
      <Ellipse id="dot19" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card20" x={(t) => 1600 + 60 * t} y={1512} opacity={0.75}>
      <Rect id="plate20" w={200} h={120} radius={18} fill="#6750a4" />
      <Ellipse id="dot20" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card21" x={(t) => 2240 + 60 * t} y={1512} opacity={0.75} blur={6}>
      <Rect id="plate21" w={200} h={120} radius={18} fill="#207664" />
      <Ellipse id="dot21" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card22" x={(t) => 2880 + 60 * t} y={1512} opacity={0.75}>
      <Rect id="plate22" w={200} h={120} radius={18} fill="#c94f6d" />
      <Ellipse id="dot22" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card23" x={(t) => 3520 + 60 * t} y={1512} opacity={0.75}>
      <Rect id="plate23" w={200} h={120} radius={18} fill="#4d5d8f" />
      <Ellipse id="dot23" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card24" x={(t) => 320 + 60 * t} y={1944} opacity={0.75} blur={6}>
      <Rect id="plate24" w={200} h={120} radius={18} fill="#6750a4" />
      <Ellipse id="dot24" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card25" x={(t) => 960 + 60 * t} y={1944} opacity={0.75}>
      <Rect id="plate25" w={200} h={120} radius={18} fill="#207664" />
      <Ellipse id="dot25" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card26" x={(t) => 1600 + 60 * t} y={1944} opacity={0.75}>
      <Rect id="plate26" w={200} h={120} radius={18} fill="#c94f6d" />
      <Ellipse id="dot26" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card27" x={(t) => 2240 + 60 * t} y={1944} opacity={0.75} blur={6}>
      <Rect id="plate27" w={200} h={120} radius={18} fill="#4d5d8f" />
      <Ellipse id="dot27" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card28" x={(t) => 2880 + 60 * t} y={1944} opacity={0.75}>
      <Rect id="plate28" w={200} h={120} radius={18} fill="#6750a4" />
      <Ellipse id="dot28" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
    <Group id="card29" x={(t) => 3520 + 60 * t} y={1944} opacity={0.75}>
      <Rect id="plate29" w={200} h={120} radius={18} fill="#207664" />
      <Ellipse id="dot29" x={-56} w={44} h={44} fill="#f5c26b" />
    </Group>
  </Composition>
);
