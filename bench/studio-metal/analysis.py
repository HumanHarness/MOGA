"""Analyze one six-second Studio trial against the source packets and AV edit list."""

import bisect
import ctypes
import json
import math
import os
import re
import statistics
import subprocess
from functools import lru_cache
from pathlib import Path

FPS = 60


def read(path):
    return json.loads(path.read_text())


def rounded(x):
    return int(math.copysign(math.floor(abs(x) + 0.5), x))


def quantile(values, q):
    return sorted(values)[math.ceil(len(values) * q) - 1] if values else None


def finite(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def frame(row):
    f = row.get("frame")
    if finite(f) and int(f) == f:
        return int(f)
    return rounded(row["t"] * FPS) if finite(row.get("t")) else None


def cadence(events, a, b, first, count):
    if not isinstance(events, list):
        return None
    rows = sorted((r for r in events if finite(r.get("wall")) and a <= r["wall"] < b), key=lambda r: r["wall"])
    by_frame = {frame(r) for r in rows if frame(r) is not None}
    inside = {f for f in by_frame if first <= f < first + count}
    gaps = [(r["wall"] - l["wall"]) * 1000 for l, r in zip(rows, rows[1:])]
    return dict(
        events=len(rows),
        unique=len(inside),
        fps=len(inside) / (b - a),
        eventHz=len(rows) / (b - a),
        missing=count - len(inside),
        dropPct=100 * (count - len(inside)) / count,
        gapP95Ms=quantile(gaps, 0.95),
        maxGapMs=max(gaps, default=None),
        distinctOutOfSpan=len(by_frame - inside),
        missingWall=sum(not finite(r.get("wall")) for r in events),
        firstWall=rows[0]["wall"] if rows else None,
        lastWall=rows[-1]["wall"] if rows else None,
    )


class Timebase(ctypes.Structure):
    _fields_ = [("numer", ctypes.c_uint32), ("denom", ctypes.c_uint32)]


def mach_factor():
    base = Timebase()
    if ctypes.CDLL(None).mach_timebase_info(ctypes.byref(base)) or not base.denom:
        raise ValueError("mach_timebase_info is unavailable on this machine")
    return base.numer / base.denom


def resources(cost, a, b, fps, ns_per_tick):
    if cost.get("cpuClock") != "mach_absolute_time / 1e9":
        raise ValueError("未知 cost.cpuClock，无法换算 CPU")
    samples = sorted(cost["samples"], key=lambda z: z["s"])
    # Prorate each overlapping interval. IDs include process birth time. A member
    # that appears or exits between samples has no two-sided counter for that interval.
    total = covered = 0.0
    transitions = intervals = 0
    members = set()
    memory = []
    for z in samples:
        if a <= z["s"] < b and z["p"]:
            memory.append([sum(p[k] for p in z["p"]) / 2**20 for k in (2, 3)])
    for l, r in zip(samples, samples[1:]):
        dt = r["s"] - l["s"]
        overlap = min(b, r["s"]) - max(a, l["s"])
        if overlap <= 0 or dt <= 0:
            continue
        left = {p[0]: p[1] for p in l["p"]}
        right = {p[0]: p[1] for p in r["p"]}
        transitions += len(left.keys() ^ right.keys())
        common = left.keys() & right.keys()
        if not common:
            continue
        members.update(common)
        total += sum(max(0, right[p] - left[p]) for p in common) * ns_per_tick * overlap / dt
        covered += overlap
        intervals += 1
    pct = 100 * total / covered if covered else None
    return dict(
        cpuPct=pct,
        coreMsPerFrame=10 * pct / fps if pct is not None and fps else None,
        cpuSeconds=total if covered else None,
        coveredSeconds=covered,
        coveragePct=100 * covered / (b - a),
        observedIntervals=intervals,
        pidTransitions=transitions,
        nsPerMachTick=ns_per_tick,
        memorySamples=len(memory),
        rssMiB=max((p[0] for p in memory), default=None),
        footprintMiB=max((p[1] for p in memory), default=None),
        members=sorted({cost.get("names", {}).get(p, p) for p in members}),
    )


# AVSampleCursor reads sample metadata only. Join by byte offset AND length.
# This observes track edits without guessing an offset from the measured trace.
SWIFT = """
import AVFoundation
let file = URL(fileURLWithPath: CommandLine.arguments[1])
let asset = AVURLAsset(url: file, options:[AVURLAssetPreferPreciseDurationAndTimingKey:true])
guard let track = asset.tracks(withMediaType:.video).first,
      let cursor = track.makeSampleCursorAtFirstSampleInDecodeOrder() else { exit(2) }
for segment in track.segments {
    let m = segment.timeMapping
    print("edit", segment.isEmpty ? 1 : 0, m.source.start.seconds, m.source.duration.seconds,
          m.target.start.seconds, m.target.duration.seconds)
}
repeat {
    let r = cursor.currentSampleStorageRange, t = cursor.presentationTimeStamp
    print(r.offset, r.length, t.value, t.timescale)
} while cursor.stepInDecodeOrder(byCount:1) == 1
"""


@lru_cache(None)
def packet_index(project, media, need_av):
    st = media.stat()
    basename = re.sub(r"[^A-Za-z0-9_.-]", "_", media.name)
    cache = project / "out/footage" / f"{basename}-{st.st_size}-{(st.st_mtime_ns + 500000) // 1000000}.probe.json"
    if cache.exists():
        raw = read(cache)
        stream, packets = raw["s"], raw["p"]
        origin = str(cache)
    else:
        proc = subprocess.run(
            [
                os.environ.get("FFPROBE", "ffprobe"),
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=time_base,start_time:packet=pts,pos,size,duration",
                "-of",
                "json",
                str(media),
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        raw = json.loads(proc.stdout)
        stream = raw["streams"][0]
        packets = [[p["pts"], p["pos"], p["size"], None, p.get("duration", 0)] for p in raw["packets"]]
        origin = "ffprobe"
    num, den = map(int, stream["time_base"].split("/"))
    start = math.floor(float(stream.get("start_time", 0)) * (den / num) + 0.5)
    packets = sorted(packets, key=lambda p: int(p[0]))
    absolute = [int(p[0]) * num / den for p in packets]
    relative = [(int(p[0]) - start) * num / den for p in packets]
    bins = [rounded(t * FPS) for t in relative]
    dur = float(packets[-1][4] or 0) * num / den
    if dur <= 0:
        dur = relative[-1] - relative[-2] if len(relative) > 1 else 0
    count = max(1, rounded((relative[-1] + dur) * FPS) - bins[0])
    # Use the two floating operations in references.ts timesOf (multiply then
    # divide). Ties in the fps filter round half away from zero.
    av = [None] * len(packets)
    info = dict(
        media=str(media),
        projectPath=media.relative_to(project).as_posix(),
        probe=origin,
        samples=len(packets),
        firstRoundedBin=bins[0],
        outputFrames=count,
        timeBase=stream["time_base"],
        streamStartTicks=start,
        streamStartSeconds=start * num / den,
        avMatched=0,
    )
    if need_av:
        try:
            proc = subprocess.run(
                ["swift", "-suppress-warnings", "-", str(media)],
                input=SWIFT,
                text=True,
                capture_output=True,
                check=True,
                timeout=60,
            )
            by_pos = {}
            edits = []
            for line in proc.stdout.splitlines():
                if line.startswith("edit "):
                    _, empty, ss, sd, ts, td = line.split()
                    edits.append(
                        dict(
                            empty=empty == "1",
                            sourceStart=None if empty == "1" else float(ss),
                            sourceDuration=float(sd),
                            targetStart=float(ts),
                            targetDuration=float(td),
                        )
                    )
                    continue
                pos, size, value, scale = map(int, line.split())
                if (pos, size) in by_pos:
                    raise ValueError("AVSampleCursor 样本字节范围重复")
                by_pos[pos, size] = value / scale
            # AVSampleCursor reports track media time. AVAssetReader reports asset time
            # after edits. Join by bytes first, then apply the declared edit mapping.
            segments = [m for m in edits if not m["empty"]]

            def asset_time(t):
                if t is None:
                    return None
                matching = [
                    m
                    for m in segments
                    if m["sourceStart"] - 1e-8 <= t < m["sourceStart"] + m["sourceDuration"] - 1e-8
                ]
                if len(matching) != 1:
                    return None
                m = matching[0]
                return m["targetStart"] + (t - m["sourceStart"]) * m["targetDuration"] / m["sourceDuration"]

            av = [asset_time(by_pos.get((int(p[1]), int(p[2])))) for p in packets]
            offsets = [v - t for v, t in zip(av, absolute) if v is not None]
            info.update(
                edits=edits,
                avMatched=len(offsets),
                avMinusAbsoluteRangeSeconds=[min(offsets), max(offsets)] if offsets else None,
            )
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            info["avError"] = str(exc)
    return bins, count, absolute, relative, av, packets, info


def source_tracks(project, scene, native):
    comp = read(project / "compositions" / f"{scene}.json")
    library = read(project / "library/media.json")
    layers = [e for e in comp["elements"] if e["type"] == "video"]
    if len(layers) != 4 or comp["meta"]["fps"] != FPS:
        raise ValueError("期望 60 fps 四轨素材")
    out = []
    for layer in layers:
        props = layer["props"]
        path = project / library[props["src"].split(":", 1)[1]]["path"]
        offset = rounded((props.get("in", 0) - layer.get("start", 0)) * FPS)
        out.append((layer["id"], offset, packet_index(project, path, native)))
    return out


def accuracy(ticks, tracks, native, first, count):
    track_stats = []
    audit = []
    all_ok = set()
    for i, (name, offset, index) in enumerate(tracks):
        bins, length, absolute, relative, av, packets, info = index
        errors = []
        passed = missing = unknown = wrong_source = disagreed = 0
        for j, row in enumerate(ticks):
            n = frame(row)
            if i == 0:
                audit.append(dict(frame=n, wall=row.get("wall"), tracks=[]))
            if n is None:
                missing += 1
                audit[j]["tracks"].append(None)
                continue
            k = n + offset
            p = bisect.bisect_right(bins, bins[0] + min(length - 1, max(0, k))) - 1

            def at(key):
                arr = row.get(key)
                return arr[i] if isinstance(arr, list) and i < len(arr) else None

            observed_sample, observed_src = at("frames"), at("sources")
            correct_src = native or (
                isinstance(observed_src, str)
                and observed_src.lstrip("/") == info["projectPath"]
                and at("wrongTrack") is not True
            )
            if not correct_src and observed_src is not None:
                wrong_source += 1
            if not native and at("expected") is not None and at("expected") != p:
                disagreed += 1
            t = at("pts")
            provenance = "assetPTS" if native else "VideoFrame.timestamp"
            if not native and (not finite(t) or t < 0):
                if correct_src and isinstance(observed_sample, int) and 0 <= observed_sample < len(relative):
                    t = relative[observed_sample]
                    provenance = "displayedIndexToPacket"
            if not native and not correct_src:
                t = None
            expected = av[p] if native else relative[p]
            err = None
            if not finite(t) or t < 0:
                missing += 1
            elif expected is None:
                unknown += 1
            else:
                err = (t - expected) * 1000
                errors.append(err)
            tol_ms = 0.1  # below 1% of a 60 Hz frame, permits JS serialization
            # Raw disagreement with the stream-relative clock is diagnostic
            # only. In particular an empty leading edit can yield decoded PTS 0.
            relative_err = (t - relative[p]) * 1000 if finite(t) and t >= 0 else None
            ok = err is not None and abs(err) <= tol_ms and (native or observed_sample == p)
            passed += ok
            audit[j]["tracks"].append(
                dict(
                    sourceFrame=k,
                    sample=p,
                    byteOffset=int(packets[p][1]),
                    packetAbsolute=absolute[p],
                    streamRelative=relative[p],
                    avPTS=av[p],
                    observed=t,
                    errorVsStreamRelativeMs=relative_err,
                    observedBy=provenance,
                    observedSample=observed_sample,
                    observedSource=observed_src,
                    pageExpected=at("expected"),
                    errorMs=err,
                    exact=ok,
                )
            )
        track_stats.append(
            dict(
                id=name,
                sourceOffsetFrames=offset,
                **info,
                exact=passed,
                missing=missing,
                unknown=unknown,
                wrongSource=wrong_source,
                pageReferenceDisagreements=disagreed,
                checked=len(errors),
                meanSignedMs=statistics.mean(errors) if errors else None,
                p95AbsMs=quantile([abs(e) for e in errors], 0.95),
                maxAbsMs=max(map(abs, errors), default=None),
            )
        )
    for r in audit:
        if (
            all(x and x["exact"] for x in r["tracks"])
            and r["frame"] is not None
            and first <= r["frame"] < first + count
        ):
            all_ok.add(r["frame"])
    return dict(tracks=track_stats, rows=audit, exactUniqueFrames=len(all_ok), toleranceMs=0.1)


def analyze(folder):
    cfg = read(folder / "config.json")
    result = read(folder / "result.json")
    scene, mode = cfg["scene"], cfg["mode"]
    native = mode == "native"
    if mode not in ("page", "native") or scene not in ("quad-fx", "quad-mmd"):
        raise ValueError("未知场景或后端")
    first = rounded(cfg["start"] * FPS)
    count = rounded((cfg["start"] + cfg["seconds"]) * FPS) - first
    a, b = result["wallStart"], result["wallEnd"]
    if not (b > a and count > 0):
        raise ValueError("空测量窗口")
    project = Path(cfg["project"])
    page = result.get("page") or {}
    ticks = result.get("ticks") if native else page.get("ticks")
    stage = cadence(ticks, a, b, first, count)
    present = cadence(result.get("presents"), a, b, first, count) if native else None
    warnings = []
    out = dict(
        label=folder.name,
        scene=scene,
        mode=mode,
        start=cfg["start"],
        seconds=cfg["seconds"],
        wallStart=a,
        wallEnd=b,
        wallSeconds=b - a,
        targetFrames=count,
        visible=result.get("visible"),
        stage=stage,
        present=present,
        screenScale=result.get("screenScale"),
        warnings=warnings,
        resources=None,
        accuracy=None,
    )
    if not result.get("visible", True):
        warnings.append("窗口在采样期间曾被遮挡")
    if page.get("errors"):
        warnings.append("页面回报错误：" + str(page["errors"]))
    if (result.get("code") or {}).get("error"):
        warnings.append(str(result["code"]["error"]))
    if (result.get("video") or {}).get("renderError"):
        warnings.append(str(result["video"]["renderError"]))
    if native and present is not None and not present["events"]:
        warnings.append("窗口内没有 drawable present 回执；屏显数值仅表示已观测到的事件")
    if stage is None:
        warnings.append("缺少舞台事件")
    if (folder / "cost.json").is_file():
        try:
            cost = read(folder / "cost.json")
            out["resources"] = resources(cost, a, b, stage["fps"] if stage else None, mach_factor())
            if cost.get("returncode") not in (None, 0):
                warnings.append(f"采样命令退出码 {cost['returncode']}")
        except (ValueError, OSError, AttributeError, KeyError) as e:
            warnings.append(f"资源统计不可用：{e}")
    else:
        warnings.append("缺少 cost.json")
    try:
        tracks = source_tracks(project, scene, native)
        in_window = [r for r in ticks or [] if finite(r.get("wall")) and a <= r["wall"] < b]
        out["accuracy"] = accuracy(in_window, tracks, native, first, count)
        if native:
            streams = result["video"]["streams"]
            if [s["file"] for s in streams] != [Path(t["media"]).name for t in out["accuracy"]["tracks"]]:
                warnings.append("decoder paths differ from the four fixture tracks in composition order")
            if any(s.get("error") or not s["ioSurfaceSamples"] or s["format"] != "x420" for s in streams):
                warnings.append("expected four x420 IOSurface decoders with no stream errors")
        out["accuracy"]["exactFps"] = out["accuracy"]["exactUniqueFrames"] / (b - a)
        out["heldFrames"] = {}
        for marker, n, key in [("start", first, "startPTS"), ("end", first + count, "endPTS")]:
            tick = dict(frame=n, pts=result.get(key, []))
            if not native:
                hold = next((h for h in reversed(page["held"]) if rounded(h["t"] * FPS) == n), {})
                rows = hold.get("rows", [])
                tick = dict(
                    frame=n,
                    pts=[r["pts"] for r in rows],
                    frames=[r["actual"] for r in rows],
                    sources=[r["src"] for r in rows],
                    wrongTrack=[r["wrong"] for r in rows],
                )
            held = accuracy([tick], tracks, native, n, 1)
            out["heldFrames"][marker] = held["rows"][0]
            if held["exactUniqueFrames"] != 1:
                warnings.append(f"{marker} held frame differs from the source index")
        if scene == "quad-mmd":
            comp = read(project / "compositions" / f"{scene}.json")
            model = next(e for e in comp["elements"] if e["id"] == "dancers")
            receipts = (result.get("code") or {}).get("receipts", []) if native else page.get("receipts", [])
            good = sorted(
                (
                    r
                    for r in receipts
                    if finite(r.get("wall"))
                    and finite(r.get("t"))
                    and r.get("valid", True)
                    and r.get("bones", 0) > 0
                    and r.get("triangles", 0) > 0
                ),
                key=lambda r: r["wall"],
            )
            walls = [r["wall"] for r in good]
            lag = []
            applicable = 0
            for tick in in_window:
                t = tick["t"]
                if model["start"] <= t < model["end"]:
                    applicable += 1
                    i = bisect.bisect_right(walls, tick["wall"]) - 1
                    if i >= 0:
                        lag.append(rounded((t - model["start"] - good[i]["t"]) * FPS))
            within = [r for r in good if a <= r["wall"] < b]
            out["model"] = dict(
                validReceipts=len(within),
                distinctPoses=len({r["t"] for r in within}),
                activeTicks=applicable,
                observedTicks=len(lag),
                p95LagFrames=quantile(lag, 0.95),
                maxLagFrames=max(lag, default=None),
                aheadTicks=sum(v < 0 for v in lag),
            )
    except (ValueError, OSError, KeyError, subprocess.SubprocessError) as exc:
        warnings.append(f"包索引不可用：{exc}")
    return out
