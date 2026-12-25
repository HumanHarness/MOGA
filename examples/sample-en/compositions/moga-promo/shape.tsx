import Circle from "@moga/m3e/circle.tsx";
import Cookie9 from "@moga/m3e/cookie-9.tsx";
import SoftBurst from "@moga/m3e/soft-burst.tsx";
import Square from "@moga/m3e/square.tsx";
import Cookie4 from "@moga/m3e/cookie-4.tsx";
import Sunny from "@moga/m3e/sunny.tsx";
import Pill from "@moga/m3e/pill.tsx";
import Cookie12 from "@moga/m3e/cookie-12.tsx";
import Cookie6 from "@moga/m3e/cookie-6.tsx";
import VerySunny from "@moga/m3e/very-sunny.tsx";

export default () => (
  <Group id="root">
    <Group id="circle-circle@0">
      <Morph
        id="shape"
        duration={10.53}
        fill={[{at: 0, value: "rgba(78, 94, 140, 1)"}, {at: 10.05, value: "rgba(78, 94, 140, 1)"}, {at: 10.066667, value: "rgba(78, 94, 140, 0.002)"}, {at: 10.083333, value: "rgba(0, 0, 0, 0)"}, {at: 10.2, value: "rgba(0, 0, 0, 0)"}, {at: 10.216667, value: "rgba(78, 94, 140, 0.002)"}, {at: 10.233333, value: "rgba(78, 94, 140, 0.009)"}, {at: 10.25, value: "rgba(78, 94, 140, 0.022)"}, {at: 10.266667, value: "rgba(78, 94, 140, 0.043)"}, {at: 10.283333, value: "rgba(78, 94, 140, 0.073)"}, {at: 10.3, value: "rgba(78, 94, 140, 0.114)"}, {at: 10.316667, value: "rgba(78, 94, 140, 0.168)"}, {at: 10.333333, value: "rgba(78, 94, 140, 0.237)"}, {at: 10.383333, value: "rgba(78, 94, 140, 0.484)"}, {at: 10.4, value: "rgba(78, 94, 140, 0.56)"}, {at: 10.416667, value: "rgba(78, 94, 140, 0.626)"}, {at: 10.433333, value: "rgba(78, 94, 140, 0.684)"}, {at: 10.466667, value: "rgba(78, 94, 140, 0.776)"}, {at: 10.483333, value: "rgba(78, 94, 140, 0.812)"}, {at: 10.516667, value: "rgba(78, 94, 140, 0.871)"}]}
        progress={[{at: 0, value: 0}, {at: 10.05, value: 0}, {at: 10.066667, value: 0.998}, {at: 10.083333, value: 1}, {at: 10.516667, value: 1}]}
        rotate={[{at: 0, value: 0}, {at: 10.2, value: 0}, {at: 10.233333, value: 0.1316}, {at: 10.25, value: 0.2959}, {at: 10.283333, value: 0.8214}, {at: 10.316667, value: 1.6095}, {at: 10.333333, value: 2.1021}, {at: 10.366667, value: 3.2849}, {at: 10.4, value: 4.7322}, {at: 10.416667, value: 5.5556}, {at: 10.45, value: 7.4032}, {at: 10.483333, value: 9.5211}, {at: 10.516667, value: 11.91}]}
        scale={[{at: 0, value: 1}, {at: 10.05, value: 1}, {at: 10.066667, value: 0.9102}, {at: 10.083333, value: 0.91}, {at: 10.466667, value: 0.91}, {at: 10.483333, value: 0.9109}, {at: 10.5, value: 0.9139}, {at: 10.516667, value: 0.9195}]}
        stroke="#4e5e8c"
        strokeWidth={[{at: 0, value: 0}, {at: 10.05, value: 0}, {at: 10.066667, value: 31.8}, {at: 10.083333, value: 31.87}, {at: 10.466667, value: 31.87}, {at: 10.483333, value: 31.74}, {at: 10.5, value: 31.31}, {at: 10.516667, value: 30.5}]}
      >
        <Circle id="from" />
        <Circle id="to" />
      </Morph>
    </Group>
    <Group id="circle-cookie-9@632">
      <Union
        id="shape"
        duration={0.5833}
        fill={[{at: 0.003333, value: "rgba(78, 94, 140, 0.894)"}, {at: 0.036667, value: "rgba(78, 94, 140, 0.932)"}, {at: 0.086667, value: "rgba(78, 94, 140, 0.97)"}, {at: 0.136667, value: "rgba(78, 94, 140, 0.991)"}, {at: 0.203333, value: "rgba(78, 94, 140, 1)"}, {at: 0.57, value: "rgba(78, 94, 140, 1)"}]}
        start={10.53}
        stroke="#4e5e8c"
        strokeWidth={[{at: 0.003333, value: 27.14}, {at: 0.02, value: 25.8}, {at: 0.036667, value: 23.92}, {at: 0.053333, value: 21.48}, {at: 0.086667, value: 15.74}, {at: 0.103333, value: 13.08}, {at: 0.12, value: 10.78}, {at: 0.136667, value: 8.8382}, {at: 0.153333, value: 7.2171}, {at: 0.17, value: 5.8605}, {at: 0.186667, value: 4.7232}, {at: 0.203333, value: 3.7686}, {at: 0.22, value: 2.9677}, {at: 0.236667, value: 2.2975}, {at: 0.27, value: 1.2796}, {at: 0.286667, value: 0.9051}, {at: 0.32, value: 0.3749}, {at: 0.353333, value: 0.0879}, {at: 0.386667, value: 0}, {at: 0.57, value: 0}]}
      >
        <Intersect
          id="a"
          x={[{at: 0.003333, value: 0}, {at: 0.07, value: 0}, {at: 0.103333, value: -0.1092}, {at: 0.12, value: -0.2486}, {at: 0.153333, value: -0.7061}, {at: 0.186667, value: -1.4134}, {at: 0.203333, value: -1.8643}, {at: 0.236667, value: -2.9646}, {at: 0.27, value: -4.3287}, {at: 0.286667, value: -5.1062}, {at: 0.32, value: -6.8344}, {at: 0.353333, value: -8.7508}, {at: 0.436667, value: -13.75}, {at: 0.47, value: -15.49}, {at: 0.486667, value: -16.22}, {at: 0.503333, value: -16.84}, {at: 0.52, value: -17.34}, {at: 0.536667, value: -17.71}, {at: 0.553333, value: -17.93}, {at: 0.57, value: -18}]}
        >
          <Morph
            id="half"
            progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0031}, {at: 0.036667, value: 0.0134}, {at: 0.053333, value: 0.0328}, {at: 0.07, value: 0.064}, {at: 0.086667, value: 0.1104}, {at: 0.103333, value: 0.1752}, {at: 0.12, value: 0.2593}, {at: 0.153333, value: 0.4573}, {at: 0.17, value: 0.5491}, {at: 0.186667, value: 0.6284}, {at: 0.203333, value: 0.6952}, {at: 0.22, value: 0.7511}, {at: 0.236667, value: 0.7979}, {at: 0.253333, value: 0.8371}, {at: 0.27, value: 0.87}, {at: 0.286667, value: 0.8977}, {at: 0.303333, value: 0.9208}, {at: 0.336667, value: 0.9559}, {at: 0.353333, value: 0.9688}, {at: 0.386667, value: 0.9871}, {at: 0.42, value: 0.997}, {at: 0.453333, value: 1}, {at: 0.57, value: 1}]}
            rotate={[{at: 0.003333, value: 13.21}, {at: 0.036667, value: 16.02}, {at: 0.053333, value: 17.54}, {at: 0.086667, value: 20.78}, {at: 0.103333, value: 22.52}, {at: 0.136667, value: 26.21}, {at: 0.153333, value: 28.18}, {at: 0.186667, value: 32.36}, {at: 0.22, value: 36.87}, {at: 0.236667, value: 39.26}, {at: 0.27, value: 44.33}, {at: 0.286667, value: 47}, {at: 0.303333, value: 49.78}, {at: 0.32, value: 52.67}, {at: 0.336667, value: 55.68}, {at: 0.353333, value: 58.8}, {at: 0.37, value: 62.06}, {at: 0.386667, value: 65.45}, {at: 0.403333, value: 68.99}, {at: 0.42, value: 72.69}, {at: 0.436667, value: 76.58}, {at: 0.453333, value: 80.66}, {at: 0.47, value: 84.97}, {at: 0.486667, value: 89.55}, {at: 0.503333, value: 94.44}, {at: 0.52, value: 99.74}, {at: 0.536667, value: 105.56}, {at: 0.553333, value: 112.13}, {at: 0.57, value: 120}]}
            scale={[{at: 0.003333, value: 0.9286}, {at: 0.02, value: 0.942}, {at: 0.036667, value: 0.9608}, {at: 0.053333, value: 0.9852}, {at: 0.086667, value: 1.0424}, {at: 0.103333, value: 1.0683}, {at: 0.12, value: 1.09}, {at: 0.136667, value: 1.1076}, {at: 0.153333, value: 1.1216}, {at: 0.17, value: 1.1323}, {at: 0.186667, value: 1.1402}, {at: 0.203333, value: 1.1457}, {at: 0.22, value: 1.1492}, {at: 0.236667, value: 1.1507}, {at: 0.253333, value: 1.1505}, {at: 0.27, value: 1.1487}, {at: 0.286667, value: 1.1456}, {at: 0.303333, value: 1.1411}, {at: 0.32, value: 1.1355}, {at: 0.353333, value: 1.1213}, {at: 0.436667, value: 1.0777}, {at: 0.47, value: 1.0623}, {at: 0.486667, value: 1.0558}, {at: 0.503333, value: 1.0503}, {at: 0.52, value: 1.0458}, {at: 0.536667, value: 1.0426}, {at: 0.553333, value: 1.0407}, {at: 0.57, value: 1.04}]}
          >
            <Circle id="from" start={-10.53} />
            <Cookie9 id="to" start={-10.53} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={-10000} y={0} />
        </Intersect>
        <Intersect
          id="b"
          x={[{at: 0.003333, value: 0}, {at: 0.07, value: 0}, {at: 0.103333, value: 0.1092}, {at: 0.12, value: 0.2486}, {at: 0.153333, value: 0.7061}, {at: 0.186667, value: 1.4134}, {at: 0.203333, value: 1.8643}, {at: 0.236667, value: 2.9646}, {at: 0.27, value: 4.3287}, {at: 0.286667, value: 5.1062}, {at: 0.32, value: 6.8344}, {at: 0.353333, value: 8.7508}, {at: 0.436667, value: 13.75}, {at: 0.47, value: 15.49}, {at: 0.486667, value: 16.22}, {at: 0.503333, value: 16.84}, {at: 0.52, value: 17.34}, {at: 0.536667, value: 17.71}, {at: 0.553333, value: 17.93}, {at: 0.57, value: 18}]}
        >
          <Morph
            id="half"
            progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0031}, {at: 0.036667, value: 0.0134}, {at: 0.053333, value: 0.0328}, {at: 0.07, value: 0.064}, {at: 0.086667, value: 0.1104}, {at: 0.103333, value: 0.1752}, {at: 0.12, value: 0.2593}, {at: 0.153333, value: 0.4573}, {at: 0.17, value: 0.5491}, {at: 0.186667, value: 0.6284}, {at: 0.203333, value: 0.6952}, {at: 0.22, value: 0.7511}, {at: 0.236667, value: 0.7979}, {at: 0.253333, value: 0.8371}, {at: 0.27, value: 0.87}, {at: 0.286667, value: 0.8977}, {at: 0.303333, value: 0.9208}, {at: 0.336667, value: 0.9559}, {at: 0.353333, value: 0.9688}, {at: 0.386667, value: 0.9871}, {at: 0.42, value: 0.997}, {at: 0.453333, value: 1}, {at: 0.57, value: 1}]}
            rotate={[{at: 0.003333, value: 13.21}, {at: 0.036667, value: 16.02}, {at: 0.053333, value: 17.54}, {at: 0.086667, value: 20.78}, {at: 0.103333, value: 22.52}, {at: 0.136667, value: 26.21}, {at: 0.153333, value: 28.18}, {at: 0.186667, value: 32.36}, {at: 0.22, value: 36.87}, {at: 0.236667, value: 39.26}, {at: 0.27, value: 44.33}, {at: 0.286667, value: 47}, {at: 0.303333, value: 49.78}, {at: 0.32, value: 52.67}, {at: 0.336667, value: 55.68}, {at: 0.353333, value: 58.8}, {at: 0.37, value: 62.06}, {at: 0.386667, value: 65.45}, {at: 0.403333, value: 68.99}, {at: 0.42, value: 72.69}, {at: 0.436667, value: 76.58}, {at: 0.453333, value: 80.66}, {at: 0.47, value: 84.97}, {at: 0.486667, value: 89.55}, {at: 0.503333, value: 94.44}, {at: 0.52, value: 99.74}, {at: 0.536667, value: 105.56}, {at: 0.553333, value: 112.13}, {at: 0.57, value: 120}]}
            scale={[{at: 0.003333, value: 0.9286}, {at: 0.02, value: 0.942}, {at: 0.036667, value: 0.9608}, {at: 0.053333, value: 0.9852}, {at: 0.086667, value: 1.0424}, {at: 0.103333, value: 1.0683}, {at: 0.12, value: 1.09}, {at: 0.136667, value: 1.1076}, {at: 0.153333, value: 1.1216}, {at: 0.17, value: 1.1323}, {at: 0.186667, value: 1.1402}, {at: 0.203333, value: 1.1457}, {at: 0.22, value: 1.1492}, {at: 0.236667, value: 1.1507}, {at: 0.253333, value: 1.1505}, {at: 0.27, value: 1.1487}, {at: 0.286667, value: 1.1456}, {at: 0.303333, value: 1.1411}, {at: 0.32, value: 1.1355}, {at: 0.353333, value: 1.1213}, {at: 0.436667, value: 1.0777}, {at: 0.47, value: 1.0623}, {at: 0.486667, value: 1.0558}, {at: 0.503333, value: 1.0503}, {at: 0.52, value: 1.0458}, {at: 0.536667, value: 1.0426}, {at: 0.553333, value: 1.0407}, {at: 0.57, value: 1.04}]}
          >
            <Circle id="from" start={-10.53} />
            <Cookie9 id="to" start={-10.53} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={10000} y={0} />
        </Intersect>
        <Intersect id="bridge">
          <Rect
            id="gap"
            h={2e4}
            w={[{at: 0.003333, value: 0}, {at: 0.07, value: 0}, {at: 0.086667, value: 0.054}, {at: 0.103333, value: 0.2184}, {at: 0.12, value: 0.4971}, {at: 0.136667, value: 0.8938}, {at: 0.153333, value: 1.4122}, {at: 0.17, value: 2.0555}, {at: 0.186667, value: 2.8268}, {at: 0.203333, value: 3.7285}, {at: 0.22, value: 4.7624}, {at: 0.236667, value: 5.9291}, {at: 0.253333, value: 7.2282}, {at: 0.27, value: 8.6574}, {at: 0.286667, value: 10.21}, {at: 0.303333, value: 11.89}, {at: 0.32, value: 13.67}, {at: 0.353333, value: 17.5}, {at: 0.403333, value: 23.59}, {at: 0.436667, value: 27.51}, {at: 0.453333, value: 29.32}, {at: 0.47, value: 30.98}, {at: 0.486667, value: 32.44}, {at: 0.503333, value: 33.69}, {at: 0.52, value: 34.68}, {at: 0.536667, value: 35.41}, {at: 0.553333, value: 35.85}, {at: 0.57, value: 36}]}
          />
          <Union id="slice" scaleX={1000}>
            <Morph
              id="middle"
              progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0031}, {at: 0.036667, value: 0.0134}, {at: 0.053333, value: 0.0328}, {at: 0.07, value: 0.064}, {at: 0.086667, value: 0.1104}, {at: 0.103333, value: 0.1752}, {at: 0.12, value: 0.2593}, {at: 0.153333, value: 0.4573}, {at: 0.17, value: 0.5491}, {at: 0.186667, value: 0.6284}, {at: 0.203333, value: 0.6952}, {at: 0.22, value: 0.7511}, {at: 0.236667, value: 0.7979}, {at: 0.253333, value: 0.8371}, {at: 0.27, value: 0.87}, {at: 0.286667, value: 0.8977}, {at: 0.303333, value: 0.9208}, {at: 0.336667, value: 0.9559}, {at: 0.353333, value: 0.9688}, {at: 0.386667, value: 0.9871}, {at: 0.42, value: 0.997}, {at: 0.453333, value: 1}, {at: 0.57, value: 1}]}
              rotate={[{at: 0.003333, value: 13.21}, {at: 0.036667, value: 16.02}, {at: 0.053333, value: 17.54}, {at: 0.086667, value: 20.78}, {at: 0.103333, value: 22.52}, {at: 0.136667, value: 26.21}, {at: 0.153333, value: 28.18}, {at: 0.186667, value: 32.36}, {at: 0.22, value: 36.87}, {at: 0.236667, value: 39.26}, {at: 0.27, value: 44.33}, {at: 0.286667, value: 47}, {at: 0.303333, value: 49.78}, {at: 0.32, value: 52.67}, {at: 0.336667, value: 55.68}, {at: 0.353333, value: 58.8}, {at: 0.37, value: 62.06}, {at: 0.386667, value: 65.45}, {at: 0.403333, value: 68.99}, {at: 0.42, value: 72.69}, {at: 0.436667, value: 76.58}, {at: 0.453333, value: 80.66}, {at: 0.47, value: 84.97}, {at: 0.486667, value: 89.55}, {at: 0.503333, value: 94.44}, {at: 0.52, value: 99.74}, {at: 0.536667, value: 105.56}, {at: 0.553333, value: 112.13}, {at: 0.57, value: 120}]}
              scale={[{at: 0.003333, value: 0.9286}, {at: 0.02, value: 0.942}, {at: 0.036667, value: 0.9608}, {at: 0.053333, value: 0.9852}, {at: 0.086667, value: 1.0424}, {at: 0.103333, value: 1.0683}, {at: 0.12, value: 1.09}, {at: 0.136667, value: 1.1076}, {at: 0.153333, value: 1.1216}, {at: 0.17, value: 1.1323}, {at: 0.186667, value: 1.1402}, {at: 0.203333, value: 1.1457}, {at: 0.22, value: 1.1492}, {at: 0.236667, value: 1.1507}, {at: 0.253333, value: 1.1505}, {at: 0.27, value: 1.1487}, {at: 0.286667, value: 1.1456}, {at: 0.303333, value: 1.1411}, {at: 0.32, value: 1.1355}, {at: 0.353333, value: 1.1213}, {at: 0.436667, value: 1.0777}, {at: 0.47, value: 1.0623}, {at: 0.486667, value: 1.0558}, {at: 0.503333, value: 1.0503}, {at: 0.52, value: 1.0458}, {at: 0.536667, value: 1.0426}, {at: 0.553333, value: 1.0407}, {at: 0.57, value: 1.04}]}
            >
              <Circle id="from" start={-10.53} />
              <Cookie9 id="to" start={-10.53} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="cookie-9-soft-burst@667">
      <Union
        id="shape"
        duration={0.7167}
        fill={[{at: -0.003333, value: "rgba(78, 94, 140, 1)"}, {at: 0.013333, value: "rgba(78, 94, 140, 1)"}, {at: 0.03, value: "rgba(79, 95, 141, 1)"}, {at: 0.046667, value: "rgba(79, 95, 142, 1)"}, {at: 0.063333, value: "rgba(80, 96, 142, 1)"}, {at: 0.096667, value: "rgba(83, 99, 145, 1)"}, {at: 0.113333, value: "rgba(85, 101, 147, 1)"}, {at: 0.163333, value: "rgba(93, 109, 156, 1)"}, {at: 0.196667, value: "rgba(101, 117, 165, 1)"}, {at: 0.28, value: "rgba(126, 142, 191, 1)"}, {at: 0.296667, value: "rgba(131, 146, 196, 1)"}, {at: 0.33, value: "rgba(139, 154, 205, 1)"}, {at: 0.346667, value: "rgba(142, 158, 208, 1)"}, {at: 0.363333, value: "rgba(146, 161, 212, 1)"}, {at: 0.396667, value: "rgba(152, 167, 218, 1)"}, {at: 0.413333, value: "rgba(154, 169, 221, 1)"}, {at: 0.446667, value: "rgba(158, 174, 225, 1)"}, {at: 0.496667, value: "rgba(164, 179, 231, 1)"}, {at: 0.53, value: "rgba(166, 181, 234, 1)"}, {at: 0.58, value: "rgba(170, 185, 237, 1)"}, {at: 0.596667, value: "rgba(170, 186, 238, 1)"}, {at: 0.613333, value: "rgba(171, 186, 239, 1)"}, {at: 0.63, value: "rgba(172, 187, 240, 1)"}, {at: 0.646667, value: "rgba(173, 188, 240, 1)"}, {at: 0.663333, value: "rgba(173, 188, 241, 1)"}, {at: 0.68, value: "rgba(174, 189, 242, 1)"}, {at: 0.696667, value: "rgba(174, 189, 242, 1)"}]}
        start={11.12}
      >
        <Intersect
          id="a"
          x={[{at: -0.003333, value: -17.94}, {at: 0.013333, value: -17.74}, {at: 0.03, value: -17.36}, {at: 0.046667, value: -16.74}, {at: 0.063333, value: -15.82}, {at: 0.08, value: -14.53}, {at: 0.096667, value: -12.87}, {at: 0.13, value: -9.173}, {at: 0.146667, value: -7.5381}, {at: 0.163333, value: -6.1525}, {at: 0.18, value: -4.998}, {at: 0.196667, value: -4.039}, {at: 0.213333, value: -3.2413}, {at: 0.23, value: -2.5765}, {at: 0.246667, value: -2.0223}, {at: 0.263333, value: -1.5611}, {at: 0.296667, value: -0.8652}, {at: 0.313333, value: -0.6107}, {at: 0.346667, value: -0.252}, {at: 0.38, value: -0.0589}, {at: 0.413333, value: 0}, {at: 0.696667, value: 0}]}
        >
          <Morph
            id="half"
            progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0022}, {at: 0.03, value: 0.0094}, {at: 0.046667, value: 0.0223}, {at: 0.063333, value: 0.0419}, {at: 0.08, value: 0.0692}, {at: 0.096667, value: 0.1048}, {at: 0.113333, value: 0.1488}, {at: 0.13, value: 0.2005}, {at: 0.196667, value: 0.438}, {at: 0.213333, value: 0.4934}, {at: 0.23, value: 0.5447}, {at: 0.246667, value: 0.5918}, {at: 0.263333, value: 0.6347}, {at: 0.296667, value: 0.7092}, {at: 0.33, value: 0.7706}, {at: 0.363333, value: 0.8212}, {at: 0.396667, value: 0.8628}, {at: 0.43, value: 0.8969}, {at: 0.463333, value: 0.9247}, {at: 0.513333, value: 0.9565}, {at: 0.546667, value: 0.972}, {at: 0.596667, value: 0.9882}, {at: 0.646667, value: 0.9972}, {at: 0.696667, value: 1}]}
            rotate={[{at: -0.003333, value: 120.12}, {at: 0.013333, value: 120.49}, {at: 0.03, value: 121.14}, {at: 0.046667, value: 122.09}, {at: 0.063333, value: 123.35}, {at: 0.08, value: 124.96}, {at: 0.096667, value: 126.94}, {at: 0.113333, value: 129.31}, {at: 0.13, value: 132.1}, {at: 0.146667, value: 135.34}, {at: 0.163333, value: 139.04}, {at: 0.18, value: 143.21}, {at: 0.196667, value: 147.86}, {at: 0.213333, value: 152.98}, {at: 0.23, value: 158.55}, {at: 0.246667, value: 164.53}, {at: 0.263333, value: 170.88}, {at: 0.28, value: 177.52}, {at: 0.296667, value: 184.38}, {at: 0.363333, value: 212.49}, {at: 0.38, value: 219.36}, {at: 0.396667, value: 226.06}, {at: 0.413333, value: 232.56}, {at: 0.43, value: 238.85}, {at: 0.446667, value: 244.9}, {at: 0.463333, value: 250.72}, {at: 0.48, value: 256.31}, {at: 0.496667, value: 261.65}, {at: 0.513333, value: 266.76}, {at: 0.53, value: 271.65}, {at: 0.546667, value: 276.32}, {at: 0.563333, value: 280.78}, {at: 0.58, value: 285.03}, {at: 0.596667, value: 289.09}, {at: 0.613333, value: 292.96}, {at: 0.63, value: 296.66}, {at: 0.646667, value: 300.19}, {at: 0.663333, value: 303.56}, {at: 0.68, value: 306.77}, {at: 0.696667, value: 309.84}]}
            scale={[{at: -0.003333, value: 1.0395}, {at: 0.013333, value: 1.038}, {at: 0.03, value: 1.035}, {at: 0.046667, value: 1.0302}, {at: 0.063333, value: 1.023}, {at: 0.08, value: 1.013}, {at: 0.096667, value: 1.0001}, {at: 0.13, value: 0.9713}, {at: 0.146667, value: 0.9586}, {at: 0.163333, value: 0.9479}, {at: 0.18, value: 0.9389}, {at: 0.196667, value: 0.9314}, {at: 0.213333, value: 0.9252}, {at: 0.23, value: 0.92}, {at: 0.263333, value: 0.9121}, {at: 0.296667, value: 0.9067}, {at: 0.33, value: 0.9032}, {at: 0.363333, value: 0.9011}, {at: 0.413333, value: 0.9}, {at: 0.43, value: 0.9023}, {at: 0.446667, value: 0.9102}, {at: 0.463333, value: 0.925}, {at: 0.48, value: 0.9491}, {at: 0.496667, value: 0.985}, {at: 0.513333, value: 1.0351}, {at: 0.53, value: 1.0993}, {at: 0.546667, value: 1.1719}, {at: 0.563333, value: 1.2433}, {at: 0.58, value: 1.3069}, {at: 0.596667, value: 1.3607}, {at: 0.613333, value: 1.4056}, {at: 0.63, value: 1.4429}, {at: 0.646667, value: 1.4739}, {at: 0.663333, value: 1.4998}, {at: 0.68, value: 1.5214}, {at: 0.696667, value: 1.5393}]}
          >
            <Cookie9 id="from" start={-11.12} />
            <SoftBurst id="to" start={-11.12} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={-10000} y={0} />
        </Intersect>
        <Intersect
          id="b"
          x={[{at: -0.003333, value: 17.94}, {at: 0.013333, value: 17.74}, {at: 0.03, value: 17.36}, {at: 0.046667, value: 16.74}, {at: 0.063333, value: 15.82}, {at: 0.08, value: 14.53}, {at: 0.096667, value: 12.87}, {at: 0.13, value: 9.173}, {at: 0.146667, value: 7.5381}, {at: 0.163333, value: 6.1525}, {at: 0.18, value: 4.998}, {at: 0.196667, value: 4.039}, {at: 0.213333, value: 3.2413}, {at: 0.23, value: 2.5765}, {at: 0.246667, value: 2.0223}, {at: 0.263333, value: 1.5611}, {at: 0.296667, value: 0.8652}, {at: 0.313333, value: 0.6107}, {at: 0.346667, value: 0.252}, {at: 0.38, value: 0.0589}, {at: 0.413333, value: 0}, {at: 0.696667, value: 0}]}
        >
          <Morph
            id="half"
            progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0022}, {at: 0.03, value: 0.0094}, {at: 0.046667, value: 0.0223}, {at: 0.063333, value: 0.0419}, {at: 0.08, value: 0.0692}, {at: 0.096667, value: 0.1048}, {at: 0.113333, value: 0.1488}, {at: 0.13, value: 0.2005}, {at: 0.196667, value: 0.438}, {at: 0.213333, value: 0.4934}, {at: 0.23, value: 0.5447}, {at: 0.246667, value: 0.5918}, {at: 0.263333, value: 0.6347}, {at: 0.296667, value: 0.7092}, {at: 0.33, value: 0.7706}, {at: 0.363333, value: 0.8212}, {at: 0.396667, value: 0.8628}, {at: 0.43, value: 0.8969}, {at: 0.463333, value: 0.9247}, {at: 0.513333, value: 0.9565}, {at: 0.546667, value: 0.972}, {at: 0.596667, value: 0.9882}, {at: 0.646667, value: 0.9972}, {at: 0.696667, value: 1}]}
            rotate={[{at: -0.003333, value: 120.12}, {at: 0.013333, value: 120.49}, {at: 0.03, value: 121.14}, {at: 0.046667, value: 122.09}, {at: 0.063333, value: 123.35}, {at: 0.08, value: 124.96}, {at: 0.096667, value: 126.94}, {at: 0.113333, value: 129.31}, {at: 0.13, value: 132.1}, {at: 0.146667, value: 135.34}, {at: 0.163333, value: 139.04}, {at: 0.18, value: 143.21}, {at: 0.196667, value: 147.86}, {at: 0.213333, value: 152.98}, {at: 0.23, value: 158.55}, {at: 0.246667, value: 164.53}, {at: 0.263333, value: 170.88}, {at: 0.28, value: 177.52}, {at: 0.296667, value: 184.38}, {at: 0.363333, value: 212.49}, {at: 0.38, value: 219.36}, {at: 0.396667, value: 226.06}, {at: 0.413333, value: 232.56}, {at: 0.43, value: 238.85}, {at: 0.446667, value: 244.9}, {at: 0.463333, value: 250.72}, {at: 0.48, value: 256.31}, {at: 0.496667, value: 261.65}, {at: 0.513333, value: 266.76}, {at: 0.53, value: 271.65}, {at: 0.546667, value: 276.32}, {at: 0.563333, value: 280.78}, {at: 0.58, value: 285.03}, {at: 0.596667, value: 289.09}, {at: 0.613333, value: 292.96}, {at: 0.63, value: 296.66}, {at: 0.646667, value: 300.19}, {at: 0.663333, value: 303.56}, {at: 0.68, value: 306.77}, {at: 0.696667, value: 309.84}]}
            scale={[{at: -0.003333, value: 1.0395}, {at: 0.013333, value: 1.038}, {at: 0.03, value: 1.035}, {at: 0.046667, value: 1.0302}, {at: 0.063333, value: 1.023}, {at: 0.08, value: 1.013}, {at: 0.096667, value: 1.0001}, {at: 0.13, value: 0.9713}, {at: 0.146667, value: 0.9586}, {at: 0.163333, value: 0.9479}, {at: 0.18, value: 0.9389}, {at: 0.196667, value: 0.9314}, {at: 0.213333, value: 0.9252}, {at: 0.23, value: 0.92}, {at: 0.263333, value: 0.9121}, {at: 0.296667, value: 0.9067}, {at: 0.33, value: 0.9032}, {at: 0.363333, value: 0.9011}, {at: 0.413333, value: 0.9}, {at: 0.43, value: 0.9023}, {at: 0.446667, value: 0.9102}, {at: 0.463333, value: 0.925}, {at: 0.48, value: 0.9491}, {at: 0.496667, value: 0.985}, {at: 0.513333, value: 1.0351}, {at: 0.53, value: 1.0993}, {at: 0.546667, value: 1.1719}, {at: 0.563333, value: 1.2433}, {at: 0.58, value: 1.3069}, {at: 0.596667, value: 1.3607}, {at: 0.613333, value: 1.4056}, {at: 0.63, value: 1.4429}, {at: 0.646667, value: 1.4739}, {at: 0.663333, value: 1.4998}, {at: 0.68, value: 1.5214}, {at: 0.696667, value: 1.5393}]}
          >
            <Cookie9 id="from" start={-11.12} />
            <SoftBurst id="to" start={-11.12} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={10000} y={0} />
        </Intersect>
        <Intersect id="bridge">
          <Rect
            id="gap"
            h={2e4}
            w={[{at: -0.003333, value: 35.88}, {at: 0.013333, value: 35.48}, {at: 0.03, value: 34.71}, {at: 0.046667, value: 33.48}, {at: 0.063333, value: 31.63}, {at: 0.08, value: 29.05}, {at: 0.096667, value: 25.75}, {at: 0.13, value: 18.35}, {at: 0.146667, value: 15.08}, {at: 0.163333, value: 12.3}, {at: 0.18, value: 9.996}, {at: 0.196667, value: 8.078}, {at: 0.213333, value: 6.4826}, {at: 0.23, value: 5.153}, {at: 0.246667, value: 4.0446}, {at: 0.263333, value: 3.1221}, {at: 0.28, value: 2.3581}, {at: 0.296667, value: 1.7304}, {at: 0.313333, value: 1.2213}, {at: 0.346667, value: 0.504}, {at: 0.38, value: 0.1177}, {at: 0.413333, value: 0}, {at: 0.696667, value: 0}]}
          />
          <Union id="slice" scaleX={1000}>
            <Morph
              id="middle"
              progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0022}, {at: 0.03, value: 0.0094}, {at: 0.046667, value: 0.0223}, {at: 0.063333, value: 0.0419}, {at: 0.08, value: 0.0692}, {at: 0.096667, value: 0.1048}, {at: 0.113333, value: 0.1488}, {at: 0.13, value: 0.2005}, {at: 0.196667, value: 0.438}, {at: 0.213333, value: 0.4934}, {at: 0.23, value: 0.5447}, {at: 0.246667, value: 0.5918}, {at: 0.263333, value: 0.6347}, {at: 0.296667, value: 0.7092}, {at: 0.33, value: 0.7706}, {at: 0.363333, value: 0.8212}, {at: 0.396667, value: 0.8628}, {at: 0.43, value: 0.8969}, {at: 0.463333, value: 0.9247}, {at: 0.513333, value: 0.9565}, {at: 0.546667, value: 0.972}, {at: 0.596667, value: 0.9882}, {at: 0.646667, value: 0.9972}, {at: 0.696667, value: 1}]}
              rotate={[{at: -0.003333, value: 120.12}, {at: 0.013333, value: 120.49}, {at: 0.03, value: 121.14}, {at: 0.046667, value: 122.09}, {at: 0.063333, value: 123.35}, {at: 0.08, value: 124.96}, {at: 0.096667, value: 126.94}, {at: 0.113333, value: 129.31}, {at: 0.13, value: 132.1}, {at: 0.146667, value: 135.34}, {at: 0.163333, value: 139.04}, {at: 0.18, value: 143.21}, {at: 0.196667, value: 147.86}, {at: 0.213333, value: 152.98}, {at: 0.23, value: 158.55}, {at: 0.246667, value: 164.53}, {at: 0.263333, value: 170.88}, {at: 0.28, value: 177.52}, {at: 0.296667, value: 184.38}, {at: 0.363333, value: 212.49}, {at: 0.38, value: 219.36}, {at: 0.396667, value: 226.06}, {at: 0.413333, value: 232.56}, {at: 0.43, value: 238.85}, {at: 0.446667, value: 244.9}, {at: 0.463333, value: 250.72}, {at: 0.48, value: 256.31}, {at: 0.496667, value: 261.65}, {at: 0.513333, value: 266.76}, {at: 0.53, value: 271.65}, {at: 0.546667, value: 276.32}, {at: 0.563333, value: 280.78}, {at: 0.58, value: 285.03}, {at: 0.596667, value: 289.09}, {at: 0.613333, value: 292.96}, {at: 0.63, value: 296.66}, {at: 0.646667, value: 300.19}, {at: 0.663333, value: 303.56}, {at: 0.68, value: 306.77}, {at: 0.696667, value: 309.84}]}
              scale={[{at: -0.003333, value: 1.0395}, {at: 0.013333, value: 1.038}, {at: 0.03, value: 1.035}, {at: 0.046667, value: 1.0302}, {at: 0.063333, value: 1.023}, {at: 0.08, value: 1.013}, {at: 0.096667, value: 1.0001}, {at: 0.13, value: 0.9713}, {at: 0.146667, value: 0.9586}, {at: 0.163333, value: 0.9479}, {at: 0.18, value: 0.9389}, {at: 0.196667, value: 0.9314}, {at: 0.213333, value: 0.9252}, {at: 0.23, value: 0.92}, {at: 0.263333, value: 0.9121}, {at: 0.296667, value: 0.9067}, {at: 0.33, value: 0.9032}, {at: 0.363333, value: 0.9011}, {at: 0.413333, value: 0.9}, {at: 0.43, value: 0.9023}, {at: 0.446667, value: 0.9102}, {at: 0.463333, value: 0.925}, {at: 0.48, value: 0.9491}, {at: 0.496667, value: 0.985}, {at: 0.513333, value: 1.0351}, {at: 0.53, value: 1.0993}, {at: 0.546667, value: 1.1719}, {at: 0.563333, value: 1.2433}, {at: 0.58, value: 1.3069}, {at: 0.596667, value: 1.3607}, {at: 0.613333, value: 1.4056}, {at: 0.63, value: 1.4429}, {at: 0.646667, value: 1.4739}, {at: 0.663333, value: 1.4998}, {at: 0.68, value: 1.5214}, {at: 0.696667, value: 1.5393}]}
            >
              <Cookie9 id="from" start={-11.12} />
              <SoftBurst id="to" start={-11.12} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="soft-burst-square@710">
      <Morph
        id="shape"
        duration={0.7333}
        fill={[{at: 0.003333, value: "rgba(175, 190, 243, 1)"}, {at: 0.053333, value: "rgba(175, 190, 243, 1)"}, {at: 0.07, value: "rgba(176, 191, 244, 1)"}, {at: 0.72, value: "rgba(176, 191, 244, 1)"}]}
        progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0048}, {at: 0.036667, value: 0.0207}, {at: 0.053333, value: 0.0504}, {at: 0.07, value: 0.0967}, {at: 0.086667, value: 0.1607}, {at: 0.103333, value: 0.2397}, {at: 0.136667, value: 0.414}, {at: 0.153333, value: 0.4952}, {at: 0.17, value: 0.568}, {at: 0.186667, value: 0.6319}, {at: 0.203333, value: 0.6877}, {at: 0.22, value: 0.7361}, {at: 0.236667, value: 0.7782}, {at: 0.253333, value: 0.8148}, {at: 0.27, value: 0.8466}, {at: 0.303333, value: 0.898}, {at: 0.32, value: 0.9186}, {at: 0.353333, value: 0.9511}, {at: 0.386667, value: 0.9741}, {at: 0.42, value: 0.9891}, {at: 0.453333, value: 0.9974}, {at: 0.486667, value: 1}, {at: 0.72, value: 1}]}
        rotate={[{at: 0.003333, value: 312.76}, {at: 0.02, value: 315.55}, {at: 0.036667, value: 318.22}, {at: 0.053333, value: 320.76}, {at: 0.07, value: 323.18}, {at: 0.086667, value: 325.49}, {at: 0.103333, value: 327.7}, {at: 0.12, value: 329.8}, {at: 0.153333, value: 333.7}, {at: 0.186667, value: 337.25}, {at: 0.203333, value: 338.89}, {at: 0.236667, value: 341.93}, {at: 0.27, value: 344.67}, {at: 0.286667, value: 345.94}, {at: 0.32, value: 348.26}, {at: 0.353333, value: 350.33}, {at: 0.37, value: 351.28}, {at: 0.403333, value: 353}, {at: 0.42, value: 353.77}, {at: 0.453333, value: 355.17}, {at: 0.503333, value: 356.9}, {at: 0.553333, value: 358.21}, {at: 0.603333, value: 359.14}, {at: 0.653333, value: 359.73}, {at: 0.686667, value: 359.93}, {at: 0.72, value: 360}]}
        scale={[{at: 0.003333, value: 1.5541}, {at: 0.02, value: 1.5664}, {at: 0.036667, value: 1.5763}, {at: 0.053333, value: 1.5841}, {at: 0.07, value: 1.5902}, {at: 0.086667, value: 1.5947}, {at: 0.103333, value: 1.5977}, {at: 0.12, value: 1.5994}, {at: 0.153333, value: 1.5998}, {at: 0.186667, value: 1.5982}, {at: 0.22, value: 1.5941}, {at: 0.236667, value: 1.5909}, {at: 0.253333, value: 1.5866}, {at: 0.27, value: 1.5812}, {at: 0.286667, value: 1.5746}, {at: 0.336667, value: 1.5518}, {at: 0.37, value: 1.5386}, {at: 0.403333, value: 1.5284}, {at: 0.42, value: 1.5243}, {at: 0.453333, value: 1.5176}, {at: 0.503333, value: 1.5103}, {at: 0.57, value: 1.5043}, {at: 0.636667, value: 1.5012}, {at: 0.72, value: 1.5}]}
        start={11.83}
      >
        <SoftBurst id="from" start={-11.83} />
        <Square id="to" start={-11.83} />
      </Morph>
    </Group>
    <Group id="square-square@754">
      <Union id="shape" duration={5.7833} fill="#b0bff4" start={12.57}>
        <Intersect
          id="a"
          x={[{at: -0.003333, value: 0}, {at: 5.63, value: 0}, {at: 5.646667, value: -135.23}, {at: 5.663333, value: -135.5}, {at: 5.763333, value: -135.5}]}
        >
          <Morph
            id="half"
            progress={1}
            rotate={[{at: -0.003333, value: 0.7186}, {at: 0.013333, value: 0}, {at: 5.763333, value: 0}]}
            scale={[{at: -0.003333, value: 1.5}, {at: 5.63, value: 1.5}, {at: 5.646667, value: 0.7615}, {at: 5.663333, value: 0.76}, {at: 5.763333, value: 0.76}]}
          >
            <Square id="from" start={-12.57} />
            <Square id="to" start={-12.57} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={-10000} y={0} />
        </Intersect>
        <Intersect
          id="b"
          x={[{at: -0.003333, value: 0}, {at: 5.63, value: 0}, {at: 5.646667, value: 135.23}, {at: 5.663333, value: 135.5}, {at: 5.763333, value: 135.5}]}
        >
          <Morph
            id="half"
            progress={1}
            rotate={[{at: -0.003333, value: 0.7186}, {at: 0.013333, value: 0}, {at: 5.763333, value: 0}]}
            scale={[{at: -0.003333, value: 1.5}, {at: 5.63, value: 1.5}, {at: 5.646667, value: 0.7615}, {at: 5.663333, value: 0.76}, {at: 5.763333, value: 0.76}]}
          >
            <Square id="from" start={-12.57} />
            <Square id="to" start={-12.57} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={10000} y={0} />
        </Intersect>
        <Intersect id="bridge">
          <Rect
            id="gap"
            h={2e4}
            w={[{at: -0.003333, value: 0}, {at: 5.63, value: 0}, {at: 5.646667, value: 270.46}, {at: 5.663333, value: 271}, {at: 5.763333, value: 271}]}
          />
          <Union id="slice" scaleX={1000}>
            <Morph
              id="middle"
              progress={1}
              rotate={[{at: -0.003333, value: 0.7186}, {at: 0.013333, value: 0}, {at: 5.763333, value: 0}]}
              scale={[{at: -0.003333, value: 1.5}, {at: 5.63, value: 1.5}, {at: 5.646667, value: 0.7615}, {at: 5.663333, value: 0.76}, {at: 5.763333, value: 0.76}]}
            >
              <Square id="from" start={-12.57} />
              <Square id="to" start={-12.57} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="square-circle@1101">
      <Union
        id="shape"
        duration={0.4333}
        fill={[{at: 0, value: "rgba(176, 191, 244, 1)"}, {at: 0.033333, value: "rgba(174, 189, 242, 1)"}, {at: 0.05, value: "rgba(173, 188, 240, 1)"}, {at: 0.083333, value: "rgba(167, 182, 235, 1)"}, {at: 0.1, value: "rgba(163, 178, 230, 1)"}, {at: 0.116667, value: "rgba(158, 173, 224, 1)"}, {at: 0.133333, value: "rgba(151, 166, 218, 1)"}, {at: 0.183333, value: "rgba(129, 144, 194, 1)"}, {at: 0.216667, value: "rgba(116, 131, 180, 1)"}, {at: 0.266667, value: "rgba(102, 118, 165, 1)"}, {at: 0.283333, value: "rgba(98, 114, 162, 1)"}, {at: 0.316667, value: "rgba(93, 108, 155, 1)"}, {at: 0.366667, value: "rgba(86, 102, 149, 1)"}, {at: 0.383333, value: "rgba(85, 101, 147, 1)"}, {at: 0.416667, value: "rgba(82, 98, 145, 1)"}]}
        start={18.35}
      >
        <Intersect
          id="a"
          x={[{at: 0, value: -134.86}, {at: 0.016667, value: -132.67}, {at: 0.033333, value: -128.37}, {at: 0.05, value: -121.21}, {at: 0.066667, value: -110.37}, {at: 0.083333, value: -95.7}, {at: 0.1, value: -79.03}, {at: 0.116667, value: -63.25}, {at: 0.133333, value: -49.91}, {at: 0.15, value: -39.1}, {at: 0.166667, value: -30.42}, {at: 0.183333, value: -23.43}, {at: 0.2, value: -17.8}, {at: 0.216667, value: -13.26}, {at: 0.233333, value: -9.6139}, {at: 0.25, value: -6.7152}, {at: 0.266667, value: -4.4487}, {at: 0.283333, value: -2.7243}, {at: 0.3, value: -1.4703}, {at: 0.316667, value: -0.6286}, {at: 0.333333, value: -0.1517}, {at: 0.35, value: 0}, {at: 0.366667, value: 0}, {at: 0.416667, value: 0}]}
        >
          <Morph
            id="half"
            progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0065}, {at: 0.033333, value: 0.0285}, {at: 0.05, value: 0.0704}, {at: 0.066667, value: 0.1356}, {at: 0.083333, value: 0.2229}, {at: 0.116667, value: 0.4241}, {at: 0.133333, value: 0.5164}, {at: 0.15, value: 0.5971}, {at: 0.166667, value: 0.6662}, {at: 0.183333, value: 0.725}, {at: 0.2, value: 0.775}, {at: 0.216667, value: 0.8175}, {at: 0.233333, value: 0.8535}, {at: 0.25, value: 0.8841}, {at: 0.266667, value: 0.9099}, {at: 0.3, value: 0.9494}, {at: 0.316667, value: 0.9641}, {at: 0.35, value: 0.985}, {at: 0.383333, value: 0.9965}, {at: 0.416667, value: 1}]}
            rotate={[{at: 0, value: 0.1808}, {at: 0.016667, value: 0.7422}, {at: 0.033333, value: 1.7148}, {at: 0.05, value: 3.1315}, {at: 0.066667, value: 5.0273}, {at: 0.083333, value: 7.4393}, {at: 0.1, value: 10.41}, {at: 0.116667, value: 13.96}, {at: 0.133333, value: 18.15}, {at: 0.15, value: 23.01}, {at: 0.166667, value: 28.55}, {at: 0.183333, value: 34.81}, {at: 0.2, value: 41.79}, {at: 0.216667, value: 49.47}, {at: 0.233333, value: 57.83}, {at: 0.25, value: 66.8}, {at: 0.266667, value: 76.31}, {at: 0.283333, value: 86.27}, {at: 0.3, value: 96.56}, {at: 0.316667, value: 107.07}, {at: 0.35, value: 128.26}, {at: 0.366667, value: 138.74}, {at: 0.383333, value: 149.04}, {at: 0.4, value: 159.08}, {at: 0.416667, value: 168.84}]}
            scale={[{at: 0, value: 0.7609}, {at: 0.016667, value: 0.7642}, {at: 0.033333, value: 0.7705}, {at: 0.05, value: 0.7811}, {at: 0.066667, value: 0.7971}, {at: 0.083333, value: 0.8187}, {at: 0.1, value: 0.8434}, {at: 0.116667, value: 0.8666}, {at: 0.133333, value: 0.8863}, {at: 0.15, value: 0.9023}, {at: 0.166667, value: 0.9151}, {at: 0.183333, value: 0.9254}, {at: 0.2, value: 0.9337}, {at: 0.216667, value: 0.9404}, {at: 0.233333, value: 0.9458}, {at: 0.25, value: 0.9501}, {at: 0.266667, value: 0.9534}, {at: 0.3, value: 0.9578}, {at: 0.366667, value: 0.9608}, {at: 0.383333, value: 0.9636}, {at: 0.4, value: 0.9688}, {at: 0.416667, value: 0.977}]}
          >
            <Square id="from" start={-18.35} />
            <Circle id="to" start={-18.35} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={-10000} y={0} />
        </Intersect>
        <Intersect
          id="b"
          x={[{at: 0, value: 134.86}, {at: 0.016667, value: 132.67}, {at: 0.033333, value: 128.37}, {at: 0.05, value: 121.21}, {at: 0.066667, value: 110.37}, {at: 0.083333, value: 95.7}, {at: 0.1, value: 79.03}, {at: 0.116667, value: 63.25}, {at: 0.133333, value: 49.91}, {at: 0.15, value: 39.1}, {at: 0.166667, value: 30.42}, {at: 0.183333, value: 23.43}, {at: 0.2, value: 17.8}, {at: 0.216667, value: 13.26}, {at: 0.233333, value: 9.6139}, {at: 0.25, value: 6.7152}, {at: 0.266667, value: 4.4487}, {at: 0.283333, value: 2.7243}, {at: 0.3, value: 1.4703}, {at: 0.316667, value: 0.6286}, {at: 0.333333, value: 0.1517}, {at: 0.35, value: 0}, {at: 0.366667, value: 0}, {at: 0.416667, value: 0}]}
        >
          <Morph
            id="half"
            progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0065}, {at: 0.033333, value: 0.0285}, {at: 0.05, value: 0.0704}, {at: 0.066667, value: 0.1356}, {at: 0.083333, value: 0.2229}, {at: 0.116667, value: 0.4241}, {at: 0.133333, value: 0.5164}, {at: 0.15, value: 0.5971}, {at: 0.166667, value: 0.6662}, {at: 0.183333, value: 0.725}, {at: 0.2, value: 0.775}, {at: 0.216667, value: 0.8175}, {at: 0.233333, value: 0.8535}, {at: 0.25, value: 0.8841}, {at: 0.266667, value: 0.9099}, {at: 0.3, value: 0.9494}, {at: 0.316667, value: 0.9641}, {at: 0.35, value: 0.985}, {at: 0.383333, value: 0.9965}, {at: 0.416667, value: 1}]}
            rotate={[{at: 0, value: 0.1808}, {at: 0.016667, value: 0.7422}, {at: 0.033333, value: 1.7148}, {at: 0.05, value: 3.1315}, {at: 0.066667, value: 5.0273}, {at: 0.083333, value: 7.4393}, {at: 0.1, value: 10.41}, {at: 0.116667, value: 13.96}, {at: 0.133333, value: 18.15}, {at: 0.15, value: 23.01}, {at: 0.166667, value: 28.55}, {at: 0.183333, value: 34.81}, {at: 0.2, value: 41.79}, {at: 0.216667, value: 49.47}, {at: 0.233333, value: 57.83}, {at: 0.25, value: 66.8}, {at: 0.266667, value: 76.31}, {at: 0.283333, value: 86.27}, {at: 0.3, value: 96.56}, {at: 0.316667, value: 107.07}, {at: 0.35, value: 128.26}, {at: 0.366667, value: 138.74}, {at: 0.383333, value: 149.04}, {at: 0.4, value: 159.08}, {at: 0.416667, value: 168.84}]}
            scale={[{at: 0, value: 0.7609}, {at: 0.016667, value: 0.7642}, {at: 0.033333, value: 0.7705}, {at: 0.05, value: 0.7811}, {at: 0.066667, value: 0.7971}, {at: 0.083333, value: 0.8187}, {at: 0.1, value: 0.8434}, {at: 0.116667, value: 0.8666}, {at: 0.133333, value: 0.8863}, {at: 0.15, value: 0.9023}, {at: 0.166667, value: 0.9151}, {at: 0.183333, value: 0.9254}, {at: 0.2, value: 0.9337}, {at: 0.216667, value: 0.9404}, {at: 0.233333, value: 0.9458}, {at: 0.25, value: 0.9501}, {at: 0.266667, value: 0.9534}, {at: 0.3, value: 0.9578}, {at: 0.366667, value: 0.9608}, {at: 0.383333, value: 0.9636}, {at: 0.4, value: 0.9688}, {at: 0.416667, value: 0.977}]}
          >
            <Square id="from" start={-18.35} />
            <Circle id="to" start={-18.35} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={10000} y={0} />
        </Intersect>
        <Intersect id="bridge">
          <Rect
            id="gap"
            h={2e4}
            w={[{at: 0, value: 269.72}, {at: 0.016667, value: 265.33}, {at: 0.033333, value: 256.74}, {at: 0.05, value: 242.43}, {at: 0.066667, value: 220.73}, {at: 0.083333, value: 191.4}, {at: 0.1, value: 158.06}, {at: 0.116667, value: 126.5}, {at: 0.133333, value: 99.82}, {at: 0.15, value: 78.21}, {at: 0.166667, value: 60.84}, {at: 0.183333, value: 46.87}, {at: 0.2, value: 35.6}, {at: 0.216667, value: 26.52}, {at: 0.233333, value: 19.23}, {at: 0.25, value: 13.43}, {at: 0.266667, value: 8.8974}, {at: 0.283333, value: 5.4485}, {at: 0.3, value: 2.9405}, {at: 0.316667, value: 1.2572}, {at: 0.333333, value: 0.3034}, {at: 0.35, value: 0}, {at: 0.366667, value: 0}, {at: 0.416667, value: 0}]}
          />
          <Union id="slice" scaleX={1000}>
            <Morph
              id="middle"
              progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0065}, {at: 0.033333, value: 0.0285}, {at: 0.05, value: 0.0704}, {at: 0.066667, value: 0.1356}, {at: 0.083333, value: 0.2229}, {at: 0.116667, value: 0.4241}, {at: 0.133333, value: 0.5164}, {at: 0.15, value: 0.5971}, {at: 0.166667, value: 0.6662}, {at: 0.183333, value: 0.725}, {at: 0.2, value: 0.775}, {at: 0.216667, value: 0.8175}, {at: 0.233333, value: 0.8535}, {at: 0.25, value: 0.8841}, {at: 0.266667, value: 0.9099}, {at: 0.3, value: 0.9494}, {at: 0.316667, value: 0.9641}, {at: 0.35, value: 0.985}, {at: 0.383333, value: 0.9965}, {at: 0.416667, value: 1}]}
              rotate={[{at: 0, value: 0.1808}, {at: 0.016667, value: 0.7422}, {at: 0.033333, value: 1.7148}, {at: 0.05, value: 3.1315}, {at: 0.066667, value: 5.0273}, {at: 0.083333, value: 7.4393}, {at: 0.1, value: 10.41}, {at: 0.116667, value: 13.96}, {at: 0.133333, value: 18.15}, {at: 0.15, value: 23.01}, {at: 0.166667, value: 28.55}, {at: 0.183333, value: 34.81}, {at: 0.2, value: 41.79}, {at: 0.216667, value: 49.47}, {at: 0.233333, value: 57.83}, {at: 0.25, value: 66.8}, {at: 0.266667, value: 76.31}, {at: 0.283333, value: 86.27}, {at: 0.3, value: 96.56}, {at: 0.316667, value: 107.07}, {at: 0.35, value: 128.26}, {at: 0.366667, value: 138.74}, {at: 0.383333, value: 149.04}, {at: 0.4, value: 159.08}, {at: 0.416667, value: 168.84}]}
              scale={[{at: 0, value: 0.7609}, {at: 0.016667, value: 0.7642}, {at: 0.033333, value: 0.7705}, {at: 0.05, value: 0.7811}, {at: 0.066667, value: 0.7971}, {at: 0.083333, value: 0.8187}, {at: 0.1, value: 0.8434}, {at: 0.116667, value: 0.8666}, {at: 0.133333, value: 0.8863}, {at: 0.15, value: 0.9023}, {at: 0.166667, value: 0.9151}, {at: 0.183333, value: 0.9254}, {at: 0.2, value: 0.9337}, {at: 0.216667, value: 0.9404}, {at: 0.233333, value: 0.9458}, {at: 0.25, value: 0.9501}, {at: 0.266667, value: 0.9534}, {at: 0.3, value: 0.9578}, {at: 0.366667, value: 0.9608}, {at: 0.383333, value: 0.9636}, {at: 0.4, value: 0.9688}, {at: 0.416667, value: 0.977}]}
            >
              <Square id="from" start={-18.35} />
              <Circle id="to" start={-18.35} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="circle-soft-burst@1127">
      <Morph
        id="shape"
        duration={0.5}
        fill={[{at: 0.003333, value: "rgba(81, 97, 143, 1)"}, {at: 0.02, value: "rgba(80, 96, 143, 1)"}, {at: 0.036667, value: "rgba(80, 96, 142, 1)"}, {at: 0.053333, value: "rgba(79, 95, 141, 1)"}, {at: 0.07, value: "rgba(79, 95, 141, 1)"}, {at: 0.086667, value: "rgba(78, 94, 140, 1)"}, {at: 0.486667, value: "rgba(78, 94, 140, 1)"}]}
        progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0048}, {at: 0.036667, value: 0.0207}, {at: 0.053333, value: 0.0504}, {at: 0.07, value: 0.0967}, {at: 0.086667, value: 0.1607}, {at: 0.103333, value: 0.2397}, {at: 0.136667, value: 0.414}, {at: 0.153333, value: 0.4952}, {at: 0.17, value: 0.568}, {at: 0.186667, value: 0.6319}, {at: 0.203333, value: 0.6877}, {at: 0.22, value: 0.7361}, {at: 0.236667, value: 0.7782}, {at: 0.253333, value: 0.8148}, {at: 0.27, value: 0.8466}, {at: 0.303333, value: 0.898}, {at: 0.32, value: 0.9186}, {at: 0.353333, value: 0.9511}, {at: 0.386667, value: 0.9741}, {at: 0.42, value: 0.9891}, {at: 0.453333, value: 0.9974}, {at: 0.486667, value: 1}]}
        rotate={[{at: 0.003333, value: 178.27}, {at: 0.02, value: 187.36}, {at: 0.036667, value: 196.09}, {at: 0.053333, value: 204.46}, {at: 0.07, value: 212.48}, {at: 0.086667, value: 220.15}, {at: 0.103333, value: 227.48}, {at: 0.12, value: 234.48}, {at: 0.136667, value: 241.16}, {at: 0.153333, value: 247.54}, {at: 0.17, value: 253.63}, {at: 0.186667, value: 259.45}, {at: 0.203333, value: 264.99}, {at: 0.22, value: 270.29}, {at: 0.236667, value: 275.34}, {at: 0.253333, value: 280.16}, {at: 0.27, value: 284.76}, {at: 0.286667, value: 289.14}, {at: 0.303333, value: 293.33}, {at: 0.32, value: 297.33}, {at: 0.336667, value: 301.14}, {at: 0.353333, value: 304.77}, {at: 0.37, value: 308.24}, {at: 0.386667, value: 311.54}, {at: 0.403333, value: 314.69}, {at: 0.42, value: 317.7}, {at: 0.436667, value: 320.56}, {at: 0.453333, value: 323.28}, {at: 0.47, value: 325.87}, {at: 0.486667, value: 328.33}]}
        scale={[{at: 0.003333, value: 0.9889}, {at: 0.02, value: 1.0055}, {at: 0.036667, value: 1.0275}, {at: 0.053333, value: 1.0545}, {at: 0.086667, value: 1.1155}, {at: 0.103333, value: 1.1438}, {at: 0.12, value: 1.1686}, {at: 0.136667, value: 1.19}, {at: 0.153333, value: 1.2082}, {at: 0.17, value: 1.2237}, {at: 0.186667, value: 1.2369}, {at: 0.203333, value: 1.2482}, {at: 0.22, value: 1.2578}, {at: 0.236667, value: 1.2661}, {at: 0.253333, value: 1.2731}, {at: 0.27, value: 1.279}, {at: 0.303333, value: 1.2882}, {at: 0.32, value: 1.2916}, {at: 0.353333, value: 1.2965}, {at: 0.403333, value: 1.2998}, {at: 0.42, value: 1.3}, {at: 0.436667, value: 1.2989}, {at: 0.453333, value: 1.2954}, {at: 0.47, value: 1.2891}, {at: 0.486667, value: 1.2792}]}
        start={18.78}
      >
        <Circle id="from" start={-18.78} />
        <SoftBurst id="to" start={-18.78} />
      </Morph>
    </Group>
    <Group id="soft-burst-circle@1157">
      <Morph
        id="shape"
        duration={0.5167}
        fill="#4e5e8c"
        progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0048}, {at: 0.036667, value: 0.0207}, {at: 0.053333, value: 0.0504}, {at: 0.07, value: 0.0967}, {at: 0.086667, value: 0.1607}, {at: 0.103333, value: 0.2397}, {at: 0.136667, value: 0.414}, {at: 0.153333, value: 0.4952}, {at: 0.17, value: 0.568}, {at: 0.186667, value: 0.6319}, {at: 0.203333, value: 0.6877}, {at: 0.22, value: 0.7361}, {at: 0.236667, value: 0.7782}, {at: 0.253333, value: 0.8148}, {at: 0.27, value: 0.8466}, {at: 0.303333, value: 0.898}, {at: 0.32, value: 0.9186}, {at: 0.353333, value: 0.9511}, {at: 0.386667, value: 0.9741}, {at: 0.42, value: 0.9891}, {at: 0.453333, value: 0.9974}, {at: 0.486667, value: 1}, {at: 0.503333, value: 1}]}
        rotate={[{at: 0.003333, value: 330.68}, {at: 0.02, value: 332.9}, {at: 0.036667, value: 335.01}, {at: 0.053333, value: 337.01}, {at: 0.07, value: 338.91}, {at: 0.086667, value: 340.7}, {at: 0.12, value: 343.99}, {at: 0.136667, value: 345.5}, {at: 0.17, value: 348.25}, {at: 0.203333, value: 350.66}, {at: 0.236667, value: 352.76}, {at: 0.27, value: 354.55}, {at: 0.303333, value: 356.07}, {at: 0.336667, value: 357.32}, {at: 0.37, value: 358.31}, {at: 0.403333, value: 359.07}, {at: 0.436667, value: 359.59}, {at: 0.47, value: 359.9}, {at: 0.503333, value: 360}]}
        scale={[{at: 0.003333, value: 1.2651}, {at: 0.02, value: 1.2458}, {at: 0.036667, value: 1.2204}, {at: 0.053333, value: 1.1881}, {at: 0.07, value: 1.149}, {at: 0.086667, value: 1.1048}, {at: 0.103333, value: 1.0585}, {at: 0.12, value: 1.0135}, {at: 0.136667, value: 0.9721}, {at: 0.153333, value: 0.9353}, {at: 0.17, value: 0.9029}, {at: 0.186667, value: 0.8747}, {at: 0.203333, value: 0.8501}, {at: 0.22, value: 0.8286}, {at: 0.236667, value: 0.8099}, {at: 0.253333, value: 0.7936}, {at: 0.27, value: 0.7793}, {at: 0.286667, value: 0.7668}, {at: 0.303333, value: 0.756}, {at: 0.32, value: 0.7465}, {at: 0.336667, value: 0.7384}, {at: 0.353333, value: 0.7313}, {at: 0.386667, value: 0.7203}, {at: 0.42, value: 0.7127}, {at: 0.453333, value: 0.708}, {at: 0.47, value: 0.7067}, {at: 0.503333, value: 0.7056}]}
        start={19.28}
      >
        <SoftBurst id="from" start={-19.28} />
        <Circle id="to" start={-19.28} />
      </Morph>
    </Group>
    <Group id="circle-circle@1188">
      <Morph
        id="shape"
        duration={6.5667}
        fill="#4e5e8c"
        progress={1}
        rotate={[{at: 0, value: 0.7186}, {at: 0.016667, value: 0}, {at: 6.55, value: 0}]}
        scale={[{at: 0, value: 0.7113}, {at: 0.016667, value: 0.7152}, {at: 0.033333, value: 0.7175}, {at: 0.05, value: 0.7188}, {at: 0.083333, value: 0.7199}, {at: 0.116667, value: 0.72}, {at: 6.55, value: 0.72}]}
        start={19.8}
      >
        <Circle id="from" start={-19.8} />
        <Circle id="to" start={-19.8} />
      </Morph>
    </Group>
    <Group id="circle-soft-burst@1582">
      <Morph
        id="shape"
        duration={0.1333}
        fill="#b0bff4"
        progress={1}
        rotate={0}
        scale={[{at: -0.003333, value: 1.199}, {at: 0.013333, value: 1.2}, {at: 0.113333, value: 1.2}]}
        start={26.37}
      >
        <Circle id="from" start={-26.37} />
        <SoftBurst id="to" start={-26.37} />
      </Morph>
    </Group>
    <Group id="soft-burst-cookie-4@1590">
      <Morph
        id="shape"
        duration={0.6167}
        fill="#b0bff4"
        progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.003}, {at: 0.033333, value: 0.013}, {at: 0.05, value: 0.0312}, {at: 0.066667, value: 0.0592}, {at: 0.083333, value: 0.0982}, {at: 0.1, value: 0.1488}, {at: 0.116667, value: 0.2097}, {at: 0.166667, value: 0.4187}, {at: 0.183333, value: 0.4844}, {at: 0.2, value: 0.5447}, {at: 0.216667, value: 0.5992}, {at: 0.233333, value: 0.6481}, {at: 0.25, value: 0.6919}, {at: 0.266667, value: 0.731}, {at: 0.283333, value: 0.766}, {at: 0.316667, value: 0.825}, {at: 0.35, value: 0.872}, {at: 0.383333, value: 0.9092}, {at: 0.416667, value: 0.9384}, {at: 0.45, value: 0.9607}, {at: 0.483333, value: 0.9773}, {at: 0.516667, value: 0.9889}, {at: 0.55, value: 0.9962}, {at: 0.6, value: 1}]}
        rotate={[{at: 0, value: 0.2378}, {at: 0.016667, value: 0.9717}, {at: 0.033333, value: 2.2338}, {at: 0.05, value: 4.0582}, {at: 0.066667, value: 6.4811}, {at: 0.083333, value: 9.5406}, {at: 0.1, value: 13.28}, {at: 0.116667, value: 17.73}, {at: 0.133333, value: 22.94}, {at: 0.15, value: 28.95}, {at: 0.166667, value: 35.8}, {at: 0.183333, value: 43.53}, {at: 0.2, value: 52.17}, {at: 0.216667, value: 61.74}, {at: 0.233333, value: 72.25}, {at: 0.25, value: 83.72}, {at: 0.266667, value: 96.11}, {at: 0.283333, value: 109.41}, {at: 0.3, value: 123.56}, {at: 0.316667, value: 138.48}, {at: 0.333333, value: 154.09}, {at: 0.35, value: 170.28}, {at: 0.366667, value: 186.92}, {at: 0.383333, value: 203.89}, {at: 0.433333, value: 255.53}, {at: 0.45, value: 272.61}, {at: 0.466667, value: 289.47}, {at: 0.483333, value: 306.03}, {at: 0.5, value: 322.23}, {at: 0.516667, value: 338.04}, {at: 0.533333, value: 353.42}, {at: 0.55, value: 368.34}, {at: 0.566667, value: 382.8}, {at: 0.583333, value: 396.78}, {at: 0.6, value: 410.3}]}
        scale={[{at: 0, value: 1.2012}, {at: 0.016667, value: 1.205}, {at: 0.033333, value: 1.2117}, {at: 0.05, value: 1.222}, {at: 0.066667, value: 1.2364}, {at: 0.083333, value: 1.2556}, {at: 0.1, value: 1.2804}, {at: 0.116667, value: 1.3117}, {at: 0.133333, value: 1.3503}, {at: 0.15, value: 1.3968}, {at: 0.166667, value: 1.4507}, {at: 0.183333, value: 1.5105}, {at: 0.216667, value: 1.6367}, {at: 0.233333, value: 1.697}, {at: 0.25, value: 1.753}, {at: 0.266667, value: 1.804}, {at: 0.283333, value: 1.8498}, {at: 0.3, value: 1.8909}, {at: 0.316667, value: 1.9276}, {at: 0.333333, value: 1.9604}, {at: 0.35, value: 1.9898}, {at: 0.366667, value: 2.0161}, {at: 0.383333, value: 2.0396}, {at: 0.4, value: 2.0607}, {at: 0.416667, value: 2.0796}, {at: 0.433333, value: 2.0965}, {at: 0.45, value: 2.1116}, {at: 0.466667, value: 2.1251}, {at: 0.483333, value: 2.1371}, {at: 0.5, value: 2.1478}, {at: 0.516667, value: 2.1572}, {at: 0.533333, value: 2.1655}, {at: 0.566667, value: 2.1789}, {at: 0.6, value: 2.1886}]}
        start={26.5}
      >
        <SoftBurst id="from" start={-26.5} />
        <Cookie4 id="to" start={-26.5} />
      </Morph>
    </Group>
    <Group id="cookie-4-cookie-9@1627">
      <Morph
        id="shape"
        duration={0.6333}
        fill="#b0bff4"
        progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.003}, {at: 0.03, value: 0.013}, {at: 0.046667, value: 0.0312}, {at: 0.063333, value: 0.0592}, {at: 0.08, value: 0.0982}, {at: 0.096667, value: 0.1488}, {at: 0.113333, value: 0.2097}, {at: 0.163333, value: 0.4187}, {at: 0.18, value: 0.4844}, {at: 0.196667, value: 0.5447}, {at: 0.213333, value: 0.5992}, {at: 0.23, value: 0.6481}, {at: 0.246667, value: 0.6919}, {at: 0.263333, value: 0.731}, {at: 0.28, value: 0.766}, {at: 0.313333, value: 0.825}, {at: 0.346667, value: 0.872}, {at: 0.38, value: 0.9092}, {at: 0.413333, value: 0.9384}, {at: 0.446667, value: 0.9607}, {at: 0.48, value: 0.9773}, {at: 0.513333, value: 0.9889}, {at: 0.546667, value: 0.9962}, {at: 0.596667, value: 1}, {at: 0.613333, value: 1}]}
        rotate={[{at: -0.003333, value: 423.34}, {at: 0.013333, value: 435.92}, {at: 0.03, value: 448.05}, {at: 0.046667, value: 459.74}, {at: 0.063333, value: 470.99}, {at: 0.08, value: 481.84}, {at: 0.096667, value: 492.28}, {at: 0.113333, value: 502.33}, {at: 0.13, value: 512}, {at: 0.146667, value: 521.32}, {at: 0.163333, value: 530.29}, {at: 0.18, value: 538.92}, {at: 0.196667, value: 547.23}, {at: 0.213333, value: 555.23}, {at: 0.23, value: 562.93}, {at: 0.246667, value: 570.34}, {at: 0.263333, value: 577.48}, {at: 0.28, value: 584.35}, {at: 0.296667, value: 590.96}, {at: 0.313333, value: 597.32}, {at: 0.33, value: 603.45}, {at: 0.346667, value: 609.34}, {at: 0.363333, value: 615.01}, {at: 0.38, value: 620.46}, {at: 0.396667, value: 625.71}, {at: 0.413333, value: 630.75}, {at: 0.43, value: 635.61}, {at: 0.446667, value: 640.27}, {at: 0.463333, value: 644.75}, {at: 0.48, value: 649.05}, {at: 0.496667, value: 653.18}, {at: 0.513333, value: 657.15}, {at: 0.53, value: 660.96}, {at: 0.546667, value: 664.61}, {at: 0.563333, value: 668.11}, {at: 0.58, value: 671.46}, {at: 0.596667, value: 674.67}, {at: 0.613333, value: 677.74}]}
        scale={[{at: -0.003333, value: 2.1923}, {at: 0.013333, value: 2.1951}, {at: 0.046667, value: 2.1988}, {at: 0.113333, value: 2.2009}, {at: 0.146667, value: 2.2037}, {at: 0.163333, value: 2.206}, {at: 0.196667, value: 2.2127}, {at: 0.213333, value: 2.2172}, {at: 0.23, value: 2.2226}, {at: 0.246667, value: 2.2291}, {at: 0.263333, value: 2.2367}, {at: 0.28, value: 2.2455}, {at: 0.296667, value: 2.2557}, {at: 0.313333, value: 2.2673}, {at: 0.33, value: 2.2803}, {at: 0.346667, value: 2.2946}, {at: 0.38, value: 2.3266}, {at: 0.446667, value: 2.3937}, {at: 0.48, value: 2.4239}, {at: 0.496667, value: 2.4376}, {at: 0.513333, value: 2.4504}, {at: 0.546667, value: 2.4734}, {at: 0.58, value: 2.4932}, {at: 0.613333, value: 2.5102}]}
        start={27.12}
      >
        <Cookie4 id="from" start={-27.12} />
        <Cookie9 id="to" start={-27.12} />
      </Morph>
    </Group>
    <Group id="cookie-9-sunny@1665">
      <Morph
        id="shape"
        duration={0.5333}
        fill="#b0bff4"
        progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0041}, {at: 0.033333, value: 0.0179}, {at: 0.05, value: 0.0434}, {at: 0.066667, value: 0.0831}, {at: 0.083333, value: 0.1381}, {at: 0.1, value: 0.2076}, {at: 0.15, value: 0.4489}, {at: 0.166667, value: 0.522}, {at: 0.183333, value: 0.5874}, {at: 0.2, value: 0.6451}, {at: 0.216667, value: 0.6959}, {at: 0.233333, value: 0.7404}, {at: 0.25, value: 0.7794}, {at: 0.266667, value: 0.8137}, {at: 0.283333, value: 0.8437}, {at: 0.316667, value: 0.8929}, {at: 0.35, value: 0.9302}, {at: 0.383333, value: 0.9578}, {at: 0.416667, value: 0.9775}, {at: 0.45, value: 0.9905}, {at: 0.483333, value: 0.9977}, {at: 0.516667, value: 1}]}
        rotate={[{at: 0, value: 680.67}, {at: 0.016667, value: 683.47}, {at: 0.033333, value: 686.15}, {at: 0.05, value: 688.7}, {at: 0.066667, value: 691.13}, {at: 0.083333, value: 693.44}, {at: 0.1, value: 695.64}, {at: 0.116667, value: 697.72}, {at: 0.133333, value: 699.7}, {at: 0.15, value: 701.56}, {at: 0.166667, value: 703.33}, {at: 0.183333, value: 704.99}, {at: 0.216667, value: 708.02}, {at: 0.25, value: 710.66}, {at: 0.283333, value: 712.95}, {at: 0.316667, value: 714.89}, {at: 0.35, value: 716.49}, {at: 0.383333, value: 717.78}, {at: 0.416667, value: 718.76}, {at: 0.45, value: 719.45}, {at: 0.483333, value: 719.85}, {at: 0.516667, value: 719.99}]}
        scale={[{at: 0, value: 2.5178}, {at: 0.05, value: 2.5375}, {at: 0.1, value: 2.5533}, {at: 0.15, value: 2.5659}, {at: 0.183333, value: 2.5728}, {at: 0.216667, value: 2.5787}, {at: 0.283333, value: 2.5879}, {at: 0.35, value: 2.5942}, {at: 0.433333, value: 2.5986}, {at: 0.516667, value: 2.6}]}
        start={27.75}
      >
        <Cookie9 id="from" start={-27.75} />
        <Sunny id="to" start={-27.75} />
      </Morph>
    </Group>
    <Group id="circle-sunny@1697">
      <Morph id="shape" duration={1.5667} fill="#b0bff4" progress={1} rotate={-0.0091} scale={2.6} start={28.28}>
        <Circle id="from" start={-28.28} />
        <Sunny id="to" start={-28.28} />
      </Morph>
    </Group>
    <Group id="sunny-circle@1791">
      <Morph
        id="shape"
        duration={1.5}
        fill={[{at: 0, value: "rgba(176, 191, 244, 1)"}, {at: 0.033333, value: "rgba(171, 186, 239, 1)"}, {at: 0.05, value: "rgba(166, 181, 233, 1)"}, {at: 0.066667, value: "rgba(158, 173, 225, 1)"}, {at: 0.083333, value: "rgba(147, 163, 213, 1)"}, {at: 0.116667, value: "rgba(124, 139, 189, 1)"}, {at: 0.133333, value: "rgba(114, 130, 178, 1)"}, {at: 0.15, value: "rgba(106, 122, 170, 1)"}, {at: 0.166667, value: "rgba(100, 116, 163, 1)"}, {at: 0.2, value: "rgba(91, 107, 154, 1)"}, {at: 0.216667, value: "rgba(88, 103, 150, 1)"}, {at: 0.233333, value: "rgba(85, 101, 147, 1)"}, {at: 0.266667, value: "rgba(81, 97, 143, 1)"}, {at: 0.316667, value: "rgba(78, 94, 140, 1)"}, {at: 1.483333, value: "rgba(78, 94, 140, 1)"}]}
        progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0147}, {at: 0.033333, value: 0.0674}, {at: 0.05, value: 0.1693}, {at: 0.066667, value: 0.3113}, {at: 0.083333, value: 0.458}, {at: 0.1, value: 0.5838}, {at: 0.116667, value: 0.6846}, {at: 0.133333, value: 0.7641}, {at: 0.15, value: 0.8266}, {at: 0.166667, value: 0.8757}, {at: 0.183333, value: 0.914}, {at: 0.2, value: 0.9435}, {at: 0.216667, value: 0.9657}, {at: 0.233333, value: 0.9816}, {at: 0.25, value: 0.9922}, {at: 0.266667, value: 0.9981}, {at: 0.283333, value: 1}, {at: 1.483333, value: 1}]}
        scale={[{at: 0, value: 2.5853}, {at: 0.016667, value: 2.5331}, {at: 0.033333, value: 2.4264}, {at: 0.05, value: 2.2427}, {at: 0.066667, value: 1.9734}, {at: 0.083333, value: 1.6672}, {at: 0.1, value: 1.3956}, {at: 0.116667, value: 1.1817}, {at: 0.133333, value: 1.0179}, {at: 0.15, value: 0.8923}, {at: 0.166667, value: 0.7957}, {at: 0.183333, value: 0.7216}, {at: 0.2, value: 0.6654}, {at: 0.216667, value: 0.6237}, {at: 0.233333, value: 0.5939}, {at: 0.25, value: 0.5744}, {at: 0.266667, value: 0.5634}, {at: 0.283333, value: 0.56}, {at: 0.366667, value: 0.5619}, {at: 0.433333, value: 0.5669}, {at: 0.483333, value: 0.5736}, {at: 0.533333, value: 0.5838}, {at: 0.583333, value: 0.5979}, {at: 0.7, value: 0.6389}, {at: 0.733333, value: 0.6496}, {at: 0.766667, value: 0.6591}, {at: 0.8, value: 0.6674}, {at: 0.833333, value: 0.6748}, {at: 0.866667, value: 0.6812}, {at: 0.916667, value: 0.6893}, {at: 0.966667, value: 0.696}, {at: 1.033333, value: 0.7031}, {at: 1.1, value: 0.7085}, {at: 1.166667, value: 0.7127}, {at: 1.233333, value: 0.7157}, {at: 1.316667, value: 0.7182}, {at: 1.483333, value: 0.72}]}
        start={29.85}
      >
        <Sunny id="from" start={-29.85} />
        <Circle id="to" start={-29.85} />
      </Morph>
    </Group>
    <Group id="circle-circle@1881">
      <Morph id="shape" duration={4.55} fill="#4e5e8c" progress={1} scale={0.72} start={31.35}>
        <Circle id="from" start={-31.35} />
        <Circle id="to" start={-31.35} />
      </Morph>
    </Group>
    <Group id="pill-pill@2154">
      <Union id="shape" duration={0.1333} fill="#4e5e8c" start={35.9}>
        <Intersect id="a" y={[{at: 0, value: -126.75}, {at: 0.016667, value: -127}, {at: 0.116667, value: -127}]}>
          <Morph
            id="half"
            progress={1}
            scale={[{at: 0, value: 0.0613}, {at: 0.016667, value: 0.06}, {at: 0.116667, value: 0.06}]}
          >
            <Pill id="from" start={-35.9} />
            <Pill id="to" start={-35.9} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={0} y={-10000} />
        </Intersect>
        <Intersect id="b" y={[{at: 0, value: 126.75}, {at: 0.016667, value: 127}, {at: 0.116667, value: 127}]}>
          <Morph
            id="half"
            progress={1}
            scale={[{at: 0, value: 0.0613}, {at: 0.016667, value: 0.06}, {at: 0.116667, value: 0.06}]}
          >
            <Pill id="from" start={-35.9} />
            <Pill id="to" start={-35.9} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={0} y={10000} />
        </Intersect>
        <Intersect id="bridge">
          <Rect id="gap" h={[{at: 0, value: 253.49}, {at: 0.016667, value: 254}, {at: 0.116667, value: 254}]} w={2e4} />
          <Union id="slice" scaleY={1000}>
            <Morph
              id="middle"
              progress={1}
              scale={[{at: 0, value: 0.0613}, {at: 0.016667, value: 0.06}, {at: 0.116667, value: 0.06}]}
            >
              <Pill id="from" start={-35.9} />
              <Pill id="to" start={-35.9} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="pill-circle@2162">
      <Union
        id="shape"
        duration={0.4667}
        fill={[{at: 0.003333, value: "rgba(78, 94, 140, 1)"}, {at: 0.02, value: "rgba(78, 94, 140, 1)"}, {at: 0.036667, value: "rgba(79, 95, 141, 1)"}, {at: 0.053333, value: "rgba(79, 95, 141, 1)"}, {at: 0.12, value: "rgba(83, 99, 145, 1)"}, {at: 0.136667, value: "rgba(84, 100, 147, 1)"}, {at: 0.17, value: "rgba(89, 104, 151, 1)"}, {at: 0.186667, value: "rgba(91, 107, 154, 1)"}, {at: 0.203333, value: "rgba(94, 110, 157, 1)"}, {at: 0.22, value: "rgba(97, 113, 161, 1)"}, {at: 0.27, value: "rgba(110, 125, 173, 1)"}, {at: 0.32, value: "rgba(123, 138, 188, 1)"}, {at: 0.336667, value: "rgba(127, 143, 192, 1)"}, {at: 0.37, value: "rgba(135, 150, 200, 1)"}, {at: 0.386667, value: "rgba(138, 154, 204, 1)"}, {at: 0.453333, value: "rgba(150, 165, 216, 1)"}]}
        start={36.03}
      >
        <Intersect
          id="a"
          y={[{at: 0.003333, value: -126.69}, {at: 0.02, value: -125.65}, {at: 0.036667, value: -123.72}, {at: 0.053333, value: -120.66}, {at: 0.07, value: -116.19}, {at: 0.086667, value: -109.99}, {at: 0.103333, value: -101.8}, {at: 0.12, value: -91.69}, {at: 0.153333, value: -68.93}, {at: 0.17, value: -58.36}, {at: 0.186667, value: -49.07}, {at: 0.203333, value: -41.09}, {at: 0.22, value: -34.29}, {at: 0.236667, value: -28.5}, {at: 0.253333, value: -23.57}, {at: 0.27, value: -19.35}, {at: 0.286667, value: -15.75}, {at: 0.303333, value: -12.68}, {at: 0.32, value: -10.06}, {at: 0.336667, value: -7.8428}, {at: 0.353333, value: -5.9751}, {at: 0.37, value: -4.4189}, {at: 0.386667, value: -3.141}, {at: 0.403333, value: -2.1135}, {at: 0.42, value: -1.3123}, {at: 0.436667, value: -0.7171}, {at: 0.453333, value: -0.3099}]}
        >
          <Morph
            id="half"
            progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0048}, {at: 0.036667, value: 0.0207}, {at: 0.053333, value: 0.0504}, {at: 0.07, value: 0.0967}, {at: 0.086667, value: 0.1607}, {at: 0.103333, value: 0.2397}, {at: 0.136667, value: 0.414}, {at: 0.153333, value: 0.4952}, {at: 0.17, value: 0.568}, {at: 0.186667, value: 0.6319}, {at: 0.203333, value: 0.6877}, {at: 0.22, value: 0.7361}, {at: 0.236667, value: 0.7782}, {at: 0.253333, value: 0.8148}, {at: 0.27, value: 0.8466}, {at: 0.286667, value: 0.8742}, {at: 0.303333, value: 0.898}, {at: 0.336667, value: 0.9362}, {at: 0.353333, value: 0.9511}, {at: 0.386667, value: 0.9741}, {at: 0.42, value: 0.9891}, {at: 0.453333, value: 0.9974}]}
            rotate={[{at: 0.003333, value: 0.1363}, {at: 0.02, value: 0.5579}, {at: 0.036667, value: 1.2844}, {at: 0.053333, value: 2.3371}, {at: 0.07, value: 3.7384}, {at: 0.086667, value: 5.5119}, {at: 0.103333, value: 7.6823}, {at: 0.12, value: 10.27}, {at: 0.136667, value: 13.32}, {at: 0.153333, value: 16.83}, {at: 0.17, value: 20.84}, {at: 0.186667, value: 25.36}, {at: 0.203333, value: 30.42}, {at: 0.22, value: 36.01}, {at: 0.236667, value: 42.15}, {at: 0.253333, value: 48.83}, {at: 0.27, value: 56.01}, {at: 0.286667, value: 63.68}, {at: 0.303333, value: 71.77}, {at: 0.32, value: 80.24}, {at: 0.336667, value: 89.02}, {at: 0.353333, value: 98.02}, {at: 0.37, value: 107.16}, {at: 0.42, value: 134.76}, {at: 0.436667, value: 143.8}, {at: 0.453333, value: 152.67}]}
            scale={[{at: 0.003333, value: 0.0673}, {at: 0.02, value: 0.0913}, {at: 0.036667, value: 0.136}, {at: 0.053333, value: 0.2068}, {at: 0.07, value: 0.3102}, {at: 0.086667, value: 0.4538}, {at: 0.103333, value: 0.6435}, {at: 0.12, value: 0.8775}, {at: 0.136667, value: 1.1398}, {at: 0.153333, value: 1.4043}, {at: 0.17, value: 1.6489}, {at: 0.186667, value: 1.864}, {at: 0.203333, value: 2.0487}, {at: 0.22, value: 2.2061}, {at: 0.236667, value: 2.3402}, {at: 0.253333, value: 2.4544}, {at: 0.27, value: 2.552}, {at: 0.286667, value: 2.6353}, {at: 0.303333, value: 2.7065}, {at: 0.32, value: 2.7671}, {at: 0.336667, value: 2.8184}, {at: 0.353333, value: 2.8617}, {at: 0.37, value: 2.8977}, {at: 0.386667, value: 2.9273}, {at: 0.403333, value: 2.9511}, {at: 0.42, value: 2.9696}, {at: 0.436667, value: 2.9834}, {at: 0.453333, value: 2.9928}]}
          >
            <Pill id="from" start={-36.03} />
            <Circle id="to" start={-36.03} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={0} y={-10000} />
        </Intersect>
        <Intersect
          id="b"
          y={[{at: 0.003333, value: 126.69}, {at: 0.02, value: 125.65}, {at: 0.036667, value: 123.72}, {at: 0.053333, value: 120.66}, {at: 0.07, value: 116.19}, {at: 0.086667, value: 109.99}, {at: 0.103333, value: 101.8}, {at: 0.12, value: 91.69}, {at: 0.153333, value: 68.93}, {at: 0.17, value: 58.36}, {at: 0.186667, value: 49.07}, {at: 0.203333, value: 41.09}, {at: 0.22, value: 34.29}, {at: 0.236667, value: 28.5}, {at: 0.253333, value: 23.57}, {at: 0.27, value: 19.35}, {at: 0.286667, value: 15.75}, {at: 0.303333, value: 12.68}, {at: 0.32, value: 10.06}, {at: 0.336667, value: 7.8428}, {at: 0.353333, value: 5.9751}, {at: 0.37, value: 4.4189}, {at: 0.386667, value: 3.141}, {at: 0.403333, value: 2.1135}, {at: 0.42, value: 1.3123}, {at: 0.436667, value: 0.7171}, {at: 0.453333, value: 0.3099}]}
        >
          <Morph
            id="half"
            progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0048}, {at: 0.036667, value: 0.0207}, {at: 0.053333, value: 0.0504}, {at: 0.07, value: 0.0967}, {at: 0.086667, value: 0.1607}, {at: 0.103333, value: 0.2397}, {at: 0.136667, value: 0.414}, {at: 0.153333, value: 0.4952}, {at: 0.17, value: 0.568}, {at: 0.186667, value: 0.6319}, {at: 0.203333, value: 0.6877}, {at: 0.22, value: 0.7361}, {at: 0.236667, value: 0.7782}, {at: 0.253333, value: 0.8148}, {at: 0.27, value: 0.8466}, {at: 0.286667, value: 0.8742}, {at: 0.303333, value: 0.898}, {at: 0.336667, value: 0.9362}, {at: 0.353333, value: 0.9511}, {at: 0.386667, value: 0.9741}, {at: 0.42, value: 0.9891}, {at: 0.453333, value: 0.9974}]}
            rotate={[{at: 0.003333, value: 0.1363}, {at: 0.02, value: 0.5579}, {at: 0.036667, value: 1.2844}, {at: 0.053333, value: 2.3371}, {at: 0.07, value: 3.7384}, {at: 0.086667, value: 5.5119}, {at: 0.103333, value: 7.6823}, {at: 0.12, value: 10.27}, {at: 0.136667, value: 13.32}, {at: 0.153333, value: 16.83}, {at: 0.17, value: 20.84}, {at: 0.186667, value: 25.36}, {at: 0.203333, value: 30.42}, {at: 0.22, value: 36.01}, {at: 0.236667, value: 42.15}, {at: 0.253333, value: 48.83}, {at: 0.27, value: 56.01}, {at: 0.286667, value: 63.68}, {at: 0.303333, value: 71.77}, {at: 0.32, value: 80.24}, {at: 0.336667, value: 89.02}, {at: 0.353333, value: 98.02}, {at: 0.37, value: 107.16}, {at: 0.42, value: 134.76}, {at: 0.436667, value: 143.8}, {at: 0.453333, value: 152.67}]}
            scale={[{at: 0.003333, value: 0.0673}, {at: 0.02, value: 0.0913}, {at: 0.036667, value: 0.136}, {at: 0.053333, value: 0.2068}, {at: 0.07, value: 0.3102}, {at: 0.086667, value: 0.4538}, {at: 0.103333, value: 0.6435}, {at: 0.12, value: 0.8775}, {at: 0.136667, value: 1.1398}, {at: 0.153333, value: 1.4043}, {at: 0.17, value: 1.6489}, {at: 0.186667, value: 1.864}, {at: 0.203333, value: 2.0487}, {at: 0.22, value: 2.2061}, {at: 0.236667, value: 2.3402}, {at: 0.253333, value: 2.4544}, {at: 0.27, value: 2.552}, {at: 0.286667, value: 2.6353}, {at: 0.303333, value: 2.7065}, {at: 0.32, value: 2.7671}, {at: 0.336667, value: 2.8184}, {at: 0.353333, value: 2.8617}, {at: 0.37, value: 2.8977}, {at: 0.386667, value: 2.9273}, {at: 0.403333, value: 2.9511}, {at: 0.42, value: 2.9696}, {at: 0.436667, value: 2.9834}, {at: 0.453333, value: 2.9928}]}
          >
            <Pill id="from" start={-36.03} />
            <Circle id="to" start={-36.03} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={0} y={10000} />
        </Intersect>
        <Intersect id="bridge">
          <Rect
            id="gap"
            h={[{at: 0.003333, value: 253.37}, {at: 0.02, value: 251.3}, {at: 0.036667, value: 247.43}, {at: 0.053333, value: 241.32}, {at: 0.07, value: 232.38}, {at: 0.086667, value: 219.98}, {at: 0.103333, value: 203.59}, {at: 0.12, value: 183.37}, {at: 0.136667, value: 160.71}, {at: 0.153333, value: 137.86}, {at: 0.17, value: 116.72}, {at: 0.186667, value: 98.15}, {at: 0.203333, value: 82.19}, {at: 0.22, value: 68.59}, {at: 0.236667, value: 57.01}, {at: 0.253333, value: 47.13}, {at: 0.27, value: 38.71}, {at: 0.286667, value: 31.5}, {at: 0.303333, value: 25.36}, {at: 0.32, value: 20.12}, {at: 0.336667, value: 15.69}, {at: 0.353333, value: 11.95}, {at: 0.37, value: 8.8378}, {at: 0.386667, value: 6.2821}, {at: 0.403333, value: 4.2269}, {at: 0.42, value: 2.6246}, {at: 0.436667, value: 1.4341}, {at: 0.453333, value: 0.6198}]}
            w={2e4}
          />
          <Union id="slice" scaleY={1000}>
            <Morph
              id="middle"
              progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0048}, {at: 0.036667, value: 0.0207}, {at: 0.053333, value: 0.0504}, {at: 0.07, value: 0.0967}, {at: 0.086667, value: 0.1607}, {at: 0.103333, value: 0.2397}, {at: 0.136667, value: 0.414}, {at: 0.153333, value: 0.4952}, {at: 0.17, value: 0.568}, {at: 0.186667, value: 0.6319}, {at: 0.203333, value: 0.6877}, {at: 0.22, value: 0.7361}, {at: 0.236667, value: 0.7782}, {at: 0.253333, value: 0.8148}, {at: 0.27, value: 0.8466}, {at: 0.286667, value: 0.8742}, {at: 0.303333, value: 0.898}, {at: 0.336667, value: 0.9362}, {at: 0.353333, value: 0.9511}, {at: 0.386667, value: 0.9741}, {at: 0.42, value: 0.9891}, {at: 0.453333, value: 0.9974}]}
              rotate={[{at: 0.003333, value: 0.1363}, {at: 0.02, value: 0.5579}, {at: 0.036667, value: 1.2844}, {at: 0.053333, value: 2.3371}, {at: 0.07, value: 3.7384}, {at: 0.086667, value: 5.5119}, {at: 0.103333, value: 7.6823}, {at: 0.12, value: 10.27}, {at: 0.136667, value: 13.32}, {at: 0.153333, value: 16.83}, {at: 0.17, value: 20.84}, {at: 0.186667, value: 25.36}, {at: 0.203333, value: 30.42}, {at: 0.22, value: 36.01}, {at: 0.236667, value: 42.15}, {at: 0.253333, value: 48.83}, {at: 0.27, value: 56.01}, {at: 0.286667, value: 63.68}, {at: 0.303333, value: 71.77}, {at: 0.32, value: 80.24}, {at: 0.336667, value: 89.02}, {at: 0.353333, value: 98.02}, {at: 0.37, value: 107.16}, {at: 0.42, value: 134.76}, {at: 0.436667, value: 143.8}, {at: 0.453333, value: 152.67}]}
              scale={[{at: 0.003333, value: 0.0673}, {at: 0.02, value: 0.0913}, {at: 0.036667, value: 0.136}, {at: 0.053333, value: 0.2068}, {at: 0.07, value: 0.3102}, {at: 0.086667, value: 0.4538}, {at: 0.103333, value: 0.6435}, {at: 0.12, value: 0.8775}, {at: 0.136667, value: 1.1398}, {at: 0.153333, value: 1.4043}, {at: 0.17, value: 1.6489}, {at: 0.186667, value: 1.864}, {at: 0.203333, value: 2.0487}, {at: 0.22, value: 2.2061}, {at: 0.236667, value: 2.3402}, {at: 0.253333, value: 2.4544}, {at: 0.27, value: 2.552}, {at: 0.286667, value: 2.6353}, {at: 0.303333, value: 2.7065}, {at: 0.32, value: 2.7671}, {at: 0.336667, value: 2.8184}, {at: 0.353333, value: 2.8617}, {at: 0.37, value: 2.8977}, {at: 0.386667, value: 2.9273}, {at: 0.403333, value: 2.9511}, {at: 0.42, value: 2.9696}, {at: 0.436667, value: 2.9834}, {at: 0.453333, value: 2.9928}]}
            >
              <Pill id="from" start={-36.03} />
              <Circle id="to" start={-36.03} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="pill-circle@2190">
      <Morph
        id="shape"
        duration={0.0333}
        fill={[{at: 0, value: "rgba(152, 167, 218, 1)"}, {at: 0.016667, value: "rgba(154, 169, 221, 1)"}]}
        progress={[{at: 0, value: 0.9994}, {at: 0.016667, value: 1}]}
        rotate={[{at: 0, value: 161.34}, {at: 0.016667, value: 169.79}]}
        scale={[{at: 0, value: 2.9983}, {at: 0.016667, value: 3}]}
        start={36.5}
      >
        <Pill id="from" start={-36.5} />
        <Circle id="to" start={-36.5} />
      </Morph>
    </Group>
    <Group id="circle-sunny@2192">
      <Morph
        id="shape"
        duration={2.6833}
        fill={[{at: 0.003333, value: "rgba(156, 171, 223, 1)"}, {at: 0.07, value: "rgba(163, 178, 230, 1)"}, {at: 0.186667, value: "rgba(170, 185, 238, 1)"}, {at: 0.203333, value: "rgba(171, 186, 238, 1)"}, {at: 0.22, value: "rgba(171, 186, 239, 1)"}, {at: 0.236667, value: "rgba(172, 187, 240, 1)"}, {at: 0.253333, value: "rgba(173, 188, 240, 1)"}, {at: 0.27, value: "rgba(173, 188, 241, 1)"}, {at: 0.286667, value: "rgba(174, 189, 241, 1)"}, {at: 0.303333, value: "rgba(174, 189, 242, 1)"}, {at: 0.32, value: "rgba(174, 189, 242, 1)"}, {at: 0.336667, value: "rgba(175, 190, 243, 1)"}, {at: 0.386667, value: "rgba(175, 190, 243, 1)"}, {at: 0.403333, value: "rgba(176, 191, 244, 1)"}, {at: 2.67, value: "rgba(176, 191, 244, 1)"}]}
        progress={[{at: 0.003333, value: 0.002}, {at: 0.036667, value: 0.0033}, {at: 0.07, value: 0.0142}, {at: 0.086667, value: 0.023}, {at: 0.12, value: 0.0483}, {at: 0.153333, value: 0.0851}, {at: 0.186667, value: 0.1345}, {at: 0.22, value: 0.1957}, {at: 0.253333, value: 0.2657}, {at: 0.336667, value: 0.4479}, {at: 0.386667, value: 0.5447}, {at: 0.42, value: 0.6014}, {at: 0.453333, value: 0.6522}, {at: 0.503333, value: 0.7179}, {at: 0.553333, value: 0.773}, {at: 0.603333, value: 0.8192}, {at: 0.653333, value: 0.8578}, {at: 0.72, value: 0.8996}, {at: 0.786667, value: 0.9321}, {at: 0.853333, value: 0.9568}, {at: 0.92, value: 0.9751}, {at: 1.003333, value: 0.9903}, {at: 1.07, value: 0.9971}, {at: 1.153333, value: 1}, {at: 2.67, value: 1}]}
        rotate={[{at: 0.003333, value: 177.98}, {at: 0.02, value: 185.91}, {at: 0.036667, value: 193.58}, {at: 0.053333, value: 200.97}, {at: 0.07, value: 208.1}, {at: 0.086667, value: 214.96}, {at: 0.103333, value: 221.55}, {at: 0.12, value: 227.89}, {at: 0.136667, value: 233.98}, {at: 0.153333, value: 239.84}, {at: 0.17, value: 245.46}, {at: 0.186667, value: 250.85}, {at: 0.203333, value: 256.04}, {at: 0.22, value: 261.01}, {at: 0.236667, value: 265.79}, {at: 0.253333, value: 270.37}, {at: 0.27, value: 274.78}, {at: 0.286667, value: 279.01}, {at: 0.303333, value: 283.06}, {at: 0.32, value: 286.96}, {at: 0.336667, value: 290.7}, {at: 0.353333, value: 294.29}, {at: 0.37, value: 297.74}, {at: 0.386667, value: 301.05}, {at: 0.403333, value: 304.22}, {at: 0.42, value: 307.27}, {at: 0.436667, value: 310.19}, {at: 0.453333, value: 313}, {at: 0.47, value: 315.69}, {at: 0.486667, value: 318.26}, {at: 0.503333, value: 320.74}, {at: 0.536667, value: 325.37}, {at: 0.57, value: 329.62}, {at: 0.586667, value: 331.61}, {at: 0.62, value: 335.32}, {at: 0.653333, value: 338.71}, {at: 0.67, value: 340.28}, {at: 0.703333, value: 343.21}, {at: 0.736667, value: 345.85}, {at: 0.753333, value: 347.07}, {at: 0.786667, value: 349.31}, {at: 0.82, value: 351.31}, {at: 0.836667, value: 352.22}, {at: 0.87, value: 353.86}, {at: 0.886667, value: 354.6}, {at: 0.92, value: 355.93}, {at: 0.97, value: 357.54}, {at: 1.003333, value: 358.37}, {at: 1.053333, value: 359.28}, {at: 1.103333, value: 359.81}, {at: 1.153333, value: 359.99}, {at: 1.17, value: -0.0096}, {at: 1.32, value: 0}, {at: 2.67, value: 0}]}
        scale={[{at: 0.003333, value: 2.9998}, {at: 0.036667, value: 2.9983}, {at: 0.07, value: 2.9951}, {at: 0.103333, value: 2.9897}, {at: 0.12, value: 2.986}, {at: 0.153333, value: 2.9765}, {at: 0.17, value: 2.9705}, {at: 0.186667, value: 2.9635}, {at: 0.203333, value: 2.9555}, {at: 0.22, value: 2.9464}, {at: 0.236667, value: 2.9362}, {at: 0.253333, value: 2.9247}, {at: 0.27, value: 2.9121}, {at: 0.303333, value: 2.8838}, {at: 0.386667, value: 2.8072}, {at: 0.42, value: 2.7794}, {at: 0.453333, value: 2.7546}, {at: 0.486667, value: 2.7328}, {at: 0.503333, value: 2.723}, {at: 0.536667, value: 2.7052}, {at: 0.57, value: 2.6898}, {at: 0.62, value: 2.6702}, {at: 0.67, value: 2.6543}, {at: 0.703333, value: 2.6453}, {at: 0.736667, value: 2.6374}, {at: 0.786667, value: 2.6276}, {at: 0.853333, value: 2.6173}, {at: 0.92, value: 2.6099}, {at: 0.986667, value: 2.6048}, {at: 1.07, value: 2.6011}, {at: 1.153333, value: 2.6}, {at: 2.67, value: 2.6}]}
        start={36.53}
      >
        <Circle id="from" start={-36.53} />
        <Sunny id="to" start={-36.53} />
      </Morph>
    </Group>
    <Group id="sunny-cookie-9@2353">
      <Morph
        id="shape"
        duration={0.7167}
        fill="#b0bff4"
        progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0022}, {at: 0.03, value: 0.0094}, {at: 0.046667, value: 0.0223}, {at: 0.063333, value: 0.0419}, {at: 0.08, value: 0.0692}, {at: 0.096667, value: 0.1048}, {at: 0.113333, value: 0.1488}, {at: 0.13, value: 0.2005}, {at: 0.196667, value: 0.438}, {at: 0.213333, value: 0.4934}, {at: 0.23, value: 0.5447}, {at: 0.246667, value: 0.5918}, {at: 0.263333, value: 0.6347}, {at: 0.296667, value: 0.7092}, {at: 0.33, value: 0.7706}, {at: 0.363333, value: 0.8212}, {at: 0.396667, value: 0.8628}, {at: 0.43, value: 0.8969}, {at: 0.463333, value: 0.9247}, {at: 0.513333, value: 0.9565}, {at: 0.546667, value: 0.972}, {at: 0.596667, value: 0.9882}, {at: 0.646667, value: 0.9972}, {at: 0.696667, value: 1}]}
        rotate={[{at: -0.003333, value: -0.1808}, {at: 0.013333, value: -0.7422}, {at: 0.03, value: -1.7148}, {at: 0.046667, value: -3.1315}, {at: 0.063333, value: -5.0273}, {at: 0.08, value: -7.4393}, {at: 0.096667, value: -10.41}, {at: 0.113333, value: -13.96}, {at: 0.13, value: -18.15}, {at: 0.146667, value: -23.01}, {at: 0.163333, value: -28.55}, {at: 0.18, value: -34.81}, {at: 0.196667, value: -41.79}, {at: 0.213333, value: -49.47}, {at: 0.23, value: -57.83}, {at: 0.246667, value: -66.8}, {at: 0.263333, value: -76.31}, {at: 0.28, value: -86.27}, {at: 0.296667, value: -96.56}, {at: 0.313333, value: -107.07}, {at: 0.346667, value: -128.26}, {at: 0.363333, value: -138.74}, {at: 0.38, value: -149.04}, {at: 0.396667, value: -159.08}, {at: 0.413333, value: -168.84}, {at: 0.43, value: -178.27}, {at: 0.446667, value: -187.36}, {at: 0.463333, value: -196.09}, {at: 0.48, value: -204.46}, {at: 0.496667, value: -212.48}, {at: 0.513333, value: -220.15}, {at: 0.53, value: -227.48}, {at: 0.546667, value: -234.48}, {at: 0.563333, value: -241.16}, {at: 0.58, value: -247.54}, {at: 0.596667, value: -253.63}, {at: 0.613333, value: -259.45}, {at: 0.63, value: -264.99}, {at: 0.646667, value: -270.29}, {at: 0.663333, value: -275.34}, {at: 0.68, value: -280.16}, {at: 0.696667, value: -284.76}]}
        scale={[{at: -0.003333, value: 2.598}, {at: 0.013333, value: 2.5913}, {at: 0.03, value: 2.5785}, {at: 0.046667, value: 2.5579}, {at: 0.063333, value: 2.5272}, {at: 0.08, value: 2.4842}, {at: 0.096667, value: 2.4292}, {at: 0.13, value: 2.3058}, {at: 0.146667, value: 2.2513}, {at: 0.163333, value: 2.2051}, {at: 0.18, value: 2.1666}, {at: 0.196667, value: 2.1346}, {at: 0.213333, value: 2.108}, {at: 0.23, value: 2.0859}, {at: 0.246667, value: 2.0674}, {at: 0.263333, value: 2.052}, {at: 0.28, value: 2.0393}, {at: 0.296667, value: 2.0288}, {at: 0.313333, value: 2.0204}, {at: 0.33, value: 2.0136}, {at: 0.346667, value: 2.0084}, {at: 0.363333, value: 2.0046}, {at: 0.38, value: 2.002}, {at: 0.396667, value: 2.0005}, {at: 0.43, value: 1.9996}, {at: 0.446667, value: 1.9984}, {at: 0.463333, value: 1.9962}, {at: 0.48, value: 1.993}, {at: 0.496667, value: 1.9886}, {at: 0.513333, value: 1.983}, {at: 0.53, value: 1.9759}, {at: 0.546667, value: 1.9672}, {at: 0.563333, value: 1.9566}, {at: 0.58, value: 1.9441}, {at: 0.596667, value: 1.9294}, {at: 0.613333, value: 1.9122}, {at: 0.63, value: 1.8924}, {at: 0.646667, value: 1.8699}, {at: 0.663333, value: 1.8449}, {at: 0.68, value: 1.8175}, {at: 0.696667, value: 1.7884}]}
        start={39.22}
      >
        <Sunny id="from" start={-39.22} />
        <Cookie9 id="to" start={-39.22} />
      </Morph>
    </Group>
    <Group id="cookie-9-square@2396">
      <Morph
        id="shape"
        duration={0.7167}
        fill="#b0bff4"
        progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0048}, {at: 0.036667, value: 0.0207}, {at: 0.053333, value: 0.0504}, {at: 0.07, value: 0.0967}, {at: 0.086667, value: 0.1607}, {at: 0.103333, value: 0.2397}, {at: 0.136667, value: 0.414}, {at: 0.153333, value: 0.4952}, {at: 0.17, value: 0.568}, {at: 0.186667, value: 0.6319}, {at: 0.203333, value: 0.6877}, {at: 0.22, value: 0.7361}, {at: 0.236667, value: 0.7782}, {at: 0.253333, value: 0.8148}, {at: 0.27, value: 0.8466}, {at: 0.303333, value: 0.898}, {at: 0.32, value: 0.9186}, {at: 0.353333, value: 0.9511}, {at: 0.386667, value: 0.9741}, {at: 0.42, value: 0.9891}, {at: 0.453333, value: 0.9974}, {at: 0.486667, value: 1}, {at: 0.703333, value: 1}]}
        rotate={[{at: 0.003333, value: -289.14}, {at: 0.02, value: -293.33}, {at: 0.036667, value: -297.33}, {at: 0.053333, value: -301.14}, {at: 0.07, value: -304.77}, {at: 0.086667, value: -308.24}, {at: 0.103333, value: -311.54}, {at: 0.12, value: -314.69}, {at: 0.136667, value: -317.7}, {at: 0.153333, value: -320.56}, {at: 0.17, value: -323.28}, {at: 0.186667, value: -325.87}, {at: 0.203333, value: -328.33}, {at: 0.22, value: -330.68}, {at: 0.236667, value: -332.9}, {at: 0.253333, value: -335.01}, {at: 0.27, value: -337.01}, {at: 0.286667, value: -338.91}, {at: 0.32, value: -342.4}, {at: 0.353333, value: -345.5}, {at: 0.37, value: -346.92}, {at: 0.403333, value: -349.5}, {at: 0.42, value: -350.66}, {at: 0.453333, value: -352.76}, {at: 0.47, value: -353.69}, {at: 0.503333, value: -355.35}, {at: 0.52, value: -356.07}, {at: 0.553333, value: -357.32}, {at: 0.57, value: -357.84}, {at: 0.603333, value: -358.72}, {at: 0.62, value: -359.07}, {at: 0.653333, value: -359.59}, {at: 0.67, value: -359.77}, {at: 0.703333, value: -359.98}]}
        scale={[{at: 0.003333, value: 1.7581}, {at: 0.036667, value: 1.6973}, {at: 0.053333, value: 1.6681}, {at: 0.07, value: 1.6403}, {at: 0.086667, value: 1.6142}, {at: 0.103333, value: 1.5898}, {at: 0.12, value: 1.5671}, {at: 0.136667, value: 1.5461}, {at: 0.153333, value: 1.5267}, {at: 0.17, value: 1.5088}, {at: 0.186667, value: 1.4923}, {at: 0.203333, value: 1.477}, {at: 0.22, value: 1.4628}, {at: 0.236667, value: 1.4498}, {at: 0.27, value: 1.4265}, {at: 0.303333, value: 1.4065}, {at: 0.32, value: 1.3976}, {at: 0.353333, value: 1.3819}, {at: 0.37, value: 1.3748}, {at: 0.403333, value: 1.3624}, {at: 0.453333, value: 1.3473}, {at: 0.503333, value: 1.3358}, {at: 0.536667, value: 1.3298}, {at: 0.57, value: 1.3251}, {at: 0.603333, value: 1.3215}, {at: 0.636667, value: 1.3189}, {at: 0.703333, value: 1.3164}]}
        start={39.93}
      >
        <Cookie9 id="from" start={-39.93} />
        <Square id="to" start={-39.93} />
      </Morph>
    </Group>
    <Group id="square-square@2439">
      <Morph
        id="shape"
        duration={4.85}
        fill="#b0bff4"
        progress={1}
        rotate={[{at: 0, value: -0.7186}, {at: 0.016667, value: 0}, {at: 4.833333, value: 0}]}
        scale={1.3163}
        start={40.65}
      >
        <Square id="from" start={-40.65} />
        <Square id="to" start={-40.65} />
      </Morph>
    </Group>
    <Group id="pill-pill@2730">
      <Union id="shape" duration={0.1333} fill="#4e5e8c" start={45.5}>
        <Intersect id="a" y={[{at: 0, value: -17.96}, {at: 0.016667, value: -18}, {at: 0.116667, value: -18}]}>
          <Morph
            id="half"
            progress={1}
            scale={[{at: 0, value: 0.0825}, {at: 0.016667, value: 0.08}, {at: 0.116667, value: 0.08}]}
          >
            <Pill id="from" start={-45.5} />
            <Pill id="to" start={-45.5} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={0} y={-10000} />
        </Intersect>
        <Intersect id="b" y={[{at: 0, value: 17.96}, {at: 0.016667, value: 18}, {at: 0.116667, value: 18}]}>
          <Morph
            id="half"
            progress={1}
            scale={[{at: 0, value: 0.0825}, {at: 0.016667, value: 0.08}, {at: 0.116667, value: 0.08}]}
          >
            <Pill id="from" start={-45.5} />
            <Pill id="to" start={-45.5} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={0} y={10000} />
        </Intersect>
        <Intersect id="bridge">
          <Rect id="gap" h={[{at: 0, value: 35.93}, {at: 0.016667, value: 36}, {at: 0.116667, value: 36}]} w={2e4} />
          <Union id="slice" scaleY={1000}>
            <Morph
              id="middle"
              progress={1}
              scale={[{at: 0, value: 0.0825}, {at: 0.016667, value: 0.08}, {at: 0.116667, value: 0.08}]}
            >
              <Pill id="from" start={-45.5} />
              <Pill id="to" start={-45.5} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="pill-circle@2738">
      <Union
        id="shape"
        duration={0.15}
        fill={[{at: 0.003333, value: "rgba(78, 94, 140, 1)"}, {at: 0.07, value: "rgba(78, 94, 140, 1)"}, {at: 0.086667, value: "rgba(79, 95, 140, 1)"}, {at: 0.103333, value: "rgba(79, 95, 141, 1)"}, {at: 0.12, value: "rgba(79, 95, 141, 1)"}, {at: 0.136667, value: "rgba(80, 95, 141, 1)"}]}
        start={45.63}
      >
        <Intersect
          id="a"
          y={[{at: 0.003333, value: -17.62}, {at: 0.02, value: -16.1}, {at: 0.036667, value: -12.71}, {at: 0.053333, value: -8.398}, {at: 0.07, value: -5.1909}, {at: 0.086667, value: -3.1102}, {at: 0.103333, value: -1.7593}, {at: 0.12, value: -0.8906}, {at: 0.136667, value: -0.3609}]}
        >
          <Morph
            id="half"
            progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0467}, {at: 0.036667, value: 0.2228}, {at: 0.053333, value: 0.4715}, {at: 0.07, value: 0.6661}, {at: 0.086667, value: 0.797}, {at: 0.103333, value: 0.884}, {at: 0.12, value: 0.9408}, {at: 0.136667, value: 0.9759}]}
            scale={[{at: 0.003333, value: 0.0817}, {at: 0.02, value: 0.0884}, {at: 0.036667, value: 0.1035}, {at: 0.053333, value: 0.1227}, {at: 0.07, value: 0.1369}, {at: 0.086667, value: 0.1462}, {at: 0.103333, value: 0.1522}, {at: 0.12, value: 0.156}, {at: 0.136667, value: 0.1584}]}
          >
            <Pill id="from" start={-45.63} />
            <Circle id="to" start={-45.63} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={0} y={-10000} />
        </Intersect>
        <Intersect
          id="b"
          y={[{at: 0.003333, value: 17.62}, {at: 0.02, value: 16.1}, {at: 0.036667, value: 12.71}, {at: 0.053333, value: 8.398}, {at: 0.07, value: 5.1909}, {at: 0.086667, value: 3.1102}, {at: 0.103333, value: 1.7593}, {at: 0.12, value: 0.8906}, {at: 0.136667, value: 0.3609}]}
        >
          <Morph
            id="half"
            progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0467}, {at: 0.036667, value: 0.2228}, {at: 0.053333, value: 0.4715}, {at: 0.07, value: 0.6661}, {at: 0.086667, value: 0.797}, {at: 0.103333, value: 0.884}, {at: 0.12, value: 0.9408}, {at: 0.136667, value: 0.9759}]}
            scale={[{at: 0.003333, value: 0.0817}, {at: 0.02, value: 0.0884}, {at: 0.036667, value: 0.1035}, {at: 0.053333, value: 0.1227}, {at: 0.07, value: 0.1369}, {at: 0.086667, value: 0.1462}, {at: 0.103333, value: 0.1522}, {at: 0.12, value: 0.156}, {at: 0.136667, value: 0.1584}]}
          >
            <Pill id="from" start={-45.63} />
            <Circle id="to" start={-45.63} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={0} y={10000} />
        </Intersect>
        <Intersect id="bridge">
          <Rect
            id="gap"
            h={[{at: 0.003333, value: 35.25}, {at: 0.02, value: 32.2}, {at: 0.036667, value: 25.42}, {at: 0.053333, value: 16.8}, {at: 0.07, value: 10.38}, {at: 0.086667, value: 6.2205}, {at: 0.103333, value: 3.5187}, {at: 0.12, value: 1.7811}, {at: 0.136667, value: 0.7219}]}
            w={2e4}
          />
          <Union id="slice" scaleY={1000}>
            <Morph
              id="middle"
              progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.0467}, {at: 0.036667, value: 0.2228}, {at: 0.053333, value: 0.4715}, {at: 0.07, value: 0.6661}, {at: 0.086667, value: 0.797}, {at: 0.103333, value: 0.884}, {at: 0.12, value: 0.9408}, {at: 0.136667, value: 0.9759}]}
              scale={[{at: 0.003333, value: 0.0817}, {at: 0.02, value: 0.0884}, {at: 0.036667, value: 0.1035}, {at: 0.053333, value: 0.1227}, {at: 0.07, value: 0.1369}, {at: 0.086667, value: 0.1462}, {at: 0.103333, value: 0.1522}, {at: 0.12, value: 0.156}, {at: 0.136667, value: 0.1584}]}
            >
              <Pill id="from" start={-45.63} />
              <Circle id="to" start={-45.63} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="pill-circle@2747">
      <Morph
        id="shape"
        duration={6.05}
        fill={[{at: 0.003333, value: "rgba(80, 96, 141, 1)"}, {at: 0.02, value: "rgba(80, 96, 142, 1)"}, {at: 0.036667, value: "rgba(81, 97, 142, 1)"}, {at: 0.053333, value: "rgba(82, 97, 142, 1)"}, {at: 0.07, value: "rgba(82, 98, 143, 1)"}, {at: 0.086667, value: "rgba(83, 98, 143, 1)"}, {at: 0.103333, value: "rgba(84, 99, 144, 1)"}, {at: 0.12, value: "rgba(84, 100, 144, 1)"}, {at: 0.136667, value: "rgba(85, 101, 145, 1)"}, {at: 0.153333, value: "rgba(86, 101, 146, 1)"}, {at: 0.17, value: "rgba(87, 102, 146, 1)"}, {at: 0.22, value: "rgba(91, 106, 149, 1)"}, {at: 0.286667, value: "rgba(98, 111, 153, 1)"}, {at: 0.32, value: "rgba(101, 115, 156, 1)"}, {at: 0.353333, value: "rgba(106, 119, 158, 1)"}, {at: 0.403333, value: "rgba(113, 125, 163, 1)"}, {at: 0.47, value: "rgba(124, 136, 171, 1)"}, {at: 0.653333, value: "rgba(158, 166, 193, 1)"}, {at: 0.686667, value: "rgba(164, 170, 197, 1)"}, {at: 0.786667, value: "rgba(178, 184, 207, 1)"}, {at: 0.803333, value: "rgba(181, 186, 208, 1)"}, {at: 0.836667, value: "rgba(185, 190, 211, 1)"}, {at: 0.886667, value: "rgba(191, 195, 215, 1)"}, {at: 0.986667, value: "rgba(201, 204, 221, 1)"}, {at: 1.02, value: "rgba(204, 206, 223, 1)"}, {at: 1.086667, value: "rgba(209, 211, 227, 1)"}, {at: 1.103333, value: "rgba(210, 212, 227, 1)"}, {at: 1.153333, value: "rgba(213, 215, 230, 1)"}, {at: 1.17, value: "rgba(214, 216, 230, 1)"}, {at: 1.203333, value: "rgba(216, 218, 232, 1)"}, {at: 1.22, value: "rgba(217, 218, 232, 1)"}, {at: 1.236667, value: "rgba(218, 219, 233, 1)"}, {at: 1.253333, value: "rgba(219, 220, 233, 1)"}, {at: 1.286667, value: "rgba(221, 222, 235, 1)"}, {at: 1.303333, value: "rgba(222, 222, 235, 1)"}, {at: 1.32, value: "rgba(222, 223, 236, 1)"}, {at: 1.336667, value: "rgba(223, 224, 236, 1)"}, {at: 1.353333, value: "rgba(224, 224, 237, 1)"}, {at: 1.37, value: "rgba(224, 225, 237, 1)"}, {at: 1.386667, value: "rgba(225, 225, 237, 1)"}, {at: 1.403333, value: "rgba(226, 226, 238, 1)"}, {at: 1.42, value: "rgba(226, 227, 238, 1)"}, {at: 1.436667, value: "rgba(227, 227, 239, 1)"}, {at: 1.453333, value: "rgba(228, 228, 239, 1)"}, {at: 1.47, value: "rgba(228, 228, 239, 1)"}, {at: 1.486667, value: "rgba(229, 229, 240, 1)"}, {at: 1.503333, value: "rgba(229, 229, 240, 1)"}, {at: 1.52, value: "rgba(230, 230, 240, 1)"}, {at: 1.536667, value: "rgba(230, 230, 241, 1)"}, {at: 1.553333, value: "rgba(231, 230, 241, 1)"}, {at: 1.57, value: "rgba(231, 231, 241, 1)"}, {at: 1.586667, value: "rgba(231, 231, 242, 1)"}, {at: 1.603333, value: "rgba(232, 232, 242, 1)"}, {at: 1.62, value: "rgba(232, 232, 242, 1)"}, {at: 1.636667, value: "rgba(233, 232, 242, 1)"}, {at: 1.653333, value: "rgba(233, 233, 243, 1)"}, {at: 1.67, value: "rgba(233, 233, 243, 1)"}, {at: 1.686667, value: "rgba(234, 233, 243, 1)"}, {at: 1.703333, value: "rgba(234, 233, 243, 1)"}, {at: 1.72, value: "rgba(234, 234, 244, 1)"}, {at: 1.736667, value: "rgba(235, 234, 244, 1)"}, {at: 1.77, value: "rgba(235, 234, 244, 1)"}, {at: 1.786667, value: "rgba(235, 235, 244, 1)"}, {at: 1.803333, value: "rgba(236, 235, 244, 1)"}, {at: 1.82, value: "rgba(236, 235, 245, 1)"}, {at: 1.853333, value: "rgba(236, 235, 245, 1)"}, {at: 1.87, value: "rgba(236, 236, 245, 1)"}, {at: 1.886667, value: "rgba(237, 236, 245, 1)"}, {at: 1.953333, value: "rgba(237, 236, 245, 1)"}, {at: 1.97, value: "rgba(237, 236, 246, 1)"}, {at: 1.986667, value: "rgba(237, 237, 246, 1)"}, {at: 2.003333, value: "rgba(238, 237, 246, 1)"}, {at: 6.036667, value: "rgba(238, 237, 246, 1)"}]}
        progress={[{at: 0.003333, value: 0.9944}, {at: 0.02, value: 1}, {at: 0.036667, value: 1}, {at: 6.036667, value: 1}]}
        scale={[{at: 0.003333, value: 0.1596}, {at: 0.02, value: 0.16}, {at: 1.936667, value: 0.16}, {at: 1.953333, value: 0.17}, {at: 1.97, value: 0.2106}, {at: 1.986667, value: 0.3011}, {at: 2.003333, value: 0.4161}, {at: 2.02, value: 0.5016}, {at: 2.036667, value: 0.5571}, {at: 2.053333, value: 0.5931}, {at: 2.07, value: 0.6163}, {at: 2.086667, value: 0.6304}, {at: 2.103333, value: 0.6378}, {at: 2.12, value: 0.64}, {at: 6.036667, value: 0.64}]}
        start={45.78}
      >
        <Pill id="from" start={-45.78} />
        <Circle id="to" start={-45.78} />
      </Morph>
    </Group>
    <Group id="circle-circle@3110">
      <Morph id="shape" duration={0.1333} fill="#30323b" progress={1} scale={0.64} start={51.83}>
        <Circle id="from" start={-51.83} />
        <Circle id="to" start={-51.83} />
      </Morph>
    </Group>
    <Group id="circle-cookie-12@3118">
      <Morph
        id="shape"
        duration={0.7833}
        fill={[{at: -0.003333, value: "rgba(48, 50, 59, 1)"}, {at: 0.013333, value: "rgba(49, 51, 60, 1)"}, {at: 0.03, value: "rgba(49, 51, 61, 1)"}, {at: 0.063333, value: "rgba(52, 54, 64, 1)"}, {at: 0.096667, value: "rgba(56, 59, 71, 1)"}, {at: 0.13, value: "rgba(63, 67, 81, 1)"}, {at: 0.146667, value: "rgba(68, 72, 88, 1)"}, {at: 0.18, value: "rgba(80, 85, 105, 1)"}, {at: 0.23, value: "rgba(102, 109, 137, 1)"}, {at: 0.263333, value: "rgba(116, 125, 157, 1)"}, {at: 0.28, value: "rgba(122, 131, 166, 1)"}, {at: 0.296667, value: "rgba(128, 138, 174, 1)"}, {at: 0.313333, value: "rgba(133, 143, 182, 1)"}, {at: 0.33, value: "rgba(137, 149, 188, 1)"}, {at: 0.363333, value: "rgba(146, 157, 200, 1)"}, {at: 0.38, value: "rgba(149, 161, 205, 1)"}, {at: 0.396667, value: "rgba(152, 165, 209, 1)"}, {at: 0.43, value: "rgba(157, 171, 217, 1)"}, {at: 0.463333, value: "rgba(162, 175, 223, 1)"}, {at: 0.496667, value: "rgba(165, 179, 229, 1)"}, {at: 0.513333, value: "rgba(167, 181, 231, 1)"}, {at: 0.58, value: "rgba(172, 186, 238, 1)"}, {at: 0.596667, value: "rgba(172, 187, 239, 1)"}, {at: 0.63, value: "rgba(174, 189, 241, 1)"}, {at: 0.646667, value: "rgba(174, 189, 242, 1)"}, {at: 0.663333, value: "rgba(175, 190, 242, 1)"}, {at: 0.68, value: "rgba(175, 190, 243, 1)"}, {at: 0.696667, value: "rgba(175, 190, 243, 1)"}, {at: 0.713333, value: "rgba(176, 191, 244, 1)"}, {at: 0.763333, value: "rgba(176, 191, 244, 1)"}]}
        progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0018}, {at: 0.03, value: 0.0077}, {at: 0.046667, value: 0.0183}, {at: 0.063333, value: 0.0343}, {at: 0.08, value: 0.0563}, {at: 0.096667, value: 0.0851}, {at: 0.113333, value: 0.121}, {at: 0.13, value: 0.1638}, {at: 0.146667, value: 0.2126}, {at: 0.213333, value: 0.4304}, {at: 0.23, value: 0.4816}, {at: 0.246667, value: 0.5295}, {at: 0.28, value: 0.6146}, {at: 0.296667, value: 0.6521}, {at: 0.33, value: 0.7179}, {at: 0.363333, value: 0.773}, {at: 0.396667, value: 0.8192}, {at: 0.43, value: 0.8578}, {at: 0.48, value: 0.9041}, {at: 0.513333, value: 0.9284}, {at: 0.563333, value: 0.9568}, {at: 0.613333, value: 0.977}, {at: 0.663333, value: 0.9903}, {at: 0.713333, value: 0.9977}, {at: 0.763333, value: 1}]}
        rotate={[{at: -0.003333, value: 0.1579}, {at: 0.013333, value: 0.6473}, {at: 0.03, value: 1.4929}, {at: 0.046667, value: 2.7214}, {at: 0.063333, value: 4.361}, {at: 0.08, value: 6.4417}, {at: 0.096667, value: 8.9945}, {at: 0.113333, value: 12.05}, {at: 0.13, value: 15.64}, {at: 0.146667, value: 19.8}, {at: 0.163333, value: 24.54}, {at: 0.18, value: 29.9}, {at: 0.196667, value: 35.89}, {at: 0.213333, value: 42.5}, {at: 0.23, value: 49.73}, {at: 0.246667, value: 57.54}, {at: 0.263333, value: 65.9}, {at: 0.28, value: 74.74}, {at: 0.296667, value: 83.99}, {at: 0.313333, value: 93.54}, {at: 0.33, value: 103.32}, {at: 0.38, value: 133}, {at: 0.396667, value: 142.75}, {at: 0.413333, value: 152.3}, {at: 0.43, value: 161.62}, {at: 0.446667, value: 170.68}, {at: 0.463333, value: 179.45}, {at: 0.48, value: 187.92}, {at: 0.496667, value: 196.08}, {at: 0.513333, value: 203.92}, {at: 0.53, value: 211.45}, {at: 0.546667, value: 218.68}, {at: 0.563333, value: 225.61}, {at: 0.58, value: 232.25}, {at: 0.596667, value: 238.6}, {at: 0.613333, value: 244.69}, {at: 0.63, value: 250.52}, {at: 0.646667, value: 256.1}, {at: 0.663333, value: 261.43}, {at: 0.68, value: 266.55}, {at: 0.696667, value: 271.44}, {at: 0.713333, value: 276.12}, {at: 0.73, value: 280.6}, {at: 0.746667, value: 284.89}, {at: 0.763333, value: 288.99}]}
        scale={[{at: -0.003333, value: 0.6409}, {at: 0.013333, value: 0.6439}, {at: 0.03, value: 0.6493}, {at: 0.046667, value: 0.6574}, {at: 0.063333, value: 0.6685}, {at: 0.08, value: 0.6833}, {at: 0.096667, value: 0.7023}, {at: 0.113333, value: 0.726}, {at: 0.13, value: 0.7553}, {at: 0.146667, value: 0.7905}, {at: 0.163333, value: 0.832}, {at: 0.18, value: 0.8795}, {at: 0.196667, value: 0.9319}, {at: 0.23, value: 1.0427}, {at: 0.246667, value: 1.0967}, {at: 0.263333, value: 1.1476}, {at: 0.28, value: 1.1945}, {at: 0.296667, value: 1.2373}, {at: 0.313333, value: 1.2761}, {at: 0.33, value: 1.3112}, {at: 0.346667, value: 1.3428}, {at: 0.363333, value: 1.3714}, {at: 0.38, value: 1.3971}, {at: 0.396667, value: 1.4204}, {at: 0.413333, value: 1.4415}, {at: 0.43, value: 1.4605}, {at: 0.446667, value: 1.4777}, {at: 0.463333, value: 1.4933}, {at: 0.48, value: 1.5073}, {at: 0.496667, value: 1.52}, {at: 0.513333, value: 1.5314}, {at: 0.53, value: 1.5417}, {at: 0.563333, value: 1.5591}, {at: 0.58, value: 1.5664}, {at: 0.613333, value: 1.5784}, {at: 0.63, value: 1.5833}, {at: 0.663333, value: 1.591}, {at: 0.68, value: 1.5938}, {at: 0.713333, value: 1.5979}, {at: 0.763333, value: 1.6}]}
        start={51.97}
      >
        <Circle id="from" start={-51.97} />
        <Cookie12 id="to" start={-51.97} />
      </Morph>
    </Group>
    <Group id="cookie-12-circle@3165">
      <Morph
        id="shape"
        duration={0.6167}
        fill="#b0bff4"
        progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.003}, {at: 0.033333, value: 0.013}, {at: 0.05, value: 0.0312}, {at: 0.066667, value: 0.0592}, {at: 0.083333, value: 0.0982}, {at: 0.1, value: 0.1488}, {at: 0.116667, value: 0.2097}, {at: 0.166667, value: 0.4187}, {at: 0.183333, value: 0.4844}, {at: 0.2, value: 0.5447}, {at: 0.216667, value: 0.5992}, {at: 0.233333, value: 0.6481}, {at: 0.25, value: 0.6919}, {at: 0.266667, value: 0.731}, {at: 0.283333, value: 0.766}, {at: 0.316667, value: 0.825}, {at: 0.35, value: 0.872}, {at: 0.383333, value: 0.9092}, {at: 0.416667, value: 0.9384}, {at: 0.45, value: 0.9607}, {at: 0.483333, value: 0.9773}, {at: 0.516667, value: 0.9889}, {at: 0.55, value: 0.9962}, {at: 0.6, value: 1}]}
        rotate={[{at: 0, value: 292.92}, {at: 0.016667, value: 296.68}, {at: 0.033333, value: 300.28}, {at: 0.05, value: 303.72}, {at: 0.066667, value: 307.02}, {at: 0.083333, value: 310.17}, {at: 0.1, value: 313.18}, {at: 0.116667, value: 316.06}, {at: 0.133333, value: 318.81}, {at: 0.15, value: 321.44}, {at: 0.166667, value: 323.95}, {at: 0.183333, value: 326.34}, {at: 0.2, value: 328.63}, {at: 0.216667, value: 330.81}, {at: 0.233333, value: 332.89}, {at: 0.266667, value: 336.75}, {at: 0.3, value: 340.23}, {at: 0.316667, value: 341.85}, {at: 0.35, value: 344.82}, {at: 0.383333, value: 347.47}, {at: 0.4, value: 348.69}, {at: 0.433333, value: 350.9}, {at: 0.466667, value: 352.84}, {at: 0.483333, value: 353.71}, {at: 0.516667, value: 355.26}, {at: 0.55, value: 356.57}, {at: 0.566667, value: 357.14}, {at: 0.6, value: 358.11}]}
        scale={[{at: 0, value: 1.601}, {at: 0.016667, value: 1.6041}, {at: 0.033333, value: 1.6097}, {at: 0.05, value: 1.6181}, {at: 0.066667, value: 1.6297}, {at: 0.083333, value: 1.6451}, {at: 0.1, value: 1.6649}, {at: 0.116667, value: 1.6896}, {at: 0.133333, value: 1.7201}, {at: 0.15, value: 1.7568}, {at: 0.166667, value: 1.8}, {at: 0.183333, value: 1.8495}, {at: 0.2, value: 1.904}, {at: 0.233333, value: 2.0195}, {at: 0.25, value: 2.0757}, {at: 0.266667, value: 2.1287}, {at: 0.283333, value: 2.1776}, {at: 0.3, value: 2.2222}, {at: 0.316667, value: 2.2626}, {at: 0.333333, value: 2.2991}, {at: 0.35, value: 2.3321}, {at: 0.366667, value: 2.3618}, {at: 0.383333, value: 2.3887}, {at: 0.4, value: 2.4129}, {at: 0.416667, value: 2.4349}, {at: 0.433333, value: 2.4547}, {at: 0.45, value: 2.4726}, {at: 0.466667, value: 2.4888}, {at: 0.483333, value: 2.5035}, {at: 0.5, value: 2.5167}, {at: 0.516667, value: 2.5286}, {at: 0.533333, value: 2.5393}, {at: 0.55, value: 2.5489}, {at: 0.566667, value: 2.5574}, {at: 0.6, value: 2.5717}]}
        start={52.75}
      >
        <Cookie12 id="from" start={-52.75} />
        <Circle id="to" start={-52.75} />
      </Morph>
    </Group>
    <Group id="circle-sunny@3202">
      <Morph
        id="shape"
        duration={1.5333}
        fill="#b0bff4"
        progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0773}, {at: 0.046667, value: 0.6245}, {at: 0.063333, value: 0.7973}, {at: 0.08, value: 0.9008}, {at: 0.096667, value: 0.9608}, {at: 0.113333, value: 0.9911}, {at: 0.13, value: 1}, {at: 1.513333, value: 1}]}
        rotate={[{at: -0.003333, value: 358.51}, {at: 0.03, value: 359.17}, {at: 0.063333, value: 359.63}, {at: 0.096667, value: 359.9}, {at: 0.13, value: 359.99}, {at: 0.146667, value: 359.99}, {at: 0.163333, value: -0.0096}, {at: 0.313333, value: 0}, {at: 1.513333, value: 0}]}
        scale={[{at: -0.003333, value: 2.5775}, {at: 0.03, value: 2.5869}, {at: 0.063333, value: 2.5936}, {at: 0.096667, value: 2.5978}, {at: 0.113333, value: 2.599}, {at: 0.146667, value: 2.6}, {at: 1.513333, value: 2.6}]}
        start={53.37}
      >
        <Circle id="from" start={-53.37} />
        <Sunny id="to" start={-53.37} />
      </Morph>
    </Group>
    <Group id="sunny-soft-burst@3294">
      <Morph
        id="shape"
        duration={0.7833}
        fill="#b0bff4"
        progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0018}, {at: 0.033333, value: 0.0077}, {at: 0.05, value: 0.0183}, {at: 0.066667, value: 0.0343}, {at: 0.083333, value: 0.0563}, {at: 0.1, value: 0.0851}, {at: 0.116667, value: 0.121}, {at: 0.133333, value: 0.1638}, {at: 0.15, value: 0.2126}, {at: 0.216667, value: 0.4304}, {at: 0.233333, value: 0.4816}, {at: 0.25, value: 0.5295}, {at: 0.283333, value: 0.6146}, {at: 0.3, value: 0.6521}, {at: 0.333333, value: 0.7179}, {at: 0.366667, value: 0.773}, {at: 0.4, value: 0.8192}, {at: 0.433333, value: 0.8578}, {at: 0.483333, value: 0.9041}, {at: 0.516667, value: 0.9284}, {at: 0.566667, value: 0.9568}, {at: 0.616667, value: 0.977}, {at: 0.666667, value: 0.9903}, {at: 0.716667, value: 0.9977}, {at: 0.766667, value: 1}]}
        rotate={[{at: 0, value: 0.3158}, {at: 0.016667, value: 1.2946}, {at: 0.033333, value: 2.9859}, {at: 0.05, value: 5.4429}, {at: 0.066667, value: 8.7224}, {at: 0.083333, value: 12.88}, {at: 0.1, value: 17.99}, {at: 0.116667, value: 24.1}, {at: 0.133333, value: 31.29}, {at: 0.15, value: 39.6}, {at: 0.166667, value: 49.09}, {at: 0.183333, value: 59.81}, {at: 0.2, value: 71.78}, {at: 0.216667, value: 85}, {at: 0.233333, value: 99.46}, {at: 0.25, value: 115.09}, {at: 0.266667, value: 131.81}, {at: 0.283333, value: 149.49}, {at: 0.3, value: 167.98}, {at: 0.316667, value: 187.1}, {at: 0.333333, value: 206.65}, {at: 0.366667, value: 246.28}, {at: 0.383333, value: 266.02}, {at: 0.4, value: 285.5}, {at: 0.416667, value: 304.61}, {at: 0.433333, value: 323.26}, {at: 0.45, value: 341.38}, {at: 0.466667, value: 358.92}, {at: 0.483333, value: 375.86}, {at: 0.5, value: 392.17}, {at: 0.516667, value: 407.86}, {at: 0.533333, value: 422.93}, {at: 0.55, value: 437.38}, {at: 0.566667, value: 451.23}, {at: 0.583333, value: 464.51}, {at: 0.6, value: 477.22}, {at: 0.616667, value: 489.4}, {at: 0.633333, value: 501.05}, {at: 0.65, value: 512.21}, {at: 0.666667, value: 522.89}, {at: 0.683333, value: 533.11}, {at: 0.7, value: 542.89}, {at: 0.716667, value: 552.26}, {at: 0.733333, value: 561.22}, {at: 0.75, value: 569.8}, {at: 0.766667, value: 578.01}]}
        scale={[{at: 0, value: 2.5992}, {at: 0.016667, value: 2.5967}, {at: 0.033333, value: 2.5922}, {at: 0.05, value: 2.5855}, {at: 0.066667, value: 2.5762}, {at: 0.083333, value: 2.5639}, {at: 0.1, value: 2.5481}, {at: 0.116667, value: 2.5283}, {at: 0.133333, value: 2.504}, {at: 0.15, value: 2.4746}, {at: 0.166667, value: 2.44}, {at: 0.183333, value: 2.4004}, {at: 0.2, value: 2.3568}, {at: 0.233333, value: 2.2644}, {at: 0.25, value: 2.2194}, {at: 0.266667, value: 2.177}, {at: 0.283333, value: 2.1379}, {at: 0.3, value: 2.1022}, {at: 0.316667, value: 2.0699}, {at: 0.333333, value: 2.0407}, {at: 0.35, value: 2.0143}, {at: 0.366667, value: 1.9905}, {at: 0.383333, value: 1.9691}, {at: 0.4, value: 1.9497}, {at: 0.416667, value: 1.9321}, {at: 0.433333, value: 1.9163}, {at: 0.45, value: 1.9019}, {at: 0.466667, value: 1.8889}, {at: 0.483333, value: 1.8772}, {at: 0.5, value: 1.8667}, {at: 0.516667, value: 1.8571}, {at: 0.533333, value: 1.8486}, {at: 0.566667, value: 1.8341}, {at: 0.583333, value: 1.828}, {at: 0.616667, value: 1.818}, {at: 0.633333, value: 1.8139}, {at: 0.666667, value: 1.8075}, {at: 0.716667, value: 1.8018}, {at: 0.766667, value: 1.8}]}
        start={54.9}
      >
        <Sunny id="from" start={-54.9} />
        <SoftBurst id="to" start={-54.9} />
      </Morph>
    </Group>
    <Group id="soft-burst-square@3341">
      <Morph
        id="shape"
        duration={0.7667}
        fill="#b0bff4"
        progress={[{at: 0.003333, value: 0.002}, {at: 0.02, value: 0.003}, {at: 0.036667, value: 0.013}, {at: 0.053333, value: 0.0312}, {at: 0.07, value: 0.0592}, {at: 0.086667, value: 0.0982}, {at: 0.103333, value: 0.1488}, {at: 0.12, value: 0.2097}, {at: 0.17, value: 0.4187}, {at: 0.186667, value: 0.4844}, {at: 0.203333, value: 0.5447}, {at: 0.22, value: 0.5992}, {at: 0.236667, value: 0.6481}, {at: 0.253333, value: 0.6919}, {at: 0.27, value: 0.731}, {at: 0.286667, value: 0.766}, {at: 0.32, value: 0.825}, {at: 0.353333, value: 0.872}, {at: 0.386667, value: 0.9092}, {at: 0.42, value: 0.9384}, {at: 0.453333, value: 0.9607}, {at: 0.486667, value: 0.9773}, {at: 0.52, value: 0.9889}, {at: 0.553333, value: 0.9962}, {at: 0.603333, value: 1}, {at: 0.753333, value: 1}]}
        rotate={[{at: 0.003333, value: 585.87}, {at: 0.02, value: 593.39}, {at: 0.036667, value: 600.58}, {at: 0.053333, value: 607.47}, {at: 0.07, value: 614.05}, {at: 0.086667, value: 620.35}, {at: 0.103333, value: 626.38}, {at: 0.12, value: 632.14}, {at: 0.136667, value: 637.64}, {at: 0.153333, value: 642.9}, {at: 0.17, value: 647.92}, {at: 0.186667, value: 652.71}, {at: 0.203333, value: 657.28}, {at: 0.22, value: 661.64}, {at: 0.236667, value: 665.8}, {at: 0.253333, value: 669.75}, {at: 0.27, value: 673.52}, {at: 0.286667, value: 677.1}, {at: 0.303333, value: 680.49}, {at: 0.32, value: 683.72}, {at: 0.336667, value: 686.77}, {at: 0.353333, value: 689.66}, {at: 0.37, value: 692.4}, {at: 0.386667, value: 694.97}, {at: 0.403333, value: 697.4}, {at: 0.42, value: 699.69}, {at: 0.436667, value: 701.83}, {at: 0.453333, value: 703.83}, {at: 0.47, value: 705.7}, {at: 0.486667, value: 707.44}, {at: 0.503333, value: 709.05}, {at: 0.52, value: 710.54}, {at: 0.536667, value: 711.91}, {at: 0.553333, value: 713.16}, {at: 0.57, value: 714.3}, {at: 0.586667, value: 715.33}, {at: 0.603333, value: 716.25}, {at: 0.62, value: 717.06}, {at: 0.636667, value: 717.76}, {at: 0.653333, value: 718.37}, {at: 0.686667, value: 719.29}, {at: 0.72, value: 719.82}, {at: 0.753333, value: 720}]}
        scale={[{at: 0.003333, value: 1.8002}, {at: 0.036667, value: 1.8019}, {at: 0.07, value: 1.8059}, {at: 0.103333, value: 1.813}, {at: 0.12, value: 1.8179}, {at: 0.136667, value: 1.824}, {at: 0.153333, value: 1.8314}, {at: 0.17, value: 1.84}, {at: 0.186667, value: 1.8499}, {at: 0.253333, value: 1.8951}, {at: 0.286667, value: 1.9155}, {at: 0.303333, value: 1.9244}, {at: 0.32, value: 1.9325}, {at: 0.353333, value: 1.9464}, {at: 0.37, value: 1.9524}, {at: 0.403333, value: 1.9626}, {at: 0.436667, value: 1.9709}, {at: 0.47, value: 1.9778}, {at: 0.503333, value: 1.9833}, {at: 0.553333, value: 1.9898}, {at: 0.603333, value: 1.9943}, {at: 0.653333, value: 1.9974}, {at: 0.703333, value: 1.9992}, {at: 0.753333, value: 2}]}
        start={55.68}
      >
        <SoftBurst id="from" start={-55.68} />
        <Square id="to" start={-55.68} />
      </Morph>
    </Group>
    <Group id="square-square@3387">
      <Morph
        id="shape"
        duration={4.5833}
        fill="#b0bff4"
        progress={1}
        rotate={[{at: 0, value: 1.4371}, {at: 0.016667, value: 0}, {at: 4.566667, value: 0}]}
        scale={2}
        start={56.45}
      >
        <Square id="from" start={-56.45} />
        <Square id="to" start={-56.45} />
      </Morph>
    </Group>
    <Group id="pill-pill@3662">
      <Union
        id="shape"
        duration={0.35}
        fill={[{at: 0.003333, value: "rgba(78, 94, 140, 1)"}, {at: 0.153333, value: "rgba(78, 94, 140, 1)"}, {at: 0.17, value: "rgba(79, 94, 140, 1)"}, {at: 0.186667, value: "rgba(79, 94, 140, 1)"}, {at: 0.22, value: "rgba(81, 94, 140, 1)"}, {at: 0.236667, value: "rgba(82, 94, 139, 1)"}, {at: 0.253333, value: "rgba(83, 95, 139, 1)"}, {at: 0.286667, value: "rgba(87, 95, 139, 1)"}, {at: 0.303333, value: "rgba(89, 95, 138, 1)"}, {at: 0.32, value: "rgba(91, 96, 138, 1)"}, {at: 0.336667, value: "rgba(94, 96, 137, 1)"}]}
        start={61.03}
      >
        <Intersect
          id="a"
          y={[{at: 0.003333, value: -71.86}, {at: 0.02, value: -72}, {at: 0.12, value: -72}, {at: 0.136667, value: -71.68}, {at: 0.153333, value: -70.61}, {at: 0.17, value: -68.56}, {at: 0.186667, value: -65.22}, {at: 0.203333, value: -60.22}, {at: 0.22, value: -53.24}, {at: 0.236667, value: -44.46}, {at: 0.253333, value: -34.89}, {at: 0.27, value: -25.84}, {at: 0.286667, value: -18.01}, {at: 0.303333, value: -11.48}, {at: 0.32, value: -6.0851}, {at: 0.336667, value: -1.6377}]}
        >
          <Morph
            id="half"
            progress={1}
            scale={[{at: 0.003333, value: 0.0639}, {at: 0.02, value: 0.06}, {at: 0.12, value: 0.06}, {at: 0.136667, value: 0.0612}, {at: 0.153333, value: 0.0654}, {at: 0.17, value: 0.0733}, {at: 0.186667, value: 0.0862}, {at: 0.203333, value: 0.1055}, {at: 0.22, value: 0.1325}, {at: 0.236667, value: 0.1664}, {at: 0.253333, value: 0.2034}, {at: 0.27, value: 0.2383}, {at: 0.286667, value: 0.2686}, {at: 0.303333, value: 0.2938}, {at: 0.32, value: 0.3147}, {at: 0.336667, value: 0.3319}]}
          >
            <Pill id="from" start={-61.03} />
            <Pill id="to" start={-61.03} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={0} y={-10000} />
        </Intersect>
        <Intersect
          id="b"
          y={[{at: 0.003333, value: 71.86}, {at: 0.02, value: 72}, {at: 0.12, value: 72}, {at: 0.136667, value: 71.68}, {at: 0.153333, value: 70.61}, {at: 0.17, value: 68.56}, {at: 0.186667, value: 65.22}, {at: 0.203333, value: 60.22}, {at: 0.22, value: 53.24}, {at: 0.236667, value: 44.46}, {at: 0.253333, value: 34.89}, {at: 0.27, value: 25.84}, {at: 0.286667, value: 18.01}, {at: 0.303333, value: 11.48}, {at: 0.32, value: 6.0851}, {at: 0.336667, value: 1.6377}]}
        >
          <Morph
            id="half"
            progress={1}
            scale={[{at: 0.003333, value: 0.0639}, {at: 0.02, value: 0.06}, {at: 0.12, value: 0.06}, {at: 0.136667, value: 0.0612}, {at: 0.153333, value: 0.0654}, {at: 0.17, value: 0.0733}, {at: 0.186667, value: 0.0862}, {at: 0.203333, value: 0.1055}, {at: 0.22, value: 0.1325}, {at: 0.236667, value: 0.1664}, {at: 0.253333, value: 0.2034}, {at: 0.27, value: 0.2383}, {at: 0.286667, value: 0.2686}, {at: 0.303333, value: 0.2938}, {at: 0.32, value: 0.3147}, {at: 0.336667, value: 0.3319}]}
          >
            <Pill id="from" start={-61.03} />
            <Pill id="to" start={-61.03} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={0} y={10000} />
        </Intersect>
        <Intersect id="bridge">
          <Rect
            id="gap"
            h={[{at: 0.003333, value: 143.71}, {at: 0.02, value: 144}, {at: 0.12, value: 144}, {at: 0.136667, value: 143.36}, {at: 0.153333, value: 141.22}, {at: 0.17, value: 137.12}, {at: 0.186667, value: 130.44}, {at: 0.203333, value: 120.43}, {at: 0.22, value: 106.47}, {at: 0.236667, value: 88.91}, {at: 0.253333, value: 69.78}, {at: 0.27, value: 51.69}, {at: 0.286667, value: 36.02}, {at: 0.303333, value: 22.95}, {at: 0.32, value: 12.17}, {at: 0.336667, value: 3.2754}]}
            w={2e4}
          />
          <Union id="slice" scaleY={1000}>
            <Morph
              id="middle"
              progress={1}
              scale={[{at: 0.003333, value: 0.0639}, {at: 0.02, value: 0.06}, {at: 0.12, value: 0.06}, {at: 0.136667, value: 0.0612}, {at: 0.153333, value: 0.0654}, {at: 0.17, value: 0.0733}, {at: 0.186667, value: 0.0862}, {at: 0.203333, value: 0.1055}, {at: 0.22, value: 0.1325}, {at: 0.236667, value: 0.1664}, {at: 0.253333, value: 0.2034}, {at: 0.27, value: 0.2383}, {at: 0.286667, value: 0.2686}, {at: 0.303333, value: 0.2938}, {at: 0.32, value: 0.3147}, {at: 0.336667, value: 0.3319}]}
            >
              <Pill id="from" start={-61.03} />
              <Pill id="to" start={-61.03} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="pill-pill@3683">
      <Union
        id="shape"
        duration={4.35}
        fill={[{at: 0.003333, value: "rgba(97, 96, 137, 1)"}, {at: 0.02, value: "rgba(101, 97, 136, 1)"}, {at: 0.036667, value: "rgba(105, 97, 135, 1)"}, {at: 0.053333, value: "rgba(110, 98, 135, 1)"}, {at: 0.07, value: "rgba(115, 99, 134, 1)"}, {at: 0.086667, value: "rgba(120, 99, 133, 1)"}, {at: 0.136667, value: "rgba(138, 102, 130, 1)"}, {at: 0.153333, value: "rgba(144, 102, 129, 1)"}, {at: 0.17, value: "rgba(151, 103, 128, 1)"}, {at: 0.22, value: "rgba(168, 106, 125, 1)"}, {at: 0.236667, value: "rgba(174, 106, 124, 1)"}, {at: 0.253333, value: "rgba(179, 107, 123, 1)"}, {at: 0.27, value: "rgba(184, 107, 122, 1)"}, {at: 0.286667, value: "rgba(188, 108, 121, 1)"}, {at: 0.303333, value: "rgba(192, 109, 121, 1)"}, {at: 0.32, value: "rgba(196, 109, 120, 1)"}, {at: 0.336667, value: "rgba(200, 110, 119, 1)"}, {at: 0.353333, value: "rgba(204, 110, 119, 1)"}, {at: 0.37, value: "rgba(207, 110, 118, 1)"}, {at: 0.386667, value: "rgba(210, 111, 118, 1)"}, {at: 0.403333, value: "rgba(213, 111, 117, 1)"}, {at: 0.42, value: "rgba(216, 112, 117, 1)"}, {at: 0.436667, value: "rgba(218, 112, 116, 1)"}, {at: 0.453333, value: "rgba(220, 112, 116, 1)"}, {at: 0.47, value: "rgba(223, 113, 116, 1)"}, {at: 0.486667, value: "rgba(225, 113, 115, 1)"}, {at: 0.52, value: "rgba(229, 113, 115, 1)"}, {at: 0.536667, value: "rgba(230, 113, 114, 1)"}, {at: 0.553333, value: "rgba(232, 114, 114, 1)"}, {at: 0.586667, value: "rgba(235, 114, 114, 1)"}, {at: 0.603333, value: "rgba(236, 114, 113, 1)"}, {at: 0.62, value: "rgba(238, 114, 113, 1)"}, {at: 0.636667, value: "rgba(239, 115, 113, 1)"}, {at: 0.67, value: "rgba(241, 115, 113, 1)"}, {at: 0.686667, value: "rgba(242, 115, 112, 1)"}, {at: 0.72, value: "rgba(244, 115, 112, 1)"}, {at: 0.736667, value: "rgba(244, 115, 112, 1)"}, {at: 0.77, value: "rgba(246, 115, 112, 1)"}, {at: 0.786667, value: "rgba(246, 116, 112, 1)"}, {at: 0.803333, value: "rgba(247, 116, 112, 1)"}, {at: 0.82, value: "rgba(247, 116, 111, 1)"}, {at: 0.836667, value: "rgba(248, 116, 111, 1)"}, {at: 0.853333, value: "rgba(248, 116, 111, 1)"}, {at: 0.87, value: "rgba(249, 116, 111, 1)"}, {at: 0.92, value: "rgba(249, 116, 111, 1)"}, {at: 0.936667, value: "rgba(250, 116, 111, 1)"}, {at: 4.336667, value: "rgba(250, 116, 111, 1)"}]}
        start={61.38}
      >
        <Intersect
          id="a"
          x={[{at: 0.003333, value: -2.0388}, {at: 0.02, value: -5.0819}, {at: 0.036667, value: -7.5985}, {at: 0.053333, value: -9.6718}, {at: 0.07, value: -11.37}, {at: 0.086667, value: -12.74}, {at: 0.103333, value: -13.82}, {at: 0.12, value: -14.66}, {at: 0.136667, value: -15.27}, {at: 0.153333, value: -15.69}, {at: 0.17, value: -15.92}, {at: 0.22, value: -16.17}, {at: 0.236667, value: -16.41}, {at: 0.253333, value: -16.76}, {at: 0.27, value: -17.23}, {at: 0.286667, value: -17.86}, {at: 0.303333, value: -18.64}, {at: 0.32, value: -19.62}, {at: 0.336667, value: -20.8}, {at: 0.353333, value: -22.22}, {at: 0.37, value: -23.9}, {at: 0.386667, value: -25.86}, {at: 0.403333, value: -28.1}, {at: 0.42, value: -30.61}, {at: 0.436667, value: -33.33}, {at: 0.486667, value: -42.03}, {at: 0.503333, value: -44.82}, {at: 0.52, value: -47.46}, {at: 0.536667, value: -49.92}, {at: 0.553333, value: -52.2}, {at: 0.57, value: -54.29}, {at: 0.586667, value: -56.22}, {at: 0.603333, value: -57.98}, {at: 0.62, value: -59.59}, {at: 0.636667, value: -61.07}, {at: 0.653333, value: -62.42}, {at: 0.67, value: -63.66}, {at: 0.703333, value: -65.84}, {at: 0.72, value: -66.8}, {at: 0.753333, value: -68.49}, {at: 0.77, value: -69.23}, {at: 0.803333, value: -70.53}, {at: 0.853333, value: -72.08}, {at: 0.903333, value: -73.23}, {at: 0.936667, value: -73.81}, {at: 0.97, value: -74.27}, {at: 1.003333, value: -74.6}, {at: 1.036667, value: -74.83}, {at: 1.103333, value: -75}, {at: 1.12, value: -75.14}, {at: 1.136667, value: -75.65}, {at: 1.153333, value: -76.65}, {at: 1.17, value: -78.35}, {at: 1.186667, value: -80.92}, {at: 1.22, value: -87.5}, {at: 1.236667, value: -90.34}, {at: 1.253333, value: -92.61}, {at: 1.27, value: -94.39}, {at: 1.286667, value: -95.79}, {at: 1.303333, value: -96.9}, {at: 1.32, value: -97.77}, {at: 1.336667, value: -98.46}, {at: 1.353333, value: -98.98}, {at: 1.37, value: -99.38}, {at: 1.386667, value: -99.67}, {at: 1.403333, value: -99.86}, {at: 1.436667, value: -100}, {at: 4.336667, value: -100}]}
        >
          <Morph
            id="half"
            progress={1}
            scale={[{at: 0.003333, value: 0.3053}, {at: 0.02, value: 0.2562}, {at: 0.036667, value: 0.2156}, {at: 0.053333, value: 0.1821}, {at: 0.07, value: 0.1548}, {at: 0.086667, value: 0.1327}, {at: 0.103333, value: 0.1151}, {at: 0.12, value: 0.1017}, {at: 0.136667, value: 0.0918}, {at: 0.153333, value: 0.0851}, {at: 0.17, value: 0.0812}, {at: 0.186667, value: 0.08}, {at: 0.236667, value: 0.0801}, {at: 0.353333, value: 0.0821}, {at: 0.403333, value: 0.0841}, {at: 0.57, value: 0.093}, {at: 0.703333, value: 0.0969}, {at: 0.886667, value: 0.0993}, {at: 1.103333, value: 0.1}, {at: 1.12, value: 0.1047}, {at: 1.136667, value: 0.1212}, {at: 1.153333, value: 0.1541}, {at: 1.17, value: 0.2099}, {at: 1.186667, value: 0.2941}, {at: 1.203333, value: 0.4012}, {at: 1.22, value: 0.5101}, {at: 1.236667, value: 0.6032}, {at: 1.253333, value: 0.6776}, {at: 1.27, value: 0.736}, {at: 1.286667, value: 0.782}, {at: 1.303333, value: 0.8183}, {at: 1.32, value: 0.847}, {at: 1.336667, value: 0.8694}, {at: 1.353333, value: 0.8867}, {at: 1.37, value: 0.8997}, {at: 1.386667, value: 0.9091}, {at: 1.403333, value: 0.9154}, {at: 1.42, value: 0.9189}, {at: 1.436667, value: 0.92}, {at: 4.336667, value: 0.92}]}
          >
            <Pill id="from" start={-61.38} />
            <Pill id="to" start={-61.38} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={-10000} y={0} />
        </Intersect>
        <Intersect
          id="b"
          x={[{at: 0.003333, value: 2.0388}, {at: 0.02, value: 5.0819}, {at: 0.036667, value: 7.5985}, {at: 0.053333, value: 9.6718}, {at: 0.07, value: 11.37}, {at: 0.086667, value: 12.74}, {at: 0.103333, value: 13.82}, {at: 0.12, value: 14.66}, {at: 0.136667, value: 15.27}, {at: 0.153333, value: 15.69}, {at: 0.17, value: 15.92}, {at: 0.22, value: 16.17}, {at: 0.236667, value: 16.41}, {at: 0.253333, value: 16.76}, {at: 0.27, value: 17.23}, {at: 0.286667, value: 17.86}, {at: 0.303333, value: 18.64}, {at: 0.32, value: 19.62}, {at: 0.336667, value: 20.8}, {at: 0.353333, value: 22.22}, {at: 0.37, value: 23.9}, {at: 0.386667, value: 25.86}, {at: 0.403333, value: 28.1}, {at: 0.42, value: 30.61}, {at: 0.436667, value: 33.33}, {at: 0.486667, value: 42.03}, {at: 0.503333, value: 44.82}, {at: 0.52, value: 47.46}, {at: 0.536667, value: 49.92}, {at: 0.553333, value: 52.2}, {at: 0.57, value: 54.29}, {at: 0.586667, value: 56.22}, {at: 0.603333, value: 57.98}, {at: 0.62, value: 59.59}, {at: 0.636667, value: 61.07}, {at: 0.653333, value: 62.42}, {at: 0.67, value: 63.66}, {at: 0.703333, value: 65.84}, {at: 0.72, value: 66.8}, {at: 0.753333, value: 68.49}, {at: 0.77, value: 69.23}, {at: 0.803333, value: 70.53}, {at: 0.853333, value: 72.08}, {at: 0.903333, value: 73.23}, {at: 0.936667, value: 73.81}, {at: 0.97, value: 74.27}, {at: 1.003333, value: 74.6}, {at: 1.036667, value: 74.83}, {at: 1.103333, value: 75}, {at: 1.12, value: 75.14}, {at: 1.136667, value: 75.65}, {at: 1.153333, value: 76.65}, {at: 1.17, value: 78.35}, {at: 1.186667, value: 80.92}, {at: 1.22, value: 87.5}, {at: 1.236667, value: 90.34}, {at: 1.253333, value: 92.61}, {at: 1.27, value: 94.39}, {at: 1.286667, value: 95.79}, {at: 1.303333, value: 96.9}, {at: 1.32, value: 97.77}, {at: 1.336667, value: 98.46}, {at: 1.353333, value: 98.98}, {at: 1.37, value: 99.38}, {at: 1.386667, value: 99.67}, {at: 1.403333, value: 99.86}, {at: 1.436667, value: 100}, {at: 4.336667, value: 100}]}
        >
          <Morph
            id="half"
            progress={1}
            scale={[{at: 0.003333, value: 0.3053}, {at: 0.02, value: 0.2562}, {at: 0.036667, value: 0.2156}, {at: 0.053333, value: 0.1821}, {at: 0.07, value: 0.1548}, {at: 0.086667, value: 0.1327}, {at: 0.103333, value: 0.1151}, {at: 0.12, value: 0.1017}, {at: 0.136667, value: 0.0918}, {at: 0.153333, value: 0.0851}, {at: 0.17, value: 0.0812}, {at: 0.186667, value: 0.08}, {at: 0.236667, value: 0.0801}, {at: 0.353333, value: 0.0821}, {at: 0.403333, value: 0.0841}, {at: 0.57, value: 0.093}, {at: 0.703333, value: 0.0969}, {at: 0.886667, value: 0.0993}, {at: 1.103333, value: 0.1}, {at: 1.12, value: 0.1047}, {at: 1.136667, value: 0.1212}, {at: 1.153333, value: 0.1541}, {at: 1.17, value: 0.2099}, {at: 1.186667, value: 0.2941}, {at: 1.203333, value: 0.4012}, {at: 1.22, value: 0.5101}, {at: 1.236667, value: 0.6032}, {at: 1.253333, value: 0.6776}, {at: 1.27, value: 0.736}, {at: 1.286667, value: 0.782}, {at: 1.303333, value: 0.8183}, {at: 1.32, value: 0.847}, {at: 1.336667, value: 0.8694}, {at: 1.353333, value: 0.8867}, {at: 1.37, value: 0.8997}, {at: 1.386667, value: 0.9091}, {at: 1.403333, value: 0.9154}, {at: 1.42, value: 0.9189}, {at: 1.436667, value: 0.92}, {at: 4.336667, value: 0.92}]}
          >
            <Pill id="from" start={-61.38} />
            <Pill id="to" start={-61.38} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={10000} y={0} />
        </Intersect>
        <Intersect id="bridge">
          <Rect
            id="gap"
            h={2e4}
            w={[{at: 0.003333, value: 4.0776}, {at: 0.02, value: 10.16}, {at: 0.036667, value: 15.2}, {at: 0.053333, value: 19.34}, {at: 0.07, value: 22.73}, {at: 0.086667, value: 25.47}, {at: 0.103333, value: 27.64}, {at: 0.12, value: 29.31}, {at: 0.136667, value: 30.54}, {at: 0.153333, value: 31.37}, {at: 0.17, value: 31.85}, {at: 0.203333, value: 32.08}, {at: 0.22, value: 32.35}, {at: 0.236667, value: 32.82}, {at: 0.253333, value: 33.51}, {at: 0.27, value: 34.47}, {at: 0.286667, value: 35.71}, {at: 0.303333, value: 37.29}, {at: 0.32, value: 39.23}, {at: 0.336667, value: 41.6}, {at: 0.353333, value: 44.44}, {at: 0.37, value: 47.8}, {at: 0.386667, value: 51.72}, {at: 0.403333, value: 56.2}, {at: 0.42, value: 61.21}, {at: 0.436667, value: 66.67}, {at: 0.453333, value: 72.41}, {at: 0.486667, value: 84.06}, {at: 0.503333, value: 89.65}, {at: 0.52, value: 94.92}, {at: 0.536667, value: 99.85}, {at: 0.553333, value: 104.4}, {at: 0.57, value: 108.59}, {at: 0.586667, value: 112.43}, {at: 0.603333, value: 115.95}, {at: 0.62, value: 119.18}, {at: 0.636667, value: 122.13}, {at: 0.653333, value: 124.84}, {at: 0.67, value: 127.32}, {at: 0.686667, value: 129.6}, {at: 0.703333, value: 131.69}, {at: 0.72, value: 133.6}, {at: 0.736667, value: 135.36}, {at: 0.753333, value: 136.98}, {at: 0.77, value: 138.46}, {at: 0.786667, value: 139.81}, {at: 0.803333, value: 141.05}, {at: 0.82, value: 142.18}, {at: 0.853333, value: 144.15}, {at: 0.87, value: 145}, {at: 0.903333, value: 146.46}, {at: 0.936667, value: 147.63}, {at: 0.97, value: 148.53}, {at: 1.003333, value: 149.2}, {at: 1.036667, value: 149.66}, {at: 1.07, value: 149.92}, {at: 1.103333, value: 150}, {at: 1.12, value: 150.29}, {at: 1.136667, value: 151.29}, {at: 1.153333, value: 153.3}, {at: 1.17, value: 156.7}, {at: 1.186667, value: 161.83}, {at: 1.22, value: 175}, {at: 1.236667, value: 180.68}, {at: 1.253333, value: 185.22}, {at: 1.27, value: 188.78}, {at: 1.286667, value: 191.59}, {at: 1.303333, value: 193.8}, {at: 1.32, value: 195.55}, {at: 1.336667, value: 196.91}, {at: 1.353333, value: 197.97}, {at: 1.37, value: 198.76}, {at: 1.386667, value: 199.34}, {at: 1.403333, value: 199.72}, {at: 1.42, value: 199.93}, {at: 1.436667, value: 200}, {at: 4.336667, value: 200}]}
          />
          <Union id="slice" scaleX={1000}>
            <Morph
              id="middle"
              progress={1}
              scale={[{at: 0.003333, value: 0.3053}, {at: 0.02, value: 0.2562}, {at: 0.036667, value: 0.2156}, {at: 0.053333, value: 0.1821}, {at: 0.07, value: 0.1548}, {at: 0.086667, value: 0.1327}, {at: 0.103333, value: 0.1151}, {at: 0.12, value: 0.1017}, {at: 0.136667, value: 0.0918}, {at: 0.153333, value: 0.0851}, {at: 0.17, value: 0.0812}, {at: 0.186667, value: 0.08}, {at: 0.236667, value: 0.0801}, {at: 0.353333, value: 0.0821}, {at: 0.403333, value: 0.0841}, {at: 0.57, value: 0.093}, {at: 0.703333, value: 0.0969}, {at: 0.886667, value: 0.0993}, {at: 1.103333, value: 0.1}, {at: 1.12, value: 0.1047}, {at: 1.136667, value: 0.1212}, {at: 1.153333, value: 0.1541}, {at: 1.17, value: 0.2099}, {at: 1.186667, value: 0.2941}, {at: 1.203333, value: 0.4012}, {at: 1.22, value: 0.5101}, {at: 1.236667, value: 0.6032}, {at: 1.253333, value: 0.6776}, {at: 1.27, value: 0.736}, {at: 1.286667, value: 0.782}, {at: 1.303333, value: 0.8183}, {at: 1.32, value: 0.847}, {at: 1.336667, value: 0.8694}, {at: 1.353333, value: 0.8867}, {at: 1.37, value: 0.8997}, {at: 1.386667, value: 0.9091}, {at: 1.403333, value: 0.9154}, {at: 1.42, value: 0.9189}, {at: 1.436667, value: 0.92}, {at: 4.336667, value: 0.92}]}
            >
              <Pill id="from" start={-61.38} />
              <Pill id="to" start={-61.38} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="circle-circle@3944">
      <Morph
        id="shape"
        duration={0.1333}
        fill="#4e5e8c"
        progress={1}
        scale={[{at: 0.003333, value: 0.4849}, {at: 0.02, value: 0.48}, {at: 0.12, value: 0.48}]}
        start={65.73}
      >
        <Circle id="from" start={-65.73} />
        <Circle id="to" start={-65.73} />
      </Morph>
    </Group>
    <Group id="circle-cookie-6@3952">
      <Morph
        id="shape"
        duration={0.7833}
        fill="#4e5e8c"
        progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0018}, {at: 0.03, value: 0.0077}, {at: 0.046667, value: 0.0183}, {at: 0.063333, value: 0.0343}, {at: 0.08, value: 0.0563}, {at: 0.096667, value: 0.0851}, {at: 0.113333, value: 0.121}, {at: 0.13, value: 0.1638}, {at: 0.146667, value: 0.2126}, {at: 0.213333, value: 0.4304}, {at: 0.23, value: 0.4816}, {at: 0.246667, value: 0.5295}, {at: 0.28, value: 0.6146}, {at: 0.296667, value: 0.6521}, {at: 0.33, value: 0.7179}, {at: 0.363333, value: 0.773}, {at: 0.396667, value: 0.8192}, {at: 0.43, value: 0.8578}, {at: 0.48, value: 0.9041}, {at: 0.513333, value: 0.9284}, {at: 0.563333, value: 0.9568}, {at: 0.613333, value: 0.977}, {at: 0.663333, value: 0.9903}, {at: 0.713333, value: 0.9977}, {at: 0.763333, value: 1}]}
        rotate={[{at: -0.003333, value: -0.1579}, {at: 0.013333, value: -0.6473}, {at: 0.03, value: -1.493}, {at: 0.046667, value: -2.7215}, {at: 0.063333, value: -4.3612}, {at: 0.08, value: -6.442}, {at: 0.096667, value: -8.9948}, {at: 0.113333, value: -12.05}, {at: 0.13, value: -15.64}, {at: 0.146667, value: -19.8}, {at: 0.163333, value: -24.55}, {at: 0.18, value: -29.91}, {at: 0.196667, value: -35.89}, {at: 0.213333, value: -42.5}, {at: 0.23, value: -49.73}, {at: 0.246667, value: -57.55}, {at: 0.263333, value: -65.91}, {at: 0.28, value: -74.75}, {at: 0.296667, value: -83.99}, {at: 0.313333, value: -93.55}, {at: 0.33, value: -103.32}, {at: 0.38, value: -133.01}, {at: 0.396667, value: -142.75}, {at: 0.413333, value: -152.31}, {at: 0.43, value: -161.63}, {at: 0.446667, value: -170.69}, {at: 0.463333, value: -179.46}, {at: 0.48, value: -187.93}, {at: 0.496667, value: -196.09}, {at: 0.513333, value: -203.93}, {at: 0.53, value: -211.46}, {at: 0.546667, value: -218.69}, {at: 0.563333, value: -225.62}, {at: 0.58, value: -232.25}, {at: 0.596667, value: -238.61}, {at: 0.613333, value: -244.7}, {at: 0.63, value: -250.53}, {at: 0.646667, value: -256.11}, {at: 0.663333, value: -261.44}, {at: 0.68, value: -266.56}, {at: 0.696667, value: -271.45}, {at: 0.713333, value: -276.13}, {at: 0.73, value: -280.61}, {at: 0.746667, value: -284.9}, {at: 0.763333, value: -289.01}]}
        scale={[{at: -0.003333, value: 0.481}, {at: 0.013333, value: 0.4842}, {at: 0.03, value: 0.4899}, {at: 0.046667, value: 0.4984}, {at: 0.063333, value: 0.5103}, {at: 0.08, value: 0.526}, {at: 0.096667, value: 0.5462}, {at: 0.113333, value: 0.5714}, {at: 0.13, value: 0.6025}, {at: 0.146667, value: 0.6399}, {at: 0.163333, value: 0.684}, {at: 0.18, value: 0.7345}, {at: 0.196667, value: 0.7901}, {at: 0.23, value: 0.9079}, {at: 0.246667, value: 0.9652}, {at: 0.263333, value: 1.0193}, {at: 0.28, value: 1.0692}, {at: 0.296667, value: 1.1147}, {at: 0.313333, value: 1.1559}, {at: 0.33, value: 1.1931}, {at: 0.346667, value: 1.2267}, {at: 0.363333, value: 1.2571}, {at: 0.38, value: 1.2844}, {at: 0.396667, value: 1.3092}, {at: 0.413333, value: 1.3315}, {at: 0.43, value: 1.3518}, {at: 0.446667, value: 1.3701}, {at: 0.463333, value: 1.3866}, {at: 0.48, value: 1.4015}, {at: 0.496667, value: 1.415}, {at: 0.513333, value: 1.4272}, {at: 0.53, value: 1.4381}, {at: 0.546667, value: 1.4478}, {at: 0.563333, value: 1.4565}, {at: 0.58, value: 1.4643}, {at: 0.613333, value: 1.4771}, {at: 0.63, value: 1.4822}, {at: 0.663333, value: 1.4904}, {at: 0.68, value: 1.4935}, {at: 0.713333, value: 1.4977}, {at: 0.73, value: 1.499}, {at: 0.763333, value: 1.5}]}
        start={65.87}
      >
        <Circle id="from" start={-65.87} />
        <Cookie6 id="to" start={-65.87} />
      </Morph>
    </Group>
    <Group id="cookie-6-pill@3999">
      <Union id="shape" duration={0.7833} fill="#4e5e8c" start={66.65}>
        <Intersect
          id="a"
          x={[{at: 0, value: -0.0325}, {at: 0.033333, value: -0.3199}, {at: 0.05, value: -0.5969}, {at: 0.066667, value: -0.981}, {at: 0.083333, value: -1.489}, {at: 0.1, value: -2.1406}, {at: 0.116667, value: -2.9573}, {at: 0.133333, value: -3.9618}, {at: 0.15, value: -5.1733}, {at: 0.166667, value: -6.601}, {at: 0.183333, value: -8.2341}, {at: 0.2, value: -10.03}, {at: 0.25, value: -15.7}, {at: 0.266667, value: -17.45}, {at: 0.283333, value: -19.06}, {at: 0.3, value: -20.53}, {at: 0.316667, value: -21.87}, {at: 0.333333, value: -23.07}, {at: 0.35, value: -24.16}, {at: 0.383333, value: -26.03}, {at: 0.416667, value: -27.55}, {at: 0.45, value: -28.8}, {at: 0.483333, value: -29.81}, {at: 0.516667, value: -30.64}, {at: 0.566667, value: -31.59}, {at: 0.616667, value: -32.26}, {at: 0.666667, value: -32.69}, {at: 0.716667, value: -32.93}, {at: 0.766667, value: -33}]}
        >
          <Morph
            id="half"
            progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0018}, {at: 0.033333, value: 0.0077}, {at: 0.05, value: 0.0183}, {at: 0.066667, value: 0.0343}, {at: 0.083333, value: 0.0563}, {at: 0.1, value: 0.0851}, {at: 0.116667, value: 0.121}, {at: 0.133333, value: 0.1638}, {at: 0.15, value: 0.2126}, {at: 0.216667, value: 0.4304}, {at: 0.233333, value: 0.4816}, {at: 0.25, value: 0.5295}, {at: 0.283333, value: 0.6146}, {at: 0.3, value: 0.6521}, {at: 0.333333, value: 0.7179}, {at: 0.366667, value: 0.773}, {at: 0.4, value: 0.8192}, {at: 0.433333, value: 0.8578}, {at: 0.483333, value: 0.9041}, {at: 0.516667, value: 0.9284}, {at: 0.566667, value: 0.9568}, {at: 0.616667, value: 0.977}, {at: 0.666667, value: 0.9903}, {at: 0.716667, value: 0.9977}, {at: 0.766667, value: 1}]}
            rotate={[{at: 0, value: -292.93}, {at: 0.016667, value: -296.69}, {at: 0.033333, value: -300.29}, {at: 0.05, value: -303.73}, {at: 0.066667, value: -307.03}, {at: 0.083333, value: -310.18}, {at: 0.1, value: -313.19}, {at: 0.116667, value: -316.07}, {at: 0.133333, value: -318.82}, {at: 0.15, value: -321.45}, {at: 0.166667, value: -323.96}, {at: 0.183333, value: -326.36}, {at: 0.2, value: -328.64}, {at: 0.216667, value: -330.82}, {at: 0.233333, value: -332.9}, {at: 0.25, value: -334.88}, {at: 0.283333, value: -338.55}, {at: 0.3, value: -340.25}, {at: 0.333333, value: -343.39}, {at: 0.35, value: -344.83}, {at: 0.383333, value: -347.49}, {at: 0.4, value: -348.7}, {at: 0.433333, value: -350.91}, {at: 0.45, value: -351.92}, {at: 0.483333, value: -353.72}, {at: 0.5, value: -354.53}, {at: 0.533333, value: -355.96}, {at: 0.55, value: -356.58}, {at: 0.583333, value: -357.66}, {at: 0.6, value: -358.12}, {at: 0.633333, value: -358.88}, {at: 0.683333, value: -359.64}, {at: 0.716667, value: -359.91}, {at: 0.75, value: -360}, {at: 0.766667, value: -360}]}
            scale={[{at: 0, value: 1.4988}, {at: 0.016667, value: 1.4948}, {at: 0.033333, value: 1.4878}, {at: 0.05, value: 1.4772}, {at: 0.066667, value: 1.4625}, {at: 0.083333, value: 1.4431}, {at: 0.1, value: 1.4183}, {at: 0.116667, value: 1.3871}, {at: 0.133333, value: 1.3487}, {at: 0.15, value: 1.3025}, {at: 0.166667, value: 1.248}, {at: 0.183333, value: 1.1856}, {at: 0.2, value: 1.1169}, {at: 0.233333, value: 0.9714}, {at: 0.25, value: 0.9006}, {at: 0.266667, value: 0.8338}, {at: 0.283333, value: 0.7722}, {at: 0.3, value: 0.716}, {at: 0.316667, value: 0.6651}, {at: 0.333333, value: 0.6191}, {at: 0.35, value: 0.5776}, {at: 0.366667, value: 0.5401}, {at: 0.383333, value: 0.5063}, {at: 0.4, value: 0.4757}, {at: 0.416667, value: 0.4481}, {at: 0.433333, value: 0.4231}, {at: 0.45, value: 0.4005}, {at: 0.466667, value: 0.3801}, {at: 0.483333, value: 0.3616}, {at: 0.5, value: 0.345}, {at: 0.516667, value: 0.33}, {at: 0.533333, value: 0.3165}, {at: 0.55, value: 0.3044}, {at: 0.566667, value: 0.2937}, {at: 0.583333, value: 0.2841}, {at: 0.6, value: 0.2757}, {at: 0.616667, value: 0.2683}, {at: 0.633333, value: 0.2619}, {at: 0.666667, value: 0.2519}, {at: 0.683333, value: 0.2481}, {at: 0.716667, value: 0.2428}, {at: 0.733333, value: 0.2412}, {at: 0.766667, value: 0.24}]}
          >
            <Cookie6 id="from" start={-66.65} />
            <Pill id="to" start={-66.65} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={-10000} y={0} />
        </Intersect>
        <Intersect
          id="b"
          x={[{at: 0, value: 0.0325}, {at: 0.033333, value: 0.3199}, {at: 0.05, value: 0.5969}, {at: 0.066667, value: 0.981}, {at: 0.083333, value: 1.489}, {at: 0.1, value: 2.1406}, {at: 0.116667, value: 2.9573}, {at: 0.133333, value: 3.9618}, {at: 0.15, value: 5.1733}, {at: 0.166667, value: 6.601}, {at: 0.183333, value: 8.2341}, {at: 0.2, value: 10.03}, {at: 0.25, value: 15.7}, {at: 0.266667, value: 17.45}, {at: 0.283333, value: 19.06}, {at: 0.3, value: 20.53}, {at: 0.316667, value: 21.87}, {at: 0.333333, value: 23.07}, {at: 0.35, value: 24.16}, {at: 0.383333, value: 26.03}, {at: 0.416667, value: 27.55}, {at: 0.45, value: 28.8}, {at: 0.483333, value: 29.81}, {at: 0.516667, value: 30.64}, {at: 0.566667, value: 31.59}, {at: 0.616667, value: 32.26}, {at: 0.666667, value: 32.69}, {at: 0.716667, value: 32.93}, {at: 0.766667, value: 33}]}
        >
          <Morph
            id="half"
            progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0018}, {at: 0.033333, value: 0.0077}, {at: 0.05, value: 0.0183}, {at: 0.066667, value: 0.0343}, {at: 0.083333, value: 0.0563}, {at: 0.1, value: 0.0851}, {at: 0.116667, value: 0.121}, {at: 0.133333, value: 0.1638}, {at: 0.15, value: 0.2126}, {at: 0.216667, value: 0.4304}, {at: 0.233333, value: 0.4816}, {at: 0.25, value: 0.5295}, {at: 0.283333, value: 0.6146}, {at: 0.3, value: 0.6521}, {at: 0.333333, value: 0.7179}, {at: 0.366667, value: 0.773}, {at: 0.4, value: 0.8192}, {at: 0.433333, value: 0.8578}, {at: 0.483333, value: 0.9041}, {at: 0.516667, value: 0.9284}, {at: 0.566667, value: 0.9568}, {at: 0.616667, value: 0.977}, {at: 0.666667, value: 0.9903}, {at: 0.716667, value: 0.9977}, {at: 0.766667, value: 1}]}
            rotate={[{at: 0, value: -292.93}, {at: 0.016667, value: -296.69}, {at: 0.033333, value: -300.29}, {at: 0.05, value: -303.73}, {at: 0.066667, value: -307.03}, {at: 0.083333, value: -310.18}, {at: 0.1, value: -313.19}, {at: 0.116667, value: -316.07}, {at: 0.133333, value: -318.82}, {at: 0.15, value: -321.45}, {at: 0.166667, value: -323.96}, {at: 0.183333, value: -326.36}, {at: 0.2, value: -328.64}, {at: 0.216667, value: -330.82}, {at: 0.233333, value: -332.9}, {at: 0.25, value: -334.88}, {at: 0.283333, value: -338.55}, {at: 0.3, value: -340.25}, {at: 0.333333, value: -343.39}, {at: 0.35, value: -344.83}, {at: 0.383333, value: -347.49}, {at: 0.4, value: -348.7}, {at: 0.433333, value: -350.91}, {at: 0.45, value: -351.92}, {at: 0.483333, value: -353.72}, {at: 0.5, value: -354.53}, {at: 0.533333, value: -355.96}, {at: 0.55, value: -356.58}, {at: 0.583333, value: -357.66}, {at: 0.6, value: -358.12}, {at: 0.633333, value: -358.88}, {at: 0.683333, value: -359.64}, {at: 0.716667, value: -359.91}, {at: 0.75, value: -360}, {at: 0.766667, value: -360}]}
            scale={[{at: 0, value: 1.4988}, {at: 0.016667, value: 1.4948}, {at: 0.033333, value: 1.4878}, {at: 0.05, value: 1.4772}, {at: 0.066667, value: 1.4625}, {at: 0.083333, value: 1.4431}, {at: 0.1, value: 1.4183}, {at: 0.116667, value: 1.3871}, {at: 0.133333, value: 1.3487}, {at: 0.15, value: 1.3025}, {at: 0.166667, value: 1.248}, {at: 0.183333, value: 1.1856}, {at: 0.2, value: 1.1169}, {at: 0.233333, value: 0.9714}, {at: 0.25, value: 0.9006}, {at: 0.266667, value: 0.8338}, {at: 0.283333, value: 0.7722}, {at: 0.3, value: 0.716}, {at: 0.316667, value: 0.6651}, {at: 0.333333, value: 0.6191}, {at: 0.35, value: 0.5776}, {at: 0.366667, value: 0.5401}, {at: 0.383333, value: 0.5063}, {at: 0.4, value: 0.4757}, {at: 0.416667, value: 0.4481}, {at: 0.433333, value: 0.4231}, {at: 0.45, value: 0.4005}, {at: 0.466667, value: 0.3801}, {at: 0.483333, value: 0.3616}, {at: 0.5, value: 0.345}, {at: 0.516667, value: 0.33}, {at: 0.533333, value: 0.3165}, {at: 0.55, value: 0.3044}, {at: 0.566667, value: 0.2937}, {at: 0.583333, value: 0.2841}, {at: 0.6, value: 0.2757}, {at: 0.616667, value: 0.2683}, {at: 0.633333, value: 0.2619}, {at: 0.666667, value: 0.2519}, {at: 0.683333, value: 0.2481}, {at: 0.716667, value: 0.2428}, {at: 0.733333, value: 0.2412}, {at: 0.766667, value: 0.24}]}
          >
            <Cookie6 id="from" start={-66.65} />
            <Pill id="to" start={-66.65} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={10000} y={0} />
        </Intersect>
        <Intersect id="bridge">
          <Rect
            id="gap"
            h={2e4}
            w={[{at: 0, value: 0.0649}, {at: 0.016667, value: 0.2715}, {at: 0.033333, value: 0.6398}, {at: 0.05, value: 1.1938}, {at: 0.066667, value: 1.962}, {at: 0.083333, value: 2.9781}, {at: 0.1, value: 4.2811}, {at: 0.116667, value: 5.9147}, {at: 0.133333, value: 7.9236}, {at: 0.15, value: 10.35}, {at: 0.166667, value: 13.2}, {at: 0.183333, value: 16.47}, {at: 0.2, value: 20.07}, {at: 0.233333, value: 27.69}, {at: 0.25, value: 31.4}, {at: 0.266667, value: 34.89}, {at: 0.283333, value: 38.12}, {at: 0.3, value: 41.07}, {at: 0.316667, value: 43.73}, {at: 0.333333, value: 46.14}, {at: 0.35, value: 48.32}, {at: 0.366667, value: 50.28}, {at: 0.383333, value: 52.05}, {at: 0.4, value: 53.65}, {at: 0.416667, value: 55.1}, {at: 0.433333, value: 56.41}, {at: 0.45, value: 57.59}, {at: 0.466667, value: 58.66}, {at: 0.483333, value: 59.63}, {at: 0.516667, value: 61.29}, {at: 0.533333, value: 61.99}, {at: 0.566667, value: 63.19}, {at: 0.583333, value: 63.69}, {at: 0.616667, value: 64.52}, {at: 0.666667, value: 65.38}, {at: 0.716667, value: 65.85}, {at: 0.766667, value: 66}]}
          />
          <Union id="slice" scaleX={1000}>
            <Morph
              id="middle"
              progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0018}, {at: 0.033333, value: 0.0077}, {at: 0.05, value: 0.0183}, {at: 0.066667, value: 0.0343}, {at: 0.083333, value: 0.0563}, {at: 0.1, value: 0.0851}, {at: 0.116667, value: 0.121}, {at: 0.133333, value: 0.1638}, {at: 0.15, value: 0.2126}, {at: 0.216667, value: 0.4304}, {at: 0.233333, value: 0.4816}, {at: 0.25, value: 0.5295}, {at: 0.283333, value: 0.6146}, {at: 0.3, value: 0.6521}, {at: 0.333333, value: 0.7179}, {at: 0.366667, value: 0.773}, {at: 0.4, value: 0.8192}, {at: 0.433333, value: 0.8578}, {at: 0.483333, value: 0.9041}, {at: 0.516667, value: 0.9284}, {at: 0.566667, value: 0.9568}, {at: 0.616667, value: 0.977}, {at: 0.666667, value: 0.9903}, {at: 0.716667, value: 0.9977}, {at: 0.766667, value: 1}]}
              rotate={[{at: 0, value: -292.93}, {at: 0.016667, value: -296.69}, {at: 0.033333, value: -300.29}, {at: 0.05, value: -303.73}, {at: 0.066667, value: -307.03}, {at: 0.083333, value: -310.18}, {at: 0.1, value: -313.19}, {at: 0.116667, value: -316.07}, {at: 0.133333, value: -318.82}, {at: 0.15, value: -321.45}, {at: 0.166667, value: -323.96}, {at: 0.183333, value: -326.36}, {at: 0.2, value: -328.64}, {at: 0.216667, value: -330.82}, {at: 0.233333, value: -332.9}, {at: 0.25, value: -334.88}, {at: 0.283333, value: -338.55}, {at: 0.3, value: -340.25}, {at: 0.333333, value: -343.39}, {at: 0.35, value: -344.83}, {at: 0.383333, value: -347.49}, {at: 0.4, value: -348.7}, {at: 0.433333, value: -350.91}, {at: 0.45, value: -351.92}, {at: 0.483333, value: -353.72}, {at: 0.5, value: -354.53}, {at: 0.533333, value: -355.96}, {at: 0.55, value: -356.58}, {at: 0.583333, value: -357.66}, {at: 0.6, value: -358.12}, {at: 0.633333, value: -358.88}, {at: 0.683333, value: -359.64}, {at: 0.716667, value: -359.91}, {at: 0.75, value: -360}, {at: 0.766667, value: -360}]}
              scale={[{at: 0, value: 1.4988}, {at: 0.016667, value: 1.4948}, {at: 0.033333, value: 1.4878}, {at: 0.05, value: 1.4772}, {at: 0.066667, value: 1.4625}, {at: 0.083333, value: 1.4431}, {at: 0.1, value: 1.4183}, {at: 0.116667, value: 1.3871}, {at: 0.133333, value: 1.3487}, {at: 0.15, value: 1.3025}, {at: 0.166667, value: 1.248}, {at: 0.183333, value: 1.1856}, {at: 0.2, value: 1.1169}, {at: 0.233333, value: 0.9714}, {at: 0.25, value: 0.9006}, {at: 0.266667, value: 0.8338}, {at: 0.283333, value: 0.7722}, {at: 0.3, value: 0.716}, {at: 0.316667, value: 0.6651}, {at: 0.333333, value: 0.6191}, {at: 0.35, value: 0.5776}, {at: 0.366667, value: 0.5401}, {at: 0.383333, value: 0.5063}, {at: 0.4, value: 0.4757}, {at: 0.416667, value: 0.4481}, {at: 0.433333, value: 0.4231}, {at: 0.45, value: 0.4005}, {at: 0.466667, value: 0.3801}, {at: 0.483333, value: 0.3616}, {at: 0.5, value: 0.345}, {at: 0.516667, value: 0.33}, {at: 0.533333, value: 0.3165}, {at: 0.55, value: 0.3044}, {at: 0.566667, value: 0.2937}, {at: 0.583333, value: 0.2841}, {at: 0.6, value: 0.2757}, {at: 0.616667, value: 0.2683}, {at: 0.633333, value: 0.2619}, {at: 0.666667, value: 0.2519}, {at: 0.683333, value: 0.2481}, {at: 0.716667, value: 0.2428}, {at: 0.733333, value: 0.2412}, {at: 0.766667, value: 0.24}]}
            >
              <Cookie6 id="from" start={-66.65} />
              <Pill id="to" start={-66.65} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="pill-pill@4046">
      <Union id="shape" duration={10.05} fill="#4e5e8c" start={67.43}>
        <Intersect id="a" x={-33}>
          <Morph
            id="half"
            progress={1}
            rotate={[{at: 0.003333, value: -0.7186}, {at: 0.02, value: 0}, {at: 10.036667, value: 0}]}
            scale={0.24}
          >
            <Pill id="from" start={-67.43} />
            <Pill id="to" start={-67.43} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={-10000} y={0} />
        </Intersect>
        <Intersect id="b" x={33}>
          <Morph
            id="half"
            progress={1}
            rotate={[{at: 0.003333, value: -0.7186}, {at: 0.02, value: 0}, {at: 10.036667, value: 0}]}
            scale={0.24}
          >
            <Pill id="from" start={-67.43} />
            <Pill id="to" start={-67.43} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={10000} y={0} />
        </Intersect>
        <Intersect id="bridge">
          <Rect id="gap" h={2e4} w={66} />
          <Union id="slice" scaleX={1000}>
            <Morph
              id="middle"
              progress={1}
              rotate={[{at: 0.003333, value: -0.7186}, {at: 0.02, value: 0}, {at: 10.036667, value: 0}]}
              scale={0.24}
            >
              <Pill id="from" start={-67.43} />
              <Pill id="to" start={-67.43} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="square-square@4649">
      <Union id="shape" duration={0.1333} fill="#b0bff4" start={77.48}>
        <Intersect id="a" x={[{at: 0.003333, value: -39.99}, {at: 0.02, value: -40}, {at: 0.12, value: -40}]}>
          <Morph
            id="half"
            progress={1}
            scale={[{at: 0.003333, value: 6.3877}, {at: 0.02, value: 6.4}, {at: 0.12, value: 6.4}]}
          >
            <Square id="from" start={-77.48} />
            <Square id="to" start={-77.48} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={-10000} y={0} />
        </Intersect>
        <Intersect id="b" x={[{at: 0.003333, value: 39.99}, {at: 0.02, value: 40}, {at: 0.12, value: 40}]}>
          <Morph
            id="half"
            progress={1}
            scale={[{at: 0.003333, value: 6.3877}, {at: 0.02, value: 6.4}, {at: 0.12, value: 6.4}]}
          >
            <Square id="from" start={-77.48} />
            <Square id="to" start={-77.48} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={10000} y={0} />
        </Intersect>
        <Intersect id="bridge">
          <Rect id="gap" h={2e4} w={[{at: 0.003333, value: 79.97}, {at: 0.02, value: 80}, {at: 0.12, value: 80}]} />
          <Union id="slice" scaleX={1000}>
            <Morph
              id="middle"
              progress={1}
              scale={[{at: 0.003333, value: 6.3877}, {at: 0.02, value: 6.4}, {at: 0.12, value: 6.4}]}
            >
              <Square id="from" start={-77.48} />
              <Square id="to" start={-77.48} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="square-circle@4657">
      <Union id="shape" duration={0.5} fill="#b0bff4" start={77.62}>
        <Intersect
          id="a"
          x={[{at: -0.003333, value: -39.91}, {at: 0.013333, value: -39.63}, {at: 0.03, value: -39.1}, {at: 0.046667, value: -38.28}, {at: 0.063333, value: -37.09}, {at: 0.08, value: -35.44}, {at: 0.096667, value: -33.27}, {at: 0.113333, value: -30.54}, {at: 0.13, value: -27.34}, {at: 0.163333, value: -20.63}, {at: 0.18, value: -17.61}, {at: 0.196667, value: -14.95}, {at: 0.213333, value: -12.65}, {at: 0.23, value: -10.68}, {at: 0.246667, value: -8.976}, {at: 0.263333, value: -7.5114}, {at: 0.28, value: -6.2487}, {at: 0.296667, value: -5.1593}, {at: 0.313333, value: -4.2199}, {at: 0.33, value: -3.4113}, {at: 0.346667, value: -2.7176}, {at: 0.363333, value: -2.1258}, {at: 0.38, value: -1.6246}, {at: 0.413333, value: -0.8586}, {at: 0.446667, value: -0.3603}, {at: 0.48, value: -0.0853}]}
        >
          <Morph
            id="half"
            progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0048}, {at: 0.03, value: 0.0207}, {at: 0.046667, value: 0.0504}, {at: 0.063333, value: 0.0967}, {at: 0.08, value: 0.1607}, {at: 0.096667, value: 0.2397}, {at: 0.13, value: 0.414}, {at: 0.146667, value: 0.4952}, {at: 0.163333, value: 0.568}, {at: 0.18, value: 0.6319}, {at: 0.196667, value: 0.6877}, {at: 0.213333, value: 0.7361}, {at: 0.23, value: 0.7782}, {at: 0.246667, value: 0.8148}, {at: 0.263333, value: 0.8466}, {at: 0.296667, value: 0.898}, {at: 0.313333, value: 0.9186}, {at: 0.346667, value: 0.9511}, {at: 0.38, value: 0.9741}, {at: 0.413333, value: 0.9891}, {at: 0.446667, value: 0.9974}, {at: 0.48, value: 1}]}
            rotate={[{at: -0.003333, value: 0.1363}, {at: 0.013333, value: 0.5579}, {at: 0.03, value: 1.2844}, {at: 0.046667, value: 2.3371}, {at: 0.063333, value: 3.7384}, {at: 0.08, value: 5.5119}, {at: 0.096667, value: 7.6823}, {at: 0.113333, value: 10.27}, {at: 0.13, value: 13.31}, {at: 0.146667, value: 16.83}, {at: 0.163333, value: 20.84}, {at: 0.18, value: 25.36}, {at: 0.196667, value: 30.42}, {at: 0.213333, value: 36.01}, {at: 0.23, value: 42.15}, {at: 0.246667, value: 48.83}, {at: 0.263333, value: 56.01}, {at: 0.28, value: 63.68}, {at: 0.296667, value: 71.77}, {at: 0.313333, value: 80.24}, {at: 0.33, value: 89.02}, {at: 0.346667, value: 98.02}, {at: 0.396667, value: 125.61}, {at: 0.413333, value: 134.76}, {at: 0.43, value: 143.8}, {at: 0.446667, value: 152.67}, {at: 0.463333, value: 161.34}, {at: 0.48, value: 169.78}]}
            scale={[{at: -0.003333, value: 6.3885}, {at: 0.013333, value: 6.3509}, {at: 0.03, value: 6.2813}, {at: 0.046667, value: 6.1722}, {at: 0.063333, value: 6.0143}, {at: 0.08, value: 5.7964}, {at: 0.096667, value: 5.5081}, {at: 0.113333, value: 5.1459}, {at: 0.13, value: 4.7228}, {at: 0.146667, value: 4.2721}, {at: 0.163333, value: 3.8334}, {at: 0.18, value: 3.4331}, {at: 0.196667, value: 3.0812}, {at: 0.213333, value: 2.7767}, {at: 0.23, value: 2.5147}, {at: 0.246667, value: 2.2893}, {at: 0.263333, value: 2.0953}, {at: 0.28, value: 1.928}, {at: 0.296667, value: 1.7836}, {at: 0.313333, value: 1.6591}, {at: 0.33, value: 1.552}, {at: 0.346667, value: 1.4601}, {at: 0.363333, value: 1.3817}, {at: 0.38, value: 1.3153}, {at: 0.396667, value: 1.2596}, {at: 0.413333, value: 1.2138}, {at: 0.43, value: 1.1767}, {at: 0.446667, value: 1.1477}, {at: 0.463333, value: 1.1261}, {at: 0.48, value: 1.1113}]}
          >
            <Square id="from" start={-77.62} />
            <Circle id="to" start={-77.62} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={-10000} y={0} />
        </Intersect>
        <Intersect
          id="b"
          x={[{at: -0.003333, value: 39.91}, {at: 0.013333, value: 39.63}, {at: 0.03, value: 39.1}, {at: 0.046667, value: 38.28}, {at: 0.063333, value: 37.09}, {at: 0.08, value: 35.44}, {at: 0.096667, value: 33.27}, {at: 0.113333, value: 30.54}, {at: 0.13, value: 27.34}, {at: 0.163333, value: 20.63}, {at: 0.18, value: 17.61}, {at: 0.196667, value: 14.95}, {at: 0.213333, value: 12.65}, {at: 0.23, value: 10.68}, {at: 0.246667, value: 8.976}, {at: 0.263333, value: 7.5114}, {at: 0.28, value: 6.2487}, {at: 0.296667, value: 5.1593}, {at: 0.313333, value: 4.2199}, {at: 0.33, value: 3.4113}, {at: 0.346667, value: 2.7176}, {at: 0.363333, value: 2.1258}, {at: 0.38, value: 1.6246}, {at: 0.413333, value: 0.8586}, {at: 0.446667, value: 0.3603}, {at: 0.48, value: 0.0853}]}
        >
          <Morph
            id="half"
            progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0048}, {at: 0.03, value: 0.0207}, {at: 0.046667, value: 0.0504}, {at: 0.063333, value: 0.0967}, {at: 0.08, value: 0.1607}, {at: 0.096667, value: 0.2397}, {at: 0.13, value: 0.414}, {at: 0.146667, value: 0.4952}, {at: 0.163333, value: 0.568}, {at: 0.18, value: 0.6319}, {at: 0.196667, value: 0.6877}, {at: 0.213333, value: 0.7361}, {at: 0.23, value: 0.7782}, {at: 0.246667, value: 0.8148}, {at: 0.263333, value: 0.8466}, {at: 0.296667, value: 0.898}, {at: 0.313333, value: 0.9186}, {at: 0.346667, value: 0.9511}, {at: 0.38, value: 0.9741}, {at: 0.413333, value: 0.9891}, {at: 0.446667, value: 0.9974}, {at: 0.48, value: 1}]}
            rotate={[{at: -0.003333, value: 0.1363}, {at: 0.013333, value: 0.5579}, {at: 0.03, value: 1.2844}, {at: 0.046667, value: 2.3371}, {at: 0.063333, value: 3.7384}, {at: 0.08, value: 5.5119}, {at: 0.096667, value: 7.6823}, {at: 0.113333, value: 10.27}, {at: 0.13, value: 13.31}, {at: 0.146667, value: 16.83}, {at: 0.163333, value: 20.84}, {at: 0.18, value: 25.36}, {at: 0.196667, value: 30.42}, {at: 0.213333, value: 36.01}, {at: 0.23, value: 42.15}, {at: 0.246667, value: 48.83}, {at: 0.263333, value: 56.01}, {at: 0.28, value: 63.68}, {at: 0.296667, value: 71.77}, {at: 0.313333, value: 80.24}, {at: 0.33, value: 89.02}, {at: 0.346667, value: 98.02}, {at: 0.396667, value: 125.61}, {at: 0.413333, value: 134.76}, {at: 0.43, value: 143.8}, {at: 0.446667, value: 152.67}, {at: 0.463333, value: 161.34}, {at: 0.48, value: 169.78}]}
            scale={[{at: -0.003333, value: 6.3885}, {at: 0.013333, value: 6.3509}, {at: 0.03, value: 6.2813}, {at: 0.046667, value: 6.1722}, {at: 0.063333, value: 6.0143}, {at: 0.08, value: 5.7964}, {at: 0.096667, value: 5.5081}, {at: 0.113333, value: 5.1459}, {at: 0.13, value: 4.7228}, {at: 0.146667, value: 4.2721}, {at: 0.163333, value: 3.8334}, {at: 0.18, value: 3.4331}, {at: 0.196667, value: 3.0812}, {at: 0.213333, value: 2.7767}, {at: 0.23, value: 2.5147}, {at: 0.246667, value: 2.2893}, {at: 0.263333, value: 2.0953}, {at: 0.28, value: 1.928}, {at: 0.296667, value: 1.7836}, {at: 0.313333, value: 1.6591}, {at: 0.33, value: 1.552}, {at: 0.346667, value: 1.4601}, {at: 0.363333, value: 1.3817}, {at: 0.38, value: 1.3153}, {at: 0.396667, value: 1.2596}, {at: 0.413333, value: 1.2138}, {at: 0.43, value: 1.1767}, {at: 0.446667, value: 1.1477}, {at: 0.463333, value: 1.1261}, {at: 0.48, value: 1.1113}]}
          >
            <Square id="from" start={-77.62} />
            <Circle id="to" start={-77.62} />
          </Morph>
          <Rect id="side" h={2e4} w={2e4} x={10000} y={0} />
        </Intersect>
        <Intersect id="bridge">
          <Rect
            id="gap"
            h={2e4}
            w={[{at: -0.003333, value: 79.83}, {at: 0.013333, value: 79.26}, {at: 0.03, value: 78.21}, {at: 0.046667, value: 76.56}, {at: 0.063333, value: 74.18}, {at: 0.08, value: 70.89}, {at: 0.096667, value: 66.54}, {at: 0.113333, value: 61.07}, {at: 0.13, value: 54.68}, {at: 0.146667, value: 47.88}, {at: 0.163333, value: 41.26}, {at: 0.18, value: 35.22}, {at: 0.196667, value: 29.9}, {at: 0.213333, value: 25.31}, {at: 0.23, value: 21.35}, {at: 0.246667, value: 17.95}, {at: 0.263333, value: 15.02}, {at: 0.28, value: 12.5}, {at: 0.296667, value: 10.32}, {at: 0.313333, value: 8.4398}, {at: 0.33, value: 6.8226}, {at: 0.346667, value: 5.4353}, {at: 0.363333, value: 4.2515}, {at: 0.38, value: 3.2492}, {at: 0.396667, value: 2.4097}, {at: 0.413333, value: 1.7172}, {at: 0.43, value: 1.1581}, {at: 0.446667, value: 0.7205}, {at: 0.463333, value: 0.3944}, {at: 0.48, value: 0.1707}]}
          />
          <Union id="slice" scaleX={1000}>
            <Morph
              id="middle"
              progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0048}, {at: 0.03, value: 0.0207}, {at: 0.046667, value: 0.0504}, {at: 0.063333, value: 0.0967}, {at: 0.08, value: 0.1607}, {at: 0.096667, value: 0.2397}, {at: 0.13, value: 0.414}, {at: 0.146667, value: 0.4952}, {at: 0.163333, value: 0.568}, {at: 0.18, value: 0.6319}, {at: 0.196667, value: 0.6877}, {at: 0.213333, value: 0.7361}, {at: 0.23, value: 0.7782}, {at: 0.246667, value: 0.8148}, {at: 0.263333, value: 0.8466}, {at: 0.296667, value: 0.898}, {at: 0.313333, value: 0.9186}, {at: 0.346667, value: 0.9511}, {at: 0.38, value: 0.9741}, {at: 0.413333, value: 0.9891}, {at: 0.446667, value: 0.9974}, {at: 0.48, value: 1}]}
              rotate={[{at: -0.003333, value: 0.1363}, {at: 0.013333, value: 0.5579}, {at: 0.03, value: 1.2844}, {at: 0.046667, value: 2.3371}, {at: 0.063333, value: 3.7384}, {at: 0.08, value: 5.5119}, {at: 0.096667, value: 7.6823}, {at: 0.113333, value: 10.27}, {at: 0.13, value: 13.31}, {at: 0.146667, value: 16.83}, {at: 0.163333, value: 20.84}, {at: 0.18, value: 25.36}, {at: 0.196667, value: 30.42}, {at: 0.213333, value: 36.01}, {at: 0.23, value: 42.15}, {at: 0.246667, value: 48.83}, {at: 0.263333, value: 56.01}, {at: 0.28, value: 63.68}, {at: 0.296667, value: 71.77}, {at: 0.313333, value: 80.24}, {at: 0.33, value: 89.02}, {at: 0.346667, value: 98.02}, {at: 0.396667, value: 125.61}, {at: 0.413333, value: 134.76}, {at: 0.43, value: 143.8}, {at: 0.446667, value: 152.67}, {at: 0.463333, value: 161.34}, {at: 0.48, value: 169.78}]}
              scale={[{at: -0.003333, value: 6.3885}, {at: 0.013333, value: 6.3509}, {at: 0.03, value: 6.2813}, {at: 0.046667, value: 6.1722}, {at: 0.063333, value: 6.0143}, {at: 0.08, value: 5.7964}, {at: 0.096667, value: 5.5081}, {at: 0.113333, value: 5.1459}, {at: 0.13, value: 4.7228}, {at: 0.146667, value: 4.2721}, {at: 0.163333, value: 3.8334}, {at: 0.18, value: 3.4331}, {at: 0.196667, value: 3.0812}, {at: 0.213333, value: 2.7767}, {at: 0.23, value: 2.5147}, {at: 0.246667, value: 2.2893}, {at: 0.263333, value: 2.0953}, {at: 0.28, value: 1.928}, {at: 0.296667, value: 1.7836}, {at: 0.313333, value: 1.6591}, {at: 0.33, value: 1.552}, {at: 0.346667, value: 1.4601}, {at: 0.363333, value: 1.3817}, {at: 0.38, value: 1.3153}, {at: 0.396667, value: 1.2596}, {at: 0.413333, value: 1.2138}, {at: 0.43, value: 1.1767}, {at: 0.446667, value: 1.1477}, {at: 0.463333, value: 1.1261}, {at: 0.48, value: 1.1113}]}
            >
              <Square id="from" start={-77.62} />
              <Circle id="to" start={-77.62} />
            </Morph>
          </Union>
        </Intersect>
      </Union>
    </Group>
    <Group id="circle-cookie-4@4687">
      <Morph
        id="shape"
        duration={0.8333}
        fill="#b0bff4"
        progress={[{at: -0.003333, value: 0.002}, {at: 0.013333, value: 0.0016}, {at: 0.03, value: 0.0068}, {at: 0.046667, value: 0.016}, {at: 0.063333, value: 0.0298}, {at: 0.08, value: 0.0489}, {at: 0.096667, value: 0.0737}, {at: 0.113333, value: 0.1048}, {at: 0.13, value: 0.142}, {at: 0.146667, value: 0.185}, {at: 0.163333, value: 0.2328}, {at: 0.23, value: 0.4379}, {at: 0.263333, value: 0.5304}, {at: 0.28, value: 0.5721}, {at: 0.313333, value: 0.6462}, {at: 0.346667, value: 0.7092}, {at: 0.38, value: 0.7626}, {at: 0.413333, value: 0.8077}, {at: 0.446667, value: 0.846}, {at: 0.496667, value: 0.8925}, {at: 0.546667, value: 0.9282}, {at: 0.596667, value: 0.9552}, {at: 0.646667, value: 0.9748}, {at: 0.696667, value: 0.9882}, {at: 0.746667, value: 0.9963}, {at: 0.813333, value: 1}]}
        rotate={[{at: -0.003333, value: 177.98}, {at: 0.013333, value: 185.91}, {at: 0.03, value: 193.58}, {at: 0.046667, value: 200.97}, {at: 0.063333, value: 208.1}, {at: 0.08, value: 214.95}, {at: 0.096667, value: 221.55}, {at: 0.113333, value: 227.89}, {at: 0.13, value: 233.98}, {at: 0.146667, value: 239.84}, {at: 0.163333, value: 245.46}, {at: 0.18, value: 250.85}, {at: 0.196667, value: 256.03}, {at: 0.213333, value: 261.01}, {at: 0.23, value: 265.79}, {at: 0.246667, value: 270.37}, {at: 0.263333, value: 274.78}, {at: 0.28, value: 279}, {at: 0.296667, value: 283.06}, {at: 0.313333, value: 286.96}, {at: 0.33, value: 290.7}, {at: 0.346667, value: 294.29}, {at: 0.363333, value: 297.74}, {at: 0.38, value: 301.05}, {at: 0.396667, value: 304.22}, {at: 0.413333, value: 307.27}, {at: 0.43, value: 310.19}, {at: 0.446667, value: 313}, {at: 0.463333, value: 315.68}, {at: 0.48, value: 318.26}, {at: 0.496667, value: 320.73}, {at: 0.53, value: 325.37}, {at: 0.563333, value: 329.62}, {at: 0.58, value: 331.61}, {at: 0.613333, value: 335.32}, {at: 0.646667, value: 338.7}, {at: 0.68, value: 341.78}, {at: 0.713333, value: 344.56}, {at: 0.746667, value: 347.07}, {at: 0.78, value: 349.31}, {at: 0.813333, value: 351.31}]}
        scale={[{at: -0.003333, value: 1.1032}, {at: 0.013333, value: 1.1}, {at: 0.046667, value: 1.1012}, {at: 0.063333, value: 1.103}, {at: 0.08, value: 1.1059}, {at: 0.096667, value: 1.1101}, {at: 0.113333, value: 1.116}, {at: 0.13, value: 1.1237}, {at: 0.18, value: 1.1518}, {at: 0.196667, value: 1.1599}, {at: 0.213333, value: 1.1668}, {at: 0.246667, value: 1.1776}, {at: 0.28, value: 1.1852}, {at: 0.313333, value: 1.1906}, {at: 0.363333, value: 1.1959}, {at: 0.413333, value: 1.1988}, {at: 0.48, value: 1.2}, {at: 0.496667, value: 1.2019}, {at: 0.513333, value: 1.2081}, {at: 0.53, value: 1.2192}, {at: 0.546667, value: 1.2362}, {at: 0.563333, value: 1.2601}, {at: 0.58, value: 1.2923}, {at: 0.596667, value: 1.3343}, {at: 0.613333, value: 1.3875}, {at: 0.63, value: 1.4531}, {at: 0.646667, value: 1.5312}, {at: 0.663333, value: 1.6196}, {at: 0.696667, value: 1.8092}, {at: 0.713333, value: 1.8999}, {at: 0.73, value: 1.9836}, {at: 0.746667, value: 2.059}, {at: 0.763333, value: 2.1262}, {at: 0.78, value: 2.1859}, {at: 0.796667, value: 2.2388}, {at: 0.813333, value: 2.2857}]}
        start={78.12}
      >
        <Circle id="from" start={-78.12} />
        <Cookie4 id="to" start={-78.12} />
      </Morph>
    </Group>
    <Group id="cookie-4-sunny@4737">
      <Morph
        id="shape"
        duration={0.3333}
        fill="#b0bff4"
        progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0116}, {at: 0.033333, value: 0.0524}, {at: 0.05, value: 0.1316}, {at: 0.066667, value: 0.2485}, {at: 0.083333, value: 0.3823}, {at: 0.1, value: 0.5072}, {at: 0.116667, value: 0.6125}, {at: 0.133333, value: 0.6983}, {at: 0.15, value: 0.7676}, {at: 0.166667, value: 0.8236}, {at: 0.183333, value: 0.8686}, {at: 0.2, value: 0.9048}, {at: 0.216667, value: 0.9335}, {at: 0.233333, value: 0.956}, {at: 0.25, value: 0.973}, {at: 0.266667, value: 0.9855}, {at: 0.283333, value: 0.9938}, {at: 0.316667, value: 1}]}
        rotate={[{at: 0, value: 352.21}, {at: 0.033333, value: 353.86}, {at: 0.066667, value: 355.29}, {at: 0.1, value: 356.51}, {at: 0.15, value: 357.97}, {at: 0.183333, value: 358.72}, {at: 0.233333, value: 359.5}, {at: 0.266667, value: 359.81}, {at: 0.316667, value: 359.98}]}
        scale={[{at: 0, value: 2.3274}, {at: 0.016667, value: 2.3643}, {at: 0.033333, value: 2.3971}, {at: 0.05, value: 2.4263}, {at: 0.066667, value: 2.4522}, {at: 0.083333, value: 2.4752}, {at: 0.1, value: 2.4956}, {at: 0.116667, value: 2.5135}, {at: 0.133333, value: 2.5293}, {at: 0.15, value: 2.5431}, {at: 0.166667, value: 2.5551}, {at: 0.183333, value: 2.5654}, {at: 0.2, value: 2.5741}, {at: 0.216667, value: 2.5814}, {at: 0.233333, value: 2.5874}, {at: 0.25, value: 2.5921}, {at: 0.266667, value: 2.5956}, {at: 0.283333, value: 2.5981}, {at: 0.316667, value: 2.6}]}
        start={78.95}
      >
        <Cookie4 id="from" start={-78.95} />
        <Sunny id="to" start={-78.95} />
      </Morph>
    </Group>
    <Group id="circle-sunny@4757">
      <Morph
        id="shape"
        duration={1.9167}
        fill="#b0bff4"
        progress={1}
        rotate={[{at: 0.003333, value: -0.0186}, {at: 0.27, value: 0}, {at: 1.903333, value: 0}]}
        scale={2.6}
        start={79.28}
      >
        <Circle id="from" start={-79.28} />
        <Sunny id="to" start={-79.28} />
      </Morph>
    </Group>
    <Group id="sunny-very-sunny@4872">
      <Morph
        id="shape"
        duration={13.12}
        fill="#b0bff4"
        progress={[{at: 0, value: 0.002}, {at: 0.016667, value: 0.0006}, {at: 0.05, value: 0.0058}, {at: 0.1, value: 0.0255}, {at: 0.133333, value: 0.0481}, {at: 0.15, value: 0.0626}, {at: 0.183333, value: 0.0988}, {at: 0.216667, value: 0.1446}, {at: 0.25, value: 0.1991}, {at: 0.383333, value: 0.4509}, {at: 0.433333, value: 0.5359}, {at: 0.466667, value: 0.5866}, {at: 0.516667, value: 0.6539}, {at: 0.566667, value: 0.7118}, {at: 0.616667, value: 0.7613}, {at: 0.683333, value: 0.8165}, {at: 0.75, value: 0.8614}, {at: 0.816667, value: 0.8977}, {at: 0.883333, value: 0.9269}, {at: 0.966667, value: 0.955}, {at: 1.05, value: 0.9752}, {at: 1.133333, value: 0.9889}, {at: 1.216667, value: 0.9968}, {at: 1.316667, value: 1}, {at: 13.1, value: 1}]}
        rotate={[{at: 0, value: 0.2143}, {at: 0.016667, value: 0.8819}, {at: 0.033333, value: 2.0424}, {at: 0.05, value: 3.7389}, {at: 0.066667, value: 6.0171}, {at: 0.083333, value: 8.9255}, {at: 0.1, value: 12.51}, {at: 0.116667, value: 16.83}, {at: 0.133333, value: 21.92}, {at: 0.15, value: 27.82}, {at: 0.166667, value: 34.57}, {at: 0.183333, value: 42.16}, {at: 0.2, value: 50.58}, {at: 0.216667, value: 59.8}, {at: 0.233333, value: 69.72}, {at: 0.25, value: 80.25}, {at: 0.266667, value: 91.26}, {at: 0.283333, value: 102.59}, {at: 0.316667, value: 125.62}, {at: 0.333333, value: 137.05}, {at: 0.35, value: 148.28}, {at: 0.366667, value: 159.21}, {at: 0.383333, value: 169.8}, {at: 0.4, value: 180.01}, {at: 0.416667, value: 189.8}, {at: 0.433333, value: 199.17}, {at: 0.45, value: 208.12}, {at: 0.466667, value: 216.65}, {at: 0.483333, value: 224.77}, {at: 0.5, value: 232.5}, {at: 0.516667, value: 239.86}, {at: 0.533333, value: 246.85}, {at: 0.55, value: 253.49}, {at: 0.566667, value: 259.81}, {at: 0.583333, value: 265.81}, {at: 0.6, value: 271.51}, {at: 0.616667, value: 276.93}, {at: 0.633333, value: 282.08}, {at: 0.65, value: 286.98}, {at: 0.666667, value: 291.63}, {at: 0.683333, value: 296.05}, {at: 0.7, value: 300.25}, {at: 0.716667, value: 304.24}, {at: 0.733333, value: 308.03}, {at: 0.75, value: 311.63}, {at: 0.766667, value: 315.04}, {at: 0.783333, value: 318.28}, {at: 0.8, value: 321.36}, {at: 0.816667, value: 324.27}, {at: 0.833333, value: 327.03}, {at: 0.85, value: 329.64}, {at: 0.866667, value: 332.11}, {at: 0.883333, value: 334.44}, {at: 0.9, value: 336.65}, {at: 0.916667, value: 338.72}, {at: 0.933333, value: 340.68}, {at: 0.95, value: 342.52}, {at: 0.966667, value: 344.25}, {at: 0.983333, value: 345.87}, {at: 1, value: 347.38}, {at: 1.033333, value: 350.11}, {at: 1.066667, value: 352.45}, {at: 1.083333, value: 353.49}, {at: 1.116667, value: 355.31}, {at: 1.133333, value: 356.1}, {at: 1.166667, value: 357.43}, {at: 1.183333, value: 357.99}, {at: 1.216667, value: 358.89}, {at: 1.233333, value: 359.24}, {at: 1.266667, value: 359.73}, {at: 1.283333, value: 359.88}, {at: 1.316667, value: 360}, {at: 13.1, value: 360}]}
        scale={[{at: 0, value: 2.6001}, {at: 0.033333, value: 2.6013}, {at: 0.066667, value: 2.6037}, {at: 0.1, value: 2.6077}, {at: 0.133333, value: 2.6135}, {at: 0.166667, value: 2.6215}, {at: 0.183333, value: 2.6264}, {at: 0.216667, value: 2.6384}, {at: 0.233333, value: 2.6456}, {at: 0.266667, value: 2.6625}, {at: 0.283333, value: 2.6723}, {at: 0.316667, value: 2.6946}, {at: 0.35, value: 2.7199}, {at: 0.416667, value: 2.7741}, {at: 0.45, value: 2.8}, {at: 0.483333, value: 2.8239}, {at: 0.516667, value: 2.8454}, {at: 0.533333, value: 2.8553}, {at: 0.566667, value: 2.8734}, {at: 0.616667, value: 2.8968}, {at: 0.666667, value: 2.9164}, {at: 0.716667, value: 2.9327}, {at: 0.766667, value: 2.9463}, {at: 0.833333, value: 2.9612}, {at: 0.9, value: 2.9728}, {at: 0.983333, value: 2.9837}, {at: 1.05, value: 2.9901}, {at: 1.133333, value: 2.9956}, {at: 1.216667, value: 2.9988}, {at: 1.316667, value: 3}, {at: 13.1, value: 3}]}
        start={81.2}
      >
        <Sunny id="from" start={-81.2} />
        <VerySunny id="to" start={-81.2} />
      </Morph>
    </Group>
  </Group>
);
