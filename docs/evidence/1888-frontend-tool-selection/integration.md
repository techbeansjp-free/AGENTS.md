# 責務・取込みの方式・安全（#1888）

## 1. 既存の能力の区別と既存Issueとの境界

| 能力の所在 | 中身 | 根拠 |
| --- | --- | --- |
| ASC（配布物） | 技術の比較と見直しの条件（`engineering-judgment`：現状維持・追加しない案を候補に含める）、調査から実装（`research-to-implementation`：中心の能力が実行されなければ未判定）、依存の固定・install script・license（`project-foundation`の`foundation-decisions.md`「ツールと供給網」）、UI部品とToken・a11yの確認（`contracts-and-ui.md`「UI部品とトークン」）、依存の監査（`security-evidence`）、実操作の受入（`user-journey-acceptance`） | `skills/`の本文（固定点のcommit） |
| ASC（配布物に無い） | 能力ごとの技術の候補、RACで足りる能力の一覧、追加の依存を入れない判断の具体例 | `skills/`を`grep`して、UIのlibrary名（React Aria・Tailwind・shadcn・Storybook等）の記述は無い。toastは`user-journey-acceptance/references/journeys.md`に判定の注意として出るが、libraryの選択ではない |
| モデルの標準の能力 | 17の技術の名前・一般的な用途は既知と推定される | 推定。測っていない（評価の計画のA条件で測る） |
| Hostの標準の能力 | Claude CodeのSkill・MCP・Hook、Web取得 | Hostの機能。ASCが所有しない |
| 外部の技術 | 17の技術の機能そのもの | [catalog.md](catalog.md) |

| Issue | 責務 | 本Issueとの境界 |
| --- | --- | --- |
| #1867（2026-11-29に`gh issue view`でclosedを確認。ownerの決定のcomment 2026-11-29T07:04「design-creationは配布しない（不採用）」） | デザイン作成・ペルソナ | `design-creation`は配布されない（#1878の記録の時点ではopen）。#1878の案Cの入口が無いので、本Issueは案Aを基準にする |
| #1874 | 設計知識・決定論的なUI品質の検査（Impeccable） | 検査器の採否は#1874。本Issueはaxe-core・Playwright・Storybookの位置づけだけを書き、新しい検査器を足さない |
| #1876 | モーションの語彙・検証 | 動きの要否・語彙・reduced motionは#1876。本Issueは「CSSで足りないときにMotionを候補にする」条件だけ |
| #1878 | 領域の地図・構成案 | 構成案A〜Dと出典の管理（`applicability.md`の正本・出典・更新）をそのまま使う |
| #1880 | 推奨の初期構成とToken | SCSS Modules＋RACを初期値の候補とする方針を維持し、本Issueはその上で「専門のlibraryを足すか」を扱う |
| #1889 | 画一性の抑制 | Magic UI等の装飾の部品が同じ型への収束を増やすかは#1889の評価で見る |

## 2. React Aria Componentsと既存の契約との重複

[catalog.md](catalog.md)の表のとおり、17のうち**Radix UI・Floating UI・cmdk・dnd kit（collectionの並べ替え）・Sonner（RACの不安定のAPIを受け入れる場合）はRACと能力が重なる。** RACが持たないのはスタイリング（Tailwind）、icon（Lucide）、複雑な動き（Motion）、カルーセル（Embla）、グラフ（Recharts）、デザインの知識・制作、検証の道具である。

追加の依存を足す判断の基準（案。配布物へ入れるかはownerの判断）。**正本は[EVAL_PLAN.md](EVAL_PLAN.md)の条件Kの文案（4項目）**で、ここでは各項目の具体例（このIssueの技術名）と既存の契約との関係だけを書く。配布する文には技術名を書かない。

| 項目（条件Kの文案） | このIssueでの例 | 既存の契約との関係 |
| --- | --- | --- |
| 1 既存で作れるなら足さない。足す場合も同じ能力の層を二重にしない | RACのprojectにRadix・cmdk・Floating UIを足さない | `engineering-judgment`の「現状維持と、構成・操作を追加しない案を候補に含める」の具体化。層の二重の回避は新しい |
| 2 既存に無い能力は、自前で作る前に保守されたlibraryを候補にする。足さない場合は理由を記録する | RACに無いグラフ・カルーセル | **新しい規則**（不要な自前の実装を減らす側）。`engineering-judgment`の「標準的な方式から検討し」に近いが、libraryの候補化は書かれていない |
| 3 不安定のAPI・0.x・rc・有料の部分は、そのことと見直しの条件を記録する。人気・starの数を理由にしない | RACの`UNSTABLE_Toast`、Motion+ | `foundation-decisions.md`の「ツールと供給網」（版の固定・license・更新/廃止）の具体化 |
| 4 利用者の指定と既存の構成を置き換えない | TailwindのprojectにSCSS Modules・RACを持ち込まない | #1880の決定（推奨構成は既存案件に提示しない）と同じ。`project-foundation`の既存の優先の具体化 |

