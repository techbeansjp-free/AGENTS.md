# #1880 有料の試行の計画（固定）

開発時の検証資料であり、配布対象に含めない。

[EVAL_PLAN.md](../1880-frontend-stack/EVAL_PLAN.md)の5節の「試行」を、実行の前にこの文書で固定する。固定のcommitは[README.md](README.md)に書く。固定の後は、この文書・`gen/`・`fixtures/`・`measure/`を変えずに実行する（変えたら、変えた理由と再実行の要否をREADMEに書く）。

## 目的と使い方

- 目的：本番の費用の見込みを立てるため、1回の生成の費用・時間・turnを測る。
- 使い方の制限：試行の結果は費用の見込みだけに使い、本番のデータにも、採否の規則の変更にも使わない。測定値（a11y等）はREADMEに参考として書くが、採否の根拠にしない。
- 本番（36回の案2'等）の実行は、この試行の結果を添えてownerが改めて決める（ownerの決定、2026-11-29）。

## 条件

| 項目 | 値 |
| --- | --- |
| ケース | フォーム（[gen/prompts/form.md](gen/prompts/form.md)。labelと文言を固定し、測定の手順はそれだけに依る） |
| 条件 | A：現行ASC（構成の指定なし）、B：SCSS Modules＋React Aria Components＋Token、C：Tailwind CSS v4＋shadcn/ui（Radix）。依頼文の違いは「構成」の1段落だけ（`gen/prompts/stack-*.md`） |
| 出発点 | `fixtures/A`・`B`・`C`（版はexactで固定、lockfileあり）と、同じcommitの`skills/`を`.claude/skills/`へ写したもの。同じTokenの値（AとBはDTCGのJSON、Cは同じ値から生成したCSS変数とtheme） |
| 回数と順 | 各条件1回、計3回。順はC→A→B（固定） |
| Host・model | Claude Code 2.1.323の`claude -p`、`--model sonnet`（#1804・#1846と同じalias。解決したmodelはinitの記録を残す） |
| tool | Read・Write・Edit・Glob・Grep・Skill。Bash・Web・MCPなし（`gen/trial.json`）。commandを実行できないので、buildと検査は生成の後にモデルなしで行う。Cはshadcn/uiのCLIを使えず部品を手で書く（試作Cは`shadcn add`を使った）。費用・turnの比較の限界として扱う |
| 隔離 | 条件Cは`--restricted`（file toolを作業directoryに閉じ、user・project・localの設定fileを読まない。[host-session](../../../skills/asc/references/host-session.md)の実測と同じflag）。条件A・Bは下の「固定の後の変更」のとおり。作業directoryはrepositoryとHOMEの外（scratch）で、祖先に`CLAUDE.md`・`CLAUDE.local.md`・`AGENTS.md`・`.claude`・`.git`が無いこと（`run-gen.mjs`が確かめて拒否する）。通常のhook無効、`--strict-mcp-config`、session非保存。環境変数は許可の一覧（HOME・PATH・`CLAUDE_CONFIG_DIR`等）だけを渡す。認証はHostの既存の認証で、token fileは使わない。user単位の`CLAUDE.md`・`rules`・`agents`・`commands`等が`CLAUDE_CONFIG_DIR`に無いこと（あれば拒否）。前の条件（C→A→Bの順）が台帳で確定し、そのinitの記録で`asc`・`project-foundation`のSkillが一覧にあり、MCP・内蔵でないpluginが無く、作業directoryの外を読もうとしておらず、`.claude/`を変えていないことを、次の条件の起動の前に`run-gen.mjs`が確かめる（満たさなければ拒否）。account同期のSkill（docx等）がinitに載る場合は全条件で同じとして記録する。`skills/`・`gen/`・`fixtures/`に未commitの変更があれば拒否し、Claude Codeの版をinitから記録する |
| 上限 | 1回`--max-budget-usd 3`。これが呼出しの途中で止める強制の上限かは確かめていないため、起動の前に台帳の合計（Hostの計算値`total_cost_usd`）＋4.5（3の1.5倍）が10 USDを超えるなら拒否する。1回でも3を超えたか、Hostの費用が記録に無いか、起動の前に書く予約の行（pending）だけが残っていれば（中断）、以後を拒否する。台帳は`results/ledger.jsonl`の1つだけで、条件と回（各条件の1回目だけ）を`gen/trial.json`で縛り、同じ条件・回の再実行と並行の実行（lock file）を拒否する |
| 有料の実行の鍵 | `ASC1880_ALLOW_PAID=1`が無ければ起動しない |

