# 計画の変更：層3（ownerの決定、2026-11-30）

固定（`results/fixation.json`、`25b0c4ab`）の後に記録した変更である。**記録の時点で、生成24試行・層1の結果（`results/layer1.json`）・層2のCodexの校正と警報（層3の36組のうち同じ回の9組についてのCodexの選択を含む）が出ていた。** そのため、この手順で層3を実行する場合は、その前に独立レビューを経て固定をやり直す（新しいfixationの記録）ことを条件とする。固定したfile（`decision-criteria.md`・`layers/eval.json`等）は書き換えず、この文書と新しいfileで変更を示す。

## ownerの決定（2026-11-30、進行役が伝えた）

1. ownerの盲検比較の答えは個人の判断で、結論に使わない。ownerに判断を求めるページを作らない・公開しない（このIssueではページを作っていない）。
2. その後のownerの言葉（原文）：「最終的にはfable codex と協議して決めればいいと思っている。私の意見は別にどうでもいい。」 これにより、層3はFableとCodexの協議で行う。#1852の「良い案どうしの比較にLLMの一対比較を使わない」の規則を、この評価についてはownerの決定で上書きする。Fableはownerが明示して指定した（ownerの原文は「fable」で、model IDの`claude-fable-5-2`は進行役の指定）。進行役の以前の指示「Fableを使わない」は、この層3についてだけ、この指定で置き換わる。

## この評価での実際（事実）

層3の準備（下の`layers/eval-l3.json`・`tools/deliberate.mjs`と試験）の後、Fable（`claude-fable-5-2`）を呼ぶ最初の確認の呼出し（1語を返すだけのもの）が、この作業sessionの許可の仕組み（Claude Codeのauto modeの判定）で拒否された。拒否の表示は「Permission for this action was denied by the Claude Code auto mode classifier. Reason: [Destructive or Unwanted Actions].」だった。Fableの指定は進行役が伝えたownerの言葉で、この作業sessionの利用者の許可としては扱われなかったと推測する（推測）。拒否を回避せず、別のモデルで代えず（進行役の指示：評価者を実行できなければ代えずに未判定）、**層3は実施していない**。そのため、規則2・3は**未判定（層3が未実施）**、規則1aも未判定である。Fableの費用は0。ownerの盲検比較のページは作っていない・公開していない（決定1）。

将来、層3をやり直すには、ownerが層3の判断の手順（判断者と、その実行の許可）を指定する必要がある。下の手順と道具は、その場合にそのまま使える形で残す（未実行）。

## 準備した手順（未実行）

| 項目 | 固定の版 | 変更後 |
| --- | --- | --- |
| 層3の判断者 | owner（36組の盲検比較） | FableとCodex。#1835の`run-eval.mjs`（P、読取り専用の束、同じprompts）に[layers/eval-l3.json](layers/eval-l3.json)を渡し、36組すべてを2回（2回目は左右を入れ替える）、両方の評価者が判断する。その後に[../tools/deliberate.mjs](../tools/deliberate.mjs)が協議を行う |
| 組ごとの結果 | ownerの「A」「B」「同等」「判断しない」 | 各評価者の判断：2回とも同じ側ならその側、2回とも同等か2回で側が違えば同等、どちらかの回に有効な答えが無ければ欠け。両評価者の判断が同じならそれ。欠けがあれば判断しない。違えば協議を1回：各評価者が1回目の束（同じ匿名のID）をもう一度見て、自分と相手の2回の判断と理由（この束のA/Bに直したもの）を読み、もう一度答える。同じ側ならその側、両方とも同等なら同等、それ以外（split）は判断しない |
| 規則2・3への入力 | ownerの答えと`owner-key.json` | `deliberate.mjs`が書く`answers.json`（Aが常にKの画面）と`key.json`。`tools/eval.mjs verdict`をそのまま使う |
| 規則1a（模写の印） | ownerが層3のページで印を付ける | 人の確認者がいないので**未判定**（`tools/eval.mjs verdict`は層3の答えがあると印の無い答えを「該当なし」と出す。この手順で実行する場合は、その読み替え（未判定）を`verdict.json`と並べて記録に残す） |
| 層2・規則4 | Codexだけ、規則4は未判定 | 変えない（Fableの指定は層3の協議についてのもの） |
| 費用 | 段2は20 USDの枠、Codexだけ | 段2の20 USDの枠を上書きし、層3のFableの上限25 USD（1回目72回と協議の合計。`eval-l3.json`の`budget.capUsd`と`deliberate.mjs --cap-usd`）。生成とprobeの5.18 USDと合わせて30.18 USD以下で、全体の上限35 USDの内。上限に達したら、残りの協議は行わず、その組は判断しない |

