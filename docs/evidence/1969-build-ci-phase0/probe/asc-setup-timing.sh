#!/bin/sh
# ASC自身の導入（npm pack済みtarballのoffline導入）・project-assets適用・startの壁時計を、Git未管理の一時fixtureで測る。
# 最後に、ASCのsource checkout（Git管理のworktree）での`start --path`も同じ回数測る。
# 引数: <ASCのsource checkout> <出力directory> <反復数>
# 書込み先: 主に出力directoryの下。ただし`npm pack`はsourceの中で`prepack`を実行し、npmのlogを既定のcache（~/.npm/_logs）へ書く。
# `project-assets`はOSの一時directory（os.tmpdir()）に一時directoryを作る。startは失敗したら再実行せず、失敗として記録する。
set -eu
src=$1; out=$2; n=$3
now() { perl -MTime::HiRes=time -e 'printf "%.3f", time'; }
mkdir -p "$out/pack"
t0=$(now)
( cd "$src" && npm pack --silent --pack-destination "$out/pack" >/dev/null )
t1=$(now)
tgz=$(ls "$out"/pack/*.tgz)
echo "pack	$(echo "$t1 - $t0" | bc)	$(wc -c < "$tgz" | tr -d ' ')"
i=1
while [ "$i" -le "$n" ]; do
  d="$out/run$i"; rm -rf "$d"; mkdir -p "$d/prefix" "$d/project"
  a=$(now)
  npm install --prefix "$d/prefix" --cache "$d/prefix/npm-cache" --offline --ignore-scripts --no-audit --no-fund --no-save --package-lock=false "$tgz" >/dev/null 2>"$d/install.err"
  b=$(now)
  as=ok; ( cd "$d/project" && node "$d/prefix/node_modules/agent-skill-chain/bin/asc-v05.mjs" project-assets "$d/project" --register-skill --apply >"$d/assets.out" 2>&1 ) || as=failed
  c=$(now)
  # 入口は配置された.agent-skill-chain/bin/asc.mjs（USAGEの通常起動）だけを使う。
  st=ok; ( cd "$d/project" && node .agent-skill-chain/bin/asc.mjs start "$d/project" >"$d/start.out" 2>&1 ) || st=failed
  e=$(now)
  echo "run$i	install=$(echo "$b - $a" | bc)	project-assets=$(echo "$c - $b" | bc)($as)	start=$(echo "$e - $c" | bc)($st)	assets_bytes=$(du -sk "$d/project/.agent-skill-chain" | cut -f1)KB"
  i=$((i+1))
done
i=1
while [ "$i" -le "$n" ]; do
  a=$(now)
  st=ok; node "$src/bin/asc-v05.mjs" start "$src" --path docs/evidence/README.md >/dev/null 2>&1 || st=failed
  b=$(now)
  echo "repo-worktree-start--path	$(echo "$b - $a" | bc)($st)"
  i=$((i+1))
done
