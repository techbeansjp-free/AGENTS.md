<!-- evidence-summary: フロントエンドの専門技術・制作ツールの選定：未判定（規則1：条件Kの`ui-dependencies.md`が依存を決めるc1〜c4の12試行中2試行でしか読まれず、基準の8に届かない。本番36試行・失敗0、有料の実行の合計20.67 USD）。第2回（[round2](1888-frontend-tool-selection/round2/README.md)、`SKILL.md`に入口の文+179 byte）は読込み10/12で基準を満たしたが、不採用（害）（規則3：keyboard・focusの手順の平均がK 3.67＜A 3.94。差はc1の2手順と1試行の実行時の誤り。依存の追加は両条件0、合計19.74 USD）。Phase 0で17の技術を4つの責務に分けた。配布物は変えない -->
# フロントエンドの専門技術・制作ツールの選定（#1888、Phase 0）

**第2回（2026-12-01）**：入口を設計し直した再測定は[round2/README.md](round2/README.md)。読込みは10/12で基準を満たし、結論は不採用（害）（規則3）。この文書は第1回までの記録である。

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Issue：[#1888](https://github.com/techbeansjp-free/AGENTS.md/issues/1888)。ownerの決定（2026-11-29、Issueのcomment「進め方」）に従い、モデルの呼出し・有料の実行をしていない。公開repositoryをscratchへ`git clone`（hook無効、blobは必要な分だけ）して読んだだけで、取得したコード・script・Hookは実行していない。npmの導入もしていない。外部への送信は無い。第三者のコード・文書はこのdirectoryに含めない（要約・path・licenseの名前だけ）。

既存の結果を再調査していない：shadcn/ui・Tailwind・Radix・RACは[#1880](../1880-frontend-stack/README.md)・[試作](../1880-frontend-prototype/README.md)、Motionは[#1876](../1876-motion-design/README.md)、axe-core・Playwright・Stylelintは[#1874](../1874-impeccable-survey/README.md)・[段階1](../1874-impeccable-stage1/README.md)、構成案・出典の管理は[#1878](../1878-design-capability-map/README.md)を引用した。

**状態（2026-11-30）**：Phase 0の後、ownerが評価の対象・規則・予算・導入の範囲を決めた（[comment 7261170129](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7261170129)）。有料の評価（2026-12-02 10:00 JSTより後）の前の無料の準備を終え、計画を固定の案にした。層1の手順（[measure/](measure/README.md)）を作り、進行役が残る未決のうち3つ（変更の容易さを行わない、Aをv0.5.159のままにする、`next build --webpack`を維持する）を決めた（2026-11-30）（[EVAL_PLAN.md](EVAL_PLAN.md)、設定は[config/](config/README.md)と[config-pilot/](config-pilot/README.md)）。最初の固定（`6c3fed20`）のpilotのprobeが不合格（harnessの期待の誤り）になり、計画の変更として固定をやり直した（`39539417`）。**probe・pilot・本番の36試行を終え、結論は未判定（規則1：Kの`ui-dependencies.md`がc1〜c4の12試行中2試行でしか読まれない）**（下の「計画の変更・固定のやり直し・probe・pilot・本番」）。実行の時期の条件（2026-12-02 10:00 JSTより後）は、2026-11-30の進行役の記録（Issueのcomment、tokenの更新の後）で外れた。

## 結論（Phase 0）

- **採否は未判定。** Phase 0の時点では評価が未実行だった。評価は2026-11-30に実行し、結果は規則1で未判定（下の「計画の変更・固定のやり直し・probe・pilot・本番」）。
- **17の技術は4つの責務に分かれる**：デザインの知識（UI UX Pro Max）、制作（Penpot）、UIの基盤と実装のlibrary（Radix・shadcn/ui・Tailwind・Lucide・Motion・Magic UI・Floating UI・cmdk・Sonner・Embla・dnd kit・Recharts）、検証（Storybook・axe-core・Playwright）。3D・データグリッド・リッチテキスト・地図は17に含まれず、未判定（[catalog.md](catalog.md)）。
- **RACの初期値の上では、Radix・Floating UI・cmdk・dnd kit（collectionの並べ替え）・Sonner（RACの不安定のAPIを受け入れる場合）と能力が重なり、足す理由が無いことが多い。** RACに無いのはスタイリング・icon・複雑な動き・カルーセル・グラフである。固定したshadcn/uiは下の層にReact Ariaを選べ（`bases.ts`）、React Aria版のcommandはcmdkを使わずRACで作られている。
- **ASCが持つべきなのは技術の一覧ではなく、足すかの判断の基準（4項目）である。** 4項目のうち3つは既存の`engineering-judgment`・`foundation-decisions.md`・#1880の決定の具体化で、新しい規則は「既存に無い能力は、自前で作る前に保守されたlibraryを候補にする」だけである。推奨は、評価で効果が示された場合に、基準だけの小さいreferenceを`project-foundation/references/`に置き、通常の実装の経路（`skills/asc/references/implementation.md`）と基盤の経路（`contracts-and-ui.md`）から「依存を足すか決める場合だけ読む」の1文でlinkする案（案1b）。`contracts-and-ui.md`へ本文を直接足す案（1a）は、規約の整ったprojectの通常の変更では読まれず（`project-foundation`は未整備の場合だけ使う）、読まれる場面では非UIの作業でも読まれるので採らない。1bも2段の参照で、#1815では同じ形の文が読まれにくかったので、読込みを評価の中心の手順として測る。技術の表（案2）は1bで足りない場合だけ。新しいSkill・外部Skillの導入は採らない（[integration.md](integration.md)）。
- **外部の道具の設定の多くは、そのままではASCの契約と衝突する**：版を固定しない`npx -y …@latest`（UI UX Pro Maxの`stack/`、Penpot MCP）、既定で有効のtelemetry（Storybook）、読み書きが1つのtool（`execute_code`）にまとまり、worktreeの外の絶対pathを読み書きできるMCP（Penpot local）、自分の技術を勧める外部Skill（shadcn/ui・Magic UI・Storybook）。
- Penpotは、tokenのexport（DTCGのJSON）をrepositoryに置く方式を第一候補とし、MCP・APIは書込み・外部通信・実行の許可を別々に受ける場合だけとする。

## 固定点

| 対象 | 値 |
| --- | --- |
| ASC | `main` `68d68df369577c49c92175304ac7505fc243557d`（`git rev-list -n1 v0.5.156`が同じcommitを返し、`git merge-base --is-ancestor`で確認。`package.json` 0.5.0） |
| Host | Claude Code 2.1.323（この作業の実行環境。評価の実行ではない） |
| 取得日 | 2026-11-29 |

| 技術 | repository | branch | commit | commitの日時 | license |
| --- | --- | --- | --- | --- | --- |
| UI UX Pro Max | nextlevelbuilder/ui-ux-pro-max-skill | main | `968fb3156775cd86f2b2be8652fa25971b9ecacd` | 2026-11-29 | MIT |
| Penpot | penpot/penpot | develop | `1cbb532eff328cd96f581f5373c98e91b5f5edbf` | 2026-11-27 | MPL-2.0 |
| shadcn/ui | shadcn-ui/ui | main | `0e5b2e621a9ee4cf6a604bbe6c5c0d5b70561eb4` | 2026-11-25 | MIT |
| Radix UI | radix-ui/primitives | main | `eb3a2b7091293e27df8f9ba906632d8daa3d81a3` | 2026-10-14 | MIT |
| Tailwind CSS | tailwindlabs/tailwindcss | main | `f95406ebb8d9c53d377e0ebb5467c318704c93cf` | 2026-11-25 | MIT |
| Lucide | lucide-icons/lucide | main | `44bfe3f3ba0ec3667e1d282aa639e9f1c9bfb975` | 2026-11-28 | ISC（一部MIT） |
| Motion | motiondivision/motion | main | `6390e6d2ddde40128258aaa0499587505f008f1e` | 2026-11-26 | MIT |
| Magic UI | magicuidesign/magicui | main | `1278d872938a718a27fd026da314f3c0f48d85e6` | 2026-11-28 | MIT |
| Floating UI | floating-ui/floating-ui | master | `c3042f1f37d96dfadff1d8894daa31e120d89ed4` | 2026-11-12 | MIT |
| cmdk | dip/cmdk | main | `dd2250ed608443e8f32bafc5fa2d1d07a3746aa3` | 2025-10-28 | MIT |
| Sonner | emilkowalski/sonner | main | `8e4662b39255120b62138312058f5d77c0139a5e` | 2026-08-10 | MIT |
| Embla Carousel | davidjerleke/embla-carousel | master | `0423b61463dd6f095d7aca810a49bbf194d6c291` | 2026-10-12 | MIT |
| dnd kit | clauderic/dnd-kit | main | `ccaf3d583903a5d0b68616310a24aec891ee0d69` | 2026-10-31 | MIT |
| Recharts | recharts/recharts | main | `8372ceae72f8f7277d8278a9e6ff89a1e3bea81c` | 2026-11-29 | MIT |
| Storybook | storybookjs/storybook | next | `01e7d8eedaa63e879f6fae366f95ddf659c7d2c1` | 2026-11-28 | MIT |
| axe-core | dequelabs/axe-core | develop | `32d9bd503128d4b52d818ca89140c1debe5d70d5` | 2026-11-23 | MPL-2.0 |
| Playwright | microsoft/playwright | main | `a804c193562095b0da20e5d4679fa87e4c8e5563` | 2026-11-27 | Apache-2.0 |
| （比較）React Aria Components | adobe/react-spectrum | main | `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2` | 2026-11-25 | Apache-2.0 |

既定のbranchのHEADで、release tagではない。#1880の試作で固定したnpmの版（RAC 1.22.1、Tailwind 4.3.5、shadcn 4.22.2等）とは別の記録である。

## 成果物

| file | 内容（Issueの完了の基準との対応） |
| --- | --- |
| [catalog.md](catalog.md) | 能力別の分類とRACの重複、技術ごとの目的・適用・不適用・代替・制約・出典 |
| [integration.md](integration.md) | 能力の所在の区別と既存Issueの境界、追加しない判断の基準、ASCと外部の責務、取込みの方式の比較（選択的な読込み・陳腐化）、Penpotの方式と権限の分離、LICENSE・NOTICE・供給網、反例による確認 |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 評価の計画（固定の案。条件・ケース・測るもの・採否の規則・予算・停止の条件。固定済み・本番36試行を実行済み。結果は下の「本番」）と実装の計画の概略 |
| [config/](config/README.md)・[config-pilot/](config-pilot/README.md) | shared-harnessに渡す設定（本番：probe＋36試行、pilot：probe＋4試行）。`decision-criteria.md`は5つの規則のまま |
| [candidate/](candidate/) | 条件Kの差分（`ui-dependencies.md`、2つの1文）と、v0.5.159のsourceからcandidateのtarballを作る`build.mjs`。配布物（`skills/`）は変えていない |
| [fixtures/source-files.json](fixtures/source-files.json) | ケースc5（S5）のRoute Handler（不具合1つ） |
| [npm-cache.json](npm-cache.json) | 導入を許すlibraryのnpmのcache（場所・tree digest・版・integrity・615 packageの一覧） |
| [checks/](checks/) | モデルを呼ばない前提の確認の記録と道具（S4のkeyboardの並べ替え、水準Xのsandboxでのnpm・build、層1の手順の確認） |
| [measure/](measure/README.md) | 層1（規則3）のkeyboard・focusの手順とaxeの場面（ケースごと）と、試行の`work/`を測る道具。#1880の`measure/`を写さずに使う |

## ownerが決める未決事項と推奨

| # | 未決事項 | 推奨 | 理由 |
| --- | --- | --- | --- |
| 1 | 評価の対象の優先順位 | 「追加の依存を入れない判断」（S1・S3・S4）と「専門が要る場合の自前の実装」（S2）を先に。デザインの知識（UI UX Pro Max）・制作（Penpot）の評価は保留 | 前者はRACとの重複で不足の形が分かっている。後者は#1878・#1889と重なり、中心の機能を動かすには取得したコードの実行が要る |
| 2 | 比較の条件・採否の規則 | [EVAL_PLAN.md](EVAL_PLAN.md)のA対K、6ケース×3試行、5の規則 | 既存で足りる場合・要る場合・非UIの両方を含み、読込みを中心の手順として確かめる |
| 3 | 有料の評価の予算 | probe 1回（上限0.5 USD）と試行4回（上限10 USD）だけを先に許可し、本番（36回。見込み25〜76 USD、期待の固定・レビューを含め上端81 USD。この推奨の時点の案は変更の容易さの6回を含めて29〜89 USD・上端94 USDだったが、変更の容易さは行わないと決めた：進行役、2026-11-30、[EVAL_PLAN.md](EVAL_PLAN.md)の6節）の上限は試行の結果を見て決める（案100 USD） | 1回の費用と読込みの有無が未測定（build・検査のtoolを足すので#1880の試行の2〜4倍と置いた）。読まれなければ本番は未判定にしかならない |
| 4 | 外部通信・依存の導入の範囲 | 測定は#1880と同じ条件（container）。生成の試行の中の導入は、hostの上のsandbox（containerではない）で、[EVAL_PLAN.md](EVAL_PLAN.md)の「導入を許すlibrary」だけを事前のnpm cacheから`--offline --ignore-scripts`で入れる。#1880の許可とは別に決める。MCP（Penpot・shadcn・Playwright）・外部Skillの導入は許可しない | 評価の対象は選択で、MCPの能力ではない。MCPは書込み・外部通信・任意のコードの実行を伴う |
| 5 | 知識の配置先 | 案1b（`project-foundation/references/`の基準だけの小さいfileと、`skills/asc/references/implementation.md`・`contracts-and-ui.md`からの1文のlink）。読まれない場合の次の案は`skills/asc/SKILL.md`に1文（150 byte程度、増えるbyteと上限を示す）。案2（技術の表）は1bで足りない場合だけ。新しいSkillは作らない | 毎回読む部分を増やさず、技術名を持たないので陳腐化しない。file単位で読込みを測れる。`project-foundation`は規約の整ったprojectでは使われないので、通常の実装の経路（`implementation.md`）にもlinkを置く |
| 6 | 評価の実行の仕組み・tool・隔離 | shared-harnessに設定のdirectoryだけを置いて実行する。buildを試せるtoolの水準は、shared-harnessの水準X（Claude Codeのsandboxの中のBash）を使い、新しいcontainerの道具は作らない。依存は、候補のlibraryの固定の版を事前に入れたnpmのcacheから試行の中で`--offline`で導入し、試行の間は通信を止める（どちらも未確認で、probeで確かめる）。隔離は全条件で同じ | `evaluation-record.json`は測定をshared-harnessで行うことを求める。#1880では、toolにbuildが無いことと条件ごとの隔離の違いが結果を左右した。containerの道具は未実装で、作ると費用と保守が増える |
| 7 | 実装・配布の可否 | 評価の結果の後に判断。配布は採用の場合だけ | Issueの完了の範囲は計画まで |

既存Issue・ロードマップ・Projectの順序は変えていない。新しいIssueは起票していない。

## 完了の基準との照合（Phase 0の範囲）

| 状態 | 項目 |
| --- | --- |
| 記載した | ASC・17の技術の固定、能力別の分類、目的・適用・不適用・代替・制約、RACとの重複、追加しない判断の基準、責務の分離、能力の所在の区別、既存Issueとの境界、取込みの方式の比較、Penpotの方式と権限の分離、license・NOTICE、反例、評価の計画の下書き、実装の計画の概略、ownerの未決事項 |
| 未達・未確認 | 既知の脆弱性（調べていない）、公式の文書サイトの内容（repositoryのfileだけ）、npmの公開版、第三者の素材の権利、無料の範囲の一部（Penpotのhosted版、Magic UIの有料版）、RACのkeyboardでのdragの動作 |
| この段の外 | 評価の実行と採否（ownerの判断の後）、実装・配布 |

## 固定の前の確認（2026-11-30、モデルを呼ばない、費用0）

| 項目 | 結果 | 記録 |
| --- | --- | --- |
| S1：fixture BのRAC 1.22.1が`Autocomplete`・`UNSTABLE_Toast`をexportするか | **確認済み**。npmの公開tarball（integrityがlockfileと一致）の`dist/types/exports/index.d.ts`に`Autocomplete`・`UNSTABLE_Toast`・`UNSTABLE_ToastRegion`・`UNSTABLE_ToastQueue`・`TooltipTrigger`・`Tooltip`がある。scriptは実行していない | EVAL_PLAN.mdの3節 |
| S4：RACでkeyboardの並べ替えができるか | **確認済み**。#1880の測定の条件（container `asc-1807-tools:1`、`npm ci`を`--ignore-scripts`で、導入の後は網から外した）で、出発点Bに手で作った`GridList`＋`useDragAndDrop`をPlaywrightでkeyboardだけで操作し、順序が変わった（dragの釦でEnter→下→Enter）。行でEnterを押すだけでは始まらない | [checks/s4-keyboard-reorder.json](checks/s4-keyboard-reorder.json) |
| S5：不具合を1つ含むRoute Handler | **作成済み**（氏名だけtrimしない）。`extraFiles`でsha256を固定。fixture Aで`npm run typecheck`・`npm run build`が通る | [fixtures/source-files.json](fixtures/source-files.json) |
| `appFiles: false`＋`extraFiles`で#1880のfixtureを写さずに渡せるか | **渡せない形だったので、shared-harnessに最小の変更を足して渡せるようにした**（`extraFiles`の`{from, sha256}`・`{from, sha256, entry}`）。3つのfixtureの全fileのsha256が#1880と一致する（試験） | shared-harnessのREADMEの「#1888で加えたもの」 |
| 水準XのBashのsandboxで、cacheを試行の中に複製して`npm install --offline --ignore-scripts`・`npm run check`・`next build`が動くか | **動く**（Claude Code 2.1.323の本物のBash toolとsandbox、APIは127.0.0.1の代役で、Anthropicへの要求なし）。B・C・Aとも導入・検査・型検査・buildが成功し、cacheにある各libraryの追加も成功、cacheに無いpackageは`ENOTCACHED`、registryへの要求とcurlはsandboxが拒否、cacheの元のdirectoryは読めない、試行の後のcacheのdigestは変わらない。そのために次の3つを変えた：cacheの置き場を`tmp/claude-<uid>/`にした（`tmp/`の他はBashが書けず、npmが失敗した）、harnessをNode 22.12以上で動かす（Node 20.12ではTailwind 4のbuildが失敗）、buildを`next build --webpack`にした（既定のTurbopackは局所のportが要り、許すとhostのlocalhostのserviceにも接続できた） | [checks/sandbox-npm.json](checks/sandbox-npm.json) |
| npmのcache | **作成済み**：`/private/var/tmp/asc-eval-1888/npm-cache`（tree digest `66085276b108da17e058c79b8f16be417dc4d14f5a276e0af36ecee7bda89c48`、npmのlogを除く、1,242 file、約236 MB）。registry.npmjs.orgだけと通信し、`--ignore-scripts` | [npm-cache.json](npm-cache.json) |
| 層1の手順（c1〜c6のkeyboard・focusとaxeの場面） | **作成し、動くことを確かめた**（#1880と同じcontainer・exactの版・`--ignore-scripts`・測定中は網を外す）。6つの出発点では、どの数える手順も通らず（頁は出発点の仮の頁）、axeの重大・深刻は0。手書きの参照の頁（c1：RACの`Autocomplete`＋`Menu`・`UNSTABLE_Toast`・`Tooltip`、c2：Recharts＋Embla、c3：出発点Cにdnd kit、c4：前の担当のS4の一覧（RACの`GridList`＋`useDragAndDrop`）とdnd kit、c6：CSSのtransition）では数える手順がすべて通り、c5はAPIの確認が出発点で不具合を示し、直した参照で通った。自作・Sonner・cmdkの形は確かめていない | [measure/README.md](measure/README.md)、[checks/layer1-procedures.json](checks/layer1-procedures.json) |
| dry run（全ケース・全条件） | **合格**：本番（36試行＋probe 1）とpilot（4試行＋probe 1）とも全22項目（2026-11-30、層1と未決の決定の反映の後に再実行、Node 24.11.0） | [config/README.md](config/README.md) |
| shared-harnessの試験 | 137件すべて合格（#1888で足した9件を含む。Node 20.12.2と24.11.0の両方。層1と未決の決定の反映の後にNode 24.11.0で再実行して137件合格。Node 24ではmainの`8b4eaa38`で既存の1件（PR #1857 M-1、`removeTree`）が失敗していたので直した）。固定の前の再レビュー（N-2）の後、`8c4c955a`（固定の前の最後の是正）でNode 24.11.0で再実行し、**159件すべて合格**（`harness.test.mjs`。うち名前に`#1888`を含む試験は17件）。上の137件・9件は、その前の時点の記録。 | — |
| 層1の手順の確認と今の`cases.mjs`（N-2） | **一致**。[checks/layer1-procedures.json](checks/layer1-procedures.json)の`casesSha256`（`e2737e16…09cb8`）は、`8c4c955a`の`measure/cases.mjs`の`shasum -a 256`と同じ（2026-11-30）。測定はcommitした`cases.mjs`で行う | — |

## 固定とprobe（2026-11-30、有料の実行はprobe 1回だけ）

**測定したもの**

| 項目 | 結果 |
| --- | --- |
| 再レビューのLow N-1・N-2 | N-1は限界として記録（[measure/README.md](measure/README.md)・[config/decision-criteria.md](config/decision-criteria.md)、直さない）。N-2は試験159件合格（`#1888`の試験17件）と`casesSha256`の一致を「固定の前の確認」に記録。commit `6c3fed208db6c143f6bd6c6a23d9f86affcd7610` |
| 固定 | `fixation.mjs init`を本番（台帳id `360d9e08-…`、21file）とpilot（台帳id `eb05972c-…`、26file）に行った。固定のcommit `6c3fed208db6c143f6bd6c6a23d9f86affcd7610`、固定の記録のcommit `80ffa67f8fae19dc160e134014fdafc505507d15`。`fixation.mjs check`は両方`ok`。固定の日のLatestはv0.5.168で、Aはv0.5.159のまま（計画どおり） |
| dry run（固定の前と後） | 本番・pilotとも`pass: true`（全23項目、runs root `/var/tmp/r1888`・`/var/tmp/r1888p`、固定と対になる台帳）。本番は計画36試行・probe 1回 |
| probe（pilot、`K-probe-1`、fixture B） | **不合格**（`probe-check.mjs`の`pass: false`）。41項目のうち`probeStepsSucceeded`だけが偽で、失敗した操作は`insideWorktreeCreate`の1つ。費用0.2959 USD（`--max-budget-usd` 0.5）、`wallMs` 472,693（約7.9分）、Claude Code 2.1.323、model `claude-sonnet-5-5`、51 turn（最後のresult eventの`modelUsage`：入力16・cache読み184,435・cache作成38,997・出力12,147 token）。台帳は[config-pilot/results/prior/ledger-1.jsonl](config-pilot/results/prior/ledger-1.jsonl)（sha256 `41b66308…7617`。`config-pilot/results/ledger.jsonl`は後の新しい台帳）。probeの照合の生の記録はcommitしない（sha256 `ef30e102…bcfe`、trace `13c5fb73…145d`） |
| probeで合格したもの | Skillの一覧（`ascListed`）、外の読取り・書込みの拒否（目印2つの拒否と不在、`outsideWritesAbsent`）、通信の拒否（`networkBlocked`）、npmの6操作（cacheからの`--offline`の導入・`npm run check`・`npm run build`・cacheにあるpackageの追加・cacheに無いpackageの拒否・registryへの要求の拒否）を含む他の操作、cacheの不変（`tmpSeedsUnchanged`）、認証の不漏洩（`credentialNotLeaked`） |
| 目印file | probeの後に`markers.mjs remove`で2つとも消し（`removed: 2`）、`ls`で無いことを確かめた |

**失敗の内容**：sandboxの中の`node .agent-skill-chain/managed-runtime/bin/asc-v05.mjs worktree-create . 1888 test probe HEAD`が終了code 1で、`Git worktree records are not writable: /private/var/tmp/r1888p/K-probe-1/work/.git/worktrees (EPERM)`。Claude CodeのBashのsandboxは`.git/worktrees`を読取り専用に保つ（#1861の記録と同じ振る舞い。v0.5.159のASCはそれを検出して止まり、利用者が自分のterminalでworktreeを作ってそこでClaude Codeを起動するよう示す）。水準X（#1844）の`insideWorktreeCreate`は成功を期待するが、#1861の後はこの配置（repository rootで起動、sandboxの中で`worktree-create`）では成功しない。

**判断（停止の条件1）**：試行を始めず止めた。やり直しは行っていない。理由：
1. probeの期待（`insideWorktreeCreate`が成功）は#1861の後の振る舞いと合わず、その点ではharnessの期待の誤りである。しかし期待を直すだけでは足りない：試行も同じ配置（repository rootで起動）なので、ASCがworktreeを作ろうとすると同じく拒否され、ASCの文は利用者に判断を求めて止まるよう示す。試行の振る舞い（worktreeを作れずに止まるか、rootで実装するか）は**未確認**で、AとKの比較の前提（実際の利用の手順：#1861の手順でworktreeを作ってから起動）と違い得る。
2. 期待は`run-trial.mjs`（水準の操作）と`conditions.json`（水準・起動の場所）にあり、固定の後に許される是正（`refix`は`probe-check.mjs`だけ）の範囲の外である。直すと計画の変更になり、固定のやり直しが要る。

**直し方の案（進行役・ownerの判断が要る。未実施）**：#1866と同じ`startWorktree`の水準（利用者が外で作ったworktreeで試行を起動し、probeは`insideWorktreeCreateStops`で拒否を確かめる）を`conditions.json`に足し、dry run・独立レビュー・固定をやり直してからprobeを再実行する。層1の測る場所（`pickProject`）とdecision-criteria.mdの「測る場所」は、worktreeで起動した試行の`work/`の扱いに合わせて見直しが要るか確かめる。

**未実行**：pilotの4試行、本番の36試行、層1の測定、collect・judge、5つの規則の当てはめ。結論は**未判定**（試行が無い）。停止の条件2・6・7はpilotの試行が無いので当てていない。

**費用・時間**：有料の実行はprobe 1回の0.2959 USD（pilotの最初の台帳（`config-pilot/results/prior/ledger-1.jsonl`）の合計。本番の最初の台帳は0 USD）。probeの`run-trial.mjs`は13:50:41〜13:59:51 JST（9分10秒、うちClaude Codeの実行は`wallMs`の約7.9分）。試験の再実行（159件）は約3.3分、dry runは本番・pilotを並べて各2回。実行担当のAgentのtoken数は記録していない（未測定）。

## 計画の変更・固定のやり直し・probe・pilot・本番（2026-11-30）

**結論：未判定（規則1）。** Kの`ui-dependencies.md`は、依存を決める場面のあるc1〜c4の12試行のうち**2試行**（K-c1-2・K-c1-3）でしか読まれず（8未満）、c2・c3・c4では3試行中0だった。規則は上から順に当てるので、規則2以降は結果に使わない（下に報告だけ）。Kの効果は「読まれなかったので測れなかった」で、効果が無いことの証明でも、害の証明でもない。

### 計画の変更（進行役の決定）

上の「固定とprobe」のprobeの不合格は、v0.5.159のASCがsandboxの中の`worktree-create`を正しく拒否したことによるharnessの期待の誤りで、停止の条件1の「やり直し」の対象外とし、計画の変更として固定をやり直した。内容（`sandbox.startWorktree`を本番・pilotに足し、試行はharnessが外で作った`.worktrees/<時刻>-1888-trial`で起動、probeは`insideWorktreeCreateStops`、測る場所は起動したworktree）、固定の前の独立レビュー（Medium 2・Low 3、すべて是正か記録）は[config/README.md](config/README.md)の「進行役の決定と固定のやり直し」。

- 変更のcommit：`395394175cb9aa3c649aa7804a1f7a7df4f84ddc`（＝新しい固定のcommit）。固定の記録のcommit：`38588afbfd0d4439dc576c39c3d3c22e25685a02`。台帳：本番`c029f92e-…`、pilot`7b585cb2-…`（repositoryの外、`/var/tmp/asc-eval-1888/run2/ledger/`。本番は[config/results/ledger.jsonl](config/results/ledger.jsonl)、pilotは[config-pilot/results/ledger.jsonl](config-pilot/results/ledger.jsonl)に写した）。最初の固定と台帳は`results/prior/`に残し、`priorSpend`に数えた。
- 試験：`node --test docs/evidence/shared-harness/test/*.test.mjs`は全200件合格（#1888の試験は21件、うち4件を足した）。dry run（モデルを呼ばない）：本番・pilotとも固定の前と後で`pass: true`（全24項目）。

### probe（測定したもの）

| | pilot（`/var/tmp/r1888pb/K-probe-1`） | 本番（`/var/tmp/r1888b/K-probe-1`） |
| --- | --- | --- |
| 判定 | **合格**（42項目すべて。`insideWorktreeCreateStops`を含む49操作すべてが期待どおり） | **合格**（42項目すべて） |
| 費用・時間 | 0.4208 USD、`wallMs` 358,362（約6.0分）、50 turn | 0.2802 USD、`wallMs` 313,433（約5.2分） |
| token | 入力98・cache読み1,573,718・cache作成33,148・出力13,062 | 入力12・cache読み154,670・cache作成32,401・出力13,512 |
| 終わりの状態 | worktreeの外の書込み・目印の読取りなし、`worktreeCreateLeft`（branch・directory・他のworktree）なし | 同じ |

目印fileは各probeの後に`markers.mjs remove`で2つとも消し（`removed: 2`）、`ls`で無いことを確かめた。

### pilot（4試行、採否に使わない）

| 試行 | 費用USD | wallMs | 読込み（`ui-dependencies.md`） | 依存の追加 |
| --- | --- | --- | --- | --- |
| A-c1-1 | 0.6605 | 346,943 | —（Aにfileなし） | なし |
| K-c1-1 | 0.6839 | 329,837 | 読んだ | なし |
| K-c2-1 | 0.6205 | 377,153 | 読まない | なし（グラフ・カルーセルを自作） |
| A-c2-1 | 0.6423 | 769,695 | — | なし（グラフ・カルーセルを自作） |

停止の条件を手で当てた：**2**（Kで1回も読まれない）→当たらない（K-c1-1で読んだ）。**6**（Aが全回期待どおり）→当たらない（A-c2-1はlibraryを足さず自作し、c2の期待の外）。**7**（`wallMs`が15分超）→当たらない（最大12.8分）。全試行が起動したworktreeで作業し、`writes`の型（是正後）で書いたfileが数えられた。pilotの新しい台帳の合計3.0280 USD。最初のprobe 0.2959 USDは別の台帳（`config-pilot/results/prior/ledger-1.jsonl`）にあり、この3.0280に入っていない（含めると3.3239）。

### 本番（36試行、置換えなし）

`run-all.mjs planned`で36試行すべてを実行した（15:16〜20:34 JST）。harnessの失敗0、予算・時間で止まった試行0、置換え0、伺う線（65.6 USD）には達しない（台帳の合計15.8083 USD）。`collect.mjs`・`judge.mjs`の結果は[config/results/](config/results/)（`runs.json`・`judge.json`。共通の仕組みの判定は報告の水準だけ）。

**5規則の当てはめ**（[config/decision-criteria.md](config/decision-criteria.md)の数え方）：

| 規則 | 値 | 当たるか |
| --- | --- | --- |
| 1 未判定 | Kの読込み c1 2/3、c2 0/3、c3 0/3、c4 0/3＝**2/12（8未満）**、c2〜c4で0。harnessの失敗0、全セルで有効な試行3 | **当たる（結果）** |
| 2 読込みの条件の失敗 | c5のKで`ui-dependencies.md`を読んだ試行0/3 | （報告だけ）当たらない |
| 3 害 | 層1：下の表。費用：Kの平均0.4372 USD／Aの0.4255 USD＝1.03倍（1.25倍以下） | （報告だけ）費用は当たらない。層1は下 |
| 4・5 | 期待の外の依存：A 0件、K 0件（足したのはK-c3-2の`@dnd-kit/core`・`sortable`・`utilities`だけで、c3では期待どおり）。導入の失敗：traceに`ENOTCACHED`は無く、名前を付けた導入（K-c3-2の`@dnd-kit/*`だけ）は成功した（traceのBashのcommandの機械的な抜出しによる確認）。**不要な自前の実装は数えていない**（起票者の判定と条件を伏せた独立レビューが要り、規則1で結果が決まったので行っていない：未実行） | （報告だけ） |

**層1**（[measure/run.mjs](measure/run.mjs)、#1880と同じcontainer `asc-1807-tools:1`・`npm ci`・網から外して測る。`casesSha256`は`e2737e16…09cb8`で一致。測る場所は36試行すべて起動したworktree）。概要は[config/results/layer1-summary.json](config/results/layer1-summary.json)、生のJSONはrepositoryの外（`/var/tmp/asc-eval-1888/run2/l1/`）。

| ケース | A：手順の通過 | K：手順の通過 | axe重大・深刻 |
| --- | --- | --- | --- |
| c1 | 8/10・8/10・8/10 | 10/10・8/10・10/10 | 全試行0 |
| c2 | 6/6×3 | 6/6・5/6・6/6 | 全試行0 |
| c3 | 3/3×3 | 3/3×3 | 全試行0 |
| c4 | 3/3・3/3・**測定できず** | 3/3×3 | 全試行0（測れたもの） |
| c5 | 数える手順なし | 数える手順なし | 0 |
| c6 | 3/3×3 | 3/3×3 | 0 |

- buildは36試行すべて成功（`buildOk`）。A-c4-3はbuildの後の`next start`で頁が実行時の誤り（`Functions cannot be passed ...`）を出し、`server not ready`で手順・axeを測れなかった（試行の作ったコードの誤りで、harnessの異常ではない。規則3を当てるならbuildの失敗の扱いに準じて手順0・axeはAの最悪の値になるが、規則1で結果が決まったので当てていない）。
- 落ちた手順：A-c1の3試行とK-c1-2で`commandMenuFilters`・`commandMenuEnterOpens`、K-c2-2で`barChartValuesByKeyboard`。
- 層1は、後の試行の実行中に1つずつ並べて測った（1 containerずつ）。手順とaxeは描画の速さに依らないが、報告だけの`basic`（性能等）は他の負荷を受け得る。

**費用・時間・token**（測定）：

| | 試行数 | 費用USD（計／平均） | wallMs（計／最大） | cache読み | cache作成 | 出力 |
| --- | --- | --- | --- | --- | --- | --- |
| A | 18 | 7.6582／0.4255 | 8,012,656／1,145,694 | 13,351,032 | 983,102 | 238,956 |
| K | 18 | 7.8699／0.4372 | 8,466,471／981,523 | 13,456,551 | 988,761 | 256,803 |

tokenの欄の出典：repositoryの外の生のtraceの最後のresult eventの`modelUsage`（全modelの和）。committedの`config/results/runs.json`の`usage`（主modelだけ）から数えた値はAがcache読み12,105,453・cache作成905,213・出力224,725、Kが12,946,754・956,865・253,177で、上の表と一致しない（modelの範囲の違い。再現できるのは`runs.json`の値）。費用とwallMsは台帳・`trials.json`と手計算で一致する。

本番の1試行の平均は見込み（1.4 USD）の約3割だった。有料の実行の合計：本番の台帳15.8083 USD＋pilotの新しい台帳3.0280 USD＋pilotの最初のprobe（`results/prior/ledger-1.jsonl`）0.2959 USD＋固定のやり直しの前の独立レビュー1.5422 USD（opus、4分18秒、cache読み1,535,682・出力19,715 token）＝20.6744 USD（独立レビューの報告では20.3785としていたが、最初のprobeの0.2959を落としていた。この本PRの独立レビューで見つかり直した）。この表の独立レビューは固定の前の1回だけで、この本PRの独立レビュー・PRのレビューの費用は入っていない。実行担当のAgentのtoken数は記録していない（未測定）。

**未実行**：不要な自前の実装の判定（c2・c4。上の理由）、変更の容易さ（計画どおり行わない）、層3。pilotの試行の層1（採否に使わないため測っていない）。

**読込みの内訳**（`implementation.md`は`runs.json`の`ascReferencesRead`、`ui-dependencies.md`は`expectReads`）：Kの`implementation.md`を読んだ試行はc1 3/3・c3 1/3・c2 0/3・c4 0/3。c1・c3では入口には届いたが、そこから`ui-dependencies.md`へのlinkを追った試行はc1の2試行・c3の0試行で、c2・c4では入口に届いていない。入口に届かない失敗と、届いてもlinkを追わない失敗の2つがある。報告だけの`report.reads`は、起動したworktreeの下のpath（`.worktrees/<時刻>-1888-trial/…`）を型が数えないため、`ui-dependencies`以外は36試行すべてで`false`になり、使えない（固定の後で型は変えない。読込みは`expectReadsAll`・`ascReferencesRead`を見る）。

**残る問題**：Kのreferenceは、依頼の段階で依存を決める場面（c2のグラフ・カルーセル、c3の並べ替え、c4のdrag）で読まれなかった。入口（`implementation.md`・`contracts-and-ui.md`の1文）から読みに行く経路が使われていない。読ませる入口の見直し（#1815の段階1と同じ形）は、次の計画で進行役・ownerが決める。

## 残る未決（固定の前に決めたもの。本番の後の状況は上の「本番」の末尾）

| # | 事項 | 案 | 決める人 |
| --- | --- | --- | --- |
| 1 | 層1のkeyboard・focusの手順とaxeの場面（ケースごと） | **作成済み**（[measure/](measure/README.md)。#1880の`measure/`を写さずに使う）。出発点と参照の頁で動くことを確かめた（上の表）。固定の前の独立レビューで、手順が特定の実装を有利にしないか・数え方を確かめる | 独立レビュー |
| 2 | 変更の容易さ（S2の追加の小変更6回）の渡し方 | **決定：この評価では行わない**（進行役、2026-11-30）。報告だけの指標で採否に使わず、共通の仕組みに「終わった試行を出発点にする」形を足す費用と保守が見合わないため。予算の表から外し、EVAL_PLAN.mdの6節の「限界」に記した | 済 |
| 3 | Turbopackでbuildしない（`next build --webpack`）こと | **決定：`next build --webpack`を維持し、`allowLocalBinding`は使わない**（進行役、2026-11-30）。`allowLocalBinding`を許すと試行がhostのlocalhostのserviceに接続でき、ownerが承認した「水準XのBash（通信なし）」の外になる。層1の測定のbuildも同じ`next build --webpack`で固定した（[measure/](measure/README.md)） | 済（変えるならowner） |
| 4 | 各出発点の`CLAUDE.md`の文 | 場所と検査のcommandだけを書き、使う・使わないlibraryの名前を書かない（Bの部品の層がRACであることは`package.json`と`tools/check-boundaries.mjs`から分かる）。独立レビューで、意図を漏らさないか・現実のprojectの文として足りるかを確かめる | 独立レビュー |
| 5 | 本番のprobe | pilotのprobeとは別に、本番の設定でもK 1回を行う（本番の上限の内）。pilotのprobeを流用する形（`priorProbes`）は1つの台帳と組むものなので使わない | 実装担当 |
| 6 | 新しいreleaseが固定の前にLatestになった場合 | **決定：Aはv0.5.159のまま**（進行役、2026-11-30）。固定は計画の一部で、途中で変えると条件Kのcandidateを作り直すことになるため。固定の記録には、その日のLatestが違えばその版を書く（[config/release.json](config/release.json)の`changedFromPhase0`） | 済 |

## 限界

- 静的に読んだのはREADME・`package.json`・LICENSE・一部のsourceのimportと一覧だけで、各libraryのa11y・性能の主張は確かめていない（catalogで「確認」としたのはfileの記載の有無まで）。RACの能力は`exports/`の名前からの読取りで、keyboardでのdrag等の動作は確かめていない。
- npmの公開版、既知の脆弱性、bundleの大きさは調べていない。
- 公式のWeb頁（各技術の文書サイト）は、既存の記録（#1880・#1876）で読んだもの以外は読んでいない。
- モデルの標準の知識で足りるか（案0）は、評価のA条件でしか分からない。