## 結論の扱い

層3は未実施なので、規則2・3・1aは未判定。規則1（層1の非劣化）・規則5（読込み・記録）・費用は事実として報告する。規則1に当たれば不採用、当たらなければ結論は**未判定（層3が未実施）**である。

（以下は、準備した手順で層3を行った場合の扱い。）固定の規則の順をそのまま当てる。規則1・3に当たれば不採用。それ以外は、規則1aと規則4が未判定なので、規則2の結果（効果あり・効果を示せず・未判定）を事実として報告し、結論は**未判定**とする（採用には至らない）。「効果を示せず」は効果が無いことの証拠にしない。LLMの判断者は人の利用者の代わりではなく、#1852はLLMの一対比較とownerの一致が偶然と区別できなかったことを記録している（この変更の限界）。

## 道具と固定

- `layers/eval-l3.json`と`tools/deliberate.mjs`は、この変更で足した（未実行。試験`tools/test/deliberate.test.mjs`はモデルなしで通る）。sha256はこの文書の末尾。実行する場合は、その前に独立レビューを経る。
- 層3で使う画像は、固定の道具の`tools/eval.mjs screens`が作る見本のsheet（層2と同じ）。

```text
layer3-fixed
cf1b9bab0f9bfafc46ceb6cd2ef2131f3a4dffb5a8303d6750031dd824cec4b7 tools/deliberate.mjs
b87553ff7ebd989e777970c80295729ee432cfa96ed48a1959a82fd41b7f329d config/layers/eval-l3.json
```

## 層3の実行の変更と固定のやり直し（refix、2026-11-30。層3の実行の前に記録）

上の「この評価での実際」の拒否の後、次の指定を受けて層3を実行する。上の節は当時の記録として残し、書き換えない。上の`layer3-fixed`のsha256は、この節の`layer3-refix`で置き換わる。

### 根拠（利用者・ownerの指定）

- 判断者の指定：ownerの原文「最終的にはfable codex と協議して決めればいいと思っている。私の意見は別にどうでもいい。」（上の決定2）。この会話の利用者（進行役）は、これを層3の判断者としてFable（`claude-fable-5-2`）とCodexを明示して指定したものと伝えた。
- 再試行：最初のFableの呼出しがClaude Codeのauto modeの判定で拒否された後、ownerは「再試行する」を選んだ（進行役が伝えた、2026-11-30）。
- 認証：Fableの呼出しの資格情報は、このIssueについて承認されたtoken file（`~/.config/asc-eval/`の下、#1890と同じ）から読む。値は表示も記録もしない。
- 停止：Fableの呼出しが許可の仕組みでもう一度拒否されたら、その場で止めて拒否の表示をそのまま報告する（回避・設定の変更・別のモデルでの代替をしない）。

### 固定のやり直しの扱い

固定の記録`results/fixation.json`は、共通の仕組みの`fixation.mjs refix`が測定の後の再固定を拒否する（`probe-check.mjs`だけの測定前の是正に限る）ので、追記しない。層3の固定は、この節のsha256の表（`layer3-refix`）と、独立レビューの後に作る`results/fixation-layer3.json`（このcommit、表のsha256、レビューの参照）で行う。層3の各段階の前に`shasum -a 256`で照合する。

