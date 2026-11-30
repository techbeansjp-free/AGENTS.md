# 計画の変更：層3の判断者（#1890、2026-11-30。層3を実行する前に記録）

[decision-criteria.md](decision-criteria.md)（固定の記録`fixation.json`でsha256を固定）は書き換えない。この文書は、その「層3（ownerの盲検比較）」の判断者だけを変える計画の変更で、規則0〜5そのものは変えない。

## ownerの決定

1. 2026-11-30、ownerは、層3の盲検比較の自分の回答は個人の私的な判断なので、結論にも参考にも使わないと決めた（進行役が会話で受けた）。ownerの回答はrepositoryにもPRにも写さない。
2. 同じ日に、ownerは次のように述べた（原文のまま）：「最終的にはfable codex と協議して決めればいいと思っている。私の意見は別にどうでもいい。」これを、層3の判断者をFableとCodexの協議に替える、ownerの明示の規則の変更として扱う。この評価に限り、plan.md:72（良い案どうしの優劣にLLMを使わない、#1852）を上書きする。ASCのモデル選択（Fableは利用者の明示の依頼の場合だけ）にも当たる。

## 手順（変えた点）

- 組：層3の21組（`/var/tmp/r1890/run/layer3/layer3-pairs.json`、sha256 `a2fce046…`。層2と同じもの）。左右・IDは`blind-pairs.mjs`が決めたもので、判断者は条件名を見ない。
- 判断者：Fable（`claude-fable-5-2`、`pair-judge.mjs`の`--fable-designation`で上のownerの原文を参照として記録）と、Codex（`gpt-6.2-sol`、`codex-cli`は層2の校正と同じ版）。呼出しの隔離は層2と同じ（`pair-judge.mjs`の見出しの注）。
- 1回目の判断：各判断者が21組を2回。2回目は左右を入れ替える（`--swap-even-reps`）。理由も記録する（`--record-answer`。生の記録は公開しない）。問いは組のfileの`question`（層2と同じ）。
- 協議：各判断者に、組（1回目の向き）と、自分の2回の判断と理由、相手の2回の判断と理由を示し、見直した判断を1つ求める（`../layer3/deliberate.mjs run`。相手の名前は示さず「別の評価者」とする。2回目の理由のA・Bは入れ替わっていると注記する）。1回だけ。
- 組の答え：2者の見直した判断が同じ側ならその側、2者ともsameならsame、違えば`skip`（規則4の「判断しない」と同じに、同等として数える）。片方の見直した判断が無効（回答の欠け・道具の使用）なら、その組は欠けとし、規則0の埋め方で扱う。使用の上限の応答（usage limit等）は欠けにしない。記録を書かずにその段階を止め（`pair-judge.mjs`・`deliberate.mjs`の終了code 5）、再開は進行役が決める（共通の仕組みの規則5。計画のレビューM-1）。再開すると、その呼出しをもう一度行う。
- 記録の順：1回目と協議の生の記録（`/var/tmp/r1890/run/layer3j/`）から、答え（`results/layer3-answers.json`）と要約（`results/layer3-judges.json`：組ごとの1回目・見直した判断、変えたか、240字までの理由、生の記録のsha256。全文は含めない）を作ってcommitし、その後に対応表`/var/tmp/r1890/run/layer3/owner-key.json`のsha256を`layer3-commit.json`（`47805014…`）と照合して`results/owner-key.json`としてcommitし、`deliberate.mjs decide`で結論を出す。`decide`は固定の`decide.mjs`を変えず、resultsの写しの`owner-answers.json`の位置に判断者の答えを置いて実行する。規則の「owner」は、この変更の後は判断者の答えを指す。
- 規則2の層2の枝：ownerの回答`owner-layer2-branch.json`（`useBranch: false`）は規則への回答なので有効のまま。枝を使った結論も`withLayer2Branch`として報告する。
- 1回目の記録の照合（計画のレビューL-1・L-2）：`deliberate.mjs`の`run`と`answers`は、1回目の記録が組のfileのsha256と一致し、2回目だけ`swapped`、Fableは`claude-fable-5-2`で指定の参照つき、Codexは層2の校正と同じモデル・CLIの版（`--codex-calibration results/layer2-calibration.json`）であることを確かめる。協議の記録も組のfileのsha256で照合する。`decide`は答えのfileの`pairsSha256`が`layer3-commit.json`と一致することを確かめる。
- 費用の止め方：`--cap-usd`は呼ぶ前に確かめるので、1呼出し分（Fableで約0.1 USD）超え得る（計画のレビューL-7）。
- 道具：`shared-harness/pair-judge.mjs`に、Fableを指定の参照つきでだけ通す`--fable-designation`と、理由を残す`--record-answer`を足した（既定の動作は変えない。試験は`shared-harness/test/text.test.mjs`）。協議の道具`../layer3/deliberate.mjs`を足した（試験は`../layer3/layer3.test.mjs`）。