### 固定の後の変更（2026-11-29、Cの実行の後、Aの前）

最初の試行（C）は`--restricted`で行い、initのSkillの一覧にASCのSkill（`asc`・`project-foundation`）が無かった（`--restricted`はprojectの`.claude/skills`も読まない）。止める条件のとおり`run-gen.mjs`がAの起動を拒否した。Aは「現行ASC」の条件で、ASCのSkillが要るため、A・Bの隔離を次に変えた（独立レビューの指摘を受けて2回直した）。

- `--setting-sources project`（作業directoryの`.claude/skills`を読む。#1784・#1804の記録）。
- `--settings`に、[shared-harness](../shared-harness/README.md)の水準Wの読取りの禁止の一部（`permissions.blockReadsOutsideWorkingDirectories: true`）と、file toolのdenyの規則（`Read(...)`・`Edit(...)`：`/Users`・`/tmp`・`/private/tmp`・`/private/var/folders`・`/Volumes`・台帳のdirectory・runs-rootの他の試行、作業directoryの`.claude/`への書込み）。水準Wそのもの（試行ごとの空のHOMEと設定directory、Bashのsandbox）ではない。この組合せで外の読取りが拒否されることは、Claude Code 2.1.323では有料の呼出しでしか確かめられず、確かめていない。各試行の記録で、外を指した読取りの試みが0件であることを確かめる。
- runs-rootを`/private/var/tmp/asc1880-runs`（`/private/tmp`とHOMEの外）にし、Cの試行のdirectoryをそこへ移した（中身は変えていない）。
- 起動の直後のinitの記録で、`asc`・`project-foundation`がSkillの一覧にあり、MCP・内蔵でないpluginが無いことを確かめ、満たさなければすぐ止める（その回の費用は台帳に残り、以後の起動を拒否する）。

Cの記録はやり直さない（試行は各条件1回。費用はASCのSkillの一覧の分だけ少ない見込みで、本番の見込みではこの差を限界として書く）。内蔵のplugin（Cのinitでは`cc-plugin-agents-md`・`cc-plugin-telemetry`・`cc-plugin-privacy`・`cc-plugin-plugin-authoring`・`cc-plugin-easel`、sourceはすべて`@builtin`）は全条件で同じなので、止める条件から除いた。

## 生成の後の測定（モデルなし）

まず`gen/prepare-measure.mjs <work> <条件> <out>`で作業directoryを写し、検査の道具と設定（`tools/`・`stylelint.config.mjs`・`exceptions.json`・`package.json`の`scripts`・`package-lock.json`）を出発点のものへ戻す（生成物がそれらを変えていたら記録する）。出発点の生成物のdirectoryの変更と、`tsconfig.json`等の設定の変更は記録し、Cの生成物の変更は違反として数える。依存の指定がすべてexactのsemverでなければ導入しない（未測定と書く）。次に`measure/container.mjs run <out> <結果> [--npm-install]`で、試作と同じ手順を当てる。生成物が依存を変えていれば`npm install --ignore-scripts`（lockfileを更新し、取得先のhostを記録）、変えていなければ`npm ci --ignore-scripts`。その後に網を外し、`typecheck`・`check`・`test`（あるもの）、`next build`、`next start`、`measure/measure.mjs`（form）を行う。

記録する値：費用（USD、Hostの計算値）、入出力token、wall時間、turn数、tool呼出しの数、変更したfile、buildの成否、keyboard・focusの10手順の合否、axe-core（WCAG 2.2 A・AA）の重大度別の件数、first load JS・CSS（gzip）、値の直書き・Tokenの違反の件数（検査ごとに別に実行して数える。BとCで同じ定義：Tokenを経ない色・長さ・時間・緩急・z-index。Cの定義はTokenに結び付けていないTailwindの既定のthemeの値を含む。`fixtures/C/tools/check-raw-values.mjs`の注記）。

## 止める条件

- 台帳の合計が上限に届く見込みになったら、残りの条件を実行しない（残りは未測定と書く）。
- Hostの失敗・時間切れ（30分）は1回として数え、やり直さない（試行は費用を測るためで、やり直しの費用も上限に含む）。

## 公開するもの

`results/trials.json`（試行ごとの要約：条件・model・費用・token・時間・turn・tool数・変更したfile・生の記録のsha256）、`results/ledger.jsonl`（台帳）、`results/trial-measure-*.json`（測定値）。生の記録（`stream.jsonl`・生成したsource）はrepositoryへ写さない（#1823の決定B）。
