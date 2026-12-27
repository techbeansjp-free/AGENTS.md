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
 branch:'関数の中の分かれ目（if、switch、三項、短絡、optional chaining、引数の既定値、ループ、try）。条件は source のまま持つ。inputs は条件が読む物の種類（param、import、function、literal、call、local、capture、global、unknown）。value は、条件が同じ関数の字句の定数で決まる時の値で、決まらなければ空',
 arm:'分かれ目の枝の 1 つ。reachable は、関数の制御の流れ（ESLint の code path）で届くか。return・throw・break の後と、条件の無いループや while(true) を抜ける側は false。if(false) や定数との比較では reachable を変えず、値で決まる時は taken が進むかを示す。calls は枝のコードにある呼び出しの書き方、ops はそのうち権限・削除・外部の変更の操作',
 def:'関数の中の名前の定義の 1 つ（引数、import、関数の名前、宣言の値、代入、分割代入、ループの変数）。source は値の出どころ（param、import、function、literal、call、local）。分岐の条件が読む定義だけを点にする',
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
 branch:{role:'string',branch:'string',condition:'string',hash:'string',inputs:'string',value:'string'},
 arm:{role:'string',label:'string',reachable:'boolean',calls:'string',ops:'string'},
 def:{role:'string',name:'string',source:['param','import','function','literal','call','local']},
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
 executed:edge(['test','scenario'],['function','helper','arm'],'試験を動かした時に、この関数か枝が 1 回以上実行された（V8 の coverage）。確かめた（assert）とは限らない'),
 has_branch:edge(['function','test','helper'],['branch'],'関数の中に、この分かれ目がある'),
 goes_to:edge(['branch'],['arm'],'分かれ目に来れば、必ずこの枝へ進む。他の枝が届かないか、finally か、条件が同じ関数の字句の定数でこの枝を選ぶ'),
 may_go_to:edge(['branch'],['arm'],'条件の値によって、この枝へ進むかもしれない'),
 reads_def:edge(['branch'],['def'],'条件が読む名前の値は、必ずこの定義の値（定義が 1 つだけで、作る前には読めない）'),
 may_read_def:edge(['branch'],['def'],'条件が読む名前の値は、この定義の値かもしれない（定義が複数か、var）'),
 flows_to:edge(['function','test','helper','arm'],['branch'],'関数が始まるか枝に入ると、他の分かれ目も投げ得る所も通らずに、次にこの分かれ目へ着く'),
 may_flow_to:edge(['function','test','helper','arm'],['branch'],'次にこの分かれ目へ着くかもしれない。途中で投げ得る所か、他の分かれ方がある'),
 may_throw_to:edge(['function','test','helper','arm'],['arm'],'ここで投げた例外が、この catch か finally へ来るかもしれない'),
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
 '値の流れ':'値がどの引数、戻り値、変数を通るかを持たない。分岐の条件が読む定義を出す抽出器があれば、関数の中のその 1 段だけは持つ',
 '値と形の食い違い':'関数を通ったことや呼んだことは持っても、渡した値や返した値の形が合っているかは持たない',
 'JS 以外の設定と規則の漏れ':'JSON・YAML・Markdown などの設定や規則は、抽出器が点にしない限り持たない。そこに書いた規則の抜けは線に出ない',
 '書いていない呼び出し':'型の変換、後始末、表示など、呼び出しの形で書かない処理をたどらない',
 '外の package':'外の package の中を読まない。経路に付けた外の package の共通の検査も含む',
};