**この変更は、生成24試行・層1・層2の結果が出た後に書いた**（上の冒頭と同じ限界）。作業者（進行役の下のサブエージェント）は層2のCodexの警報の向き（9組のKとBの選択）と層1の結果を見ている。判断者（Fable・Codex）は匿名の束だけを見るので、盲検は判断者の側で保たれる。束・協議の文・組の答えは道具が機械的に作り、作業者は組ごとに手を加えない。

### 手順（上の「準備した手順」からの変更点）

| 項目 | 内容 |
| --- | --- |
| 束 | `make-packets.mjs --config config/layers/eval-l3.json --render-root <scratchpad>/1891/run/r --out <scratchpad>/1891/run/l3 --seed 18910004`（層2と同じ見本の描画）。72束（36組×2回、2回目は左右とIDを替える）。対応表`key/key.json`のsha256を下の表に固定する。評価者は`packets/`だけを見る |
| 確認の呼出し | 1回目の前に`tools/deliberate.mjs preflight`：Fableを1回、判断と同じ環境・引数で、空のdirectoryで1語だけ答えさせる（費用は台帳に入る）。result eventが無い・誤りなら止める（終了code 6）。結果は`<runs>/preflight.jsonl`（init eventの`model`・`memory_paths`を含む）と生の出力に残す。協議の前にも1回行う。許可の仕組みで拒否されたら止めて報告する（上の「根拠」） |
| 1回目の判断 | `tools/deliberate.mjs round1`（#1835の`run-eval.mjs`の`runEvaluator`を束ごとに呼ぶ。複写しない）。Fable・Codexの両方が72束すべて。`--retries 1`（層2と同じ）。Fableは3 worker、Codexは2 worker（束の番号の剰余で分ける） |
| Fableの環境 | 呼出しごとに新しい空のHOMEと`CLAUDE_CONFIG_DIR`（scratchの下、workerごとのdirectoryの中）、PATH、資格情報（token fileから`CLAUDE_CODE_OAUTH_TOKEN`）、`CLAUDE_CODE_MAX_OUTPUT_TOKENS`（4000）だけ（#1890の`pair-judge.mjs`と同じ隔離）。起動の引数は`run-eval.mjs fableArgs`のまま（`--restricted --tools Read,Glob,Grep`等）。空のHOMEで#1835の限界「user単位の`CLAUDE.md`・memoryが読み込まれるかは確かめていない」を除くことを狙う（未確認。確認の呼出しのinit eventの`memory_paths`を記録する） |
| Codexの環境 | 層2と同じ（`run-eval.mjs codexArgs`、`gpt-6.2-sol`、codex-cli 0.171.0） |
| Fableの起動 | Claude Code 2.1.323の`claude`（`run-eval.mjs fableArgs`） |
| 使用の上限 | 有効でない呼出しの出力の誤りの部分（Fableはresult eventが`is_error`のときの文と`error`、Codexは`error`・`turn.failed`のevent、両方ともstderr。道具の結果・画像は照合しない）が使用の上限（usage limit・quota等）を示したら、その束・組の記録を書かずに止める（終了code 5）。判断者の答えではなく環境の応答なので欠けにしない（#1890の計画のレビューM-1と同じ）。再開は進行役が決め、再開するとその呼出しをもう一度行う。また、1つのprocess（1回目のworker、協議の評価者ごとのprocess）で環境の失敗（Fableはresult eventが無い、判断者の側の止まり方`error_max_turns`・`error_max_budget_usd`以外の誤りのresult、timeout。Codexはexitが0でない、timeout。すべての試行で）が2回続いたら、2回とも記録を書かずに止める（終了code 6、認証・API・起動の失敗）。続かない1回だけの環境の失敗は欠けとして残る。Codexは成功する呼出しの途中でも再接続の`error` eventを出し得るので、無効な答えの呼出しでそれが使用の上限の語を含むと止まり、再開で呼び直す（止まるだけで記録は欠けない） |
| 費用の止め方 | Fableの上限は`eval-l3.json`の`budget.capUsd`（25 USD、1回目と協議の合計）。1回目は各束の前に台帳を読み直し、累計＋worker数×（1＋retries）×1呼出しの予算（0.8 USD）が上限に届くなら止める（他のworkerの実行中の呼出しを含めても上限を超えない）。3 worker・retries 1では累計約20.2 USDで1回目が止まる。見込みの0.23 USD/回なら72回で約16.6 USDで届かないが、平均が約0.28 USD/回を超えると途中で止まり、残りの束は欠け、その組は判断しないになる。協議は`--cap-usd 25`（台帳の1回目の分を含めて数え、各呼出しの予算を残額で限る）。各呼出しは`--max-budget-usd`で限るが、CLIがその値をわずかに超え得る（確かめていない）ので、全体は生成とprobeの5.18 USDと合わせて約30.2 USDまで。独立レビュー（opus、1回約1 USD）もこの全体の上限35 USDの内として数え、残りが足りなければレビューの前に止めて報告する |
| 協議 | `tools/deliberate.mjs deliberate`（上の手順のまま）。Fableの協議とCodexの協議を別のprocessで並べて行う（`--evaluators fable`・`--evaluators codex`、結果は書かない）。協議のdirectory（評価者に示されるcwd）は1回目の束の匿名のIDで名付ける。各評価者の判断で、1回が同等・もう1回が側を選んだ場合は同等とする（`verdictOf`、2回で側が違う場合と同じ扱い） |
| 記録の順 | (1) 1回目と協議（部分の実行）の後、`tools/deliberate.mjs summary`で**盲検の要約**`results/layer3-judges.json`（束のIDとその束のA/Bでの各評価者の答え、240字までの理由、全試行の生の出力のsha256、両方の台帳のsha256と呼出しの数、`key.json`のbytesのsha256。画面・組・条件の名前を含まない）を作ってcommitしpushする。(2) その後に両方の指定と`--no-new-calls`（記録の無い呼出しがあれば止める）で`deliberate`を1回実行して結果を書き、対応表を当てる：`key.json`のsha256を下の表と照合し、組ごとの結果`results/layer3-result.json`（理由を除く）、`results/layer3-answers.json`（Aが常にKの画面）、`results/layer3-key.json`（組→画面）を作る。(3) `tools/eval.mjs verdict`をそのまま使って結論を出す（規則1aは上の表のとおり未判定と読み替えて並べる） |
| 結果のレビュー | 1回（`host-session claude`、opus） |

