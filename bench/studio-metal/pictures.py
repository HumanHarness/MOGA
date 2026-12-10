"""Compare held Studio frames in sRGB and write one review sheet from stage-only captures."""

import argparse
import json
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageStat


def scores(a, b, mask=None):
    stat = ImageStat.Stat(ImageChops.difference(a, b), mask)
    mse = sum(stat.sum2) / sum(stat.count)
    return dict(meanAbsoluteRGB=stat.mean, psnrDB=-10 * math.log10(mse / 255**2) if mse else None)


def changed(on, off):
    channels = ImageChops.difference(on, off).split()
    maximum = ImageChops.lighter(channels[0], ImageChops.lighter(*channels[1:]))
    return maximum.point(lambda v: 255 if v >= 12 else 0)


def area(mask):
    return mask.histogram()[255]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    args = p.parse_args()
    folder = args.folder
    rows = json.loads((folder / "summary.json").read_text())
    pair = {(r["scene"], r["mode"]): r["label"] for r in rows if r.get("eligible")}
    first = Image.open(folder / (pair["quad-fx", "page"] + "-start.png")).size
    w, h = first
    sheet = Image.new("RGB", (2 * w, 4 * (h + 28)), "#22272e")
    draw = ImageDraw.Draw(sheet)
    report = {}
    for i, marker in enumerate(["start", "end"]):
        groups = {}
        for j, scene in enumerate(["quad-fx", "quad-mmd"]):
            arms = {}
            for k, mode in enumerate(["page", "native"]):
                label = pair[scene, mode]
                im = Image.open(folder / f"{label}-{marker}.png").convert("RGB")
                if im.size != first:
                    raise ValueError("viewport changed between trials")
                x = k * w
                y = (i * 2 + j) * (h + 28)
                draw.text(
                    (x + 10, y + 7), f"{mode.upper()}   {scene}   {26 if i == 0 else 32}.000 s", fill="white"
                )
                sheet.paste(im, (x, y + 28))
                arms[mode] = im
            report[f"{scene}-{marker}"] = scores(arms["page"], arms["native"])
            groups[scene] = arms
        masks = {m: changed(groups["quad-fx"][m], groups["quad-mmd"][m]) for m in ["page", "native"]}
        union = ImageChops.lighter(*masks.values())
        intersection = ImageChops.darker(*masks.values())
        outside = ImageChops.invert(union)
        report[f"overlay-{marker}"] = dict(
            pageChangedPixels=area(masks["page"]),
            nativeChangedPixels=area(masks["native"]),
            intersectionOverUnion=area(intersection) / max(1, area(union)),
            backgroundPixels=area(outside),
            background=scores(groups["quad-mmd"]["page"], groups["quad-mmd"]["native"], outside),
        )
    sheet.save(folder / "studio-frames.png")
    (folder / "pictures.json").write_text(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
