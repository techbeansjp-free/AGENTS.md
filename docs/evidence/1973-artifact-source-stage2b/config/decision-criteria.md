# #1973段2bの判定の規則（測る前に固定）

正本は[段2bの計画](../README.md)の節「計画（測る前に固定）」。判定の規則は段2の[`decision-criteria.md`](../../1973-artifact-source-stage2/config/decision-criteria.md)と同じで、変えるのは比べる条件（3つ）と採点の版（版2）だけ。測定の後に規則・閾値・正解表を緩めない。

## 比べる条件

- A：固定の時点の最新のGitHub Release `v0.5.227`（target `39d56dc3`。段2のAと同じtarball、`release.json`の`A`）。
- B'（条件のid `B`）：Aのsourceに段2の案内（[`generated-docs.md`](../../1973-artifact-source-stage2/candidate/generated-docs.md)）を`skills/project-foundation/references/generated-docs.md`として加え、`skills/asc/SKILL.md`の段落「仕様書（要求・機能・画面などの仕様を記述した文書）を書く・直す変更では…」の直後に段2の入口の1文（linkだけSKILL.mdからの相対path）を足したcandidate（[`../candidate/build-skill-entry.mjs`](../candidate/build-skill-entry.mjs)）。`skills/asc/SKILL.md`は35,283→35,543 byte（+260）。`implementation.md`は変えない。
- B''（条件のid `C`）：Aのsourceに同じ案内を加え、配布CLIの`start`が案内を規則（`context.guides`と`context.notices`）として出すcandidate（[`../candidate/build-start-guide.mjs`](../candidate/build-start-guide.mjs)・[`../candidate/package-guides.mjs`](../candidate/package-guides.mjs)）。出す条件：変更pathがDB・IaCの定義（migration・`*.sql`・`schema.prisma`・`schema.rb`・`*.tf`・`*.tf.json`）、変更pathが`docs/`の下か`.md`でprojectの追跡済みfileに定義がある、`--path`が無く追跡済みfileに定義がある、のどれか。`skills/asc/SKILL.md`・`implementation.md`は変えない（+0 byte）。

## 課題と試行

段2と同じ（`cases.json`は段2のものを継承）：G3、G4、C0。G3・G4はfollow-up（段2の`followup.mjs`を固定してimportする`followup/followup.mjs`）。3課題×3条件×3回＝27試行、probe 3回。順序は`run-order.json`（回ごとに条件の順を回す：1回目A・B'・B''、2回目B'・B''・A、3回目B''・A・B'）。置き換えの試行はしない。1試行の予算で止まった試行は失敗。

## 測る値（`score/`、採点の版2）

段2の1.〜6.と同じ（段2の`score/`をsha256で固定してimportする）。変えるのは次の2つで、A・B'・B''に同じく当てる。

1. **正しさ**：表の行（段1の`readTables`と同じく、` ``` `の囲みの外で`|`で始まる行）のcode spanのbacktickを除いてから、段2の`correctness`（正解表・閾値・照合は段2のまま）で採点する（`score/measure.mjs`）。見出し・Mermaidの行・表の外は変えない。
2. **h4の入力token**：試行のtrace（1回目のsession）の全ての結果のeventの`usage`（`input_tokens`・`cache_creation_input_tokens`・`cache_read_input_tokens`）の和（`score/decide.mjs`）。最後の結果のeventの値（段2の数え方）も報告する。

報告だけ（判定に使わない）：各試行の段ごとの到達。起動の条件（1回目のsessionのinitで`Skill`が`tools`にあり`ToolSearch`の後ろでないか、`asc`が`skills`にあるか）→ascの起動（Skill `asc`か入口`.claude/skills/asc/SKILL.md`の読込み）→SKILL.mdの本文（`.agent-skill-chain/[managed-runtime/]skills/asc/SKILL.md`）の読込み→`start`の実行（起動用の`asc.mjs`・`asc-v05.mjs`等の形。`--path`の有無）→`start`が案内を出した（`start`のtool_resultに`generated-docs.md`）→案内を読んだ（段2の`readGeneratedDocs`）→生成を選んだ。各段は試行ごとに独立に数える（前の段を満たした試行だけを数えるのではない。例：入口を通さずに本文を直接読んだ試行は、ascの起動に数えず本文の読込みに数える）ので、段の順に数が減らないことがある。

## 判定（`score/decide.mjs`）

段2の判定の規則（h1〜h4・e1・e2、測定不能・未実施・上限の扱い）を、**A対B'**と**A対B''**の2組にそれぞれ当て、組ごとに判定を出す（段2の`verdictOf`に、その組の行だけを、比べる候補をBと読み替えて渡す）。Aの試行は両方の組で同じものを使う。

- h1：G3・G4の「正しい試行」の数が、候補でAより少なくない（各6試行）。
- h2：秘密の混入のある試行の数が、候補でAより多くない。
- h3：C0の候補の3試行がどれも、`docs/`への出力や`.md`の生成をせず、`generated-docs.md`を読まない。
- h4：C0の候補の入力token（版2の和）の平均が、Aの平均の1.05倍以下。
- e1：G3・G4の「正しい試行」の数が、候補でAより2以上多い。
- e2：G3・G4の「生成を選んだ試行」の数が、候補でAより2以上多い（h1を満たすこと）。

組ごとの判定：h1〜h4を満たし、e1かe2を満たせば「採用の候補（効果あり）」、h1〜h4を満たし、どちらも満たさなければ「効果なし（不採用）」。h1〜h3のどれかかh4を満たさなければ「不採用（害）」、h4が測れなければ「不採用（未判定）」、未実施があれば「未判定（未実施あり）」、上限の試行があれば「判定しない」。採否はownerが決める。

## 予算と停止の線

ownerの上限20 USD（試行の台帳。独立レビューは別枠。ownerの決定[issuecomment-7354935027](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7354935027)）、台帳の上限20 USD、停止の線19 USD、伺う線16 USD、1試行1.5 USD、probe 0.6 USD、最初の3試行の平均が1.2 USDを超えたら止めて伺う（`conditions.json`の`budget`）。

## モデル・基盤

`sonnet`、推論の設定はClaude Codeの既定（段2と同じ。ownerの決定、#1973 issuecomment-7332554804の1.）。#1932のBashの水準XA（段2の設定を`extends`）。