### 道具の固定（`layer3-refix`、層3の各段階の前に照合する）

`tools/deliberate.mjs`は、この変更で1回目の実行の道具（`round1`）、Fableの環境の隔離、使用の上限の停止、評価者を分けた協議、盲検の要約（`summary`）を足した（試験`tools/test/deliberate.test.mjs`、モデルなし）。協議の判断の規則（`roundChoice`・`verdictOf`・`finalOf`）と協議の文は変えていない。

```text
layer3-refix
079580db91ff2cd166991bacea4f877a2565a66ce0e5c13eb4429f33914f99b3 docs/evidence/1891-graphic-eval/tools/deliberate.mjs
b87553ff7ebd989e777970c80295729ee432cfa96ed48a1959a82fd41b7f329d docs/evidence/1891-graphic-eval/config/layers/eval-l3.json
ea47f387d8e9900c9c87bad002443c9597c8e960c606657f8cb9219633ed5924 docs/evidence/1891-graphic-eval/tools/eval.mjs
55ce1adc77946c61ea2b8d5446f8248637c307a6b57dad017d6b71bbb647ec1c docs/evidence/1835-design-eval-layers/harness/run-eval.mjs
17364025433dfc26d9a429fb765ee5751e5f1a225580375246e08d31beaff73a docs/evidence/1835-design-eval-layers/harness/eval-common.mjs
ec534244e3c2b42336307b2c448450ef4e2da5e578fa8a882c9d8d0676e6235a docs/evidence/1835-design-eval-layers/harness/make-packets.mjs
a9ac9e76256dee77510ccf6ed83f45f44b3b18249ad56f940da872e4642ffaaa docs/evidence/1835-design-eval-layers/prompts/P.txt
c50794d54e150bfe788b0b25cb79b0bd6b38d4095995354eb793a95901dd804f docs/evidence/1835-design-eval-layers/prompts/common-head.txt
e15cefa2cac51515d6664a3e0397fe798f46cb6a768cdfac561abef467b1d7b4 docs/evidence/1835-design-eval-layers/prompts/common-head-codex.txt
62c55b65c7a1c999e4d95b4e99d794b3ddbd8ae03018b18b0e59f0d221e5e4b0 <scratchpad>/1891/run/l3/key/key.json
ac7e3731345068284d1242a643e3877f6669b7a1aadc2a54684186cce77dc64d <scratchpad>/1891/run/l3/packets/index.json
```

