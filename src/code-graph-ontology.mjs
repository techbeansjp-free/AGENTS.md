// The kinds of points (nodes) and links (edges) of the code graph, and what each means. The kinds are decided here only:
// a node of another kind, or an edge whose two ends are kinds the edge does not allow, fails the unknown-kind check.
// The code graph is the system's own structure, read from its source by the project's extractors (no AI); it is never
// committed, and the same commit always gives the same graph.

/** Node kinds and what they mean. */
export const nodeKinds={
 operation:'HTTP の経路が受ける操作。契約にあれば operationId、無ければ「方法 path」で呼ぶ',
 tool:'AI が使う道具（MCP の道具）',
 exclusion:'道具に出さない操作の宣言（理由つき）',
 permission:'役割から可否を決める規則',
 condition:'役割の表にならない条件',
 role:'利用者の役割',
 table:'DB の表',
 column:'DB の列。varies は、DB が行ごとに決まる値を入れるか',
 state:'決まった値の 1 つ。held が stored なら DB の列に保存し、derived なら判断の処理が毎回求める',
 process:'DB を使う処理か、状態を求める処理。live は、起動の入口からたどれるか',
 test:'試験。試験の file の上の段（file を読み込んで動く所）か、試験の関数',
 fixture:'試験のコードが、処理を通さずに DB へ直接書く所',
 layer:'層',
 screen:'画面の経路。「(共通)」は、どの画面でも動く部分',
 setting:'環境変数などで渡す設定。値は持たない',
 provider:'設定の値を渡すもの',
 service:'構成が動かす service',
 port:'service が外に出す port',
 resource:'構成が宣言する volume、network、secret、config',
 scenario:'利用者の役割ごとの、始まりから終わりまでの流れ。BDD では .feature のシナリオで、一意な ID で呼ぶ',
 step:'シナリオの 1 つの手順。BDD では Given、When、Then の 1 行',
 function:'ソースの関数。module の上の段（読み込んだ時に動く所）を含む。role は、その file の役割',
 helper:'試験だけが使う補助の関数。step の定義、試験の前後の処理、試験の file の中の関数を含む',
};

/**
 * The properties the checks read, with their type or the allowed values. A missing one would make an SQL comparison NULL
 * and turn a problem into a silent match, so a node without them fails before any check runs.
 */
export const requiredProps={
 operation:{method:'string',contract:'boolean',routed:'boolean'},
 tool:{needs:['read','write']},
 permission:{read_only:'boolean'},
 column:{varies:'boolean'},
 state:{held:['stored','derived']},
 process:{live:'boolean'},
 function:{role:'string',hash:'string'},
 helper:{role:'string',hash:'string'},
 port:{host:'string',loopback:'boolean'},
};
/** Further properties of a state whose held is stored. */
export const storedProps={column:'string',in_db:'boolean',in_rust:'boolean'};

