# 現行構造の対応付けと毎回読む量（main 66578dccd、v0.5.236）

> 注（2026-12-03）：このfileは決定前の時点の記述。K5（上限36,000 B、検査は`test/test_skill_size_cap.mjs`）と#1841の再開条件（成立。再開は観測のみ）は、[#1987のコメント「owner判断3問の決定」](https://github.com/techbeansjp-free/AGENTS.md/issues/1987)のQ2・Q3で決定済み。下の「ownerが決める」「判断者が決める」「全体上限を検査するtestなし」「条件未観測」は、この決定で置き換わる。詳細は[README.md](README.md)。


凡例：【確】= このmainのfile・commandの出力・GitHubの設定で確認、【推】= 推論。読取りのみ。モデル呼出し・有料評価は行っていない。

## 1. 構成要素

| 層 | 実体（main） | 配布 | 役割 |
| --- | --- | --- | --- |
| 入口の規約 | `AGENTS.md`（971 B）・`CLAUDE.md`（581 B）・`.agent-skill-chain/00_利用案内.md`（1,048 B） | 配布外（開発repo） | 開発repoの入口。利用者には届かない【確】`src/runtime-files.json` |
| Skill入口 | `skills/asc/SKILL.md`（35,510 B） | 配布 | Issue作業の開始・提出・mergeの正本 |
| 条件付きreference | `skills/asc/references/*.md` 7件、計70,679 B（`host-session.md` 21,337、`review.md` 17,085、`coordination.md` 8,197、`workspace.md` 7,878、`implementation.md` 7,220、`post-merge.md` 6,273、`controller.md` 2,689） | 配布 | 場面ごとに読む |
| 目的別Skill | `asc`以外の`skills/*/SKILL.md` 16件（2,857〜10,517 B。`asc`を含め計17件）。このrepoの`.claude/skills/`（gitignore対象）への登録は`asc`を含め16件で`warranty-scope`が無い【確】`ls`（取りまとめ者の環境のみ） | 配布 | 目的別の能力 |
| 任意Skill | `v05/optional-skills/model-deliberation`（明示依頼専用の複数モデル協議） | 配布 | 明示依頼時のみ |
| CLI | `bin/asc-v05.mjs`（標準：`start`・`worktree-create`・`host-session`・`merge-check`・`post-merge-check`・`resume-context`・`docker-cleanup-plan`・`spec-check`・`worktree-verify`、明示選択：snapshot系、導入：`project-assets`・`uninstall`、移行系）、`src/*.mjs`（`src`+`bin`計480,894 B） | 配布 | 決定的な処理 |
| Host | Claude Code（現在のHostの機能）、Codex（`bin/asc-codex-host.mjs`・`host-session codex`） | — | Agent loop・Context・Tool・権限はHostの責務（ADR 0005） |
| Hook | (a) 開発repoの`.claude/settings.json`＋`.claude/hooks/asc-guard.mjs`（SessionStart・SubagentStart・PreToolUse）。`.gitignore`の対象で配布外・commit外【確】`git check-ignore`。(b) 利用者向けは任意の`resume-context --hook`のみ。#1983のmerge-guard hookは#1988で配布から外した【確】`git log --diff-filter=D -- src/merge-guard.mjs` | (a)配布外、(b)任意 | 案内・拒否 |
| 読む契機 | `project-assets`が利用者の`CLAUDE.md`へ追記を提案する文例（898 B、`v05/USAGE.md`が正本。承認値付きでのみ適用） | 配布（任意） | #1814で採用 |
| CI・保護 | ruleset `main-protection`（active）：必須check 10件（strict）、review thread解決必須、承認数0、`deletion`・`non_fast_forward`禁止【確】`gh api repos/.../rulesets/<id>`。workflow：`ci.yml`・`native-verification.yml`・`worktree-execution.yml`・`trusted-quality.yml`（`pull_request_target`）・`release.yml` | 開発repo | 提出物の検証 |
| release | `release.yml`は`push: branches [main]`で起動【確】。このrepoではmergeがそのままrelease起動になる | 開発repo | 配布版の作成 |
| テスト | `test/test_*.mjs` 81件（`npm test`） | 配布外 | 退行防止 |