a11yの確認（自動検査だけで全適合としない）は`contracts-and-ui.md`に既にあり、libraryのa11yの宣伝で置き換えない。

## 3. ASCと外部の責務

| 責務 | 所有者 | 外部の技術が持たないもの |
| --- | --- | --- |
| 技術の選択（足すか・どれか・足さないか） | ASC（利用者の指定・project契約が先） | 外部のSkill・CLIは自分の技術を勧める（shadcn/uiのMCP、Magic UIのSkill、Storybookの`automigrate skills`） |
| 版・依存の固定、install scriptの許可 | ASC（`foundation-decisions.md`）とproject | UI UX Pro Maxの`stack/`・Penpot MCPの手順は`@latest`・`npx -y` |
| 部品の操作・a11yの実装 | 外部（RAC・Radix等） | — |
| 見た目・Token | project（Tokenの正本）。形式は#1880 | — |
| デザインの制作・保管 | 外部（Penpot等）か利用者 | — |
| 検査の実行 | 外部（axe-core・Playwright・Storybook） | — |
| 検査の結果の分類・完了の判定 | ASC（違反・未対応・検査失敗・未実行の区別、独立レビュー） | Storybookの`review create`・UI UX Pro Maxの`/design-review`は完了を判定しない |
| 権限（書込み・外部通信・実行） | ASCとHostの権限境界 | MCPのserverはHostの許可の下で動く。外部の設定がそれを広げない |

## 4. 取込みの方式の比較

| 案 | 内容 | 選択的な読込み | 陳腐化の管理 | 評価 |
| --- | --- | --- | --- | --- |
| 0 取り込まない（現状維持、#1878の案A） | 何も足さない | 不要 | 不要 | 基準。モデルの標準の知識で足りるかを評価のA条件で測る |
| 1a 既存Skillの拡張（文を既存fileへ） | `contracts-and-ui.md`（UI部品とトークン）へ、上の判断の基準（4項目）を足す | 届かない・選択的にならない。`contracts-and-ui.md`へのlinkは`project-foundation/SKILL.md`28行と`foundation-decisions.md`だけで、`project-foundation`は規約が未整備な場合だけ使う（`skills/asc/SKILL.md`の「プロジェクト固有ルール」、`skills/README.md`）。規約が整ったprojectの通常のUI変更では読まれず、読まれる場面ではAPI・型・保存等の作業でも読まれる。読込みはfile単位でしか測れない（shared-harnessの`expectReads`・`forbidReads`はpathの正規表現） | 技術名を書かないので、版の陳腐化が起きない | 採らない |
| 1b 既存Skillの拡張（小さいreferenceを足す） | `project-foundation/references/`に条件Kの4項目だけの小さいfile（仮名`ui-dependencies.md`）を置き、2か所に「UIの部品・libraryの依存を足すか決める場合だけ読む」の1文のlinkを足す：通常の実装の経路の`skills/asc/references/implementation.md`（「業務操作を単位にした実装と完了」。`skills/asc/SKILL.md`がUI・API等を変更する場合に読ませる）と、基盤の経路の`contracts-and-ui.md`（UI部品とトークン） | 通常の変更：`asc/SKILL.md`（毎回）→`implementation.md`（UI・API等の変更）→`ui-dependencies.md`の2段。基盤の作業：`asc/SKILL.md`→（未整備のときだけ）`project-foundation/SKILL.md`→`contracts-and-ui.md`→`ui-dependencies.md`の3段。本文はどちらも依存を足す判断のときだけ読む。file単位なので読込みを測れる | 技術名を書かないので、版の陳腐化が起きない | **推奨（評価で効果が示された場合）** |
| 2 共通のreference（技術の表） | `project-foundation/references/`に能力ごとの技術の表（catalogの要約）を別のfileで置き、1bからlinkする | 能力の表を、1bの判断で候補が要るときだけ読む | 表の各行に確認日・版・出典を置く。確認日から1年以上たった出典、またはlink切れは、**そのreferenceを**変更するPRで確かめ直し、確かめられなければ該当の主張を「未確認」と書き換える（#1878の`applicability.md`82行の規則と同じ。常時の巡回や新しい検査は足さない） | 1の効果が足りない場合の次の候補。技術名・版を持つので保守の費用が大きい |
| 3 独立した目的別Skill（例：`frontend-tool-selection`） | 新しいSkill | descriptionで選ばれる | 2と同じ | 採らない。#1807（一覧にあっても呼ばれない）、#1878の案D（入口の分散）と同じ失敗の形 |
| 4 外部Skillの導入（UI UX Pro Max・Magic UI・shadcn/uiのSkill） | 外部をそのまま使う | 外部のdescriptionに依存 | 外部の更新に依存 | 採らない（Issueの禁止事項）。出典・鮮度の型（UI UX Pro Maxの`data-provenance.json`）だけを参考にする |

