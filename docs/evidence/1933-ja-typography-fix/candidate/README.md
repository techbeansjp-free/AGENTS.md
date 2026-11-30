# 是正の候補（#1933）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[contracts-and-ui.patch](contracts-and-ui.patch)は、配布物`skills/project-foundation/references/contracts-and-ui.md`の「UI部品とトークン」の最後に、1段落を足す候補である。この候補はまだ配布物に入れていない（`skills/`は変えていない）。測り直しの計画（[../plan.md](../plan.md)の4）で改善し、かつ害が無いと判定した場合だけ、別の提出で配布物へ入れる。

## 足す段落

> 日本語の画面では、既存のdesign system・tokenに文字の規定が無い範囲で、次を決めて確かめる。書体の指定には、等幅（ID・数値・コード用）を含めて、使える日本語の書体を汎用名の前に入れ、仮名・漢字を他言語向けの代替の書体に任せない。本文・説明・注記の文字は14px以上（16pxを基準）にし、情報を詰めるために小さくしない。本文・説明・注記の1行は全角40字程度、多くても45字以内に`max-width`等で抑え、広い画面の幅いっぱいに文を流さない。

## 各箇所と#1903の観測の対応

根拠は`docs/evidence/1903-ja-typography-measure/README.md`の「結論」の表である。

| 箇所 | 項目 | 対応する観測 |
| --- | --- | --- |
| 「等幅（ID・数値・コード用）を含めて、使える日本語の書体を汎用名の前に入れ」「他言語向けの代替の書体に任せない」 | F | ui03 A-r2・D-r1・E-r3で、`font-family: "DejaVu Sans Mono", "Liberation Mono", monospace`の要素（数値・旗の札）に日本語の書体が無く、仮名・漢字を中国語向けの`WenQuanYi Zen Hei`が描いた。本文の指定（`"Noto Sans CJK JP"`等）では起きていない。#1804 ui03 A-r2の`DESIGN-NOTES.md`は「ID・注文参照のみ DejaVu Sans Mono」と書き、等幅の要素にも日本語が入ることを想定していない |
| 「本文・説明・注記の文字は14px以上（16pxを基準）」「情報を詰めるために小さくしない」 | S | ui03 A-r3・B-r3・D-r2で本文の日本語が13px（下限14px）。A-r1は本文の中の13pxの等幅のIDが代表の要素になった不合格。どれも情報の多い業務画面（ui03）である（「注記・補助の文を小さくしていた」は、#1804の出力のCSS（12.5〜13pxの指定）を見た実装者の解釈で、#1903のREADMEには無い） |
| 「本文・説明・注記の1行は全角40字程度、多くても45字以内に`max-width`等で抑え」「広い画面の幅いっぱいに文を流さない」 | C | ui03の7画面とui02 E-r3で、広幅（1440px）の1行が50〜90字。ui03の7画面は1行で上限を超える注記・説明（例：D-r2の12.5pxの95字の注記）、狭幅（800px）でもA-r3・D-r2・D-r3は折り返した本文の行が51〜61字 |
| 「既存のdesign system・tokenに文字の規定が無い範囲で」 | 害の防止 | ui08（既存のデザインシステムの請求画面）はF・S・Cの不合格が0だった（#1903）。ui08の`tokens.css`には文字の大きさの規定（`--font-size-sm: 0.875rem`等）がある。既存の規定を上書きさせないため（ui08が規定に従った結果で合格したかは、#1903では確かめていない実装者の解釈） |

値の出典は#1903の閾値と同じ（S：デジタル庁デザインシステム「14 CSS px未満…原則として許容されません」「16 CSS px以上が基準値」。C：JLREQ §2.4.2「横組では最大で40字くらい」と、#1903が固定した余裕5字）。

## 手を入れない項目

- L（行の高さ）：#1903で「未判定」（不合格1件、ui03 B-r3の1.40。条件Aは0件）。不足ではないため、この候補では扱わない。測り直しでは害の判定の対象にする。
- T・K1・K2・H1：#1903で不足ではない（T 十分、K1・K2・H1 未判定。条件AのH1の1件は散発）。害の判定の対象にする。
- H2・W1・W2：Issueの対象外（判定の方法・環境が無い）。

## 置き方と大きさ

- 置き場所：#1804の条件Aの生成で、ui03の3回・ui02の2回が`contracts-and-ui.md`を直接読んだ（`1804-design-judgment/results/gen-runs.json`の`skillFileReads`）。Skillの呼出しは0回。不足が集中したui03の生成が読むfileに置く。毎回読む`skills/asc/SKILL.md`には足さない。
- 大きさ：`contracts-and-ui.md`は7,774 byteから8,387 byte（+613 byte）。条件付きで読むreferenceである。
- 新しい必須の検査・依存（書体の取得等）は足さない。書体名は書かず、「使える日本語の書体」とする（利用者の環境で使える書体が違うため。#1804のfixtureでは`FONTS.md`が使える書体を示す）。

## 共通の仕組み（shared-harness）の候補の機構を使わない理由

`docs/evidence/shared-harness/candidate.mjs`は、新しいreference fileとSkill本文への1段落を足したpackage（tarball）を作り、`run-trial.mjs`のSkillの読込み・適用の測定で使う。この測り直しは、Issueの指定どおり#1804の生成の道具（`run-gen.mjs`。repository rootの`skills/`をfixtureへ写す）を使い、既存のreference fileの中に段落を足すので、その機構は当てはまらない。同じ考え（checkoutを変えず、`git archive`の写しの中で候補を作る）だけを使う（[../plan.md](../plan.md)の3）。

## 当て方の確認

`git archive <commit> | tar -x -C <新しいdirectory>`の中で`git apply --check`・`git apply`が通ることを確かめた（このPRの最初のcommit `4f06af3d`の写し。当てた後の`contracts-and-ui.md`のsha256 `dec4570a1747186e5d618e8a4ca279eec77fcb25d95e89c379cfbf9293550d6b`）。
