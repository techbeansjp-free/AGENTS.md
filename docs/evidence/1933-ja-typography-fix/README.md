# 日本語の文字組みの是正の測り直し（#1933）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[Issue #1933](https://github.com/techbeansjp-free/AGENTS.md/issues/1933)の記録である。

## 状態

- 済み：測り直しの計画（[plan.md](plan.md)。初版`4f06af3d`を候補の前に固定し、生成の前の独立レビュー3回で直した）、判定の道具（[measure-after.mjs](measure-after.mjs)。#1903の`measure.mjs`・`run.mjs`を変えずに使う）、是正の候補（[candidate/](candidate/)。配布物には入れていない）、道具の確認（#1903の条件Aの9画面の測り直しが公開の値と一致）。
- 未実施：候補を入れたASCでの9画面の生成（有料のモデル呼出し。見込み約1.7 USD、上限5 USD）と、測り直し・結論。評価用のtokenの使用について、このIssueでのownerの承認を待つ。
- 結論：まだ無い（「採用」「不採用」「未判定」は、生成の後にplan.md 4の規則で決める）。

## 実行の手順（承認の後）

`<repo>`はこのrepositoryのcheckout、`<scratch>`はどのrepositoryの外にもある新しいdirectory、`<C>`は候補を含むcommit（このPRのHEAD）。

```sh
# 1. 候補を入れたASCの写し（checkoutは変えない）
A=<scratch>/asc-copy; R=<scratch>/runs
mkdir "$A" && git -C <repo> archive <C> | tar -x -C "$A"
(cd "$A" && git apply <repo>/docs/evidence/1933-ja-typography-fix/candidate/contracts-and-ui.patch)
shasum -a 256 "$A/skills/project-foundation/references/contracts-and-ui.md"   # dec4570a…であること

# 2. 生成（9回、この順。各回の前に、それまでの合計＋1.5 USDが5 USDを超えないことを確かめる）
for x in "ui03-dashboard 1" "ui02-exhibition 1" "ui08-existing-ds 1" "ui03-dashboard 2" "ui02-exhibition 2" "ui08-existing-ds 2" "ui03-dashboard 3" "ui02-exhibition 3" "ui08-existing-ds 3"; do
  set -- $x
  spent=$(node -e 'const fs=require("fs"),p=require("path");let s=0;const r=process.argv[1];if(fs.existsSync(r))for(const c of fs.readdirSync(r))for(const t of fs.readdirSync(p.join(r,c))){const m=p.join(r,c,t,"meta.json");if(fs.existsSync(m))s+=JSON.parse(fs.readFileSync(m,"utf8")).costUsd??0}console.log(s)' "$R")
  node -e 'process.exit(Number(process.argv[1])+1.5>5?1:0)' "$spent" || { echo "stop at the cost cap: $spent USD"; break; }
  CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" \
    node "$A/docs/evidence/1804-design-judgment/harness/run-gen.mjs" "$R" "$1" A "$2" --model claude-sonnet-5-5 --budget 1.5
done
# 失敗した回があれば、そのcaseだけ A-r4 を同じ形で1回（plan.md 3）

# 3. 測り直しと結論（モデルの呼出しなし）
cd <repo>/docs/evidence/1933-ja-typography-fix
node measure-after.mjs measure "$R" <scratch>/measure
node measure-after.mjs compare <scratch>/measure/out/raw.json "$R" --source-commit <C> --asc-copy "$A" --write
```

生成した画面・trace・生の測定の出力はscratchにだけ置き、commitしない（`results/comparison.json`とこのREADMEの結果だけを公開する）。