// ---- What a project adds (the prefix, kinds and checks of .agent-skill-chain/code-graph.json). The built-in kinds and
// checks stay as they are; a project's own names start with its prefix and an underscore, so they never take a name the
// built-ins have or may have, and two projects' declarations read apart.
/** No project declarations: the built-ins only. */
export const NO_PROJECT=Object.freeze({prefix:null,nodeKinds:{},edgeKinds:{},requiredProps:{},checks:{}});
/** The first part of every built-in name with an underscore (may, has, ...): a prefix that would read as a built-in. */
const builtinHeads=()=>new Set([...Object.keys(nodeKinds),...Object.keys(edgeKinds)].filter(name=>name.includes('_')).map(name=>name.split('_')[0]));
const PROP_TYPES=new Set(['string','boolean','number']);
const nonEmpty=v=>typeof v==='string'&&v.trim()!=='';
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
/**
 * Where an SQL text stops being one statement: the index of the first `;` outside quotes and comments that has more
 * than blanks and comments after it, or -1. node:sqlite runs the first statement and drops the rest without a word, so
 * a second statement must be refused before it is ever prepared.
 */
export function secondStatement(sql){
 let at=0;
 const skip=()=>{at=pastBlanks(sql,at);};
 const close={"'":"'",'"':'"','`':'`','[':']'};
 while(at<sql.length){
  const c=sql[at];
  if(close[c]){const end=sql.indexOf(close[c],at+1);at=end<0?sql.length:end+1;continue;}
  if(sql.startsWith('--',at)||sql.startsWith('/*',at)){skip();continue;}
  if(c===';'){const cut=at;at++;skip();if(at<sql.length)return cut;continue;}
  at++;
 }
 return -1;
}
/** Where the blanks and comments from at end (one scan; an unclosed comment runs to the end). */
function pastBlanks(sql,at){
 for(;;){
  while(at<sql.length&&/\s/.test(sql[at]))at++;
  if(sql.startsWith('--',at)){const end=sql.indexOf('\n',at);at=end<0?sql.length:end+1;continue;}
  if(sql.startsWith('/*',at)){const end=sql.indexOf('*/',at+2);at=end<0?sql.length:end+2;continue;}
  return at;
 }
}
/** The first word of an SQL text, after blanks and comments, in upper case. */
const firstWord=sql=>/^[A-Za-z]+/.exec(sql.slice(pastBlanks(sql,0)))?.[0]?.toUpperCase()??'';
/** Why a project's SQL text is refused, or undefined: one SELECT (or WITH ... SELECT) statement only. */
export function sqlMistake(sql){
 if(!nonEmpty(sql))return '空でない SQL の文字列でない';
 if(!['SELECT','WITH'].includes(firstWord(sql)))return 'SELECT か WITH で始まる 1 つの文でない';
 if(secondStatement(sql)>=0)return '2 つ目の文がある（1 つの SELECT だけにする）';
}

/**
 * The project's declarations, checked: wrong(message) is called (and throws) for the first thing wrong. Kinds and checks
 * need the prefix; a node kind declares its required properties (an empty object when it has none), so a property a
 * check reads cannot be silently missing; a check declares the ids it compares (subjects), so zero compared ids never
 * reads as a pass. Returns NO_PROJECT when nothing is declared.
 */
