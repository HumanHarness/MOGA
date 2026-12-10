"""Play 26–32 s in a fresh desktop Studio window. Pass --metal for the fixture GPU view."""

import argparse
import contextlib
import fcntl
import json
import os
import shutil
import signal
import socket
import subprocess as sp
import time
from pathlib import Path
from urllib.request import urlopen

import cost


def read(path):
    return json.loads(path.read_text())


def put(path, value):
    path.write_text(json.dumps(value))


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@contextlib.contextmanager
def process(command, directory, env, log):
    with log.open("w") as stream:
        proc = sp.Popen(command, cwd=directory, env=env, stdout=stream, stderr=sp.STDOUT, start_new_session=True)
        try:
            yield proc
        finally:
            try:
                os.killpg(proc.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                proc.wait(timeout=3)
            except sp.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("work", type=Path)
    p.add_argument("--scene", choices=["quad-fx", "quad-mmd"], default="quad-fx")
    p.add_argument(
        "--metal", action="store_true", help="mount the experimental Metal surface (default: Studio WK page)"
    )
    p.add_argument("--run", type=int, default=1, help="fresh run number for this scene and surface")
    p.add_argument("--nsh", type=Path, default=shutil.which("nsh"), help="NSH 0.9.0 executable (default: PATH)")
    p.add_argument("--audit", action="store_true")
    args = p.parse_args()
    if not args.nsh or not sp.check_output([args.nsh, "--version"], text=True).startswith("nsh 0.9.0 "):
        p.error("install the macOS NSH 0.9.0 CLI and pass --nsh or put it on PATH")
    out = args.work.resolve()
    scene = args.scene
    mode = "native" if args.metal else "page"
    if not (out / "nsh-runtime/macos/nsh-macos-host").is_file():
        p.error("prepare the private host with build-host.sh first")
    if not (out / "studio-work/studio/features/trial-stage.tsx").is_file():
        p.error("prepare the disposable Studio and fixture with setup.sh first")
    lock = (out / "foreground.lock").open("a")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        p.error("another foreground trial is running in this working directory")
    trial = out / "studio" / f"{scene}.{mode}.{args.run}"
    if trial.exists():
        p.error(f"{trial.name} exists; choose a fresh --run number")
    trial.mkdir(parents=True, exist_ok=False)
    studio = out / "studio-work"
    project = out / "app-project"
    server_port, overlay_port = port(), port()
    while overlay_port == server_port:
        overlay_port = port()
    env = dict(
        os.environ,
        NSH_RUNTIME=str(out / "nsh-runtime"),
        MOGA_STUDIO_TRIAL=str(trial),
        MOGA_ANALYTICS="off",
        MOGA_CAPTURE="off",
        MOGA_HOME=str(trial / "home"),
    )
    cfg = dict(
        scene=scene,
        mode=mode,
        start=26,
        seconds=6,
        project=str(project),
        overlay=f"http://127.0.0.1:{overlay_port}",
    )
    put(trial / "config.json", cfg)
    fixture = studio / "studio/test"
    (fixture / "metal-entry.tsx").write_text(
        """
import {keymap} from 'nsh';
import {openComposition,playhead} from '../store';
import {trial} from '../features/trial-stage';
import {post} from '../features/preview-stage';
import '../App';
keymap.bind({
 f6:()=>{openComposition(SCENE);playhead.set(26);post({type:'frame',t:26});},
 f7:()=>trial.set(MODE)
},{when:'always'});
""".replace("SCENE", json.dumps(scene)).replace("MODE", json.dumps(mode))
    )
    (fixture / "metal.test.tsx").write_text(
        """
import {open,test} from 'nsh/test';
test('Studio Metal fixture',async()=>{
 const app=await open('./metal-entry.tsx',{width:1440,height:900,network:'live',storage:{
  'moga.server':'http://127.0.0.1:PORT','moga.launcher':'off','moga.ask-analytics':'off',
  'moga.seen-version':'9.9.9','moga.onboarded':'1','moga.preview-motion':'full','moga.preview-resolution':'full','moga.bake-while-playing':'false'}});
 await app.waitFor('id:stage-ready',{timeout:35000});
 await app.keyboard.press('f6');await app.wait(1500);
 await app.keyboard.press('f7');await app.waitFor('id:trial-surface',{timeout:6000});
 await app.wait(30000);
},85000);
""".replace("PORT", str(server_port))
    )
    cost.initial = set(map(int, sp.check_output(["ps", "-axo", "pid="], text=True).split()))
    with contextlib.ExitStack() as stack:
        stack.enter_context(
            process(
                ["node", "cli/moga.ts", "serve", "--port", str(server_port), "--project", str(project)],
                studio,
                env,
                trial / "server.log",
            )
        )
        stack.enter_context(
            process(
                ["node", Path(__file__).with_name("overlay.mjs").resolve(), str(project), str(overlay_port)],
                studio,
                env,
                trial / "overlay.log",
            )
        )
        for url in [f"http://127.0.0.1:{server_port}/runtime/stage.html", cfg["overlay"] + "/metal-code.html"]:
            for _ in range(80):
                try:
                    with urlopen(url, timeout=1) as r:
                        if r.status == 200:
                            break
                except OSError:
                    time.sleep(0.25)
            else:
                raise RuntimeError("server startup failed: " + url)
        if args.audit:
            stream = (trial / "audit.json").open("w")
            errors = (trial / "audit.log").open("w")
            stack.callback(stream.close)
            stack.callback(errors.close)
            audit = sp.Popen([out / "studio-audit", trial], stdout=stream, stderr=errors)
            stack.callback(lambda: (audit.terminate(), audit.wait()) if audit.poll() is None else None)
        proc = stack.enter_context(
            process(
                [
                    args.nsh.resolve(),
                    "test",
                    "--target",
                    "macos",
                    "--foreground",
                    "-j1",
                    "-v",
                    "test/metal.test.tsx",
                ],
                studio / "studio",
                env,
                trial / "studio.log",
            )
        )
        samples = []
        names = {}
        pid = None
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline and proc.poll() is None:
            if args.audit and audit.poll() not in (None, 0):
                raise RuntimeError(f"display capture failed; see {trial}/audit.log")
            if (trial / "failure.json").exists():
                raise RuntimeError(read(trial / "failure.json"))
            if pid is None and (trial / "window.json").exists():
                pid = read(trial / "window.json")["pid"]
            if pid:
                samples.append(cost.capture(pid, names))
            if (trial / "result.json").exists():
                put(
                    trial / "cost.json",
                    dict(root=pid, names=names, samples=samples, cpuClock="mach_absolute_time / 1e9"),
                )
                if args.audit and audit.wait(timeout=5):
                    raise RuntimeError("screen capture failed")
                print(trial, flush=True)
                return
            time.sleep(0.24)
        raise RuntimeError("no completed Studio trial: " + str(trial))


if __name__ == "__main__":
    # Unwind the ExitStack and stop the task-owned process groups on termination.
    def terminate(signum, frame):
        raise SystemExit(128 + signum)

    signal.signal(signal.SIGTERM, terminate)
    main()
