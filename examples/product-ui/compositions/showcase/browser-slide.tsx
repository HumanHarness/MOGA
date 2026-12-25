import CursorClick from '@moga/product-ui/cursor-click.tsx';
import ToastNote from '@moga/product-ui/toast-note.tsx';
import BrowserFrame from '@moga/product-ui/browser-frame.tsx';
import SpotLight from '@moga/product-ui/spot-light.tsx';

export default () => (
  <Group id="browser-frame">
    <Rect id="browser-ground" duration={8} fill="#eeedf6" h={1080} w={1920} />
    <Group id="browser-world">
      <BrowserFrame
        id="web"
        duration={8}
        height={860}
        scroll={[
          { at: 0, value: 0 },
          { at: 6.4, value: 0 },
          { at: 6.416667, value: 5.8755 },
          { at: 6.433333, value: 20.69 },
          { at: 6.45, value: 40.95 },
          { at: 6.466667, value: 64.02 },
          { at: 6.483333, value: 87.95 },
          { at: 6.5, value: 111.36 },
          { at: 6.516667, value: 133.35 },
          { at: 6.533333, value: 153.34 },
          { at: 6.55, value: 171.04 },
          { at: 6.566667, value: 186.36 },
          { at: 6.583333, value: 199.34 },
          { at: 6.6, value: 210.11 },
          { at: 6.616667, value: 218.87 },
          { at: 6.633333, value: 225.86 },
          { at: 6.65, value: 231.3 },
          { at: 6.666667, value: 235.43 },
          { at: 6.683333, value: 238.48 },
          { at: 6.7, value: 240.64 },
          { at: 6.716667, value: 242.09 },
          { at: 6.733333, value: 242.99 },
          { at: 6.75, value: 243.47 },
          { at: 6.766667, value: 243.63 },
          { at: 6.783333, value: 243.58 },
          { at: 6.8, value: 243.38 },
          { at: 6.883333, value: 241.69 },
          { at: 6.933333, value: 240.86 },
          { at: 6.983333, value: 240.35 },
          { at: 7.033333, value: 240.08 },
          { at: 7.133333, value: 239.95 },
          { at: 7.983333, value: 240 },
        ]}
        src="media/web-dashboard.png"
        srcH={1800}
        srcW={1440}
        title="Overview"
        typeAt={0.7}
        url="studio.example.com/overview"
        width={1440}
        y={-40}
      />
      <CursorClick
        id="cur"
        at={['1.5', '2.6', '4.2', '6.2']}
        duration={8}
        height={1080}
        stops={['1000 760', '1578 183 click', '1460 480', '1240 700']}
        width={1920}
      />
      <ToastNote id="tst" duration={1.6} from="bottom" height={64} look="toast" start={2.8} title="Project created" width={480} y={410} />
      <SpotLight
        id="spot"
        duration={2.8}
        height={1080}
        radius={22}
        spotH={152}
        spotW={[
          { at: 0, value: 1136 },
          { at: 1.6, value: 1136 },
          { at: 1.616667, value: 1098.5 },
          { at: 1.633333, value: 1010.23 },
          { at: 1.65, value: 898.97 },
          { at: 1.666667, value: 783.12 },
          { at: 1.683333, value: 674 },
          { at: 1.7, value: 577.78 },
          { at: 1.716667, value: 497.09 },
          { at: 1.733333, value: 432.2 },
          { at: 1.75, value: 382.02 },
          { at: 1.766667, value: 344.67 },
          { at: 1.783333, value: 318 },
          { at: 1.8, value: 299.86 },
          { at: 1.816667, value: 288.27 },
          { at: 1.833333, value: 281.51 },
          { at: 1.85, value: 278.19 },
          { at: 1.866667, value: 277.18 },
          { at: 1.883333, value: 277.62 },
          { at: 1.9, value: 278.9 },
          { at: 1.95, value: 283.99 },
          { at: 1.966667, value: 285.48 },
          { at: 1.983333, value: 286.73 },
          { at: 2, value: 287.74 },
          { at: 2.016667, value: 288.53 },
          { at: 2.033333, value: 289.11 },
          { at: 2.05, value: 289.54 },
          { at: 2.066667, value: 289.82 },
          { at: 2.1, value: 290.12 },
          { at: 2.133333, value: 290.19 },
          { at: 2.316667, value: 290.01 },
          { at: 2.783333, value: 290 },
        ]}
        spotX={[
          { at: 0, value: 1084 },
          { at: 1.6, value: 1084 },
          { at: 1.616667, value: 1090.25 },
          { at: 1.633333, value: 1104.96 },
          { at: 1.65, value: 1123.51 },
          { at: 1.666667, value: 1142.81 },
          { at: 1.683333, value: 1161 },
          { at: 1.7, value: 1177.04 },
          { at: 1.716667, value: 1190.49 },
          { at: 1.733333, value: 1201.3 },
          { at: 1.75, value: 1209.66 },
          { at: 1.766667, value: 1215.89 },
          { at: 1.783333, value: 1220.33 },
          { at: 1.8, value: 1223.36 },
          { at: 1.816667, value: 1225.29 },
          { at: 1.833333, value: 1226.41 },
          { at: 1.85, value: 1226.97 },
          { at: 1.866667, value: 1227.14 },
          { at: 1.883333, value: 1227.06 },
          { at: 1.9, value: 1226.85 },
          { at: 1.95, value: 1226 },
          { at: 1.983333, value: 1225.54 },
          { at: 2.016667, value: 1225.25 },
          { at: 2.066667, value: 1225.03 },
          { at: 2.133333, value: 1224.97 },
          { at: 2.783333, value: 1225 },
        ]}
        spotY={292}
        start={3.4}
        width={1920}
      />
      <ToastNote id="snk" body="Moved to archive" duration={1.6} from="bottom" height={60} look="snackbar" start={5.9} width={760} y={410} />
    </Group>
  </Group>
);
