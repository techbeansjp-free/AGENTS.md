"""Run anydoc conversions in isolated containers for #2156 stage 3.

usage: python3 -I run.py <fixtures-dir> <results-dir> <mode> [names...]
mode: perf (cold 1 + warm 20), startup (20 no-arg runs), neg (3 trials),
      strace (1 run under strace), env (print container env once)
Only docker is invoked on the host; anydoc runs only inside the container.
"""
import hashlib
import json
import re
import subprocess
import sys
import time
import uuid
from pathlib import Path

IMAGE = "asc-2156-anydoc:1"
HOST_WATCHDOG_S = 60
LIMITS = ["--network", "none", "--read-only",
          "--tmpfs", "/out:rw,size=64m,uid=65534,gid=65534,mode=0700",
          "--memory", "512m", "--memory-swap", "512m", "--pids-limit", "64", "--cpus", "1",
          "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "65534:65534"]

INNER = r'''
F="$1"; EXTRA="$2"; MODE="$3"
if [ "$MODE" = strace ]; then
  timeout -s KILL 30 strace -f -qq -o /out/strace.txt -e trace=%network,openat,open,creat,rename,renameat,renameat2,unlink,unlinkat,mkdir,mkdirat,symlink,symlinkat,link,linkat,execve,clone,clone3,fork,vfork anydoc-convert "/in/$F" -o /out/o.md $EXTRA 2>/out/err.txt
else
  timeout -s KILL 30 anydoc-convert "/in/$F" -o /out/o.md $EXTRA 2>/out/err.txt
fi
ec=$?
{
echo "EC=$ec"
echo "PEAK=$(cat /sys/fs/cgroup/memory.peak 2>/dev/null)"
echo "OOMKILL=$(grep '^oom_kill ' /sys/fs/cgroup/memory.events 2>/dev/null | cut -d' ' -f2)"
echo "FILES_BEGIN"; find /out -mindepth 1 | sort; echo "FILES_END"
echo "ERR_BEGIN"; head -c 4000 /out/err.txt; echo; echo "ERR_END"
} >&2
if [ "$MODE" = strace ]; then cat /out/strace.txt; else cat /out/o.md 2>/dev/null; fi
'''


def docker_run(fx_dir, name, extra="", mode="plain"):
    cname = "asc2156-" + uuid.uuid4().hex[:12]
    cmd = ["docker", "run", "--rm", "--name", cname, *LIMITS, "-v", f"{fx_dir}:/in:ro", IMAGE,
           "sh", "-c", INNER, "sh", name, extra, mode]
    t0 = time.perf_counter()
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=HOST_WATCHDOG_S)
        wall = time.perf_counter() - t0
        watchdog = False
    except subprocess.TimeoutExpired as e:
        subprocess.run(["docker", "kill", cname], capture_output=True)
        wall = time.perf_counter() - t0
        return {"watchdog_killed": True, "wall_s": wall, "stdout": b"", "stderr": ""}
    err = p.stderr.decode("utf-8", "replace")
    meta = {"watchdog_killed": watchdog, "wall_s": wall, "docker_exit": p.returncode,
            "stdout": p.stdout, "stderr_raw": err}
    m = re.search(r"EC=(\d+)", err)
    meta["exit"] = int(m.group(1)) if m else None
    m = re.search(r"PEAK=(\d+)", err)
    meta["peak_bytes"] = int(m.group(1)) if m else None
    m = re.search(r"OOMKILL=(\d+)", err)
    meta["oom_kill"] = int(m.group(1)) if m else None
    m = re.search(r"FILES_BEGIN\n(.*?)FILES_END", err, re.S)
    meta["out_files"] = m.group(1).split() if m else None
    m = re.search(r"ERR_BEGIN\n(.*?)\nERR_END", err, re.S)
    meta["stderr"] = m.group(1).strip() if m else err[-2000:]
    m = re.search(r"converted .* in ([\d.]+)ms", meta["stderr"])
    meta["convert_ms"] = float(m.group(1)) if m else None
    return meta


def pub(meta):
    d = {k: v for k, v in meta.items() if k not in ("stdout", "stderr_raw")}
    d["out_bytes"] = len(meta.get("stdout", b""))
    d["out_sha256"] = hashlib.sha256(meta.get("stdout", b"")).hexdigest()
    return d


def main():
    fx, res, mode = Path(sys.argv[1]).resolve(), Path(sys.argv[2]), sys.argv[3]
    names = sys.argv[4:]
    res.mkdir(parents=True, exist_ok=True)
    if mode == "env":
        p = subprocess.run(["docker", "run", "--rm", *LIMITS, IMAGE, "env"], capture_output=True)
        (res / "container_env.txt").write_bytes(p.stdout)
        return
    if mode == "startup":
        runs = []
        for _ in range(20):
            t0 = time.perf_counter()
            subprocess.run(["docker", "run", "--rm", *LIMITS, IMAGE, "anydoc-convert"], capture_output=True)
            runs.append(time.perf_counter() - t0)
        (res / "startup.json").write_text(json.dumps({"wall_s": runs}, indent=1))
        return
    for name in names:
        extra = "--assets /out/assets" if "path_traversal" in name else ""
        if mode == "perf":
            runs = [docker_run(fx, name, extra) for _ in range(21)]
            first = runs[0]
            (res / f"{name}.md").write_bytes(first["stdout"])
            meta = {"exit": first["exit"], "stderr": first["stderr"],
                    "sha256_all": [hashlib.sha256(r["stdout"]).hexdigest() for r in runs],
                    "cold": pub(first), "warm": [pub(r) for r in runs[1:]]}
            (res / f"{name}.meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
        elif mode == "neg":
            trials = [docker_run(fx, name, extra) for _ in range(3)]
            (res / f"{name}.neg.json").write_text(json.dumps([pub(t) for t in trials], ensure_ascii=False, indent=1))
            (res / f"{name}.neg.out-head.txt").write_bytes(trials[0]["stdout"][:2000])
        elif mode == "strace":
            t = docker_run(fx, name, extra, mode="strace")
            (res / f"{name}.strace.txt").write_bytes(t["stdout"])
            (res / f"{name}.strace.meta.json").write_text(json.dumps(pub(t), ensure_ascii=False, indent=1))
        print(name, "done", flush=True)


if __name__ == "__main__":
    main()
