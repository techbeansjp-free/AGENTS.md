# 収集に使ったshell script（原文）

このrepositoryは実装言語をTypeScript・JavaScriptに集約しており、`.sh`のfileを置けない（`scripts/check_source_quality.ts`）。収集に使ったshell scriptを、実行したときの内容のまま次に載せる。使うときは各code blockを`.sh`のfileに保存して実行する。`summarize-ci.mjs`はfileのまま置く。

`asc-setup-timing.sh`の冒頭のcommentは、2つ目のloop（ASCのsource checkoutでの`start --path`）の書込み先を書いていない。その書込み先は確かめていない（未確認）。

外部のレビュー（CodeRabbit）が挙げた、次の制約がある。scriptの原文は実行した内容のまま残し、ここに書く。

- `asc-setup-timing.sh`は、出力directoryを絶対pathで渡す前提で書いている（今回の実行も絶対path）。相対pathでは、`cd "$d/project"`の後に導入したCLIのpathを解決できない。
- `ci-durations.sh`は、`gh run list`・`gh api`の失敗をpipelineの終了状態で検出しない（`/bin/sh`ではpipelineの終了状態は末尾の`while`で決まる）。今回の結果は、`ci-jobs.tsv`のrun IDが60個そろっていること（`cut -f1 ci-jobs.tsv | sort -u | wc -l`）と、workflowごとのjob数がどのrunでも同じ（v0.5 Linux品質検証 4・Current Host worktree execution 3・Native verification assets 1）であることを、別に確かめた。
- `summarize-ci.mjs`は、最初の版では中央値に偶数件の上側の値を使い、workflowとjobの区切りに表の列区切りの`|`を使っていた。中央2値の平均と`/`に直し、READMEの表は直した版の出力に置き換えた。

## asc-setup-timing.sh

```sh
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
```

## ci-durations.sh

```sh
#!/bin/sh
# 直近のworkflow runのjobごとに、所要時間（秒）とrunnerの待ち（job作成から開始まで、秒）を集める。GitHub APIの読取りだけ。
# 使い方: ci-durations.sh <run数> <event>  出力: run_id, workflow, head(9桁), job, conclusion, 所要, 待ち（TSV）
set -eu
N=${1:-60}; EVENT=${2:-pull_request}
gh run list --event "$EVENT" --status completed --limit "$N" --json databaseId,workflowName,headSha,conclusion \
 --jq '.[] | "\(.databaseId)\t\(.workflowName)\t\(.headSha[0:9])\t\(.conclusion)"' |
while IFS="$(printf '\t')" read -r id wf sha concl; do
  gh api "repos/{owner}/{repo}/actions/runs/$id/jobs?per_page=100" --jq '.jobs[] | select(.started_at!=null and .completed_at!=null) | "\(.name)\t\(.conclusion)\t\((.completed_at|fromdateiso8601)-(.started_at|fromdateiso8601))\t\((.started_at|fromdateiso8601)-(.created_at|fromdateiso8601))"' |
  while IFS="$(printf '\t')" read -r job jc dur q; do printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$id" "$wf" "$sha" "$job" "$jc" "$dur" "$q"; done
done
```

## upstream-state.sh

```sh
#!/bin/sh
# #1969のcommentが参照した上流Issue・releaseの現在の状態を読み取る（GitHub APIの読取りだけ）。
set -eu
for n in 17312 12516 14053 17508 5931; do gh api repos/rust-lang/cargo/issues/$n --jq '"rust-lang/cargo#\(.number)\t\(.state)/\(.state_reason)\t\(.updated_at)\t\(.title)"'; done
gh api repos/mozilla/sccache/releases/latest --jq '"mozilla/sccache latest\t\(.tag_name)\t\(.published_at)"'
gh api repos/rust-lang/rust/releases/latest --jq '"rust-lang/rust latest\t\(.tag_name)\t\(.published_at)"' 2>/dev/null || echo "rust-lang/rust releases: 取得不可"
gh api repos/rui314/mold/releases/latest --jq '"rui314/mold latest\t\(.tag_name)\t\(.published_at)"'
gh api repos/LukeMathWalker/cargo-chef/releases/latest --jq '"cargo-chef latest\t\(.tag_name)\t\(.published_at)"'
```
