"""Read only the portable A/B extracts. No Host, GPU or third-party packages needed."""
import csv
from collections import defaultdict
from pathlib import Path
from statistics import median

root = Path(__file__).resolve().parent


def rows(name):
    with (root / name).open(encoding="utf-8-sig", newline="") as src:
        yield from csv.DictReader(src)


def show(label, pairs):
    a, b = zip(*pairs)
    delta = [y - x for x, y in pairs]
    def span(xs):
        return f"{median(xs):.3f} [{min(xs):.3f}, {max(xs):.3f}]"
    print(f"  {label}: {span(a)} -> {span(b)}, B-A {span(delta)}, B>A {sum(d > 0 for d in delta)}/{len(delta)}")


def summarize():
    first = defaultdict(list)
    for row in rows("mac-first.csv"):
        first[row["case"]].append((float(row["open_A"]), float(row["open_B"])))
    for filename, key, names in [
        ("mac.csv", "case", ["resume181", "seek53_hit", "end53_idRepeat", "seek53_finalOK"]),
        ("win.csv", "mode", ["resume_firstExact", "settle", "dup", "success"]),
    ]:
        groups = defaultdict(list)
        for row in rows(filename):
            groups[row[key]].append(row)
        for case, group in groups.items():
            print(filename, case, len(group), "pairs")
            def values(name):
                return [tuple(map(float, r[name + "_A/B"].split("/"))) for r in group]
            for name in ["open", "play_fps", "resume_fps", *names]:
                show(name, values(name))
            print("  same pictures at final seek, totals A/B:", *[int(sum(side)) for side in zip(*values(names[2]))])
            if filename == "mac.csv":
                show("open including first-only", values("open") + first[case])
                show("play_p99", values("play_p99"))
                show("resume_p99", values("resume_p99"))
    for gap in rows("win-gaps.csv"):
        print(gap["id"], gap["phase"], gap["fromFrame"], "->", gap["toFrame"], gap["gapMs"], "ms")


if __name__ == "__main__":
    summarize()
