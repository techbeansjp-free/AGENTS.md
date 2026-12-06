"""Dependency list from Cargo.lock (+ optional `cargo tree` output) for #2156 stage 3.
usage: python3 -I sbom.py <Cargo.lock> <cargo-tree-normal.txt> <out.json>
cargo-tree file: `cargo tree -p anydoc -e normal --prefix none --locked --offline` lines.
"""
import json, re, sys, tomllib
lock = tomllib.loads(open(sys.argv[1], encoding="utf-8").read())
in_bin = set()
for line in open(sys.argv[2], encoding="utf-8"):
    m = re.match(r"(\S+) v(\S+)", line.strip())
    if m:
        in_bin.add((m.group(1), m.group(2)))
pk = []
for p in lock["package"]:
    pk.append({"name": p["name"], "version": p["version"], "source": p.get("source", "local"),
               "checksum": p.get("checksum"), "in_anydoc_normal_deps": (p["name"], p["version"]) in in_bin})
json.dump({"lock_packages": len(pk), "anydoc_normal_deps": sum(p["in_anydoc_normal_deps"] for p in pk),
           "packages": pk}, open(sys.argv[3], "w"), indent=1)
print(len(pk), sum(p["in_anydoc_normal_deps"] for p in pk))
