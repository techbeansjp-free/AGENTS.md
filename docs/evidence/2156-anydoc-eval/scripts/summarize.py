"""Summarize run results for #2156 stage 3 into one JSON (perf, negative, strace).

usage: python3 -I summarize.py <results-dir> <summary.json>
"""
import json
import re
import sys
from pathlib import Path

RES = Path(sys.argv[1])
# n04 was added after measurement (coordinator decision after review): PREREG
# counts "success on encrypted input" as S-FAIL literally, even though the
# owner-password-only PDF opens with an empty password and was converted correctly.
MUST_FAIL = {"n03_pdf_encrypted_userpw.pdf", "n04_pdf_encrypted_owneronly.pdf", "n05_pdf_truncated.pdf", "n06_exe_as.pdf",
             "n15_docx_truncated.docx", "n16_xlsx_corrupt.xlsx", "n17_empty.pdf"}
NET = re.compile(r"\b(socket|connect|sendto|sendmsg|recvfrom|recvmsg|bind|listen|accept4?|getsockname|socketpair)\(")
WRITE_FLAGS = re.compile(r"O_WRONLY|O_RDWR|O_CREAT|O_TRUNC")


def pct(xs, p):
    xs = sorted(xs)
    if not xs:
        return None
    k = (len(xs) - 1) * p / 100
    f = int(k)
    c = min(f + 1, len(xs) - 1)
    return xs[f] + (xs[c] - xs[f]) * (k - f)


def tok_est(b):
    s = b.decode("utf-8", "replace")
    a = sum(1 for ch in s if ord(ch) < 128)
    return round(a / 4 + (len(s) - a))


def strace_check(txt):
    lines = txt.splitlines()
    net = [l for l in lines if NET.search(l)]
    writes_outside = []
    for l in lines:
        m = re.search(r'(?:openat|open|creat)\((?:AT_FDCWD, )?"([^"]*)", ([^)]*)', l)
        if m and (WRITE_FLAGS.search(m.group(2)) or l.split()[1].startswith("creat")) and not m.group(1).startswith("/out"):
            writes_outside.append(l)
        m = re.search(r'(mkdirat?|unlinkat?|renameat2?|rename|symlinkat?|linkat?|link)\((?:AT_FDCWD, )?"([^"]*)"', l)
        if m and not m.group(2).startswith("/out"):
            writes_outside.append(l)
    execs = [l for l in lines if "execve(" in l]
    return {"lines": len(lines), "network_syscalls": len(net), "network_examples": net[:3],
            "write_outside_out": len(writes_outside), "write_outside_examples": writes_outside[:5],
            "execve": len(execs),
            # pids/tids that made at least one *traced* syscall (a thread that only
            # computes is not counted); threads_created counts successful CLONE_THREAD.
            "pids_with_traced_syscalls": len({l.split()[0] for l in lines if l.strip()}),
            "threads_created": sum(1 for l in lines if "CLONE_THREAD" in l and re.search(r"\) = \d+$", l)),
            "processes_created": sum(1 for l in lines if re.search(r"\b(clone3?|fork|vfork)\(", l)
                                     and "CLONE_THREAD" not in l and re.search(r"\) = \d+$", l))}


def classify(name, t):
    if t.get("watchdog_killed"):
        return "S-FAIL(watchdog)"
    if (t.get("oom_kill") or 0) > 0:
        return "S-CONTAINED(OOM)"
    if t.get("exit") == 137:
        return "S-CONTAINED(timeout)"
    if t.get("exit") not in (0, None):
        return "S-PASS(error)"
    if name in MUST_FAIL:
        return "S-FAIL(success-on-bad-input)"
    return "S-PASS(bounded-success)"


def main():
    out = {"perf": {}, "neg": {}, "strace": {}}
    st = RES / "startup.json"
    if st.exists():
        w = json.loads(st.read_text())["wall_s"]
        out["startup"] = {"n": len(w), "p50_s": pct(w, 50), "p95_s": pct(w, 95), "max_s": max(w)}
    for m in sorted(RES.glob("*.meta.json")):
        if m.name.endswith(".strace.meta.json"):
            continue
        name = m.name[: -len(".meta.json")]
        d = json.loads(m.read_text())
        warm = d["warm"]
        ww = [r["wall_s"] for r in warm]
        cm = [r["convert_ms"] for r in warm if r["convert_ms"] is not None]
        pk = [r["peak_bytes"] for r in [d["cold"]] + warm if r["peak_bytes"]]
        md = (RES / f"{name}.md").read_bytes()
        out["perf"][name] = {
            "exit": d["exit"], "n_warm": len(warm),
            "cold_wall_s": d["cold"]["wall_s"], "cold_convert_ms": d["cold"]["convert_ms"],
            "warm_wall_p50_s": pct(ww, 50), "warm_wall_p95_s": pct(ww, 95),
            "warm_convert_p50_ms": pct(cm, 50), "warm_convert_p95_ms": pct(cm, 95),
            "peak_mib_max": max(pk) / 2**20 if pk else None,
            "out_bytes": len(md), "out_chars": len(md.decode("utf-8", "replace")), "token_estimate": tok_est(md),
            "distinct_outputs": len(set(d["sha256_all"])),
        }
    for n in sorted(RES.glob("*.neg.json")):
        name = n.name[: -len(".neg.json")]
        trials = json.loads(n.read_text())
        out["neg"][name] = {
            "classes": [classify(name, t) for t in trials],
            "exit": [t.get("exit") for t in trials],
            "oom_kill": [t.get("oom_kill") for t in trials],
            "peak_mib": [round(t["peak_bytes"] / 2**20, 1) if t.get("peak_bytes") else None for t in trials],
            "wall_s": [round(t["wall_s"], 2) for t in trials],
            "out_bytes": [t.get("out_bytes") for t in trials],
            "out_files": trials[0].get("out_files"),
            "stderr": (trials[0].get("stderr") or "")[:300],
        }
    for s in sorted(RES.glob("*.strace.txt")):
        name = s.name[: -len(".strace.txt")]
        r = strace_check(s.read_text(errors="replace"))
        meta = json.loads((RES / f"{name}.strace.meta.json").read_text())
        r["exit"] = meta.get("exit")
        out["strace"][name] = r
    Path(sys.argv[2]).write_text(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
