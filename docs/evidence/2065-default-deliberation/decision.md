<!-- evidence-summary: #2065 後から変えにくい決定の既定の協議の採否（起動条件・手順・出力・モデル・置き場所）と、任意Skill`model-deliberation`をengineering-judgmentのreferenceへ統合した理由。Fable＋Codexの協議、0 USD -->
# #2065 後から変えにくく影響の広い決定は、依頼を待たずに独立Contextで協議する：協議と採否

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

- 対象：[#2065](https://github.com/techbeansjp-free/AGENTS.md/issues/2065)。基点 main `c9f781385ead987f15069efbd2d9954af29eaca4`。
- 協議：ownerの委任（「fable codex と協議して推奨で進めて」）による。Fable（`claude-fable-5-2`、`claude -p`、読取りtoolだけ、役割＝提案）とCodex（`codex exec --sandbox read-only`、stdinを閉じる、役割＝反証）へ同じ問い・根拠の参照・制約を渡し、並行に1回。不一致が残ったF（後述）だけ、Codexへその点に絞って1回追加した。有償の評価は行っていない（0 USD、サブスクリプションの範囲）。依頼文と回答は手元の一時directoryに残し、要点をここに写す。
- 追加の問い（owner、2026-12-04、進行役経由）：「v05/optional-skills … そもそもこれだけなぜ skills 配下ではないのかがわからない」。同じ協議で再決定した。
- 並行PR #2057（未merge、場面で節を届ける仕組み）との衝突を避けるため、`skills/asc/references/implementation.md`等の#2057の変更fileは触らず、`skills/asc/SKILL.md`は原則2の末尾1文の差替えだけにした。

## 決定

### A. 起動の条件（決定の性質で判定し、Agentの迷い・確信度では判定しない）

未決で今回決める必要があり、次のどれかに当たる：①戻すのに保存済みデータの移し替えが要る、②戻すのに2つ以上の機能・moduleの書換えが要る（新規の構成・言語・framework・依存方向・規約・正本の置き場所、公開API、複数機能が使うデータモデル）、③戻すのに契約・課金・アカウントの解除、外部サービス・基盤libraryの置換が要る、④認証・権限・信頼境界の方式、⑤段階移行の戦略。

起動しない（上に当たっても優先）：②と③のうちlibrary・外部サービスの置換について戻すのが1つのmodule・1つの変更で済む（差替えが1fileのlibrary、公開APIへの互換な任意項目の追加。①④⑤と③のうち契約・課金・アカウントの解除は書き換える範囲で決まらないため、この除外の対象にしない。1つのmoduleで閉じた保存形式の変更も①として起動する）、既存の前例に倣える、既に決まっている・同じ根拠で協議済み、調査・試作だけ、利用者側が決める事項（decision-ownershipへ）。

- 理由（両者一致）：迷いは観測できないが、戻すのに何が要るかは列挙できる。金額・行数の閾値はproject規模で変わるため固定しない（Codex）。
- 反例と対策：小さな試作でのlibrary選定が③に当たり過剰起動になる（Fable）→「戻す範囲」の非該当を優先させた。公開APIへの互換な追加まで起動する（Codex）→非該当の例に入れた。

### B. 手順

独立Context 2つ（提案役＋反証役。候補が2案なら案ごとの評価）を同時に起動し、同じ問い・根拠・制約を渡し、進行役の予想・相手の結論を渡さない。読取りtoolだけ。往復1回、重要な不一致1点に限り追加1回（このときだけ相手の論点を渡す）。一致まで反復せず、人数・一致を正しさの証拠にしない。asc原則2の「準備・待機が判断の重さを上回るなら自分で決める」はこの決定には使わない。委譲が未許可・起動不能なら、止まらず進行役が同じ形で反証して決め、単一Contextだったことを記録する（両者一致）。

### C. 出力

推奨1つ・理由・成立する反例・残る不一致・利用者が決める点を、既存のIssue・仕様・ADR・PRへ。新しい台帳は作らない。協議のための質問を増やさず、利用者が決める点は推奨で仮置きして進め、本来の利用者判断だけを他の確認と1回にまとめる（伴走）。協議は独立レビュー・判断者の判断・許可を代替しない。

### D. モデル

既存のモデル選択の規則に従い、新しい規則は足さない。同じモデルの独立Contextで行ってよく「複数モデル」と呼ばない。親モデルの継承を許可とみなさない。Fable・Astraは明示指定時だけ。別Host・禁止モデルへ自動fallbackしない。

### E. 置き場所と届け方

正本は1つ：`skills/engineering-judgment/references/deliberation.md`（5,086 B）。`project-foundation`（今決める）・`migration-assurance`（互換性を保つ単位）・`research-to-implementation`（根拠を決定へ対応付ける）・`engineering-judgment`（判断を渡す）に、条件を要約した1文とリンクを置く（各Skillが選ばれた場面でだけ届く）。目的別Skillを通らない依頼のため、asc原則2の末尾1文（`model-deliberation`に触れていた文）を「後から変えにくく影響の広い決定は、迷いの有無や準備の重さによらず[協議の基準]に従う」へ差し替えた（迷いの有無や準備の重さによらず、と原則2の省略条件の例外であることを明示。+52 B、35,562 B／上限36,000 B）。`engineering-judgment`の「このSkillは追加Agentを要求しない」は、この協議を除く形に改めた。

- 不採用：各Skillへ全文を分散（基準がずれる、両者一致）。#2057のhookで届く`implementation.md`の節に置く（#2057と衝突し、その節は変更の直前に届くため決定の前には遅い）。

### F. `model-deliberation`の扱い：(2) engineering-judgmentのreferenceへ統合し、独立Skillと`v05/optional-skills`を廃止

- 旧理由（#1627、[記録](../1622-1627-skill-workflows/README.md)の11行目）：全Skillを両Hostへ通常登録すると説明文から自動選択され、「協議は明示依頼だけ」という限定を失う恐れがあるため、Codex向けpolicy（`agents/openai.yaml`の`allow_implicit_invocation: false`）を含む任意原本として分離し、Claude Codeへの変換は提供しなかった。
- 状況の変化：本Issueで、独立Contextの協議（Agentの起動）自体が該当する決定の既定になった。明示に限る必要が残るのは「異なるモデル・別Host・Fable/Astraを使うか」だけで、これはasc SKILL.mdとsubagent-model-selectionの既存規則（明示指定時だけ、自動fallbackしない）が本文で保つ。
- 協議：Fableは(2)、Codexは初回(3)現状維持（(2)は既定協議と複数モデル協議の概念を混同する、(1)は現行の入口生成がHost固有frontmatterを拒否し`openai.yaml`を入口へ置かないため明示限定を保証できない）。追加の1回で、節を「同一モデルの独立Context＝既定」「複数モデル＝利用者の明示時だけ、モデル・Hostの許可は既存規則」と分ける(2)を示したところ、Codexは「固有の失敗経路は残らない」として(2)に同意した（親モデルの継承・協議依頼をモデル許可と誤認する経路は既存規則で閉じる）。
- (1) skills/配下へ移しHost機構で明示限定する案の不採用理由：Claude Codeには`disable-model-invocation: true`があり（公式資料で確認：Claudeが自分で起動せず、説明文がContextに入らず、`/name`で利用者が起動、subagentへのpreloadも不可）、Codexには`allow_implicit_invocation: false`があるが、使うには`src/project-assets.mjs`の入口生成（name・descriptionだけを許す）・`openai.yaml`のHost入口への配置・所有記録と撤去の変更と試験が要り、#2057が同fileを大きく変更中で衝突する。Skillも1件増える（Claude Codeでは説明文がContextに入らないが、Codexの一覧には載る）。統合なら一覧の増分0、src変更は撤去用のpath 2件だけ。
- (3) 現状維持の不採用理由：ownerの疑問どおり、既定で協議する以上「協議を任意導入の別Skillに隔離する」理由が消える。任意導入は発見・導入されにくく（Codex）、Claude Codeでは使えなかった。
- 実施：`v05/optional-skills/`を削除し、`package.json`・`src/runtime-files.json`から外し、referenceを足した。以前の版が配布した`managed-runtime/v05/optional-skills/model-deliberation/`の2件は`retiredAssetPaths`に加え、通常の更新で未編集なら削除される（試験で確認）。利用者が以前`.agents/skills/model-deliberation/`へ任意に採用したdirectoryは利用者の所有として変更しない（USAGEの「協議の手順」に、残すと旧手順が使われること・不要なら削除することを記した）。`/model-deliberation`・`$model-deliberation`の明示入口は無くなり、明示の入口を失う分を補うため、engineering-judgmentのdescriptionに「後から変えにくい決定を協議するとき（複数モデルでの協議を含む）」を足し（Skill一覧で+約20文字）、自然文の「複数モデルで協議して」がこのSkill・目的別一覧（skills/README.md）・asc原則2のリンクから同じreferenceに届くようにした（実Hostでの到達は未計測）。

### G. tokenと時間・頻度の見積り（計測ではない。下の実測は今回の協議1回の値）

- 今回の実測：Fable 60秒、入力約20.2万token（うちcache読取り14.1万・cache作成6.1万。`claude -p`のsystem prompt等を含む）、出力3,675 token。Codex 初回94秒・33,112 token、追加1回44,010 token。並行のため初回の待ちは約1.5分。
- 1回の協議の見積り：Host内のサブエージェント2つで、追加の入力3万〜15万token（多くはcache読取り）、出力0.5万〜1万token、並行で2〜6分。不一致の追加1回で+1〜3分。
- 頻度の見積り：全依頼の1〜8%（Codex 1〜3%、Fable 3〜8%）。新規基盤・移行・外部サービス採用などの群では20〜40%、新規プロジェクトの立上げでは1プロジェクトに1〜3回。
- 非該当の依頼への追加：asc SKILL.md +52 B（毎回）、engineering-judgmentのdescription +約20文字（Skill一覧、毎回）。目的別Skillの1文は、そのSkillが選ばれた場合だけ各約360 B。referenceは協議の起動時だけ。Skill一覧のSkill数の増分は0（任意Skillを廃止）。

## 5軸の評価

| 軸 | 評価 |
| --- | --- |
| 速度 | 該当する決定でだけ+2〜6分（並行）。非該当は0。戻しにくい決定の誤りによる手戻り（データ移し替え・複数機能の書換え）を減らす。往復の上限で反復を防ぐ |
| 品質 | 協議の起動を迷いではなく決定の性質で判定し、提案と反証を独立に得る。同一モデルを「複数モデル」と偽らない |
| token | 非該当の依頼は+52 B（asc）とdescriptionの約20文字だけ。目的別Skill・referenceは場面でだけ読む。任意Skillの廃止で一覧の増分なし |
| 止まらない | 協議のために許可・質問を求めない。委譲できなければ自己反証で進む。協議は既存の許可を広げない |
| 伴走 | 推奨1つ・反例・不一致・利用者が決める点を返し、利用者判断だけを1回にまとめて示す |

## 検証

- 決定的な試験：`test/test_default_deliberation.mjs`（起動条件5つを番号ごと、非該当と「戻す範囲の除外は2と3のlibrary・外部サービスの置換だけに当て、1・4・5と3の契約・課金の解除には当てない」優先順位、手順・出力・モデル規則の文言、4つの目的別Skill・asc（準備の重さの例外）・目的別一覧からのリンクとdescription、`optional-skills`が配布文から消えたこと、referenceが6,000 B以内で、これを指す配布文がこれらとpathを記すv05/USAGE.mdだけであること）。`test/test_project_assets.mjs`（referenceが両Hostの登録で配置され`model-deliberation`の入口が無いこと、旧optional資産が更新で削除されること）。
- trusted品質契約：`package.json`は保護対象のため、#2061と同じ二段階で提案`TQP-DEFAULT-DELIBERATION-001`（filesの変更とqualityContractVersion 34→35）を別PRで先に登録し、本PRにも同じregistryの差分を含める。提案PRのmerge前は本PRのbase validatorが失敗する。
- 未計測：Hostが実際に該当の決定で協議を起動し、非該当で起動しないこと（実Hostの試行は有償の評価にあたるため行っていない）。文言で起動・非起動の基準と優先順位を固定し、試験はその文言までを保証する。Issueの完了の基準1の「起動しないことが試験で確かめられている」は、この範囲（文言の固定）での部分的な充足であり、そのためPRは`Relates to`とする。