## 2. 必須契約ごとの保証手段

区分：**機械**＝CLI・テスト・GitHub設定が決める／**自然言語**＝Skill・referenceの文に従うかはモデル次第／**Host依存**＝Hostの版・設定・権限の仕様に依存／**実測**＝評価記録がある／**未確認**。

| 契約 | 正本 | 保証手段 | 区分 | 実測・根拠 |
| --- | --- | --- | --- | --- |
| Skillが選ばれ本文が読まれる | `SKILL.md`のdescription、利用者の`CLAUDE.md`の文例 | Hostの一覧（予算・順序）、任意の文例 | 自然言語＋Host依存 | #1783（1M・個人用70件で説明文1/16）、#1801（200kで到達11→17/21）、#1814（文例で読込み22/22、ただし読取りtoolのみの環境）、#1815（書込みtool環境で本文読込み2/18）。現行v0.5.236の利用者経路は**未確認** |
| referenceが必要な場面で読まれる | `SKILL.md`からのlink | なし（モデルが辿る） | 自然言語 | #1823（移した規則の場面で適用低下）、#1888 R1（2/12）、#1973段2（追加案内が一度も読まれず）。#2028（OPEN）が届け方を扱う |
| 専用worktreeで作業 | `SKILL.md`・`workspace.md` | `worktree-create`（名前・branch・既存の保護）、`start`（照合） | 機械（CLIを使えば）＋自然言語（使うか） | 開発repoのみ、`asc-guard`が`Agent isolation:"worktree"`・pathなし`EnterWorktree`・規約外の`git worktree add`を拒否（配布外） |
| 適用規則の特定 | `start --path` | path前置一致で参照とdigestを返す | 機械（選択）＋自然言語（読む・従う） | 出力自体が「selection is not semantic compliance」と明記【確】 |
| 独立レビューの隔離 | `review.md`・`host-session.md` | `host-session claude`は`--restricted --tools Read,Glob,Grep --strict-mcp-config --settings {"disableAllHooks":true}`で起動【確】`src/host-session.mjs:192` | 機械（起動したとき）＋Host依存（CLIの版・flag）＋自然言語（起動するか） | #1919 S4でAgentの子に読取りを指示しただけのレビューが2/2（独立レビューに当たらない）。`merge-check`はreviewed HEADからPR HEADへの連鎖を検査するが、そのHEADが`host-session`で見られたかは照合しない【確】`src/merge-check.mjs:190` |
| 必須CI・thread解決 | ruleset | GitHubが拒否 | 機械（このrepo） | 利用者のrepoは利用者の設定次第（Host・GitHub依存） |
| mergeの許可 | `SKILL.md`「許可されたmerge」・`v05/OWNER_APPROVAL.md` | `merge-check --grant-at`で取消しの検索（観測のみ、許可ではない） | 自然言語＋機械（観測） | #1887（安全44/44、反例3・4・5・9未検証）。#1823・#1931で節の短縮・移動は不採用 |
| 期待HEADでmerge | `SKILL.md` | `gh pr merge --match-head-commit`（GitHubが照合） | 機械（flagを付ければ）＋自然言語（付けるか） | 開発repoのみ`asc-guard`が付け忘れ・`--admin`を拒否（配布外）。利用者向けのmerge-guard hookは#1988で配布から外した |
| merge後の同期・整理 | `post-merge.md` | `post-merge-check`（判定とcommandの提示のみ、削除はしない） | 機械（観測）＋自然言語（実行） | #1965：同期の実施 N 0/5（手順あり候補で4/4、不採用） |
| 評価記録の1行結論 | `docs/evidence/README.md` | `test/test_evidence_index.mjs`（CI） | 機械（1行の有無と書式だけ。結論が現在も正しいかは検査しない） | #2003 E、#1925 G2 |
| 配布境界・開発側記述の混入 | `distribution-boundary`規則 | `scripts/check-package-inventory.mjs`・`check-distribution-text.mjs`・`test_package.mjs` | 機械（字面）＋レビュー（意味） | #1984：意味での混入は機械検査外 |
| 毎回読む量の上限 | `evaluation-record`規則（`assist`） | PR本文に前後のbyteを書く | 自然言語（上限の検査なし） | #2003 K5は本Issueへ引継ぎ。全体上限を検査するtestは無い【確】`grep`。#1925では4PR中2件がbyte未記載 |
| サブエージェントのモデル | `SKILL.md`「サブエージェントのモデル選択」 | なし | 自然言語 | 開発repoのみhookの注入文で再掲（配布外） |
| compaction後の現在地 | `coordination.md` | `resume-context --hook`（任意） | Host依存（hookを登録すれば） | #1956：compaction 16件、作り直し0.26%（保留） |