## 限界・この変更の前に起きたこと（事実）

- 作業者（進行役の下のサブエージェント）は、ownerの決定1の前に、ownerの回答をcommitし（push前）、対応表を開き、`decide.mjs`を一度実行した。決定1を受けて、そのcommitは公開の前に枝から外し（pushしていない）、ownerの回答の写しは消した。結論の値はどこにも記録していない。対応表は層2の警報の向きを含めて作業者が見ているので、作業者は条件の推定ができる。判断者（Fable・Codex）は組のfileだけを見るので、盲検は判断者の側で保たれる。協議の文は機械的に作り、作業者が組ごとに手を加えない。
- 判断者は生成（Claude）と同じ系統（Fable）を含み、同系統の出力を好む偏りが入り得る。層2の校正は、評価者が整形だけの違いにも片側を選ぶことを示した（`decision-criteria.md`の層2）。FableとCodexの協議は校正していない（ownerの指定であり、使えるかの校正を条件にしていない）。
- 協議は相手に寄せる圧力を生み得る（「相手に合わせることが目的ではない」と示すだけで、測っていない）。
- 協議は1回目の向き（組のfileのA・B）でだけ示すので、協議の判断の位置の偏りは打ち消せない（計画のレビューL-3）。
- Codexは層2の評価者でもあるので、規則2の層2の枝の「確かめられた害」（層2の警報と層3のBの一致）は独立な確かめにならない。ownerの`useBranch: false`の回答は、ownerが層3を判断する前提で出したもので、その前提は変わった（計画のレビューL-4）。報告する結論は`useBranch: false`のまま、枝を使った結論も並べる。
- 作業者は、決定1の前の`decide.mjs`の実行で、標準出力の結論を見た（計画のレビューL-5）。協議の文と組の答えは道具が機械的に作り、作業者は組ごとに判断を加えない。

## 道具の固定（層3の各段階の前に`shasum -a 256`で照合する。計画のレビューM-2）

```text
tools-fixed-layer3
83751c3bfcab208f44ad75e6edecbaae35d94a1860443088f327b13d11b3ab7c docs/evidence/shared-harness/pair-judge.mjs
eb533b6e6ce6da772491b8c793939b4fbfd5a77185586ad77866d3e9279a42a6 docs/evidence/shared-harness/guard.mjs
d1cbdf9cf95d2ea3c871fa7ee6b5cd83654186e8dc1427bfadb5eb46e5752b6f docs/evidence/shared-harness/config.mjs
8aeae76d93668485908898106842a3e425bd6281f5895ec0605216fa18325aeb docs/evidence/shared-harness/blind-pairs.mjs
62c540c680cdaf07548eda98a96758b282993da8a3ef547aee078243b7d5ec3a docs/evidence/1890-writing-eval/layer3/deliberate.mjs
2c3e5e42c95d72bcfbd14b0a65b6ed45fbde1d66ba0b88ca308dd1b16ca174c4 docs/evidence/1890-writing-eval/decide/decide.mjs
```

## 費用

上限35 USD・停止の線32 USD（`decision-criteria.md`）。記録の累計は24.9334 USD。Fableの見込み（同じ校正の組P6060でのprobe 1回：Fable 0.0912 USD、opusは0.0378 USD、比2.41。層2の適用のopusの平均0.0421 USDから、1回目の1呼出し約0.10 USD、協議は理由の分だけ長く約0.11 USD）：

| 手順 | Fableの呼出し | 見込み（USD） |
| --- | --- | --- |
| probe（校正の組1つ、済み） | 1 | 0.0912 |
| 1回目（21組×2回） | 42 | 約4.3 |
| 協議（21組） | 21 | 約2.3 |
| 計 | 64 | 約6.7 |

Codexは費用の報告が無い（ChatGPTの契約の内）。独立レビュー（opus、1回約2 USD）を足すと、停止の線32 USDを超える見込みだった。

**費用の上限の変更**（計画の変更、実行の前）：進行役が、ownerの規則「推奨で費用を決めればいい」に基づき、上限を35→40 USD、停止の線を32→38 USDに変えた（[#1890のcomment 7264980098](https://github.com/techbeansjp-free/AGENTS.md/issues/1890#issuecomment-7264980098)、2026-11-30）。`decision-criteria.md`の費用の行は書き換えず、この変更の後は40 USD・38 USDで止める。生成の台帳の上限（21 USD、`conditions.json`）は変えない（生成は終えている）。Fableの1回目・協議は、それぞれ`--cap-usd`で4.8 USD・2.8 USDまでとし、各段階の前に累計が38 USDに届かないことを確かめる。
