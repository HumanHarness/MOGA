// <screen-card> (examples/industrial-ui/components/screen-card): a screenshot shown as a figure in a manual. window:
// a dark title bar with the figure's label and a recording light whose clock counts the seconds it has been on, the
// three-colour strip under it, the picture below; phone: the same picture in a slim ink body with its top right corner
// cut. It opens like a shutter, top to bottom, and can carry a hatched shadow. Key `scroll` (px of the picture at its
// own width) to move down a long page. Fills its box (`boxW` × `boxH`); the converter passes the box and the
// picture's own size (`imageW` × `imageH`), and the palette's colours.
// prettier-ignore
export const meta = {"preview":{"duration":2.5}};
export const params = {
  src: { type: 'string', default: '', group: 'Picture' },
  look: { type: 'string', default: 'window', group: 'Look' },
  label: { type: 'string', default: 'FIG. 01  /  SCREEN', group: 'Text', translate: true },
  rec: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  scroll: { type: 'number', default: 0, min: 0, group: 'Picture' },
  shadow: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  fit: { type: 'string', default: 'width', group: 'Picture' },
  exit: { type: 'string', default: 'wipe', group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 960, group: 'Box' },
  boxH: { type: 'number', default: 600, group: 'Box' },
  imageW: { type: 'number', default: 1280, group: 'Picture' },
  imageH: { type: 'number', default: 800, group: 'Picture' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  panel: { type: 'color', default: 'light-dark(#FFFFFF, #222222)', group: 'Colour' },
  bar: { type: 'color', default: '#161616', group: 'Colour' },
  barText: { type: 'color', default: '#EDEDED', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (
  <Group
    id="exit"
    opacity={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return exit === 'fade' ? 1 - k : 1;
    }}
    x={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return -boxW / 2 + left - (exit === 'wipe' ? k * 24 : 0);
    }}
    y={(t) => -boxH / 2 - boxH}
    w={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return 2 * boxW - left;
    }}
    h={(t) => 3 * boxH}
    clip
  >
    <Group
      id="box"
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -left;
      }}
      y={(t) => boxH}
    >
      <Group
        id="shadow"
        when={shadow}
        clip
        x={(t) => 18 * (look === 'phone' ? boxW / 390 : boxW / 1280) * (look === 'phone' ? 1 : 1.6)}
        y={(t) => 18 * (look === 'phone' ? boxW / 390 : boxW / 1280) * (look === 'phone' ? 1 : 1.6)}
        w={(t) => boxW}
        h={(t) => boxH}
        opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.3) / 0.3, 0, 1))}
      >
        <Path
          id="hatch"
          d="M0.0 0L-2400.0 2400M9.2 0L-2390.8 2400M18.4 0L-2381.6 2400M27.6 0L-2372.4 2400M36.8 0L-2363.2 2400M46.0 0L-2354.0 2400M55.2 0L-2344.8 2400M64.3 0L-2335.7 2400M73.5 0L-2326.5 2400M82.7 0L-2317.3 2400M91.9 0L-2308.1 2400M101.1 0L-2298.9 2400M110.3 0L-2289.7 2400M119.5 0L-2280.5 2400M128.7 0L-2271.3 2400M137.9 0L-2262.1 2400M147.1 0L-2252.9 2400M156.3 0L-2243.7 2400M165.5 0L-2234.5 2400M174.7 0L-2225.3 2400M183.8 0L-2216.2 2400M193.0 0L-2207.0 2400M202.2 0L-2197.8 2400M211.4 0L-2188.6 2400M220.6 0L-2179.4 2400M229.8 0L-2170.2 2400M239.0 0L-2161.0 2400M248.2 0L-2151.8 2400M257.4 0L-2142.6 2400M266.6 0L-2133.4 2400M275.8 0L-2124.2 2400M285.0 0L-2115.0 2400M294.2 0L-2105.8 2400M303.3 0L-2096.7 2400M312.5 0L-2087.5 2400M321.7 0L-2078.3 2400M330.9 0L-2069.1 2400M340.1 0L-2059.9 2400M349.3 0L-2050.7 2400M358.5 0L-2041.5 2400M367.7 0L-2032.3 2400M376.9 0L-2023.1 2400M386.1 0L-2013.9 2400M395.3 0L-2004.7 2400M404.5 0L-1995.5 2400M413.7 0L-1986.3 2400M422.8 0L-1977.2 2400M432.0 0L-1968.0 2400M441.2 0L-1958.8 2400M450.4 0L-1949.6 2400M459.6 0L-1940.4 2400M468.8 0L-1931.2 2400M478.0 0L-1922.0 2400M487.2 0L-1912.8 2400M496.4 0L-1903.6 2400M505.6 0L-1894.4 2400M514.8 0L-1885.2 2400M524.0 0L-1876.0 2400M533.2 0L-1866.8 2400M542.4 0L-1857.6 2400M551.5 0L-1848.5 2400M560.7 0L-1839.3 2400M569.9 0L-1830.1 2400M579.1 0L-1820.9 2400M588.3 0L-1811.7 2400M597.5 0L-1802.5 2400M606.7 0L-1793.3 2400M615.9 0L-1784.1 2400M625.1 0L-1774.9 2400M634.3 0L-1765.7 2400M643.5 0L-1756.5 2400M652.7 0L-1747.3 2400M661.9 0L-1738.1 2400M671.0 0L-1729.0 2400M680.2 0L-1719.8 2400M689.4 0L-1710.6 2400M698.6 0L-1701.4 2400M707.8 0L-1692.2 2400M717.0 0L-1683.0 2400M726.2 0L-1673.8 2400M735.4 0L-1664.6 2400M744.6 0L-1655.4 2400M753.8 0L-1646.2 2400M763.0 0L-1637.0 2400M772.2 0L-1627.8 2400M781.4 0L-1618.6 2400M790.5 0L-1609.5 2400M799.7 0L-1600.3 2400M808.9 0L-1591.1 2400M818.1 0L-1581.9 2400M827.3 0L-1572.7 2400M836.5 0L-1563.5 2400M845.7 0L-1554.3 2400M854.9 0L-1545.1 2400M864.1 0L-1535.9 2400M873.3 0L-1526.7 2400M882.5 0L-1517.5 2400M891.7 0L-1508.3 2400M900.9 0L-1499.1 2400M910.0 0L-1490.0 2400M919.2 0L-1480.8 2400M928.4 0L-1471.6 2400M937.6 0L-1462.4 2400M946.8 0L-1453.2 2400M956.0 0L-1444.0 2400M965.2 0L-1434.8 2400M974.4 0L-1425.6 2400M983.6 0L-1416.4 2400M992.8 0L-1407.2 2400M1002.0 0L-1398.0 2400M1011.2 0L-1388.8 2400M1020.4 0L-1379.6 2400M1029.5 0L-1370.5 2400M1038.7 0L-1361.3 2400M1047.9 0L-1352.1 2400M1057.1 0L-1342.9 2400M1066.3 0L-1333.7 2400M1075.5 0L-1324.5 2400M1084.7 0L-1315.3 2400M1093.9 0L-1306.1 2400M1103.1 0L-1296.9 2400M1112.3 0L-1287.7 2400M1121.5 0L-1278.5 2400M1130.7 0L-1269.3 2400M1139.9 0L-1260.1 2400M1149.0 0L-1251.0 2400M1158.2 0L-1241.8 2400M1167.4 0L-1232.6 2400M1176.6 0L-1223.4 2400M1185.8 0L-1214.2 2400M1195.0 0L-1205.0 2400M1204.2 0L-1195.8 2400M1213.4 0L-1186.6 2400M1222.6 0L-1177.4 2400M1231.8 0L-1168.2 2400M1241.0 0L-1159.0 2400M1250.2 0L-1149.8 2400M1259.4 0L-1140.6 2400M1268.5 0L-1131.5 2400M1277.7 0L-1122.3 2400M1286.9 0L-1113.1 2400M1296.1 0L-1103.9 2400M1305.3 0L-1094.7 2400M1314.5 0L-1085.5 2400M1323.7 0L-1076.3 2400M1332.9 0L-1067.1 2400M1342.1 0L-1057.9 2400M1351.3 0L-1048.7 2400M1360.5 0L-1039.5 2400M1369.7 0L-1030.3 2400M1378.9 0L-1021.1 2400M1388.1 0L-1011.9 2400M1397.2 0L-1002.8 2400M1406.4 0L-993.6 2400M1415.6 0L-984.4 2400M1424.8 0L-975.2 2400M1434.0 0L-966.0 2400M1443.2 0L-956.8 2400M1452.4 0L-947.6 2400M1461.6 0L-938.4 2400M1470.8 0L-929.2 2400M1480.0 0L-920.0 2400M1489.2 0L-910.8 2400M1498.4 0L-901.6 2400M1507.6 0L-892.4 2400M1516.7 0L-883.3 2400M1525.9 0L-874.1 2400M1535.1 0L-864.9 2400M1544.3 0L-855.7 2400M1553.5 0L-846.5 2400M1562.7 0L-837.3 2400M1571.9 0L-828.1 2400M1581.1 0L-818.9 2400M1590.3 0L-809.7 2400M1599.5 0L-800.5 2400M1608.7 0L-791.3 2400M1617.9 0L-782.1 2400M1627.1 0L-772.9 2400M1636.2 0L-763.8 2400M1645.4 0L-754.6 2400M1654.6 0L-745.4 2400M1663.8 0L-736.2 2400M1673.0 0L-727.0 2400M1682.2 0L-717.8 2400M1691.4 0L-708.6 2400M1700.6 0L-699.4 2400M1709.8 0L-690.2 2400M1719.0 0L-681.0 2400M1728.2 0L-671.8 2400M1737.4 0L-662.6 2400M1746.6 0L-653.4 2400M1755.7 0L-644.3 2400M1764.9 0L-635.1 2400M1774.1 0L-625.9 2400M1783.3 0L-616.7 2400M1792.5 0L-607.5 2400M1801.7 0L-598.3 2400M1810.9 0L-589.1 2400M1820.1 0L-579.9 2400M1829.3 0L-570.7 2400M1838.5 0L-561.5 2400M1847.7 0L-552.3 2400M1856.9 0L-543.1 2400M1866.1 0L-533.9 2400M1875.2 0L-524.8 2400M1884.4 0L-515.6 2400M1893.6 0L-506.4 2400M1902.8 0L-497.2 2400M1912.0 0L-488.0 2400M1921.2 0L-478.8 2400M1930.4 0L-469.6 2400M1939.6 0L-460.4 2400M1948.8 0L-451.2 2400M1958.0 0L-442.0 2400M1967.2 0L-432.8 2400M1976.4 0L-423.6 2400M1985.6 0L-414.4 2400M1994.7 0L-405.3 2400M2003.9 0L-396.1 2400M2013.1 0L-386.9 2400M2022.3 0L-377.7 2400M2031.5 0L-368.5 2400M2040.7 0L-359.3 2400M2049.9 0L-350.1 2400M2059.1 0L-340.9 2400M2068.3 0L-331.7 2400M2077.5 0L-322.5 2400M2086.7 0L-313.3 2400M2095.9 0L-304.1 2400M2105.1 0L-294.9 2400M2114.2 0L-285.8 2400M2123.4 0L-276.6 2400M2132.6 0L-267.4 2400M2141.8 0L-258.2 2400M2151.0 0L-249.0 2400M2160.2 0L-239.8 2400M2169.4 0L-230.6 2400M2178.6 0L-221.4 2400M2187.8 0L-212.2 2400M2197.0 0L-203.0 2400M2206.2 0L-193.8 2400M2215.4 0L-184.6 2400M2224.6 0L-175.4 2400M2233.8 0L-166.2 2400M2242.9 0L-157.1 2400M2252.1 0L-147.9 2400M2261.3 0L-138.7 2400M2270.5 0L-129.5 2400M2279.7 0L-120.3 2400M2288.9 0L-111.1 2400M2298.1 0L-101.9 2400M2307.3 0L-92.7 2400M2316.5 0L-83.5 2400M2325.7 0L-74.3 2400M2334.9 0L-65.1 2400M2344.1 0L-55.9 2400M2353.3 0L-46.7 2400M2362.4 0L-37.6 2400M2371.6 0L-28.4 2400M2380.8 0L-19.2 2400M2390.0 0L-10.0 2400M2399.2 0L-0.8 2400M2408.4 0L8.4 2400M2417.6 0L17.6 2400M2426.8 0L26.8 2400M2436.0 0L36.0 2400M2445.2 0L45.2 2400M2454.4 0L54.4 2400M2463.6 0L63.6 2400M2472.8 0L72.8 2400M2481.9 0L81.9 2400M2491.1 0L91.1 2400M2500.3 0L100.3 2400M2509.5 0L109.5 2400M2518.7 0L118.7 2400M2527.9 0L127.9 2400M2537.1 0L137.1 2400M2546.3 0L146.3 2400M2555.5 0L155.5 2400M2564.7 0L164.7 2400M2573.9 0L173.9 2400M2583.1 0L183.1 2400M2592.3 0L192.3 2400M2601.4 0L201.4 2400M2610.6 0L210.6 2400M2619.8 0L219.8 2400M2629.0 0L229.0 2400M2638.2 0L238.2 2400M2647.4 0L247.4 2400M2656.6 0L256.6 2400M2665.8 0L265.8 2400M2675.0 0L275.0 2400M2684.2 0L284.2 2400M2693.4 0L293.4 2400M2702.6 0L302.6 2400M2711.8 0L311.8 2400M2720.9 0L320.9 2400M2730.1 0L330.1 2400M2739.3 0L339.3 2400M2748.5 0L348.5 2400M2757.7 0L357.7 2400M2766.9 0L366.9 2400M2776.1 0L376.1 2400M2785.3 0L385.3 2400M2794.5 0L394.5 2400M2803.7 0L403.7 2400M2812.9 0L412.9 2400M2822.1 0L422.1 2400M2831.3 0L431.3 2400M2840.4 0L440.4 2400M2849.6 0L449.6 2400M2858.8 0L458.8 2400M2868.0 0L468.0 2400M2877.2 0L477.2 2400M2886.4 0L486.4 2400M2895.6 0L495.6 2400M2904.8 0L504.8 2400M2914.0 0L514.0 2400M2923.2 0L523.2 2400M2932.4 0L532.4 2400M2941.6 0L541.6 2400M2950.8 0L550.8 2400M2959.9 0L559.9 2400M2969.1 0L569.1 2400M2978.3 0L578.3 2400M2987.5 0L587.5 2400M2996.7 0L596.7 2400M3005.9 0L605.9 2400M3015.1 0L615.1 2400M3024.3 0L624.3 2400M3033.5 0L633.5 2400M3042.7 0L642.7 2400M3051.9 0L651.9 2400M3061.1 0L661.1 2400M3070.3 0L670.3 2400M3079.5 0L679.5 2400M3088.6 0L688.6 2400M3097.8 0L697.8 2400M3107.0 0L707.0 2400M3116.2 0L716.2 2400M3125.4 0L725.4 2400M3134.6 0L734.6 2400M3143.8 0L743.8 2400M3153.0 0L753.0 2400M3162.2 0L762.2 2400M3171.4 0L771.4 2400M3180.6 0L780.6 2400M3189.8 0L789.8 2400M3199.0 0L799.0 2400M3208.1 0L808.1 2400M3217.3 0L817.3 2400M3226.5 0L826.5 2400M3235.7 0L835.7 2400M3244.9 0L844.9 2400M3254.1 0L854.1 2400M3263.3 0L863.3 2400M3272.5 0L872.5 2400M3281.7 0L881.7 2400M3290.9 0L890.9 2400M3300.1 0L900.1 2400M3309.3 0L909.3 2400M3318.5 0L918.5 2400M3327.6 0L927.6 2400M3336.8 0L936.8 2400M3346.0 0L946.0 2400M3355.2 0L955.2 2400M3364.4 0L964.4 2400M3373.6 0L973.6 2400M3382.8 0L982.8 2400M3392.0 0L992.0 2400M3401.2 0L1001.2 2400M3410.4 0L1010.4 2400M3419.6 0L1019.6 2400M3428.8 0L1028.8 2400M3438.0 0L1038.0 2400M3447.1 0L1047.1 2400M3456.3 0L1056.3 2400M3465.5 0L1065.5 2400M3474.7 0L1074.7 2400M3483.9 0L1083.9 2400M3493.1 0L1093.1 2400M3502.3 0L1102.3 2400M3511.5 0L1111.5 2400M3520.7 0L1120.7 2400M3529.9 0L1129.9 2400M3539.1 0L1139.1 2400M3548.3 0L1148.3 2400M3557.5 0L1157.5 2400M3566.6 0L1166.6 2400M3575.8 0L1175.8 2400M3585.0 0L1185.0 2400M3594.2 0L1194.2 2400M3603.4 0L1203.4 2400M3612.6 0L1212.6 2400M3621.8 0L1221.8 2400M3631.0 0L1231.0 2400M3640.2 0L1240.2 2400M3649.4 0L1249.4 2400M3658.6 0L1258.6 2400M3667.8 0L1267.8 2400M3677.0 0L1277.0 2400M3686.1 0L1286.1 2400M3695.3 0L1295.3 2400M3704.5 0L1304.5 2400M3713.7 0L1313.7 2400M3722.9 0L1322.9 2400M3732.1 0L1332.1 2400M3741.3 0L1341.3 2400M3750.5 0L1350.5 2400M3759.7 0L1359.7 2400M3768.9 0L1368.9 2400M3778.1 0L1378.1 2400M3787.3 0L1387.3 2400M3796.5 0L1396.5 2400M3805.6 0L1405.6 2400M3814.8 0L1414.8 2400M3824.0 0L1424.0 2400M3833.2 0L1433.2 2400M3842.4 0L1442.4 2400M3851.6 0L1451.6 2400M3860.8 0L1460.8 2400M3870.0 0L1470.0 2400M3879.2 0L1479.2 2400M3888.4 0L1488.4 2400M3897.6 0L1497.6 2400M3906.8 0L1506.8 2400M3916.0 0L1516.0 2400M3925.1 0L1525.1 2400M3934.3 0L1534.3 2400M3943.5 0L1543.5 2400M3952.7 0L1552.7 2400M3961.9 0L1561.9 2400M3971.1 0L1571.1 2400M3980.3 0L1580.3 2400M3989.5 0L1589.5 2400M3998.7 0L1598.7 2400M4007.9 0L1607.9 2400M4017.1 0L1617.1 2400M4026.3 0L1626.3 2400M4035.5 0L1635.5 2400M4044.7 0L1644.7 2400M4053.8 0L1653.8 2400M4063.0 0L1663.0 2400M4072.2 0L1672.2 2400M4081.4 0L1681.4 2400M4090.6 0L1690.6 2400M4099.8 0L1699.8 2400M4109.0 0L1709.0 2400M4118.2 0L1718.2 2400M4127.4 0L1727.4 2400M4136.6 0L1736.6 2400M4145.8 0L1745.8 2400M4155.0 0L1755.0 2400M4164.2 0L1764.2 2400M4173.3 0L1773.3 2400M4182.5 0L1782.5 2400M4191.7 0L1791.7 2400M4200.9 0L1800.9 2400M4210.1 0L1810.1 2400M4219.3 0L1819.3 2400M4228.5 0L1828.5 2400M4237.7 0L1837.7 2400M4246.9 0L1846.9 2400M4256.1 0L1856.1 2400M4265.3 0L1865.3 2400M4274.5 0L1874.5 2400M4283.7 0L1883.7 2400M4292.8 0L1892.8 2400M4302.0 0L1902.0 2400M4311.2 0L1911.2 2400M4320.4 0L1920.4 2400M4329.6 0L1929.6 2400M4338.8 0L1938.8 2400M4348.0 0L1948.0 2400M4357.2 0L1957.2 2400M4366.4 0L1966.4 2400M4375.6 0L1975.6 2400M4384.8 0L1984.8 2400M4394.0 0L1994.0 2400M4403.2 0L2003.2 2400M4412.3 0L2012.3 2400M4421.5 0L2021.5 2400M4430.7 0L2030.7 2400M4439.9 0L2039.9 2400M4449.1 0L2049.1 2400M4458.3 0L2058.3 2400M4467.5 0L2067.5 2400M4476.7 0L2076.7 2400M4485.9 0L2085.9 2400M4495.1 0L2095.1 2400M4504.3 0L2104.3 2400M4513.5 0L2113.5 2400M4522.7 0L2122.7 2400M4531.8 0L2131.8 2400M4541.0 0L2141.0 2400M4550.2 0L2150.2 2400M4559.4 0L2159.4 2400M4568.6 0L2168.6 2400M4577.8 0L2177.8 2400M4587.0 0L2187.0 2400M4596.2 0L2196.2 2400M4605.4 0L2205.4 2400M4614.6 0L2214.6 2400M4623.8 0L2223.8 2400M4633.0 0L2233.0 2400M4642.2 0L2242.2 2400M4651.3 0L2251.3 2400M4660.5 0L2260.5 2400M4669.7 0L2269.7 2400M4678.9 0L2278.9 2400M4688.1 0L2288.1 2400M4697.3 0L2297.3 2400M4706.5 0L2306.5 2400M4715.7 0L2315.7 2400M4724.9 0L2324.9 2400M4734.1 0L2334.1 2400M4743.3 0L2343.3 2400M4752.5 0L2352.5 2400M4761.7 0L2361.7 2400M4770.8 0L2370.8 2400M4780.0 0L2380.0 2400M4789.2 0L2389.2 2400M4798.4 0L2398.4 2400"
          stroke={ink}
          strokeWidth={1.5}
          opacity={0.22}
          scale={(t) => (look === 'phone' ? boxW / 390 : boxW / 1280) * (look === 'phone' ? 1 : 1.6)}
        />
      </Group>
      <Group
        id="shutter"
        clip
        w={(t) => boxW + 8}
        x={-4}
        y={-4}
        h={(t) => {
          const ko = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.36, 0, 1));
          return ko * boxH + 4;
        }}
      >
        <Group id="body" x={4} y={4} mask="inverse">
          <Path
            id="corner"
            d="M-1,0H0V1Z"
            fill="#fff"
            x={(t) => boxW}
            scale={(t) => {
              const ko = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.36, 0, 1));
              return look === 'phone' && ko >= 1 ? 26 * (look === 'phone' ? boxW / 390 : boxW / 1280) : 0.0001;
            }}
          />
          <Rect
            id="ground"
            x={(t) => boxW / 2}
            y={(t) => boxH / 2}
            w={(t) => boxW + (look === 'phone' ? 0 : max(1, look === 'phone' ? boxW / 390 : boxW / 1280))}
            h={(t) => boxH + (look === 'phone' ? 0 : max(1, look === 'phone' ? boxW / 390 : boxW / 1280))}
            fill={panel}
            stroke={ink}
            strokeWidth={(t) => (look === 'phone' ? 0 : max(1, look === 'phone' ? boxW / 390 : boxW / 1280))}
          />
          <Rect id="phone-body" when={look === 'phone'} x={(t) => boxW / 2} y={(t) => boxH / 2} w={(t) => boxW} h={(t) => boxH} fill={bar} />
          <Group
            id="screen"
            x={(t) => (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)}
            y={(t) =>
              (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) +
              (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) +
              (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)
            }
            w={(t) => boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)}
            h={(t) =>
              boxH -
              (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) -
              (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) -
              2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)
            }
            clip
          >
            <Rect
              id="screen-ground"
              x={(t) => (boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / 2}
              y={(t) =>
                (boxH -
                  (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) -
                  (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) -
                  2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) /
                2
              }
              w={(t) => boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)}
              h={(t) =>
                boxH -
                (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) -
                (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) -
                2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)
              }
              fill={panel}
            />
            <Image
              id="picture"
              when={!empty(src)}
              src={src}
              fit="fill"
              w={(t) =>
                imageW *
                (fit === 'cover'
                  ? max(
                      (boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / imageW,
                      (boxH -
                        (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) -
                        (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) -
                        2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) /
                        imageH,
                    )
                  : (boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / imageW)
              }
              h={(t) =>
                imageH *
                (fit === 'cover'
                  ? max(
                      (boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / imageW,
                      (boxH -
                        (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) -
                        (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) -
                        2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) /
                        imageH,
                    )
                  : (boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / imageW)
              }
              x={(t) => (boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / 2}
              y={(t) =>
                (fit === 'cover'
                  ? 0
                  : -clamp(
                      scroll,
                      0,
                      max(
                        0,
                        imageH -
                          (boxH -
                            (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) -
                            (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) -
                            2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) /
                            ((boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / imageW),
                      ),
                    ) *
                    ((boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / imageW)) +
                (imageH *
                  (fit === 'cover'
                    ? max(
                        (boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / imageW,
                        (boxH -
                          (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) -
                          (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) -
                          2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) /
                          imageH,
                      )
                    : (boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / imageW)) /
                  2
              }
            />
          </Group>
          <Rect
            id="bar"
            when={look !== 'phone'}
            x={(t) => boxW / 2}
            y={(t) => (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) / 2}
            w={(t) => boxW}
            h={(t) => (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4)}
            fill={bar}
          />
          <Text
            id="label"
            when={look !== 'phone' && !empty(label)}
            text={label}
            font="IU Saira"
            size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
            weight={600}
            letterSpacing={0.14}
            color={barText}
            stretch={125}
            upper
            x={(t) => (look === 'phone' ? boxW / 390 : boxW / 1280) * 28.8 + size('label').w / 2}
            y={(t) => (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) / 2}
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - 0.2) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(3 * 7919 + f, u - settled) * 40);
            }}
          />
          <Row
            id="rec-row"
            when={look !== 'phone' && rec}
            align="center"
            x={(t) => boxW - (look === 'phone' ? boxW / 390 : boxW / 1280) * 28.8 - size('rec-row').w / 2}
            y={(t) => (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) / 2}
          >
            <Text
              id="rec-word"
              text="■ REC "
              font="IU Saira"
              size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
              weight={600}
              letterSpacing={0.14}
              color={barText}
              stretch={125}
              upper
              stretch={112}
              tabular
            />
            <Text
              id="rec-m1"
              text="{}"
              value={(t) => floor(floor(max(0, t) / 60) / 10) % 10}
              font="IU Saira"
              size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
              weight={600}
              letterSpacing={0.14}
              color={barText}
              stretch={125}
              upper
              stretch={112}
              tabular
            />
            <Text
              id="rec-m2"
              text="{}"
              value={(t) => floor(max(0, t) / 60) % 10}
              font="IU Saira"
              size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
              weight={600}
              letterSpacing={0.14}
              color={barText}
              stretch={125}
              upper
              stretch={112}
              tabular
            />
            <Text
              id="rec-colon"
              text=":"
              font="IU Saira"
              size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
              weight={600}
              letterSpacing={0.14}
              color={barText}
              stretch={125}
              upper
              stretch={112}
              tabular
            />
            <Text
              id="rec-s1"
              text="{}"
              value={(t) => floor((floor(max(0, t)) % 60) / 10)}
              font="IU Saira"
              size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
              weight={600}
              letterSpacing={0.14}
              color={barText}
              stretch={125}
              upper
              stretch={112}
              tabular
            />
            <Text
              id="rec-s2"
              text="{}"
              value={(t) => floor(max(0, t)) % 10}
              font="IU Saira"
              size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
              weight={600}
              letterSpacing={0.14}
              color={barText}
              stretch={125}
              upper
              stretch={112}
              tabular
            />
          </Row>
          <Rect
            id="strip-0"
            when={look !== 'phone'}
            x={(t) => (boxW * 1) / 6}
            y={(t) =>
              (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) +
              (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) / 2
            }
            w={(t) => boxW / 3 + 0.5}
            h={(t) => (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8))}
            fill="#FF00F0"
          />
          <Rect
            id="strip-1"
            when={look !== 'phone'}
            x={(t) => (boxW * 3) / 6}
            y={(t) =>
              (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) +
              (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) / 2
            }
            w={(t) => boxW / 3 + 0.5}
            h={(t) => (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8))}
            fill={signal}
          />
          <Rect
            id="strip-2"
            when={look !== 'phone'}
            x={(t) => (boxW * 5) / 6}
            y={(t) =>
              (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) +
              (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) / 2
            }
            w={(t) => boxW / 3 + 0.5}
            h={(t) => (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8))}
            fill="#00FFA2"
          />
        </Group>
      </Group>
    </Group>
  </Group>
);