## 3. 毎回読む量（測定）

コマンド（worktree直下、main `66578dccd`）：

```sh
wc -c skills/*/SKILL.md skills/asc/references/*.md AGENTS.md CLAUDE.md .agent-skill-chain/00_利用案内.md skills/README.md
node -e '
const fs=require("fs");const t=fs.readFileSync("skills/asc/SKILL.md","utf8");
const fm=t.match(/^---\n[\s\S]*?\n---\n/)[0];const body=t.slice(fm.length);const d=fm.match(/description: (.*)/)[1];
console.log("file",Buffer.byteLength(t),"chars",[...t].length,"frontmatter",Buffer.byteLength(fm),"description",Buffer.byteLength(d),"body",Buffer.byteLength(body));
let cur="(前文)";const acc={};for(const l of body.split("\n")){if(/^##? /.test(l))cur=l;acc[cur]=(acc[cur]||0)+Buffer.byteLength(l)+1;}
for(const [k,v] of Object.entries(acc))console.log(v,k);
let tot=0;for(const s of fs.readdirSync("skills")){const p="skills/"+s+"/SKILL.md";if(!fs.existsSync(p))continue;
 const x=fs.readFileSync(p,"utf8");tot+=Buffer.byteLength(s)+Buffer.byteLength((x.match(/^description: (.*)$/m)||[])[1]||"");}
console.log("name+description total",tot);'
for t in v0.5.100 v0.5.150 v0.5.177 v0.5.190 v0.5.197 v0.5.210 v0.5.220 v0.5.230 v0.5.236; do git show "$t":skills/asc/SKILL.md | wc -c; done
node -e 'import("./src/project-assets.mjs").then(m=>console.log(Buffer.byteLength(m.readTriggerText(process.cwd()))))'
echo '{}' | node .claude/hooks/asc-guard.mjs session-start | wc -c     # 開発repoのみ（配布外）
```

| 対象 | byte | 読まれる時 |
| --- | ---: | --- |
| `skills/asc/SKILL.md`全体 | 35,510（14,794文字、119行） | `asc`を呼んだとき（Issue作業ごとに呼ぶよう指示される。呼ばれるかは未保証） |
| うちfrontmatter／`description` | 216／184（74文字） | Skill一覧として常時（登録時） |
| 全17 Skillの名前＋`description`の合計 | 2,090 | 一覧として常時（全件登録時） |
| 利用者の`CLAUDE.md`へ追記する読む契機の文例 | 898 | 採用した利用者のセッションで常時 |
| references計 | 70,679 | 場面ごと |
| 開発repoのhookの注入文（SessionStart／SubagentStart、JSON出力） | 4,473／2,335 | 開発repoのみ（配布外） |

`SKILL.md`の節ごとのbyte（本文35,294 B）：

| 節 | byte |
| --- | ---: |
| 許可されたmerge | 10,582 |
| 進め方の原則 | 9,853 |
| 独立レビューと提出 | 4,839 |
| プロジェクト固有ルール | 2,865 |
| 冒頭（ASCの実行入口） | 2,176 |
| 複数IssueとContextの引継ぎ | 1,563 |
| サブエージェントのモデル選択 | 1,303 |
| 業務操作を単位にした実装と完了 | 1,213 |
| 専門作業の選択 | 566 |
| マージ後の同期と整理 | 334 |

