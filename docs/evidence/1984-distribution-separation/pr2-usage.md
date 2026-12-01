# v05/USAGE.md から外した経緯・実装詳細（#1984 pr2-usage）

利用者向け手順書から外した、開発側に残す価値のある記述の要旨。Issue番号だけの経緯はIssue自体が記録なので移していない。

## 切り離したプロセスの後始末（#1703・#1720・#1725）の内部設計

- Hostはprocess groupへのSIGKILLを1回だけ送り、以後はsignal 0で確認するだけにする（group番号の再利用で無関係のプロセスへ届くのを避ける）。macOSは終了中で未回収のmemberがいるとSIGKILL送信にEPERMを返すことがあり、その場合も失敗にせずgroupが空になるのを待つ。
- 期限切れ・出力上限は直接の子が終わる前にgroupごと止める。後始末はgroupが空になるまで最大2秒、出力を読み終えるまで最大1秒。確認できなければ`ASC_HOST_CLEANUP_UNCONFIRMED`（元の失敗と送信のerrorは`cause`・`signalError`に残す）。
- 入力の書込みがEPIPE等で失敗した場合は子の終了コードで判断する。空でない入力でEPIPEの後、子が2秒以内に終わらなければ`Host input failed`。空の入力は成功のまま。
- SIGINT・SIGTERM・SIGHUPでは、まだSIGKILLを送っていないgroupを先に止め、同じsignalを自分へ送り直す。ただしHost自身のlistenerがある場合は送り直さない（遅れて届いた2回目のsignalが後続の呼出しのgroupを止めるため、#1720）。判定のため後始末のlistenerは常にHostのlistenerより先に動かし、戻す操作は1 tickに1回までとする。
- Agent終了後の作業領域は2段階で読む。`checkOutput`が全ファイルを走査して許可外のpathや読取り専用ファイルの変更を検出し、`commitCandidate`が許可pathだけを読んでcommitする。どちらも`readSnapshotFile`で読み、symlink・hardlinkを拒否する（Linux以外は読む前後の同一性も確認）。2段階の間に許可pathへ書かれた内容はそのままcandidateとなり、検証・レビュー対象とずれない。許可pathが差し替えられた場合は`readSnapshotFile`が拒否する（コードからの推論）。
- 検証はcommitのsnapshot、レビューは新しい領域で行うため、残ったプロセスの書換えは届かない。`runWorkflow`を通したtestで確かめている。中断時のerrorの`interruptedCandidate.workspace`はまだ書き込まれ得るため、確かめるときは`checkpoint`を使う。

## 受入記録・試験結果として外したもの

- Linuxで2つの未公開候補を旧→新→旧とoffline導入した往復試験（`RELEASE_READINESS.json`の`projectAssetPackageRoundtrip`）と、同一prefixでの往復確認（`NODE_PACKAGE_UPGRADE_EVIDENCE.json`）。
- Codex CLI 0.153.4の`skills/list`確認の対象commit・条件（`RELEASE_READINESS.json`の`projectSkillHostDiscovery`）。
- `ASC_TEST_CGROUP=1 npm test`による関連実検証の明示実行（未指定時のskipは隔離合格と扱わない）。
- Linuxでの代替Hostを用いたプロトコル試験、公開済みAlphaタグを変更していないこと、Mac／Windows実機の受入判定基準、0.5.0-alpha.1でのOpenSSL読取りの共通化。
- `worktree-create`の廃止前の挙動（確認より前の版はbranch作成後にGitのエラーで止まった）、v0.5.64〜v0.5.66で配布した`fact-record`系の撤去理由（#1727）、ソース観測の旧上限（64MB・12MB・10,000件）の撤廃。

## release手順として開発側に残すもの

配布元は資産を廃止するreleaseで、そのexact pathを`src/project-assets.mjs`の`retiredAssetPaths`へ追加し、利用者の固有pathは追加しない。
