export default (
  // 30 independent opacity groups, ten blurred. Overlap inside every card requires group compositing.
  <Composition id="cards" background="#f8f6fc" duration={1} fps={30} height={2160} width={3840}>
    <Layer id="card0" blur={6} opacity={0.75} x={(t) => 320 + 60 * t} y={216}>
      <Rect id="plate0" fill="#6750a4" h={120} radius={18} w={200} />
      <Ellipse id="dot0" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate0'), ref('dot0')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card1" opacity={0.75} x={(t) => 960 + 60 * t} y={216}>
      <Rect id="plate1" fill="#207664" h={120} radius={18} w={200} />
      <Ellipse id="dot1" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate1'), ref('dot1')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card2" opacity={0.75} x={(t) => 1600 + 60 * t} y={216}>
      <Rect id="plate2" fill="#c94f6d" h={120} radius={18} w={200} />
      <Ellipse id="dot2" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate2'), ref('dot2')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card3" blur={6} opacity={0.75} x={(t) => 2240 + 60 * t} y={216}>
      <Rect id="plate3" fill="#4d5d8f" h={120} radius={18} w={200} />
      <Ellipse id="dot3" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate3'), ref('dot3')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card4" opacity={0.75} x={(t) => 2880 + 60 * t} y={216}>
      <Rect id="plate4" fill="#6750a4" h={120} radius={18} w={200} />
      <Ellipse id="dot4" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate4'), ref('dot4')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card5" opacity={0.75} x={(t) => 3520 + 60 * t} y={216}>
      <Rect id="plate5" fill="#207664" h={120} radius={18} w={200} />
      <Ellipse id="dot5" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate5'), ref('dot5')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card6" blur={6} opacity={0.75} x={(t) => 320 + 60 * t} y={648}>
      <Rect id="plate6" fill="#c94f6d" h={120} radius={18} w={200} />
      <Ellipse id="dot6" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate6'), ref('dot6')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card7" opacity={0.75} x={(t) => 960 + 60 * t} y={648}>
      <Rect id="plate7" fill="#4d5d8f" h={120} radius={18} w={200} />
      <Ellipse id="dot7" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate7'), ref('dot7')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card8" opacity={0.75} x={(t) => 1600 + 60 * t} y={648}>
      <Rect id="plate8" fill="#6750a4" h={120} radius={18} w={200} />
      <Ellipse id="dot8" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate8'), ref('dot8')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card9" blur={6} opacity={0.75} x={(t) => 2240 + 60 * t} y={648}>
      <Rect id="plate9" fill="#207664" h={120} radius={18} w={200} />
      <Ellipse id="dot9" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate9'), ref('dot9')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card10" opacity={0.75} x={(t) => 2880 + 60 * t} y={648}>
      <Rect id="plate10" fill="#c94f6d" h={120} radius={18} w={200} />
      <Ellipse id="dot10" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate10'), ref('dot10')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card11" opacity={0.75} x={(t) => 3520 + 60 * t} y={648}>
      <Rect id="plate11" fill="#4d5d8f" h={120} radius={18} w={200} />
      <Ellipse id="dot11" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate11'), ref('dot11')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card12" blur={6} opacity={0.75} x={(t) => 320 + 60 * t} y={1080}>
      <Rect id="plate12" fill="#6750a4" h={120} radius={18} w={200} />
      <Ellipse id="dot12" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate12'), ref('dot12')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card13" opacity={0.75} x={(t) => 960 + 60 * t} y={1080}>
      <Rect id="plate13" fill="#207664" h={120} radius={18} w={200} />
      <Ellipse id="dot13" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate13'), ref('dot13')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card14" opacity={0.75} x={(t) => 1600 + 60 * t} y={1080}>
      <Rect id="plate14" fill="#c94f6d" h={120} radius={18} w={200} />
      <Ellipse id="dot14" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate14'), ref('dot14')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card15" blur={6} opacity={0.75} x={(t) => 2240 + 60 * t} y={1080}>
      <Rect id="plate15" fill="#4d5d8f" h={120} radius={18} w={200} />
      <Ellipse id="dot15" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate15'), ref('dot15')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card16" opacity={0.75} x={(t) => 2880 + 60 * t} y={1080}>
      <Rect id="plate16" fill="#6750a4" h={120} radius={18} w={200} />
      <Ellipse id="dot16" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate16'), ref('dot16')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card17" opacity={0.75} x={(t) => 3520 + 60 * t} y={1080}>
      <Rect id="plate17" fill="#207664" h={120} radius={18} w={200} />
      <Ellipse id="dot17" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate17'), ref('dot17')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card18" blur={6} opacity={0.75} x={(t) => 320 + 60 * t} y={1512}>
      <Rect id="plate18" fill="#c94f6d" h={120} radius={18} w={200} />
      <Ellipse id="dot18" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate18'), ref('dot18')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card19" opacity={0.75} x={(t) => 960 + 60 * t} y={1512}>
      <Rect id="plate19" fill="#4d5d8f" h={120} radius={18} w={200} />
      <Ellipse id="dot19" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate19'), ref('dot19')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card20" opacity={0.75} x={(t) => 1600 + 60 * t} y={1512}>
      <Rect id="plate20" fill="#6750a4" h={120} radius={18} w={200} />
      <Ellipse id="dot20" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate20'), ref('dot20')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card21" blur={6} opacity={0.75} x={(t) => 2240 + 60 * t} y={1512}>
      <Rect id="plate21" fill="#207664" h={120} radius={18} w={200} />
      <Ellipse id="dot21" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate21'), ref('dot21')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card22" opacity={0.75} x={(t) => 2880 + 60 * t} y={1512}>
      <Rect id="plate22" fill="#c94f6d" h={120} radius={18} w={200} />
      <Ellipse id="dot22" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate22'), ref('dot22')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card23" opacity={0.75} x={(t) => 3520 + 60 * t} y={1512}>
      <Rect id="plate23" fill="#4d5d8f" h={120} radius={18} w={200} />
      <Ellipse id="dot23" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate23'), ref('dot23')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card24" blur={6} opacity={0.75} x={(t) => 320 + 60 * t} y={1944}>
      <Rect id="plate24" fill="#6750a4" h={120} radius={18} w={200} />
      <Ellipse id="dot24" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate24'), ref('dot24')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card25" opacity={0.75} x={(t) => 960 + 60 * t} y={1944}>
      <Rect id="plate25" fill="#207664" h={120} radius={18} w={200} />
      <Ellipse id="dot25" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate25'), ref('dot25')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card26" opacity={0.75} x={(t) => 1600 + 60 * t} y={1944}>
      <Rect id="plate26" fill="#c94f6d" h={120} radius={18} w={200} />
      <Ellipse id="dot26" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate26'), ref('dot26')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card27" blur={6} opacity={0.75} x={(t) => 2240 + 60 * t} y={1944}>
      <Rect id="plate27" fill="#4d5d8f" h={120} radius={18} w={200} />
      <Ellipse id="dot27" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate27'), ref('dot27')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card28" opacity={0.75} x={(t) => 2880 + 60 * t} y={1944}>
      <Rect id="plate28" fill="#6750a4" h={120} radius={18} w={200} />
      <Ellipse id="dot28" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate28'), ref('dot28')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="card29" opacity={0.75} x={(t) => 3520 + 60 * t} y={1944}>
      <Rect id="plate29" fill="#207664" h={120} radius={18} w={200} />
      <Ellipse id="dot29" fill="#f5c26b" h={44} w={44} x={-56} />
      <Draw id="draw" in={[ref('plate29'), ref('dot29')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);
