#!/bin/sh
# ASC自身の導入（npm pack済みtarballのoffline導入）・project-assets適用・startの壁時計を、Git未管理の一時fixtureで測る。
# 引数: <ASCのsource checkout> <出力directory> <反復数>。書込みは出力directoryの下だけ。
set -eu
src=$1; out=$2; n=$3
mkdir -p "$out/pack"
t0=$(perl -MTime::HiRes=time -e 'printf "%.3f", time')
( cd "$src" && npm pack --silent --pack-destination "$out/pack" >/dev/null )
t1=$(perl -MTime::HiRes=time -e 'printf "%.3f", time')
tgz=$(ls "$out"/pack/*.tgz)
echo "pack	$(echo "$t1 - $t0" | bc)	$(wc -c < "$tgz")"
i=1
while [ "$i" -le "$n" ]; do
  d="$out/run$i"; rm -rf "$d"; mkdir -p "$d/prefix" "$d/project"
  a=$(perl -MTime::HiRes=time -e 'printf "%.3f", time')
  npm install --prefix "$d/prefix" --cache "$d/prefix/npm-cache" --offline --ignore-scripts --no-audit --no-fund --no-save --package-lock=false "$tgz" >/dev/null 2>"$d/install.err"
  b=$(perl -MTime::HiRes=time -e 'printf "%.3f", time')
  ( cd "$d/project" && node "$d/prefix/node_modules/agent-skill-chain/bin/asc-v05.mjs" project-assets "$d/project" --register-skill --apply >"$d/assets.out" 2>&1 ) || echo "assets-failed $i"
  c=$(perl -MTime::HiRes=time -e 'printf "%.3f", time')
  ( cd "$d/project" && node .agent-skill-chain/bin/asc.mjs start "$d/project" >"$d/start.out" 2>&1 ) || ( cd "$d/project" && node "$d/prefix/node_modules/agent-skill-chain/bin/asc-v05.mjs" start "$d/project" >"$d/start.out" 2>&1 ) || echo "start-failed $i"
  e=$(perl -MTime::HiRes=time -e 'printf "%.3f", time')
  echo "run$i	install=$(echo "$b - $a" | bc)	project-assets=$(echo "$c - $b" | bc)	start=$(echo "$e - $c" | bc)	assets_bytes=$(du -sk "$d/project/.agent-skill-chain" | cut -f1)KB"
  i=$((i+1))
done
