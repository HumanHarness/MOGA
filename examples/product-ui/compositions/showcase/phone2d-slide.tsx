import CursorClick from "@moga/product-ui/cursor-click.tsx";
import ToastNote from "@moga/product-ui/toast-note.tsx";
import ShowcasePf from "./pf.tsx";

export default () => (
  <Group id="phone2d-frame">
    <Rect id="phone2d-ground" duration={6.7} fill="#eeedf6" h={1080} w={1920} />
    <Group id="phone2d-world">
      <ShowcasePf id="pf@time" duration={6.7} offset={0} time={(t) => min(t + 0, 5.9999)} />
      <CursorClick
        id="tap"
        at={["2.2", "3", "3.5"]}
        duration={3.8}
        height={1080}
        look="touch"
        stops={["1060 720", "870 640 click", "870 640"]}
        width={1920}
      />
      <ToastNote
        id="ban"
        body="2 spots left for June 14. Book now to keep your place."
        duration={2.5}
        enter="pop"
        height={150}
        letter="W"
        start={3.3}
        title="Fjord edge is filling up"
        width={640}
        y={-337.5}
      />
    </Group>
  </Group>
);