export function projectDeclarations(config,wrong,builtinChecks){
 const {prefix,kinds,checks:declared}=config;
 if(prefix===undefined&&kinds===undefined&&declared===undefined)return NO_PROJECT;
 if(typeof prefix!=='string'||!/^[a-z]+$/.test(prefix))wrong('prefix が英小文字だけの名前でない（種類と検査を足すときに要る）');
 if(builtinHeads().has(prefix))wrong(`prefix の ${prefix} は、組み込みの種類の名前の頭と同じ（${prefix}_ で始まる組み込みがある）`);
 const named=(name,what,pattern)=>{
  if(!name.startsWith(`${prefix}_`)||!pattern.test(name))wrong(`${what} ${name} が ${prefix}_ で始まる名前でない`);
 };
 const result={prefix,nodeKinds:{},edgeKinds:{},requiredProps:{},checks:{}};
 if(kinds!==undefined){
  if(!isObject(kinds)||Object.keys(kinds).some(key=>!['nodes','edges'].includes(key)))wrong('kinds が {nodes, edges} の object でない');
  const nodes=kinds.nodes??{},edges=kinds.edges??{};
  if(!isObject(nodes)||!isObject(edges))wrong('kinds.nodes か kinds.edges が object でない');
  for(const [kind,x] of Object.entries(nodes)){
   named(kind,'点の種類',/^[a-z]+_[a-z_]+$/);
   if(!isObject(x)||Object.keys(x).some(key=>!['means','props'].includes(key))||!nonEmpty(x.means))wrong(`kinds.nodes.${kind} が {means, props} でない（means が要る）`);
   if(!isObject(x.props))wrong(`kinds.nodes.${kind}.props が無い。必ず要る性質を宣言する（無ければ {}）`);
   for(const [name,type] of Object.entries(x.props)){
    const ok=Array.isArray(type)?type.length>0&&type.every(v=>typeof v==='string'):PROP_TYPES.has(type);
    if(!ok)wrong(`kinds.nodes.${kind}.props.${name} が string・boolean・number か、取りうる値の配列でない`);
   }
   result.nodeKinds[kind]=x.means;result.requiredProps[kind]=x.props;
  }
  const known=new Set([...Object.keys(nodeKinds),...Object.keys(result.nodeKinds)]);
  for(const [kind,x] of Object.entries(edges)){
   named(kind,'線の種類',/^[a-z]+_[a-z_]+$/);
   if(!isObject(x)||Object.keys(x).some(key=>!['from','to','means'].includes(key))||!nonEmpty(x.means))wrong(`kinds.edges.${kind} が {from, to, means} でない（means が要る）`);
   for(const end of ['from','to'])
    if(!Array.isArray(x[end])||x[end].length===0||!x[end].every(k=>known.has(k)))wrong(`kinds.edges.${kind}.${end} が、組み込みか宣言した点の種類の配列でない`);
   result.edgeKinds[kind]={from:[...x.from],to:[...x.to],means:x.means};
  }
 }
 if(declared!==undefined){
  if(!isObject(declared))wrong('checks が object でない');
  for(const [check,x] of Object.entries(declared)){
   named(check,'検査',/^[a-z]+_[a-z0-9_-]+$/);
   if(Object.hasOwn(builtinChecks,check))wrong(`検査 ${check} は組み込みの検査と同じ名前`);
   if(!isObject(x)||Object.keys(x).some(key=>!['means','result','subjects','sql','unsure'].includes(key))||!nonEmpty(x.means))wrong(`checks.${check} が {means, result, subjects, sql, unsure} でない（means が要る）`);
   if(!['欠落','矛盾'].includes(x.result))wrong(`checks.${check}.result が 欠落 か 矛盾 でない`);
   if(x.subjects===undefined)wrong(`checks.${check} に subjects が無い。照合する対象を数えない検査は足せない`);
   for(const part of ['subjects','sql',...(x.unsure!==undefined?['unsure']:[])]){
    const mistake=sqlMistake(x[part]);
    if(mistake)wrong(`checks.${check}.${part}: ${mistake}`);
   }
   result.checks[check]={means:x.means,result:x.result,subjects:x.subjects,sql:x.sql,...(x.unsure!==undefined?{unsure:x.unsure}:{}),project:true};
  }
 }
 return result;
}
/** The kinds and required properties of the built-ins with the project's added. */
export const kindsWith=(project=NO_PROJECT)=>({
 nodeKinds:{...nodeKinds,...project.nodeKinds},edgeKinds:{...edgeKinds,...project.edgeKinds},requiredProps:{...requiredProps,...project.requiredProps},
});

/** A path glob of the configuration as a test of one repository-relative path: `*` and `?` within one part, `**` for any
 * number of parts, from the repository root. */
export function globMatcher(pattern){
 const parts=pattern.split('/'),last=parts.length-1;
 const source=parts.map((part,at)=>{
  if(part==='**')return at===last?'.*':'(?:[^/]*/)*';
  const one=part.replace(/[.+^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'[^/]*').replace(/\?/g,'[^/]');
  return at===last?one:`${one}/`;
 }).join('');
 const re=new RegExp(`^${source}$`,'s');
 return file=>re.test(file);
}
