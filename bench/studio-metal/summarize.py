"""Analyze the completed trial directories passed on the command line."""

import argparse
import io
import json
import math
from pathlib import Path

import analysis
from PIL import Image, ImageCms


def read(path):
    return json.loads(path.read_text())


def waveform(rows, start, end):
    points = sorted(r["wall"] for r in rows if start <= r.get("wall", 0) < end)
    gaps = [b - a for a, b in zip(points, points[1:])]
    occupied = {math.floor((t - start) * 60) for t in points}
    return dict(
        events=len(points),
        updatesPerSecond=len(points) / (end - start),
        empty60HzBins=round((end - start) * 60) - len(occupied),
        gapsOverOneFrame=sum(g > 1 / 60 for g in gaps),
        gapsOverTwoFrames=sum(g > 2 / 60 for g in gaps),
        maxGapMs=max(gaps, default=0) * 1000,
    )


def crop(folder, window, bounds, marker, srgb=True):
    with Image.open(folder / (marker + ".png")) as raw:
        im = raw.convert("RGB")
        profile = raw.info.get("icc_profile")
        if srgb and profile:
            im = ImageCms.profileToProfile(
                im, ImageCms.ImageCmsProfile(io.BytesIO(profile)), ImageCms.createProfile("sRGB"), outputMode="RGB"
            )
        x, y, w, h = window["stage"]
        sx, sy = raw.width / bounds["Width"], raw.height / bounds["Height"]
        left = (x - bounds["X"]) * sx
        top = (y - bounds["Y"]) * sy
        box = tuple(round(v) for v in (left, top, left + w * sx, top + h * sy))
        if box[0] < 0 or box[1] < 0 or box[2] > im.width or box[3] > im.height:
            raise ValueError(box)
        return im.crop(box)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output", required=True, type=Path)
    p.add_argument("trials", nargs="+", type=Path)
    args = p.parse_args()
    args.output.mkdir(exist_ok=False)

    summary = []
    for folder in args.trials:
        result = read(folder / "result.json")
        cfg = read(folder / "config.json")
        r = analysis.analyze(folder)
        a, b = result["wallStart"], result["wallEnd"]
        row = {
            k: r[k]
            for k in ("label", "scene", "mode", "warnings", "stage", "present", "resources", "model")
            if k in r
        }
        if cfg["scene"] == "quad-mmd":
            model = next(
                e
                for e in read(Path(cfg["project"]) / "compositions/quad-mmd.json")["elements"]
                if e["id"] == "dancers"
            )
            receipts = (result["code"] if cfg["mode"] == "native" else result["page"])["receipts"]

            def matches(m):
                t = m["t"]
                camera = {k: model["props"]["param:" + k] for k in ("yaw", "radius", "lift", "fov")}
                for k in model["anim"]:
                    if t >= k["at"]:
                        camera[k["prop"][6:]] = k["from"] + (k["to"] - k["from"]) * min(
                            1, (t - k["at"]) / k["dur"]
                        )
                return (
                    m["bones"] > 0
                    and m["triangles"] > 0
                    and len(m["pose"]) == 4
                    and all(map(math.isfinite, m["pose"]))
                    and all(abs(m[k] - v) < 0.08 for k, v in camera.items())
                )

            live = [m for m in receipts if a <= m["wall"] < b]
            row["model"]["cameraAndPoseMatches"] = sum(map(matches, live))
            row["model"]["distinctBonePoses"] = len({tuple(m["pose"]) for m in live})
            row["model"]["heldLocalSeconds"] = [
                next((m["t"] for m in reversed(receipts) if m["wall"] < t), None) for t in (a, b + 1.4)
            ]
        if not r["accuracy"]:
            raise ValueError(f"{folder}: source PTS check unavailable: {row['warnings']}")
        row["fourTracksExact"] = r["accuracy"]["exactUniqueFrames"]
        row["held"] = r.get("heldFrames", result.get("page", {}).get("held"))
        row["perTrack"] = [
            {k: t[k] for k in ("id", "exact", "missing", "unknown", "wrongSource")}
            for t in r["accuracy"]["tracks"]
        ]
        row["presentCadence"] = waveform(result["presents"], a, b) if cfg["mode"] == "native" else None
        rows = result["presents"] if cfg["mode"] == "native" else result["page"]["ticks"]
        due = [(e["wall"] - a) * 60 - (round(e["t"] * 60) - 1560 + 1) for e in rows if a <= e["wall"] < b]
        row["deadline"] = dict(
            basis="Metal presentedTime" if cfg["mode"] == "native" else "WK time message",
            late=sum(frames > 0 for frames in due),
            checked=len(due),
        )
        row["visible"] = result["visible"]
        if not row["stage"]["events"] or any(t["exact"] != row["stage"]["events"] for t in row["perTrack"]):
            row["warnings"].append("source PTS check failed on one or more submitted timeline frames")
        if cfg["scene"] == "quad-mmd" and (
            not live or not all(map(matches, live)) or row["model"]["distinctBonePoses"] < 2
        ):
            row["warnings"].append("missing or incorrect keyed model updates")
        if (folder / "audit.json").is_file():
            audit = read(folder / "audit.json")
            win = read(folder / "window.json")
            cover = audit["streamReadyWall"] <= a and b <= audit["streamEndWall"]
            visible = audit["visibility"]
            checks = [v for t, v in visible if a <= t < b]
            stamps = [a, *(t for t, v in visible if a <= t < b), b]
            changed = [e for e in audit["events"] if e["status"] == 0 and e.get("changed") is True]
            row["display"] = win
            row["audit"] = dict(
                coversTrial=cover,
                visibilitySamples=len(checks),
                occludedSamples=checks.count(False),
                longestCheckGapMs=1000 * max((y - x for x, y in zip(stamps, stamps[1:])), default=0),
                streamError=audit["streamError"],
                changes=waveform(changed, a, b),
            )
            complete = [e for e in audit["events"] if e["status"] == 0 and a <= e.get("wall", 0) < b]
            increasing = all(x["mach"] < y["mach"] for x, y in zip(complete, complete[1:]))
            row["audit"]["orderedCompleteTimestamps"] = increasing
            row["eligible"] = bool(
                cover
                and increasing
                and row["audit"]["changes"]["events"] > 0
                and len(stamps) > 1
                and row["audit"]["longestCheckGapMs"] < 200
                and checks
                and all(checks)
                and result["visible"]
                and not audit["streamError"]
                and audit["pid"] == win["pid"] == read(folder / "cost.json")["root"]
                and audit["window"] == win["window"]
                and (cfg["mode"] != "native" or row["presentCadence"]["events"] > 0)
            )
            for marker, target in [("start", a - 0.1), ("end", b + 1.1)]:
                im = crop(folder, win, audit["windowBounds"], marker)
                im.save(args.output / (folder.name + "-" + marker + ".png"))
                # Each event carries means of 16 x 9 RGB blocks in the screen sample.
                # Replay the last completed sample at the held frame, including an idle display.
                prior = [e for e in audit["events"] if e.get("rgbGrid") and e.get("wall", 0) <= target]
                if not prior:
                    row["eligible"] = False
                    continue
                # ScreenCaptureKit delivered display RGB. Compare it with the window's
                # device RGB before converting either screenshot for the sRGB quality report.
                device = crop(folder, win, audit["windowBounds"], marker, srgb=False)
                pixels = device.resize((16, 9), Image.Resampling.BOX).tobytes()
                delta = [abs(x - y) for x, y in zip(pixels, prior[-1]["rgbGrid"])]
                mae = sum(delta) / len(delta)
                row["audit"][marker + "GridMeanError8bit"] = mae
                row["eligible"] &= mae < 8
        (args.output / (folder.name + "-frames.json")).write_text(json.dumps(r["accuracy"]))
        summary.append(row)
        print(
            f"{folder.name}: {row['fourTracksExact']}/360 source-correct frames; "
            f"Metal presented IDs: {row['present']['unique'] if row['present'] else 'n/a'}; "
            f"display audit: {row.get('eligible', 'off')}; {row['warnings']}"
        )
    (args.output / "summary.json").write_text(json.dumps(summary, indent=2))
    if any(row["warnings"] or row.get("eligible") is False for row in summary):
        raise SystemExit("Review the failed checks in summary.json")


if __name__ == "__main__":
    main()
