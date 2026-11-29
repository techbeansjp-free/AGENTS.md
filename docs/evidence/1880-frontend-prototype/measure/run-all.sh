#!/bin/sh
# #1880のモデルを呼ばない測定を順に行う（並べるとbuildの時間が干渉するため1つずつ）。
# Usage: sh measure/run-all.sh <out-dir>   （このdirectoryの親で実行する）
set -u
OUT=$1
mkdir -p "$OUT"
for c in A B C; do node measure/container.mjs run fixtures/$c "$OUT/fixture-$c.json" --label fixture-$c --mode basic --runs 5; done
node measure/container.mjs run fixtures/B "$OUT/prototype-B.json" --overlay prototypes/B --label prototype-B --runs 5
node measure/container.mjs run fixtures/C "$OUT/prototype-C.json" --overlay prototypes/C --label prototype-C --runs 5
