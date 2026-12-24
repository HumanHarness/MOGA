import CalloutNote from "@moga/product-ui/callout-note.tsx";
import ShowcaseLap2 from "./lap2.tsx";

export default () => (
  <Group id="laptop2d-frame">
    <Rect id="laptop2d-ground" duration={6.7} fill="#f4f3fa" h={1080} w={1920} />
    <Group id="laptop2d-world">
      <ShowcaseLap2 id="lap2@time" duration={6.7} offset={0} time={(t) => min(t + 0, 5.9999)} />
      <CalloutNote
        id="c1"
        duration={2}
        height={1080}
        lx={1444}
        ly={241}
        start={1.7}
        text="Renders per day"
        tx={1144}
        ty={411}
        width={1920}
      />
      <CalloutNote
        id="c2"
        duration={2.1}
        height={1080}
        look="card"
        lx={823}
        ly={228}
        start={3.8}
        text="Review time is down 31 %"
        tx={1153}
        ty={268}
        width={1920}
      />
    </Group>
  </Group>
);
