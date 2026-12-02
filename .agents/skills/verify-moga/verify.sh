#!/usr/bin/env bash
# verify-moga helper: an isolated MOGA instance to drive, and its teardown.
#   verify.sh launch [project]   copy a project (default examples/tobs) into a fresh run dir, start `moga serve` on a free port
#   verify.sh doctor <run>       is that instance worth driving?
#   verify.sh cleanup <run>      stop what launch started; keeps <run>/evidence
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cmd="${1:-}"; shift || true

case "$cmd" in
  launch)
    src="${1:-$REPO/examples/tobs}"
    base="${TMPDIR:-/tmp}"
    run="$(mktemp -d "$base/moga-verify-XXXXXX")"
    mkdir -p "$run/home" "$run/evidence"
    cp -R "$src" "$run/project"
    rm -rf "$run/project/out"
    port="$(node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
    echo "$port" > "$run/port"
    cd "$REPO"
    MOGA_HOME="$run/home" MOGA_ANALYTICS=0 node cli/moga.ts serve --project "$run/project" --port "$port" > "$run/serve.log" 2>&1 &
    echo $! > "$run/serve.pid"
    disown
    for _ in $(seq 1 60); do
      if curl -sf -X POST "http://127.0.0.1:$port/api/ops/info" -H 'content-type: application/json' -d '{}' > /dev/null; then
        echo "RUN=$run"; echo "PORT=$port"; echo "MOGA_HOME=$run/home"; exit 0
      fi
      sleep 0.5
    done
    echo "serve did not answer on $port; log:" >&2; cat "$run/serve.log" >&2; exit 1
    ;;
  doctor)
    run="${1:?run dir}"; port="$(cat "$run/port")"; pid="$(cat "$run/serve.pid")"
    kill -0 "$pid" 2> /dev/null || { echo "FAIL: serve (pid $pid) is not running"; exit 1; }
    info="$(curl -sf -X POST "http://127.0.0.1:$port/api/ops/info" -H 'content-type: application/json' -d '{}')" || { echo "FAIL: nothing answers on $port"; exit 1; }
    dir="$(node -e 'console.log(JSON.parse(process.argv[1]).result.dir)' "$info")"
    [ "$dir" = "$run/project" ] || { echo "FAIL: port $port serves $dir, not this run's project"; exit 1; }
    echo "OK: pid $pid serves $dir on $port at $(git -C "$REPO" rev-parse --short HEAD)"
    ;;
  cleanup)
    run="${1:?run dir}"
    if [ -f "$run/serve.pid" ]; then kill "$(cat "$run/serve.pid")" 2> /dev/null || true; rm -f "$run/serve.pid"; fi
    rm -rf "$run/project" "$run/home"
    echo "stopped; evidence kept in $run/evidence"
    ;;
  *)
    sed -n 2,6p "$0"; exit 2
    ;;
esac
