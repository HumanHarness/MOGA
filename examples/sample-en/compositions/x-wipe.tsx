import SoftBurst from "@moga/m3e/soft-burst.tsx";
import Cookie9 from "@moga/m3e/cookie-9.tsx";
import Cookie12 from "@moga/m3e/cookie-12.tsx";

export const meta = {"title":"Shape wipe transition"};

export default (
  <Composition
    id="x-wipe"
    background="transparent"
    duration={2.8}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Group id="wipe-tertiary-container">
      <Morph
        id="shape"
        fill="#e9cdfd"
        progress={[{at: 0, value: 0}, {at: 0.5, value: 0}, {at: 0.516667, value: 0.0027}, {at: 0.533333, value: 0.0109}, {at: 0.55, value: 0.0245}, {at: 0.566667, value: 0.0432}, {at: 0.583333, value: 0.067}, {at: 0.6, value: 0.0955}, {at: 0.616667, value: 0.1284}, {at: 0.65, value: 0.2061}, {at: 0.683333, value: 0.2966}, {at: 0.716667, value: 0.396}, {at: 0.8, value: 0.6545}, {at: 0.833333, value: 0.75}, {at: 0.866667, value: 0.8346}, {at: 0.883333, value: 0.8716}, {at: 0.9, value: 0.9045}, {at: 0.916667, value: 0.933}, {at: 0.933333, value: 0.9568}, {at: 0.95, value: 0.9755}, {at: 0.966667, value: 0.9891}, {at: 0.983333, value: 0.9973}, {at: 1, value: 1}, {at: 2.783333, value: 1}]}
        rotate={[{at: 0, value: 90}, {at: 0.2, value: 90}, {at: 0.233333, value: 89.97}, {at: 0.266667, value: 89.75}, {at: 0.283333, value: 89.51}, {at: 0.3, value: 89.15}, {at: 0.316667, value: 88.64}, {at: 0.333333, value: 87.98}, {at: 0.35, value: 87.12}, {at: 0.366667, value: 86.05}, {at: 0.383333, value: 84.74}, {at: 0.4, value: 83.17}, {at: 0.416667, value: 81.32}, {at: 0.433333, value: 79.16}, {at: 0.45, value: 76.67}, {at: 0.466667, value: 73.82}, {at: 0.483333, value: 70.59}, {at: 0.5, value: 66.96}, {at: 0.516667, value: 62.9}, {at: 0.533333, value: 58.4}, {at: 0.55, value: 53.41}, {at: 0.566667, value: 47.93}, {at: 0.583333, value: 42.07}, {at: 0.6, value: 36.59}, {at: 0.616667, value: 31.6}, {at: 0.633333, value: 27.1}, {at: 0.65, value: 23.04}, {at: 0.666667, value: 19.41}, {at: 0.683333, value: 16.18}, {at: 0.7, value: 13.33}, {at: 0.716667, value: 10.84}, {at: 0.733333, value: 8.6795}, {at: 0.75, value: 6.8267}, {at: 0.766667, value: 5.2583}, {at: 0.783333, value: 3.9506}, {at: 0.8, value: 2.88}, {at: 0.816667, value: 2.0227}, {at: 0.833333, value: 1.3551}, {at: 0.85, value: 0.8533}, {at: 0.866667, value: 0.4938}, {at: 0.9, value: 0.1067}, {at: 0.95, value: 0}, {at: 1.116667, value: 0}, {at: 1.15, value: -0.0389}, {at: 1.183333, value: -0.311}, {at: 1.2, value: -0.6074}, {at: 1.216667, value: -1.0496}, {at: 1.233333, value: -1.6667}, {at: 1.25, value: -2.4879}, {at: 1.266667, value: -3.5423}, {at: 1.283333, value: -4.8591}, {at: 1.3, value: -6.4674}, {at: 1.316667, value: -8.3965}, {at: 1.333333, value: -10.68}, {at: 1.35, value: -13.33}, {at: 1.366667, value: -16.4}, {at: 1.383333, value: -19.9}, {at: 1.4, value: -23.87}, {at: 1.416667, value: -28.34}, {at: 1.433333, value: -33.33}, {at: 1.45, value: -38.87}, {at: 1.483333, value: -51.13}, {at: 1.5, value: -56.67}, {at: 1.516667, value: -61.66}, {at: 1.533333, value: -66.13}, {at: 1.55, value: -70.1}, {at: 1.566667, value: -73.6}, {at: 1.583333, value: -76.67}, {at: 1.6, value: -79.32}, {at: 1.616667, value: -81.6}, {at: 1.633333, value: -83.53}, {at: 1.65, value: -85.14}, {at: 1.666667, value: -86.46}, {at: 1.683333, value: -87.51}, {at: 1.7, value: -88.33}, {at: 1.716667, value: -88.95}, {at: 1.733333, value: -89.39}, {at: 1.75, value: -89.69}, {at: 1.766667, value: -89.87}, {at: 1.816667, value: -90}, {at: 2.783333, value: -90}]}
        scale={[{at: 0.2, value: 0}, {at: 0.95, value: 26, ease: 'inOutQuart'}, {at: 1.116667, value: 26}, {at: 1.816667, value: 0, ease: 'inOutQuart'}]}
        x={960}
        y={540}
      >
        <SoftBurst id="from" />
        <Cookie9 id="to" />
      </Morph>
    </Group>
    <Group id="wipe-primary-container">
      <Morph
        id="shape"
        fill="#b0bff4"
        progress={[{at: 0, value: 0}, {at: 0.666667, value: 0}, {at: 0.683333, value: 0.0027}, {at: 0.7, value: 0.0109}, {at: 0.716667, value: 0.0245}, {at: 0.733333, value: 0.0432}, {at: 0.75, value: 0.067}, {at: 0.766667, value: 0.0955}, {at: 0.783333, value: 0.1284}, {at: 0.8, value: 0.1654}, {at: 0.833333, value: 0.25}, {at: 0.866667, value: 0.3455}, {at: 0.95, value: 0.604}, {at: 0.983333, value: 0.7034}, {at: 1.016667, value: 0.7939}, {at: 1.05, value: 0.8716}, {at: 1.066667, value: 0.9045}, {at: 1.083333, value: 0.933}, {at: 1.1, value: 0.9568}, {at: 1.116667, value: 0.9755}, {at: 1.133333, value: 0.9891}, {at: 1.15, value: 0.9973}, {at: 1.166667, value: 1}, {at: 2.783333, value: 1}]}
        rotate={[{at: 0, value: -90}, {at: 0.366667, value: -90}, {at: 0.416667, value: -89.89}, {at: 0.45, value: -89.51}, {at: 0.466667, value: -89.15}, {at: 0.483333, value: -88.64}, {at: 0.5, value: -87.98}, {at: 0.516667, value: -87.12}, {at: 0.533333, value: -86.05}, {at: 0.55, value: -84.74}, {at: 0.566667, value: -83.17}, {at: 0.583333, value: -81.32}, {at: 0.6, value: -79.16}, {at: 0.616667, value: -76.67}, {at: 0.633333, value: -73.82}, {at: 0.65, value: -70.59}, {at: 0.666667, value: -66.96}, {at: 0.683333, value: -62.9}, {at: 0.7, value: -58.4}, {at: 0.716667, value: -53.41}, {at: 0.733333, value: -47.93}, {at: 0.75, value: -42.07}, {at: 0.766667, value: -36.59}, {at: 0.783333, value: -31.6}, {at: 0.8, value: -27.1}, {at: 0.816667, value: -23.04}, {at: 0.833333, value: -19.41}, {at: 0.85, value: -16.18}, {at: 0.866667, value: -13.33}, {at: 0.883333, value: -10.84}, {at: 0.9, value: -8.6795}, {at: 0.916667, value: -6.8267}, {at: 0.933333, value: -5.2583}, {at: 0.95, value: -3.9506}, {at: 0.966667, value: -2.88}, {at: 0.983333, value: -2.0177}, {at: 1, value: -1.3156}, {at: 1.066667, value: 0.9441}, {at: 1.083333, value: 1.6356}, {at: 1.1, value: 2.484}, {at: 1.116667, value: 3.5423}, {at: 1.133333, value: 4.8591}, {at: 1.15, value: 6.4674}, {at: 1.166667, value: 8.3965}, {at: 1.183333, value: 10.68}, {at: 1.2, value: 13.33}, {at: 1.216667, value: 16.4}, {at: 1.233333, value: 19.9}, {at: 1.25, value: 23.87}, {at: 1.266667, value: 28.34}, {at: 1.283333, value: 33.33}, {at: 1.3, value: 38.87}, {at: 1.333333, value: 51.13}, {at: 1.35, value: 56.67}, {at: 1.366667, value: 61.66}, {at: 1.383333, value: 66.13}, {at: 1.4, value: 70.1}, {at: 1.416667, value: 73.6}, {at: 1.433333, value: 76.67}, {at: 1.45, value: 79.32}, {at: 1.466667, value: 81.6}, {at: 1.483333, value: 83.53}, {at: 1.5, value: 85.14}, {at: 1.516667, value: 86.46}, {at: 1.533333, value: 87.51}, {at: 1.55, value: 88.33}, {at: 1.566667, value: 88.95}, {at: 1.583333, value: 89.39}, {at: 1.6, value: 89.69}, {at: 1.633333, value: 89.96}, {at: 1.666667, value: 90}, {at: 2.783333, value: 90}]}
        scale={[{at: 0, value: 0}, {at: 0.366667, value: 0}, {at: 0.433333, value: 0.013}, {at: 0.466667, value: 0.065}, {at: 0.483333, value: 0.1222}, {at: 0.5, value: 0.208}, {at: 0.516667, value: 0.3328}, {at: 0.533333, value: 0.507}, {at: 0.55, value: 0.7436}, {at: 0.566667, value: 1.053}, {at: 0.583333, value: 1.4482}, {at: 0.6, value: 1.9474}, {at: 0.616667, value: 2.5688}, {at: 0.633333, value: 3.3254}, {at: 0.65, value: 4.2354}, {at: 0.666667, value: 5.3248}, {at: 0.683333, value: 6.6092}, {at: 0.7, value: 8.1146}, {at: 0.716667, value: 9.8644}, {at: 0.733333, value: 11.882}, {at: 0.75, value: 14.118}, {at: 0.766667, value: 16.1356}, {at: 0.783333, value: 17.8854}, {at: 0.8, value: 19.3908}, {at: 0.816667, value: 20.6752}, {at: 0.833333, value: 21.7646}, {at: 0.85, value: 22.6746}, {at: 0.866667, value: 23.4312}, {at: 0.883333, value: 24.0526}, {at: 0.9, value: 24.5518}, {at: 0.916667, value: 24.947}, {at: 0.933333, value: 25.2564}, {at: 0.95, value: 25.493}, {at: 0.966667, value: 25.6672}, {at: 0.983333, value: 25.792}, {at: 1, value: 25.8778}, {at: 1.016667, value: 25.9298}, {at: 1.033333, value: 25.9506}, {at: 1.05, value: 25.9454}, {at: 1.066667, value: 25.909}, {at: 1.083333, value: 25.8388}, {at: 1.1, value: 25.727}, {at: 1.116667, value: 25.5606}, {at: 1.133333, value: 25.3318}, {at: 1.15, value: 25.0224}, {at: 1.166667, value: 24.6142}, {at: 1.183333, value: 24.0916}, {at: 1.2, value: 23.4312}, {at: 1.216667, value: 22.6148}, {at: 1.233333, value: 21.619}, {at: 1.25, value: 20.4178}, {at: 1.266667, value: 18.9826}, {at: 1.283333, value: 17.29}, {at: 1.3, value: 15.3036}, {at: 1.333333, value: 10.6964}, {at: 1.35, value: 8.71}, {at: 1.366667, value: 7.0174}, {at: 1.383333, value: 5.5822}, {at: 1.4, value: 4.381}, {at: 1.416667, value: 3.3852}, {at: 1.433333, value: 2.5688}, {at: 1.45, value: 1.9084}, {at: 1.466667, value: 1.3858}, {at: 1.483333, value: 0.9776}, {at: 1.5, value: 0.6682}, {at: 1.516667, value: 0.4394}, {at: 1.533333, value: 0.273}, {at: 1.55, value: 0.1612}, {at: 1.566667, value: 0.0858}, {at: 1.6, value: 0.0182}, {at: 1.666667, value: 0}, {at: 2.783333, value: 0}]}
        x={960}
        y={540}
      >
        <SoftBurst id="from" />
        <Cookie12 id="to" />
      </Morph>
    </Group>
  </Composition>
);
