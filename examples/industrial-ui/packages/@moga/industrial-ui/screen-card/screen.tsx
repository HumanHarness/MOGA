export const params = {
  src: { type: 'string', default: '', group: 'Picture' },
  look: { type: 'string', default: 'window', group: 'Look' },
  scroll: { type: 'number', default: 0, min: 0, group: 'Picture' },
  fit: { type: 'string', default: 'width', group: 'Picture' },
  boxW: { type: 'number', default: 960, group: 'Box' },
  boxH: { type: 'number', default: 600, group: 'Box' },
  imageW: { type: 'number', default: 1280, group: 'Picture' },
  imageH: { type: 'number', default: 800, group: 'Picture' },
  panel: { type: 'color', default: 'light-dark(#FFFFFF, #222222)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Rect
      id="screen-ground"
      fill={panel}
      h={(t) =>
        boxH -
        (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) -
        (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) -
        2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)
      }
      w={(t) => boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)}
      x={(t) => (boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) / 2}
      y={(t) =>
        (boxH -
          (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) -
          (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) -
          2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)) /
        2
      }
    />
    <Image
      id="picture"
      fit="fill"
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
      src={src}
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
      when={!empty(src)}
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
);