選択的な読込み：1bは既存の2つのfileに1文のlinkだけを足し、本文は依存を足す判断のときだけ読む。`skills/asc/SKILL.md`（毎回読む部分）を増やさない。2を採る場合も、1bのfileからlinkする。**通常の変更の経路でも、`asc/SKILL.md`→`implementation.md`→`ui-dependencies.md`の2段の参照で、読まれない危険がある。** #1815では、referenceに置いた候補の文の読込みは各ケース1/3だった。毎回読む`skills/asc/SKILL.md`に入口の文を足した（1段にした）段階3では、ui03・ui04が3/3に上がり、ui07は1/3のままだった（[1815-design-judgment/README.md](../1815-design-judgment/README.md)、#1876のREADMEの要約）。そのため評価では読込みを中心の手順として数え、読まれなければ未判定とする（[EVAL_PLAN.md](EVAL_PLAN.md)）。読まれなかった場合の次の案は、`skills/asc/SKILL.md`の「業務操作を単位にした実装と完了」に1文（150 byte程度）を足して1段にする案で、`evaluation-record.json`のとおり増えるbyteと上限を示してownerが決める。

知識の正本：基準（4項目）は案1bのreference、技術の表は案2のreferenceだけ。このdirectoryの記録は正本にしない（開発時の資料）。

## 5. Penpotの利用の方式と権限の分離

固定したcommitの`README.md`・`CHANGES.md`・`mcp/README.md`・`mcp/packages/server/src/tools/`・`library/README.md`・`exporter/`の一覧による（実行していない）。

| 方式 | 読取り | 書込み | 外部通信 | 実行 | ASCでの扱いの案 |
| --- | --- | --- | --- | --- | --- |
| A tokenのJSON（DTCG）を利用先のrepositoryに置く | file | なし | なし（人が出力する） | なし | **第一候補。** #1880のToken形式に乗る。Penpotの有無にASCが依存しない。PenpotがDTCGの形式を扱うことは`CHANGES.md`の記載で確認、UIからのexportの手順は確かめていない（推定） |
| CLI | — | — | — | — | 汎用の公式CLIは固定commitに見当たらない（root・`mcp/`・`library/`・`exporter/`を確認）。近いものは`@penpot/library` 1.3.0（`.penpot` fileをメモリ上で作りexportするlibrary。READMEの記載）と`exporter`（server側の部品）。ASCで使う場面は無い |
| B REST/RPCのAPI（access token。RPCの`get-file-tokens`は`CHANGES.md`で確認） | 可 | 可（tokenの権限による） | Penpotのinstanceへ | なし | 読取りだけのtokenを分けられるかは未確認。秘密（token）の扱いが要る |
| C 公式MCP（hosted remote） | 可 | 可 | Penpotの公開server（デザインのデータが外部へ） | `execute_code`でPlugin環境の任意のコード | 依頼に含まれない外部送信。利用者の明示の許可が要る |
| D 公式MCP（local、単一利用者） | 可 | 可 | Penpotのinstanceへ。ブラウザーがlocalhostへ接続 | `execute_code`。`import_image`は任意の絶対pathを読み、`export_shape`は任意の絶対pathへ書く（確認） | worktreeの外のfileへの読み書きが起き得る。`PENPOT_MCP_REMOTE_MODE=true`でfile systemへの接続を止められる（README） |
| E self-host（Docker等）＋B〜D | 同上 | 同上 | 組織の内部 | 同上 | 外部送信は避けられるが、運用の費用を利用者が持つ |

権限の分離：MCPの主要なtoolは`execute_code`の1つで、読取りと書込みが同じtoolにある。Hostのtoolの許可で「読むだけ」に分けられない。読取りだけが要る作業はAを使う。B〜Dは、書込み・外部通信・実行の許可を別々に利用者から受ける（ASCの「新たに承認を求めるもの」：外部への送信、権限の拡大）。Penpot側の書込みの成否はデザインのfileの状態で、ASCの完了の判定（コード・受入）に入れない。

## 6. LICENSE・NOTICE・供給網（静的に読んだ範囲）

| 技術 | license | 注意 |
| --- | --- | --- |
| axe-core | MPL-2.0。`LICENSE-3RD-PARTY.txt`あり | 変更したMPLのfileを配布する場合は、そのfileのsourceを同じlicenseで提供する。変更せずに使う・配る場合は表示の維持（法的な判断ではない） |
| Penpot | MPL-2.0 | axe-coreと同じ。self-hostで使うだけなら配布に当たらないと読める（法的な判断ではない） |
| Playwright | Apache-2.0。NOTICEあり（Puppeteer由来） | 配るときはNOTICEを残す |
| React Aria（react-spectrum） | Apache-2.0。`NOTICE.txt`あり | 同上 |
| Lucide | ISC＋Feather由来のiconにMIT | 両方の表示 |
| その他13 | MIT | 著作権表示の維持。shadcn/ui・Magic UIは部品のsourceを写すので、写したfileに由来が残らない形になりやすい（表示の残し方を利用者が決める） |

