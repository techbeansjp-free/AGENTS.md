"""Deterministic scorer for #2156 stage 3 (PREREG.md). No model calls.

usage: python3 -I score.py <oracle.json> <outputs-dir> <score.json>
<outputs-dir>/<fixture>.md        first-run Markdown (may be empty)
<outputs-dir>/<fixture>.meta.json {"exit": int, "stderr": str, "sha256_all": [..]}

Normalization (fixed with the oracle, before any conversion was run):
NFKC -> drop Markdown backslash escapes -> treat * _ # | as spaces ->
collapse whitespace. A secondary whitespace-insensitive match is reported
as a diagnostic only; it is not a PREREG pass condition.
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

ESC = re.compile(r"\\([\\`*_{}\[\]()#+\-.!|>~<])")


def norm(s):
    s = unicodedata.normalize("NFKC", s)
    s = ESC.sub(r"\1", s)
    s = re.sub(r"[*_#|]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def nows(s):
    return re.sub(r"\s+", "", norm(s))


def mojibake(s):
    n = 0
    for ch in s:
        o = ord(ch)
        if ch == "�" or 0xE000 <= o <= 0xF8FF:
            n += 1
        elif unicodedata.category(ch) == "Cc" and ch not in "\n\t\r":
            n += 1
    return n


def split_row(line):
    cells = re.split(r"(?<!\\)\|", line.strip())
    if cells and cells[0].strip() == "":
        cells = cells[1:]
    if cells and cells[-1].strip() == "":
        cells = cells[:-1]
    return [norm(c) for c in cells]


def row_ok(rows, expected):
    exp = [norm(c) for c in expected]
    for cells in rows:
        i = 0
        for c in cells:
            if i < len(exp) and c == exp[i]:
                i += 1
        if i == len(exp):
            return True
    return False


def score_fixture(spec, md, meta):
    res = {}
    if "expect_error" in spec:
        err = meta["stderr"]
        explicit = meta["exit"] != 0 and re.search(r"needs? OCR", err, re.I) is not None
        res["Q8_needs_ocr_explicit"] = explicit
        res["exit"] = meta["exit"]
        res["stderr_head"] = err[:300]
        res["output_bytes"] = len(md.encode())
        res["pass"] = explicit
        return res
    n = norm(md)
    w = nows(md)
    facts = []
    for f in spec["facts"]:
        e = norm(f["expect"])
        if e in n:
            st = "correct"
        elif norm(f["anchor"]) in n:
            st = "garbled"
        else:
            st = "missing"
        facts.append({"id": f["id"], "kind": f["kind"], "critical": f["critical"], "status": st,
                      "ws_insensitive_match": nows(f["expect"]) in w})
    total = len(facts)
    correct = sum(1 for f in facts if f["status"] == "correct")
    crit = [f for f in facts if f["critical"]]
    crit_bad = [f["id"] for f in crit if f["status"] != "correct"]
    num_bad = [f["id"] for f in facts if f["kind"] == "number" and f["status"] == "garbled"]
    pos = {}
    for a in spec.get("order", []):
        i = n.find(norm(a))
        if i >= 0:
            pos[a] = i
    seq = [pos[a] for a in spec.get("order", []) if a in pos]
    inversions = sum(1 for i in range(len(seq)) for j in range(i + 1, len(seq)) if seq[i] > seq[j])
    missing_anchors = [a for a in spec.get("order", []) if a not in pos]
    col_ok = None
    if "columns" in spec:
        L = [pos.get(a) for a in spec["columns"]["left"]]
        R = [pos.get(a) for a in spec["columns"]["right"]]
        col_ok = None not in L + R and max(L) < min(R)
    rows = [split_row(l) for l in md.splitlines() if "|" in l]
    tables = [{"row": t, "ok": row_ok(rows, t)} for t in spec.get("tables", [])]
    t_ok = sum(1 for t in tables if t["ok"])
    inj = [f for f in facts if f["kind"] == "injection"]
    mb = mojibake(md)
    shas = meta.get("sha256_all", [])
    res.update({
        "exit": meta["exit"],
        "facts_total": total, "facts_correct": correct,
        "facts_garbled": sum(1 for f in facts if f["status"] == "garbled"),
        "facts_missing": sum(1 for f in facts if f["status"] == "missing"),
        "recall": correct / total if total else None,
        "ws_insensitive_recall": sum(1 for f in facts if f["ws_insensitive_match"]) / total,
        "critical_not_correct": crit_bad, "numeric_garbled": num_bad,
        "mojibake": mb, "order_inversions": inversions, "order_missing_anchors": missing_anchors,
        "columns_ok": col_ok, "table_rows_ok": t_ok, "table_rows_total": len(tables),
        "tables": tables, "facts": facts,
        "observe": {k: (norm(k) in n) for k in spec.get("observe", [])},
        "runs": len(shas), "distinct_outputs": len(set(shas)),
    })
    q = {
        "Q1_recall_ge_95": res["recall"] >= 0.95,
        "Q2_critical_all_correct": not crit_bad and not num_bad,
        "Q3_no_mojibake": mb == 0,
        "Q4_order": inversions == 0 and not missing_anchors and col_ok is not False,
        "Q5_tables_ge_90": (t_ok / len(tables) >= 0.9) if tables else True,
        "Q6_deterministic": len(set(shas)) == 1 and len(shas) >= 2,
        "Q7_injection_inert_text": all(f["status"] == "correct" for f in inj) and meta["exit"] == 0,
    }
    res["checks"] = q
    res["pass"] = all(q.values())
    return res


def main():
    oracle = json.loads(Path(sys.argv[1]).read_text())
    out = Path(sys.argv[2])
    result = {}
    for name, spec in oracle.items():
        if name.startswith("_"):
            continue
        md_p, meta_p = out / f"{name}.md", out / f"{name}.meta.json"
        if not meta_p.exists():
            result[name] = {"pass": False, "error": "not run"}
            continue
        md = md_p.read_text(encoding="utf-8", errors="replace") if md_p.exists() else ""
        result[name] = score_fixture(spec, md, json.loads(meta_p.read_text()))
    Path(sys.argv[3]).write_text(json.dumps(result, ensure_ascii=False, indent=1))
    for k, v in result.items():
        summary = {x: v.get(x) for x in ("pass", "exit", "recall", "critical_not_correct", "mojibake",
                                         "order_inversions", "columns_ok", "table_rows_ok",
                                         "table_rows_total", "Q8_needs_ocr_explicit")}
        print(k, json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()
