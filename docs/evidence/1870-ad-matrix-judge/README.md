<!-- evidence-summary: 設計行列の構造判定器の試作（依存なし）。行列52件で期待値と一致 -->
# 設計行列の構造判定器の試作（#1870）

開発時の調査記録と試作であり、配布対象に含めない（`package.json`の`files`にない）。分析契約の正本は[#1869の記録](../1869-ad-contract/README.md)、ケースと期待値の正本は[cases.json](../1869-ad-contract/cases.json)で、ここでは複製しない。モデルを使った評価は行っていない。

## 結論

- #1869の分析契約に従う、依存を追加しない小さな判定器を[judge.mjs](judge.mjs)に置いた（Node標準libraryだけ。外部通信・DB・乱数・時刻を使わない）。
- cases.jsonの行列52件（構造ケースAD-S、共通反例AD-Cの本体・反転対照・提案・代替モデル・子の分解）すべてで構造の期待値と一致し、AD-S13は比較不能、AD-S14は非適用になる（[judge.test.mjs](judge.test.mjs)）。
- 判定器が出すのは**入力モデルの構造**（区分、順序、循環とその根拠の辺、?の位置と両端の分類、未説明の非対角X）だけである。独立公理の成立、FR/DPの抽出・セルの正しさ、制約の充足、設計判断（維持・指摘・却下・未判定）は出さない。出力の`note`に毎回明記する。
- 既存機構の再利用：`v05/evaluation/repository-graph/storage.mjs`の強連結成分は評価基盤（SQLite）の一部で、FR×DP・未確認セル・順序を扱わないため依存にしなかった（ownerの決定、2026-11-29）。#1869の`verify-cases.mjs`は記録の照合用で、区分だけを計算し、入力の検査・根拠・比較を持たないため、判定器として流用せず、同じ手順を検査付きで実装し直した。

## 配置の判断

`docs/evidence/1870-ad-matrix-judge/`に置き、配布しない。理由：完了の基準は試作と#1872への引継ぎで、配布を求めていない。#1871（`review-and-remediation`の条件付きreference）がこれを利用者向けに参照するなら、配布するpathへ移すか、referenceに手順だけを書くかを#1871で決める（配布物から`docs/evidence/`へのlinkは利用先で解決できない）。

## 入力（`asc-ad-model/v1`）

1つのJSON objectが、同じ親FRの下の1つの階層（または葉レベルの全体）の設計行列を表す。

| field | 必須 | 内容 |
| --- | --- | --- |
| `schema` | ○ | `asc-ad-model/v1` |
| `id` | ○ | モデルの識別子 |
| `kind` | ○ | `design-matrix`。`import-graph`・`dsm`（設計行列ではないと宣言した入力）は`not-applicable`を返し、それ以外の値は不正入力 |
| `targetSha` | ○ | 対象commit（40桁または64桁の16進） |
| `level` | ○ | 階層・粒度（例：`FR0 請求額の確定／子`）。前後比較で一致を求める |
| `frs` | ○ | `{id, text, source}`。`source`は`approved`（承認済み要求）・`observed`（コードから観測）・`inferred`（推定）・`symbol`（計算を試す記号。AD-S用）。省略は前提1を満たさず`undetermined`、`inferred`を含めば`provisional: true` |
| `dps` | ○ | `{id, text, changeScope?, evidence?}`。`changeScope`は宣言した変更範囲 |
| `matrix` | ○ | 行＝`frs`の順、列＝`dps`の順の文字列。1文字が1セルで`X`・`0`・`?`・`C` |
| `evidence` | ○ | 根拠の一覧（下記） |
| `matrixEvidence` |  | 全セルに掛ける根拠のID。セルごとの根拠がないX・0・Cはこれを使う |
| `cells` |  | `"FR/DP"`をkeyとするセルの注記：`evidence`（根拠ID）、`reason`（?の未確認の理由。?に必須で、?以外には付けない）、`condition`（Cの条件。Cに必須で、C以外には付けない）、`basis`（非対角の根拠区分`requirement`・`design-choice`・`unexplained`）・`constraint`（制約ID）はX・Cだけに付ける |
| `pairing` |  | `{pairs: [[FR, DP], ...], basis, alternatives?}`。省略・`basis`なしは`ambiguous-pairing`。`alternatives`は同等に成り立つ別の対の組（16件まで） |
| `scope` |  | `{conditions: {<条件>: "include" | "exclude"}}`。Cの条件が宣言されていなければ`undetermined`（理由`scope`） |
| `constraints` |  | `{id, text, frs?, outOfScope?: {reason, source}}`。行列の行にせず、充足を判定しない（出力は`judged: false`） |

根拠（`evidence`）の種類：`spec`（`section`必須）、`code`・`test`（`path`と`sha`必須、`line`・`symbol`任意）、`measurement`（`command`と`result`必須）、`synthetic`（合成の記述。`text`必須。使えば出力の`syntheticEvidence: true`）。`path`を持つ根拠は`sha`が`targetSha`と一致しなければ「古いSHA」として拒否する。`--repo <dir>`を付けると、対象SHAの存在、`sha:path`の実体、`line`の範囲、`symbol`の出現をgitで確かめ、なければ「存在しない参照」として拒否する。

### 不正入力（拒否）と分類不能（判定結果）の区別

- **不正入力**は`valid: false`・`structure: null`・`errors`を返し、CLIは終了コード2になる。分類を一切出さない：object以外、schema・kind・targetSha・levelの欠落、空のFR/DP/行列、行数・列数の不一致、X/0/?/C以外のセル、FR・DP・根拠・制約のID重複、根拠のないX・0・C、存在しない根拠・制約・FR/DPの参照、理由のない?、条件のないC、古いSHA、根拠の種類ごとの必須項目の欠落、セルの記号と矛盾する注記、未知の`kind`、対の重複・欠落・存在しないID、500件を超えるFR/DP、16件を超える対の候補、5000件を超える根拠、（`--repo`時）存在しない参照（directoryを含む）・行・symbol・対象SHA。`--repo`のdirectoryをGitとして読めないとき、Gitの起動失敗・出力の上限超過のときは読込みの誤り（終了コード1）とし、存在しない参照とは扱わない。同じ`sha:path`は1回だけ読む。
- **分類不能**は妥当な入力に対する判定で、#1869の前提の順（1→2→3→5→4）で最初の区分を`structure`に、満たさない前提を`reasons`に出す（前提4の対角の検査は、正方で対が宣言され、前提5を満たすときだけ行う）：`undetermined`（FRの出典・範囲・対角の?・?で分類が分かれる）、`ambiguous-pairing`、`insufficient-dp`、`redundant`、`invalid-pairing`。

## 出力（`asc-ad-judgement/v1`）

| field | 内容 |
| --- | --- |
| `structure` | #1869の判定区分 |
| `partial` | ?が残るが既知のXで循環が確定した、または?の両端で分類が一致した |
| `reasons` | 分類不能の理由（区分・理由・該当セル） |
| `pairs`・`order`・`triangular` | 宣言した対、トポロジカル順序（対の列）、その順で行と列を同時に並べ替えた行列（下三角。セルは入力のまま） |
| `cycles` | 強連結成分ごとのDP・FRと、循環を作る辺（`from` DP → `to` FR、セル、根拠ID） |
| `cyclesDetermined` | `coupled`のとき、循環（強連結成分の分割）が?の値に依らず確定しているか。?を0とした側とXとした側で分割が一致するときだけ`true`（`partial`の`coupled`の`cycles`は?を0とした側の成分） |
| `bounds`・`lowOrder`・`highOrder`・`potentialCycles` | `undetermined`のとき、?をすべて0・すべてXとした両端の分類と、それぞれの順序（循環する側は`null`）、すべてXとした側の循環（?の辺は理由付き） |
| `unknowns`・`unknownCount` | ?の位置と理由（0へ変換しない）。`unknowns`は構造を計算したときだけ、`unknownCount`は常に出す |
| `offDiagonal`・`unexplainedX` | 非対角のX（範囲に含むC）と根拠区分。区分が未宣言または`unexplained`のものは指摘候補。対が確定しない（`ambiguous-pairing`、または候補で非対角の集合が違う）ときは`null` |
| `referencesResolved` | 根拠のpath・行・symbolと対象SHAの実体を照合したか（設計行列を`--repo`・resolverで判定したときだけ`true`。非適用の入力では`false`）。`false`なら存在しない参照を検出していない |
| `provisional`・`symbolicFrs` | 推定（`inferred`）のFRを含む判定で仮である／記号（`symbol`）のFRを含み、前提1を検査していない |
| `syntheticEvidence` | 合成の根拠（`synthetic`）を含む |
| `repo` | CLIで`--repo`を付けて単体判定したとき、作業treeのHEADと、対象SHAがHEADか |
| `byPairing`・`assumptions` | 対の候補ごとの分類と満たさない前提。区分か満たさない前提の集合が違えば`ambiguous-pairing`で保留し、同じなら仮定として出す。同じでも非対角の集合が候補で違えば、`offDiagonal`・`unexplainedX`は`null` |
| `constraints` | 制約（`judged: false`）。`outOfScope`の制約による結合は判定していない |
| `note` | 「入力モデルの構造を検査した結果であり、……設計の妥当性は判定していない」 |

決定論：入次数0の節点のうちFRのIDが最小（UTF-16の辞書順。`FR10`は`FR2`より前）のものから取るKahn法と、成分をFRのIDの順に並べるTarjan法を使う。同じ入力に同じ出力を返し、行・列の並べ方を変えても、対が同じなら同じ`order`・`triangular`・`cycles`を返す（`unknowns`・`offDiagonal`の並びは入力の順）。

## 前後比較（`asc-ad-comparison/v1`）

`compare(before, after)`は、`level`、FRの集合・`text`・出典、DPの集合・`text`・`changeScope`、制約、対、範囲がすべて一致するときだけ比べ、非対角のX・循環の数・?の数・未説明のXの差、増えた・減った非対角のセル、DPごとの影響先の変化を出す。要約には両側の`syntheticEvidence`・`referencesResolved`も出す（根拠の質の差は比較不能の理由にはしない）。一致しない、確認済みのセルが?または条件付き（C）になった、Cの条件が変わった、同じ影響の根拠区分・制約の参照が変わった、?が増えた、対（候補を含む）が違う、対が確定しない、またはどちらかの構造が確定していない（`uncoupled`・`decoupled`・`coupled`以外。循環を0と数えない）ときは`incomparable`と理由を出す（FRの分割・統合、意味の書換え、新しい契約の宣言によるXの消去、?・範囲外のCへの置換、根拠区分の貼替えで改善に見せかけるケース）。数のうち、?の値で変わりうるもの（非対角の?がある側の非対角のX・未説明のX、`cyclesDetermined: false`の側の循環の数）は要約で`null`とし、`bounds`に分かる範囲（非対角のX・未説明のXは`[既知の数, 既知の数+?の数]`、循環の数は確定したときだけ）を出す。差`delta`は両側が確定した数だけ出し、それ以外は`null`として`undeterminedDelta`に名前を、`deltaBounds`に両側の範囲から分かる差の範囲（前後の?は独立に扱う）を出す。?の数の差は常に確定している。変更前に?で変更後にXになったセルは、変更前の値が分からないので`addedOffDiagonal`（増えた非対角）に入れず`resolvedUnknownToX`に出し、`impactChanges`でも`after`から除いて`resolvedFromUnknown`に分けて出す（減った側は、X→?が比較不能、X→0が確定した変化なので確定として出す）。`cycles`は?を0とした側の成分で、`cycles.cyclesDetermined`に両側の循環が確定しているかを出す。FRの意味の同一性はtextの一致で近似しており、同じtextで意味を変えたモデルは検出できない。改善の採否は出さない。

## 使い方

```sh
node docs/evidence/1870-ad-matrix-judge/judge.mjs model.json [--repo .]
node docs/evidence/1870-ad-matrix-judge/judge.mjs --compare before.json after.json [--repo .]
node --test docs/evidence/1870-ad-matrix-judge/judge.test.mjs
```

終了コードは、判定を出力したら0（分類不能・未判定を含む）、不正入力は2、使い方・読込みの誤りは1。cases.jsonの各行列を入力へ変換する[from-cases.mjs](from-cases.mjs)は、期待値をcases.jsonから読み、複製しない（cases.jsonの根拠は行列単位の文章なので`synthetic`として全セルに掛け、AD-S13のDPのIDは列の番号から補う）。

## 共通反例（AD-C01〜C15）との対応

構造判定器の責務は各行列の**構造の期待値**で、cases.jsonの本体・反転対照・提案・代替モデル・子の分解の37件すべてを決定論的fixtureとして検証した（AD-Sの15件と合わせて52件）。設計判断（`expected.design`）はどのケースでも出さず、#1871（専門分析の入口の判断）と#1872（対照評価のoracle）が扱う。

| ID | 判定器で検証した構造 | 判定器では判定しないことと扱い先 |
| --- | --- | --- |
| AD-C01 | 本体・反転ともdecoupled | 反転は行列が同じで不変条件が破れる（finding）。テストで判断（#1871） |
| AD-C02 | 本体coupled（要求由来のXを0化しない）、反転decoupled | 保証を弱めない判断、補償を範囲外にした結合は未判定（`outOfScope`で表せる）（#1871） |
| AD-C03 | uncoupled、統合はinsufficient-dp | 統合の却下（#1871） |
| AD-C04 | uncoupled、反転decoupled（逆向きの辺1本） | 反転の未説明のXの指摘。判定器は`unexplainedX`として候補を出すだけ（#1871） |
| AD-C05 | decoupled、反転decoupled、brokerはredundant | 却下・未判定（#1871） |
| AD-C06 | uncoupled、子の分解decoupled、反転uncoupled | 分担の変化の判断（#1871） |
| AD-C07 | uncoupled、反転insufficient-dp | 却下（#1871） |
| AD-C08 | 本体・反転ともuncoupled | 対角でも契約違反（finding）。制約の充足は判定せず、合格と出さない（#1871、契約テスト） |
| AD-C09 | uncoupled、統合insufficient-dp、細分化redundant | 却下（#1871） |
| AD-C10 | uncoupled、反転coupled | 指摘（#1871） |
| AD-C11 | decoupled、反転uncoupled、複製redundant | 却下（#1871） |
| AD-C12 | uncoupled、反転uncoupled、抽象redundant | 抽象の要否は未判定（#1871） |
| AD-C13 | 本体・反転uncoupled、代替モデルdecoupled | 認可を外した対角化は制約違反（finding）。判定器では検出できない（#1871） |
| AD-C14 | 本体・反転・分割案ともdecoupled | 性能・運用の比較は閾値未決で未判定。同条件で悪化しないことの確認（#1872） |
| AD-C15 | decoupled、反転uncoupled | DP2→FR1を正当化する要求がない（finding）。判定器は根拠区分が未宣言のXとして`unexplainedX`に出すだけ。差分外の影響の検出の比較は#1872 |

## 検証

- `node --test docs/evidence/1870-ad-matrix-judge/judge.test.mjs`：16件pass、0件fail（2026-11-29、macOS、Node 20.12.2）。内容：cases.json 52件の一致（区分、三角形が対を保った同時の並べ替えでセルを変えないこと、`cycles`・`bounds`・`partial`、cases.jsonの`order`が有効な順序であること、設計判断・合格を出さないこと）、AD-Cの正当な結合と未説明のXの出力、AD-S13・S14、?を0にしないこと、並べ替え（順序が一意でない場合を含む）、対の候補、前提の順序（継承したproperty名の条件を含む）、不正入力37種の拒否、resolverと一時Git repositoryでの実体の照合（末尾の改行・directory）、根拠区分と制約、決定論、前後比較（?で変わりうる数・?→Xのセルを確定した差・増加として出さないことを含む）、規模、CLIの終了コード。
- 規模：500×500（下三角の約30%がX、約1%が?）の判定は2秒未満を表明する（実測：行列の生成と、非循環・循環の2回の判定を含むテスト全体で約0.7秒）。501件は不正入力として拒否する。`--repo`の照合（根拠1件ごとにgitを起動）はこの規模の確認の対象外。
- `node docs/evidence/1869-ad-contract/verify-cases.mjs`：`checked: 52`、`failures: []`（cases.jsonを変えていないことの確認）。
- `npx eslint docs/evidence/1870-ad-matrix-judge/`：error 0。
- CIの`npm run quality`は`test/test_*.mjs`と`eslint src bin test v05`だけを対象にし、このdirectoryのテストを含まない。cases.jsonや判定器を変えたら、上のテストを手で実行する（#1871で配布するpathへ移すなら、そのときCIの対象にする）。

## 限界

- 入力のFR/DP・セル・根拠区分は人またはLLMが作るもので、判定器はその内容の正しさを確かめない。cases.jsonの根拠は合成の文章である。
- 非対角の大きさ・弱い結合・情報公理は扱わない（#1869の近似）。矩形の行列は分類せず、冗長設計の正方部分行列の選択は利用者が別モデルとして宣言する。
- 前後比較の「意味が同じ」はtextの一致による近似である。
- `--repo`のsymbolの照合はfile本文の部分一致で、定義の存在や`line`との対応は確かめない。
- 対の候補（`alternatives`）は宣言されたものだけを比べ、対の全組合せを探索しない。

## ownerが決めること

#1869の推奨（許容する近似は契約どおり、新規依存なし）はownerの決定（2026-11-29）で採用済みで、本試作はそれに従う。新たに結論を左右する未決はない。配置（配布するか）は#1871の形とあわせて決める（推奨：#1872の結果まで配布しない）。