依頼文（`config/layers/briefs/g1.md`〜`g4.md`）は固定の記録（`results/fixation.json`）のsha256のまま。

### 限界（この変更で加わるもの）

- 判断者は生成（Claude）と同じ系統（Fable）を含み、同系統の出力を好む偏りが入り得る。FableとCodexの協議の妥当性は校正していない（ownerの指定であり、校正を条件にしていない）。Codexは層2の評価者でもあり、層2の警報の9組についてCodexの判断は独立でない。
- 協議は相手に寄せる圧力を生み得る（文で「相手に合わせる必要はない」と示すだけで、測っていない）。協議は1回目の向きでだけ示すので、協議の判断の位置の偏りは打ち消せない。
- 作業者は束を作った後、対応表を含むscratchを読めるので、条件の推定は作業者にはできる。答えは道具が機械的に作る。
- 束の道（scratch）は「1891」を含み、1回目の束のcwdとして評価者に示される（層2と同じ既存の限界。条件名・画面名は含まない）。
- 試験はモデルなしで、round1の予算の停止とFableの`process.env`の置き換え（有料の経路だけ）を確かめていない。

### 独立レビュー（実行の前）

- 1回目（`host-session claude`、opus、[../review/l3-change-r1.md](../review/l3-change-r1.md)）：条件付き（High 1・Medium 4・Low 10）。H-1（協議のcwdに組のID）、M-1（使用の上限の照合の範囲）、M-2（予算の止め方）、M-3（確認の呼出しと連続の失敗）、M-4（要約の効力と順）、L-1〜L-8を直した（[../review/l3-change-r1-remediation.md](../review/l3-change-r1-remediation.md)）。L-9（有料の経路の試験）は限界として上に記録した。L-10は問題なし。
- 2回目（再レビュー、[../review/l3-change-r2.md](../review/l3-change-r2.md)）：条件付き（Medium 1・Low 6）。H-1・M-1・M-2・M-4は満たす。M-a（実行の途中・協議の中の認証・APIの失敗が欠けとして固定され得る）を直した：環境の失敗の判定を`is_error`・exit・timeoutに広げ、協議にも同じ停止を入れ、2回とも記録を書かない。L-a（preflightのdirectory）・L-b（preflightの記録）・L-c（promptの試験）・L-e（`--no-new-calls`）を直し、L-d・L-fは上の表に記録した（[../review/l3-change-r2-remediation.md](../review/l3-change-r2-remediation.md)）。
- 3回目（M-aの差分の短い確認、[../review/l3-change-r3.md](../review/l3-change-r3.md)）：**層3を実行してよい**。新しいLow 3件は次のとおり計画に記録した。N-1：終了code 6がtimeoutによるときの再開は進行役が決めて記録し、同じ呼出しの再開は1回までとする（失敗した呼出しだけを引き直すので、timeoutが条件に偏ると選択の偏りが入り得る）。N-2：協議の側の終了code 6は試験が無い（1回目の側は試験あり。限界）。N-3：台帳の呼出しの数には、停止で記録を消した呼出しとpreflightを含むので、`status.json`の数と一致しない。