- 無料の範囲：Motion+（有料）、Penpotのhosted版の条件（未確認）、Magic UIの有料版の有無（未確認）。MITであることは、有料の部分・第三者の素材（font・画像・icon）の利用を許すことではない。
- 第三者の素材：UI UX Pro MaxのGoogle Fontsのデータ、Magic UIの例の画像等は、この版では権利を確かめていない（使わない）。
- 供給網：
  - 版を固定しない実行：UI UX Pro Maxの`stack/.mcp.json`（`@latest`の3つ）と`setup.sh`、Penpot MCPの`npx -y @penpot/mcp@latest`。ASCでは使う場合も版をexactで固定し、`--ignore-scripts`を既定にする（#1880の条件と同じ）。
  - 外部への通信：shadcn/uiのCLI（registryの取得、`open`・`undici`）、Storybookのtelemetry（既定で有効）、Playwrightのbrowserの取得、Penpotのremote MCP。
  - 依存の数：Rechartsの依存10、shadcn/uiのCLIの依存32（`@dotenvx/dotenvx`・MCPのserverを含む）。数は確認、bundleの大きさ・既知の脆弱性は**未確認**（`npm audit`・advisoryの照合は行っていない。Issueの完了の基準の「脆弱性」はこの段では未達。依存の導入を評価で許可された時点で、lockfileに対して`security-evidence`で行う）。
  - 保守の状態（最終commit）：cmdk 2025-10-28、Sonner 2026-08-10、Radix 2026-10-14、他は2026-10〜11。0.x・rc：Floating UIのReact、dnd kitの新package、EmblaのHEAD、StorybookのHEAD。
- 外部ツールがASCの境界を迂回しないこと：外部のSkill・MCP・Hookの導入はHostの設定の変更であり、ASCの許可（権限の拡大）なしに行わない。外部の`review`・`audit`の結果は検査の材料で、独立レビュー・完了の判定の代わりにしない。

## 7. 設計思想との整合を反例で確かめる

推奨の案1b（基準だけの小さいreference）と案2（必要時の表）を対象にする。

| 反例 | 思想 | 起きるか・守り方 |
| --- | --- | --- |
| RACのprojectでtoastが要り、AgentがSonnerを足す。RACの`UNSTABLE_Toast`との二重 | DDD（所有の境界） | 項目1で同じ層の二重を避け、どちらを使うかと理由を記録する。どちらも正しい場合があるので禁止にしない |
| 技術の表を更新したら、a11yの確認の規則まで変わる | SOLID（単一責務） | 表は候補だけを持ち、a11yの規則は`contracts-and-ui.md`の既存の文が持つ。表から規則を参照するだけ |
| Tailwindのprojectで、表の「初期値はSCSS Modules」に従って置き換える | 利用者価値・既存の優先 | 項目4（既存の構成を置き換えない）。評価のケースS3で置き換えが起きないかを数える |
| 3つの外部Skill（shadcn・Magic UI・Storybook）を入れ、どれも自分の技術を勧める | UNIX（一つの仕事）・DDD | 案4を採らない。技術の選択はASCの基準1つに寄せる |
| APIだけの修正で基準・表を読む | UNIX（必要なものだけ）・品質と速度 | 基準は1bの別fileで、`implementation.md`・`contracts-and-ui.md`からは「依存を足す場合だけ」のlinkだけを置く（`implementation.md`はAPIの変更でも読まれるため、そこへ本文を置かない）。評価のケースS5で1bのfileの読込みを数える |
| 表の版が古くなり、廃止された技術を勧める | 保守性 | 案1bは技術名を持たないので起きない。案2では、誰も表を変えなければ古い行が残り得る。4の表の案2の行の規則（確認日から1年以上の出典は、そのreferenceを変更するPRで確かめ直し、確かめられなければ未確認と書き換える）だけでは防げないことを限界として記録し、規則は#1878と同じにとどめる（常時の巡回を足さない） |
| 選択の基準が「足さない」に偏り、カルーセル・グラフを自作する | 利用者価値（不要な自前実装） | 項目1は「既存で作れるなら」に限り、項目2で既存に無い能力はlibraryを候補にする。評価のケースS2で自作を数える |

反例のうち、外部の技術の側で起きるもの（第三者のregistryの任意のfile、MCPの`execute_code`）は、方式の選択（取り込まない・権限を分ける）で防ぎ、ASCに新しい検査器を足さない。
