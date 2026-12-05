# 作業場所の選択・作成・再開

標準入口は `start <project-directory>`。Git管理済みなら専用worktreeを使う。Git未管理の新規フォルダーでも開始でき、現在のHostで要求整理・実装・実テストを進められる。これは作業場所を確認して責務を案内するだけで、別Agentを起動しない。Git初期化・commit・外部公開は勝手に行わない。Git未管理の場合は元要求と実際の変更・テスト結果を独立レビューし、Git差分・commit拘束・PR提出が成立したとは扱わない。Gitを使用しないプロジェクトは実装・実テスト・独立レビューで完了できる。Gitによる提出をユーザーが求めた場合だけGitの導入と専用worktreeへの移行を行う。

新しいGit worktreeを作る前に、対象repoの命名規約・Issue番号・baseを確認する。プロジェクトが別規約を明示していなければ、directoryは`.worktrees/<YYYYMMDD_HHMMSS>-<Issue番号>-<slug>`、branchは`<type>/<Issue番号>-<slug>`とし、Issueとslugを一致させる。日付だけの名前やIssue番号の省略は標準ではない。時刻は作成環境のlocal time、slugは小文字英数字とハイフン、typeは`feature`・`fix`・`refactor`・`test`・`docs`・`chore`。標準作成は`worktree-create <repo-root> <issue> <type> <slug> <base>`を使う。`repo-root`は既存Git checkoutのrootであり、`.worktrees`自体ではない。返されたrepo・branch・baseを確認してから作業する。`Git metadata is not writable`で止まった場合は、Hostのsandbox、ファイル権限または読み取り専用のmountが、Gitの管理領域への書込みを許していない。sandboxの設定や権限を自分で広げず、messageの対処と権限の広がりを利用者に示して判断を求める（[Codexのsandbox](../../../v05/USAGE.md#codexのsandboxで作業場所を作る)）。`Git worktree records are not writable`で止まった場合も同じで、Claude CodeのBashのsandboxでは`.git/worktrees`が読み取り専用になる。利用者に、自分のterminalで`worktree-create`を実行し、作られたworktreeでClaude Codeを起動するよう求める（[Claude Codeのsandbox](../../../v05/USAGE.md#claude-codeのsandboxで作業場所を作る)）。通常のGitで作る場合も同じ規約を適用する。詳細は[作業場所の規約](../../../v05/USAGE.md)を参照する。

既存worktreeを再開するときは、名前だけを理由に拒否・自動改名しない。複数Issueの作業はそれぞれのrepo・Issue・branch・baseを照合する。Issue番号がない場合はPR番号や日付を代用せず、プロジェクトのIssueなし作業規約を確認し、未定義なら命名に必要な情報だけ確認する（Issueの無いASCの更新は、下の更新の手順の名前を使い、確認しない）。Git未管理の作業にIssue作成やGit導入を強制しない。

ASCの設置場所と作業対象は別に扱う。Git未管理の統合ディレクトリに複数repoがある場合、共通ルールと各repo固有ルールを確認し、対象ごとの許可範囲・作業場所・変更・検証結果を分離する。共通ルールから別repoへの変更許可を推定しない。repoをまたぐ変更は必要な統合テストも実施し、子repoを親の単一commitとして扱わない。未管理ファイルは勝手に追加・削除しない。


## ASC配布版の更新を依頼されたとき

手順：(1)目的の版を決める。指定があればその版、無ければ公式のLatestとし、今の版（`.agent-skill-chain/runtime.json`）と比べる。同じなら更新せずに報告して終える。今より古い版へ下げる場合は利用者に確かめる。それ以外は目的の版を利用者に示し、確認を待たずに進める（変更の依頼は提出まで含む）。(2)その版のtarballとchecksumを取得して照合する。Git管理済みの利用先では専用worktreeで行う。更新に対応するIssueがあれば`worktree-create`を使う。無ければ`worktree-create`はIssue番号を要するので、利用者に聞かず`git worktree add -b chore/asc-<版> .worktrees/<YYYYMMDD_HHMMSS>-asc-<版> <base>`で作る。`<版>`はドットをハイフンにする（`0.5.12`→`0-5-12`）。`<base>`は利用先のマージ先branch。プロジェクト独自の命名規約があればそれに従う。sandboxで`.git/worktrees`に書けず失敗したら、このコマンドを利用者の端末で実行するよう示す。(3)新規の一時prefixへ導入する。(4)そのCLIで`project-assets <利用先>`の差分を確認する。(5)競合が無く許可の範囲なら`--apply`する。(6)版と入口を確かめる。具体的なコマンドは[利用手順](../../../v05/USAGE.md#プロジェクト内の配布資産を導入更新する)にある。以下は各段階の安全上の規則である。

更新の正本は[利用手順](../../../v05/USAGE.md#プロジェクト内の配布資産を導入更新する)と[移行・復元](../../../v05/MIGRATION_PLAN.md)。独自のupdateコマンドを作らず、その版にあるCLIのhelpと配布物を確認する。

対象の利用先ごとに、依頼された範囲、Git/非Git、実際の入口・runtime.jsonの版、導入元、編集済み資産、使用Hostを確認する。別worktreeの旧版を正常な並行作業と区別し、無関係な利用先を一括更新しない。Gitなら専用worktree、非Gitなら利用者のバックアップと変更範囲を確認する。公式Releaseの目的版・checksumと取得物を照合し、最新という名前だけで真正性や適合性を推定しない。

取得・照合したtarballを操作ごとの新規専用一時prefixへ導入し、そのCLIで選んだ版のproject-assetsをpreviewする。既存の`.agent-skill-chain/`や共有prefixへnpm install・uninstall・pruneを実行しない。旧bootstrapの所有が不明なら保持する。導入用prefixの後始末と配布資産の撤去は[利用手順](../../../v05/USAGE.md#配布資産を撤去する)で区別する。配布資産の撤去は`uninstall <project-directory>`でpreviewし、許可された`--apply`だけで実行する。編集・欠落・所有不明の競合では全体停止し、記録外資産・利用者設定・共有node_modulesを保持する。競合を確認してから許可範囲でapplyする。Host入口は配布記録に保存されたHostで通常更新にも追従する。previewの`registeredHosts`と`kind: "host-entry"`・`kind: "host-agent"`（Claude Codeの独立レビュー用サブエージェント定義）の追加・更新・削除を確認する。初回やHostを追加するときだけ対応する登録オプションを選び、未登録Hostへの配置を推定しない。旧記録から所有を証明できない入口や編集・削除済み入口は競合として止まり、強制上書きしない。既存AGENTS.md/CLAUDE.md・hook・権限設定はまず読み取り、勝手に変換しない。Claude Codeを登録した利用先では、`--apply`がpreviewの`readTrigger`・`editHook`・`specHook`・`resumeHook`・`secretHook`・`notifyHook`の`onApply`に出たもの（CLAUDE.mdの末尾への読む契機の塊、共有の`.claude/settings.json`へのhookの各1項目）も入れるので、previewでその差分を確かめ、利用者が入れないと言った場合だけ`--no-read-trigger`・`--no-edit-hook`・`--no-spec-hook`・`--no-resume-hook`・`--no-secret-guard-hook`・`--no-notify-hook`を付ける（hookを入れないと言われたらすべてのhookを辞退する）（確認のために止まらない）。入れたものと外し方は結果の`notices`にあり、報告に含める。CLI・配置・Host設定は別の更新対象である。

適用後は実際のversion・入口・正本への参照・必要な検証を照合し、利用者固有の規約・成果を保持したことを確認する。previewのみ、途中停止、競合を更新済みと報告しない。複数利用先は成功・未更新・競合を個別に報告し、一括トランザクションとして全体成功を推定しない。中断時は変更状態を保ち正本の復元手順へ戻る。他の利用先まで巻き戻さず、再適用前に現在状態を確認する。提出・push・mergeはその許可の範囲で行う。

## プロジェクト固有ルール

`start`の`context`で対象projectの参照一覧とdigest、noticesを確認する。変更pathが分かる場合は`start <project-directory> --path src/example.ts`（複数指定可）で絞る。pathは予定範囲と実差分の両方を含め、仕様だけの変更も対象にする。未確定ならpathを省略してmanifestの全scopeを候補にする。この時点では入れ子のAGENTS.md/CLAUDE.mdは未探索なので、編集対象が決まったら実装前に全対象pathで再実行する。`appliesTo`は所有者が設定したpath prefixであり、リスクや意味的関連性の完全な判定ではない。関連が疑われる規約は追加で確認する。

Agentは`start`の参照一覧、AGENTS.md・README・ADR等の記録、既存のコードを読み、今回変更するpathのディレクトリ構成と依存方向がどれにも定まっていない（未整備の）場合は、実装の前に[project-foundation](../../project-foundation/SKILL.md)で、今回の変更に必要な未定の項目だけを先行決定する（CLIは判定しない）。記録か既存のコードのどちらかで定まっていればそれに従い、今回の変更で未定の項目だけを決める。既存の型に倣える項目はAgentが決め、質問の対象にしない。記録と既存のコードが食い違う点と、残る構成・規約の採否は利用者が決める事項として、[進め方の原則](../SKILL.md#進め方の原則)の2のとおり推奨案を添えて他の問いと同じ回（他に問いがなければPR提出時、PRがなければ完了時の報告）にまとめて聞き、回答を待つ間は推奨案で仮置きして進める。判定の根拠と決めた内容はIssue・PR等に残す。規約が整ったプロジェクトの通常変更や局所修正では先行決定を行わない。

一覧の適用規約を読み、実装と既存の独立Reviewerへ同じpath・hash・適用条件を渡す。本文を毎回丸ごとプロンプトへ複製せず、同じ内容を確認済みなら再読込みを重複させない。親ディレクトリの共通ルールやHostが読み込む指示も維持する。CLIは対象project外を自動探索しない。索引未設定のnoticeを無視せず、設定の参照先と現在適用すべき内容を確認する。

変更範囲が広がったとき、再開時、最終レビュー前には`start`を更新し、規約の追加・削除・hash変更があれば影響する判断とレビューを更新する。設定から権限を拡大しない。矛盾・未知の必須設定を黙って省略しない。新しい専用Agentや規約確認文書は作らない。参照取得は適用の証明ではなく、Reviewerは要求・実装が規約に適合するか確認する。