const edge=(from,to,means)=>({from,to,means});
/** Edge kinds: the node kinds allowed at each end. A name starting with may_ says "possible", not "is". */
export const edgeKinds={
 requires:edge(['operation','tool'],['permission'],'許可を確かめ、無ければ断る'),
 narrows:edge(['operation','tool'],['permission'],'許可を確かめ、無ければ扱う範囲を狭める'),
 checks:edge(['operation','tool'],['condition'],'条件を確かめる'),
 guarded_by:edge(['operation'],['condition'],'処理の前に、共通の検査を必ず通る。何を断るかは読んでいない'),
 may_reach:edge(['operation','tool','function','test','helper'],['permission','condition','process','function','helper'],'呼び先を 1 つに決められない呼び出しの先で、確かめるか、動かすかもしれない'),
 calls:edge(['function','test','helper'],['function','helper'],'本文に、この関数を呼ぶ式があり、呼び先が 1 つに決まる。その式を通るかは読んでいない'),
 executed:edge(['test','scenario'],['function','helper'],'試験を動かした時に、この関数が 1 回以上実行された（V8 の coverage）。確かめた（assert）とは限らない'),
 granted_to:edge(['permission'],['role'],'役割に許す'),
 exposes:edge(['tool'],['operation'],'同じ操作を道具に出す'),
 excludes:edge(['exclusion'],['operation'],'道具に出さないと決めている'),
 runs:edge(['operation','tool'],['process'],'DB を使う処理を動かす'),
 covers:edge(['test','helper'],['permission','condition','function','helper'],'規則を確かめる。関数には、試験がその結果（戻り値か投げた例外）を assert に渡す。すべての結果を確かめたとは限らない'),
 accepts:edge(['test'],['operation'],'操作が成功することを確かめる'),
 refuses:edge(['test'],['operation'],'操作が断ること（401、403）を確かめる'),
 may_refuse:edge(['test'],['operation'],'断ることを確かめる試験が、この操作を呼ぶかもしれない'),
 prepares:edge(['fixture'],['column','table','state'],'試験の準備で、列を書くか、行を消す'),
 has_column:edge(['table'],['column'],'列を持つ'),
 takes:edge(['column'],['state'],'この値を取る'),
 stores:edge(['process'],['column'],'初期値と違う値を書く'),
 resets:edge(['process'],['column'],'今ある行の値を、初期値（NULL を含む）に戻す'),
 consults:edge(['process'],['column'],'読むか、条件に使う'),
 removes:edge(['process'],['table'],'行を消す'),
 may_touch:edge(['process'],['table'],'読み取れない SQL が、読むか書くかもしれない'),
 stored_as:edge(['role'],['state'],'DB にこの値で持つ'),
 sets:edge(['process'],['state'],'前の状態によらず付ける'),
 may_set:edge(['process'],['state'],'実行するときに決まる値として付けうる'),
 moves:edge(['process'],['state'],'決まった状態からだけ付ける'),
 becomes:edge(['state'],['state'],'状態が移る'),
 depends_on:edge(['layer','service'],['layer','service'],'依存する'),
 may_call:edge(['screen'],['operation'],'画面のコードに、操作を呼ぶ名前が出てくる。いつ呼ぶか、本当に呼ぶかは読んでいない'),
 reads:edge(['layer','service'],['setting'],'設定を読む'),
 provides:edge(['provider','service'],['setting'],'設定を渡す'),
 publishes:edge(['service'],['port'],'port を外に出す'),
 uses:edge(['service'],['resource'],'資源を使う'),
 acts_in:edge(['role'],['scenario'],'役割がシナリオを行う'),
 has_step:edge(['scenario'],['step'],'シナリオが手順を持つ'),
 next:edge(['step'],['step'],'次の手順へ進む'),
 defined_by:edge(['step'],['helper'],'手順の文に当たる step の定義'),
 performs:edge(['step'],['operation'],'手順が操作を行う'),
 ends_in:edge(['scenario'],['state'],'シナリオがこの状態で終わる'),
};

/**
 * The questions the code graph has no answer to. A missing edge about one of them is not a missing connection; the list
 * goes with every report.
 */
export const outside={
 '順番と競合':'どちらが先に動くか、同時に動いたらどうなるか、transaction と lock の範囲を読まない',
 'HTTP と道具のほかの起動元':'定期の実行や、起動したときに動く処理が何を動かすかを線にしない（live だけを持つ）',
 '設定の値が効く処理':'設定は、読む層までしか結ばない',
 '成功や失敗の後の動き':'画面が操作の後に何を読み直すか、失敗したときに何を出すかを読まない',
 '画面が操作を呼ぶ条件':'画面のコードに操作が出てくることまでしか読まない',
 '処理から処理への呼び出し':'操作から着く処理だけを持ち、途中の関数は点にしない。関数の点と calls の線を出す抽出器があれば、その範囲だけは持つ',
 'DB の制約と形':'外部キー、一意の制約、NULL を許すか、複数の列の CHECK、索引、列の型、拡張を持たない',
 '値の流れ':'値がどの引数、戻り値、変数を通るかを持たない',
 '値と形の食い違い':'関数を通ったことや呼んだことは持っても、渡した値や返した値の形が合っているかは持たない',
 'JS 以外の設定と規則の漏れ':'JSON・YAML・Markdown などの設定や規則は、抽出器が点にしない限り持たない。そこに書いた規則の抜けは線に出ない',
 '書いていない呼び出し':'型の変換、後始末、表示など、呼び出しの形で書かない処理をたどらない',
 '外の package':'外の package の中を読まない。経路に付けた外の package の共通の検査も含む',
};
