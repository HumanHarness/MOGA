"""Sample a command process tree including attributable macOS XPC helpers, excluding this sampler."""

import ctypes as C
import os
import subprocess as sp
import time

lib = C.CDLL(None)
resp = lib.responsibility_get_pid_responsible_for_pid
initial = set()


def coalition(pid):
    ids = (C.c_uint64 * 8)()
    return ids[0] if lib.proc_pidinfo(pid, 20, 0, C.byref(ids), 64) > 0 else None


def tree(pid):
    proc = {}
    for line in sp.check_output(["ps", "-axo", "pid=,ppid=,comm="], text=True).splitlines():
        fields = line.strip().split(None, 2)
        if len(fields) == 3:
            proc[int(fields[0])] = (int(fields[1]), fields[2])
    group = coalition(pid)
    mine = {pid}
    while True:
        more = {p for p, (parent, path) in proc.items() if parent in mine and p not in mine}
        more.update(
            p
            for p, (parent, path) in proc.items()
            if p not in mine
            and parent == 1
            and any(t in path for t in ["WebKit", "VTDecoder", "VTEncoder"])
            and (resp(p) in mine or (p not in initial and group and coalition(p) == group))
        )
        if not more:
            break
        mine |= more
    return {p: proc[p][1] for p in mine if p in proc}


def capture(pid, names):
    now = time.time()
    data = []
    for p, path in tree(pid).items():
        info = (C.c_uint64 * 12)()
        if lib.proc_pid_rusage(p, 0, C.byref(info)) == 0:
            key = f"{p}/{info[10]}"
            names[key] = os.path.basename(path)
            data.append([key, round((info[2] + info[3]) / 1e9, 6), info[8], info[9]])
    return {"s": now, "p": data}