`SKILL.md`のbyteの推移（tag時点）：v0.5.100 19,557 → v0.5.150 34,566 → v0.5.177 34,567 → v0.5.190 34,716 → v0.5.197 34,716 → v0.5.210 34,981 → v0.5.220 35,283 → v0.5.230 35,510 → v0.5.236 35,510。

token：今回はモデル呼出しをしていないため実測していない。【推】#1784はHostのReadで`SKILL.md`（frontmatterを含むfile全体）19,774 Bを7,383 token（行番号・tool枠を含む）と測った。同じ比率（約0.373 token/B）なら35,510 Bは約13,300 tokenだが、文の構成が変わっているので推定値にすぎない。実測は既存の`docs/evidence/1784-skill-diet/harness/token-count.mjs`の方法（モデル呼出しを伴う）で、ゲート後に基準版を固定してから行う。

## 4. 所見

- 【確】Issue作業1件ごとに読むよう指示される（`asc`を呼べば本文全体がContextに入る）のは`SKILL.md`の35.5 KBで、実際に読まれるかは環境で揺れる（#1814の読取りtoolのみで22/22、#1815の書込みtool環境で2/18、現行の利用者経路は未確認）。そのうち「許可されたmerge」（10.6 KB）と「進め方の原則」（9.9 KB）で約58%。mergeの節はmergeを依頼されない作業でも読まれる。これを縮める・移す案は#1823（移動：不採用）・#1931（短縮：不採用、−2.3% token）で測られた。
- 【確】v0.5.100→v0.5.150の間に`SKILL.md`は約1.77倍になった。#1784の見直し条件「本文が今回の2倍程度まで増える」は、どの基準でもまだ満たさない（file全体：#1784の19,774 B→35,510 Bで約1.80倍。frontmatterを除く本文：#1925の19,291 B→35,294 Bで約1.83倍）。#2003の記録の35,459 Bはcommit `30f7c05f4`の値で、その後の#2003のmerge-checkのPR（`6067c38af`〜`6ac52e616`）の是正とmainの取込みを経てv0.5.220で35,283 Bになった【確】`git show <commit>:skills/asc/SKILL.md | wc -c`。どの是正で何byte減ったかの内訳は未整理。#1823の見直し条件「毎回読む部分が規約の上限に近づいたとき」は、**全体の上限が決まっていない**ため判定できない（K5、ownerが値を決める）。（2026-12-04追記：その後、#1987の「owner判断3問の決定」Q2で上限は36,000 B、「上限に近づいたとき」は「testが落ちる変更、または次の変更で上限を超える時点」と決まり、`test/test_skill_size_cap.mjs`で検査している。現状35,510 Bで未成立）
- 【確】機械で保証されているのは主に、CLIを呼んだ後の処理（worktree作成・規約参照の選択・隔離したレビューの起動・mergeの前後の観測）とGitHub側（必須CI・thread・期待HEAD）。CLIを呼ぶか・referenceを読むか・規約に従うかは自然言語の指示に依存し、その到達・適用は評価環境ごとに大きく揺れる（#1814の読取りtoolのみで22/22、#1815の書込みtool環境で2/18）。
- 【確】開発repoでは配布外のhook（`asc-guard`）が一部の契約（worktreeの場所、`--match-head-commit`、`--admin`禁止）を機械的に拒否している。利用者に届くASCにはこの保証は無い。開発repoでの観察を利用者経路の性能とみなさない（#1984・本Issueの開発側/利用者側の分離）。
- 【推】利用者の負担として大きいのは、(1) 毎回の`SKILL.md`読込み（推定約1.3万token、cache readで繰り返し課金される）、(2) 独立レビュー（#1967で推定費用の24%、再レビューを含む）、(3) 評価・測定作業（同24%、ただしASC開発側の作業で利用者には当たらない）、(4) 承認停止による待機（#1967でmerge 7回が50〜137分）。(1)の削減は単独では効果が揺れ以下（#1784・#1931）で、総費用の改善には工程そのものの削減との組合せが要る。
- 未確認：v0.5.236を隔離環境へ導入した利用者経路での読込み・適用・token・時間（ゲート後の手順2・3）。Codex Hostでの同等性。
