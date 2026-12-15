import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import {riskAuthorization,diffFiles,authorizationPaths} from './authz-guidance.mjs';
import {DOCS,changesAuthorization,AUTHZ_WORDS,words} from './authz-line.mjs';
import path from 'node:path';
import {skillFile,ascCli,shellArg} from './guidance-section.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from './source-limits.mjs';
import {methodRecord,methodLine} from './method-check.mjs';

/**
 * Light path gate (#2116). A small low-risk change may skip independent review only when this deterministic,
 * fail-closed gate says `light`; the Agent can only escalate to `normal`. Read-only except for running the
 * project's declared testCommand. The config is read from the BASE commit, so a change cannot change its own gate.
 * The output is not a review and not a merge permission.
 */
const rx=(category,...patterns)=>patterns.map(p=>({category,pattern:new RegExp(p,'i')}));
export const PROTECTED=[
 ...rx('auth/permission/secret/billing/personal data','auth','login','session','permission','acl','rbac','role','secret','credential','token','password','crypt','billing','payment','invoice','pii','privacy','personal','access','authz','authori[sz]','polic(y|ies)','guard','privilege','grant','owner','tenant','member','visib','entitle','admin','sharing'),
 ...rx('schema/migration/persistence','migrat','schema','\\.sql$','prisma','(^|/)db/','database','repositor','persist','model'),
 ...rx('public API/wire format','api','openapi','swagger','\\.proto$','graphql','route','endpoint','contract','(^|/)public/'),
 ...rx('dependencies/lockfiles','(^|/)package\\.json$','lock','(^|/)Gemfile','(^|/)go\\.(mod|sum)$','(^|/)Cargo\\.toml$','(^|/)pyproject\\.toml$','(^|/)requirements[^/]*\\.txt$','(^|/)composer\\.json$','\\.csproj$','(^|/)pom\\.xml$','(^|/)build\\.gradle','(^|/)setup\\.py$','(^|/)setup\\.cfg$','(^|/)Pipfile','pnpm-workspace','(^|/)deno\\.jsonc?$','(^|/)mix\\.exs$','(^|/)CMakeLists\\.txt$','(^|/)Package\\.swift$','(^|/)Podfile','(^|/)\\.nvmrc$','(^|/)\\.node-version$','(^|/)\\.tool-versions$','(^|/)\\.python-version$','renovate\\.json','dependabot'),
 ...rx('CI/build/deploy/release','^\\.github/','\\.gitlab-ci','^\\.circleci/','Jenkinsfile','Dockerfile','docker-compose','(^|/)Makefile','\\.tf$','(^|/)(k8s|helm|deploy|release|infra)/','\\.config\\.[cm]?[jt]s$','tsconfig','(vite|webpack|rollup|babel|eslint)','\\.npmrc','(^|/)vercel\\.json$','(^|/)netlify\\.toml$','(^|/)fly\\.toml$','(^|/)Procfile','(^|/)wrangler\\.toml$','(^|/)serverless\\.ya?ml$','(^|/)app\\.ya?ml$','\\.platform\\.app'),
 ...rx('hooks/permissions','^\\.claude/','^\\.codex/','^\\.husky/','\\.githooks','settings\\.json$','\\.env','(^|/)CODEOWNERS$','(^|/)\\.gitattributes$'),
 ...rx('agent instruction files','(^|/)AGENTS\\.md$','(^|/)CLAUDE\\.md$','(^|/)GEMINI\\.md$','(^|/)skills/','^\\.agents/','^\\.agent-skill-chain/','^\\.cursor/','\\.mdc$','\\.windsurfrules','\\.clinerules','\\.github/copilot-instructions','(^|/)\\.gemini/')
];
// TEST_FILE exempts lines from the size limit, so it stays narrow (test directories and test-named files only).
// TEST_INFRA is wider (FooTest.java, _spec.rb, conftest.py, helpers, setup files) and is used only to catch the
// weakening of tests, never to exempt lines: a production file named like this still counts in full.
const TEST_FILE=[/(^|\/)(tests?|__tests__|spec|specs)\//i,/(^|\/)test_[^/]+$|_test\.[^/]+$|\.(test|spec)\.[^/]+$/i];
const TEST_INFRA=[...TEST_FILE,/(^|\/)[^/]*(Test|Tests|Spec)\.[^/]+$|_spec\.[^/]+$|(^|\/)conftest\.py$|(^|\/)(test|spec)_?helper|(^|\/)setup(Tests)?\.[cm]?[jt]s$/];
const TEST_DECL=/\b(?:it|test|describe|context)\s*\(|\bdef test_|\bfunc Test|@Test\b|#\[test\]/;
const SKIP=/\b(?:it|test|describe|context)\.(?:skip|todo)\b|\bx(?:it|describe|test)\s*\(|@pytest\.mark\.(?:skip|xfail)|\bt\.Skip(?:Now|f)?\(|@(?:Disabled|Ignore)\b|\bskip\s*\(|#\[ignore\b|\bx(?:it|describe|context)\s+['"]|^\s*(?:skip|pending)\s+['"]|\bf(?:it|describe)\s*\(|\.fixme\s*\(|\[Ignore\b|\bSkip\s*=\s*"|\bskip\s*:(?!\s*false\b)|\btodo\s*:(?!\s*false\b)|\.only\b|\bskipIf\b|\bskipUnless\b|@unittest\.skip|\bpending\s*\(/;
export const CONFIG_FILE='.agent-skill-chain/light-path.json';
const DEPLOY=/\b(deploy\w*|release\w*|publish\w*|gh-pages|actions-gh-pages|pages-deploy|rsync|s3 sync|wrangler|vercel|netlify|flyctl|semantic-release|helm upgrade|kubectl apply|terraform apply|docker push|twine upload|cargo publish|gem push|npm publish|gh release)\b/i;
const posInt=(v,d)=>Number.isInteger(v)&&v>0?v:d;
/** #2179 (design C, replaces #2323): a document the light path takes without reading its words. An executed document
 * (.mdx: JSX and imports) is code here, though DOCS (authz-line) still counts it as a document elsewhere. */
export const PLAIN_DOCS=/\.(md|txt|rst|adoc)$/i;
/* #2179 (design C): code is light only when it can be shown safe. Reading which lines a change encloses (indentation,
 * comments, calls over several lines: #2323) kept missing changes, and the miss itself was the reason to skip the review.
 * So the whole text of each changed file, before and after the change, raw (comments and strings included), and its
 * path are read for names; one name sends the change to the review, wherever it is in the file. Names are matched as
 * words of an identifier (split at _ - digits and camelCase, as authz-line does), so canvas is not can and scanner is not
 * scan; a save is counted by its name whatever its arguments are (create, bulkCreate, .add/.set/.put on a receiver).
 * Japanese has no spaces between words, so its names (ja) are found anywhere in the text (消費税, 管理者だけ; review M2). */
const ACCESS_WORDS=new Set(['session','sessions','login','logins','logout','signin','signout','signup','token','tokens','authenticate','authenticated','authenticates','authentication','authn','jwt','secret','secrets','password','passwords','passwd','credential','credentials','cookie','cookies','csrf','oauth','saml','sso','unauthorized','unauthorised','unauthenticated','apikey']);
const MONEY_WORDS=new Set(['tax','taxes','taxed','taxable','vat','gst','price','prices','priced','pricing','discount','discounts','discounted','coupon','coupons','currency','currencies','money','monetary','fee','fees','invoice','invoices','invoiced','billing','billed','payment','payments','pay','paid','unpaid','payable','payout','payouts','refund','refunds','refunded','cents','subtotal','salary','salaries','payroll','wage','wages','ledger','revenue','surcharge','rebate','tariff','usd','jpy','eur','yen','dollar','dollars','purchase','purchases','royalty','deposit','withdraw','withdrawal','cash','cashback','profit','earnings',
 'amount','amounts','total','totals','rate','rates','cost','costs','balance','balances','charge','charges','charged','credit','credits','debit','debits','budget','commission','interest','quote','quotes','cart','basket','order','orders','percent','percentage','pct','qty','quantity','sum','gross','shipping']);
const STORED_WORDS=new Set(['schema','schemas','migrate','migrates','migrated','migrating','migration','migrations','migrator','persist','persists','persisted','persisting','persistence','persistent','serialize','serializes','serialized','serializer','serialization','serialise','serialised','deserialize','deserialized','deserializer','store','stores','stored','storing','storage','database','databases','db','dbs','sql','sqlite','redis','prisma','sequelize','mongoose','mongo','mongodb','knex','typeorm','drizzle','repository','repositories','dao','transaction','transactions','save','saves','saved','saving','write','writes','writing','insert','inserts','inserted','upsert','upserts','upserted']);
// A save by the whole name (lower case, without _ and a trailing ! or ?): Post.create, objects.bulk_create, Post.create!.
const SAVE_NAMES=new Set(['create','createmany','bulkcreate','bulkinsert','bulkupdate','bulkwrite','findorcreate','getorcreate','updateorcreate','firstorcreate','update','updateone','updatemany','updatedoc','setdoc','adddoc','replaceone','replacemany','findoneandreplace','findoneandupdate','findbyidandupdate','setitem','putitem','tojson','fromjson','todict','asdict','fromdict','dump','dumps','put']);
// A save on a receiver only (collection.add, docRef.set, redis.set, knex.insert(..).values): Set#add and Map#set count too.
const RECEIVER_SAVES=new Set(['add','set','values','put']);
/** Whether the name at `at` follows `.`, `::` or `->`, past any spaces or line breaks (`prefs.\n  set(`). */
function onReceiver(text,at){
 let i=at-1;while(i>=0&&/\s/.test(text[i]))i--;
 return text[i]==='.'||(text[i-1]+text[i])==='::'||(text[i-1]+text[i])==='->';
}
const AUTHZ_NAMES=new Set([...AUTHZ_WORDS,'visible','visibility','visibilities','invisible','author','authors','authored','authorship','coauthor','coauthors']);
const SIGN=new Set(['sign','signed','log','logged']),IN_OUT=new Set(['in','out','up']);
const LIGHT_NAMES=[
 {category:'authorization',part:(w,i,parts)=>AUTHZ_NAMES.has(w)||(w==='can'&&i<parts.length-1),pattern:/\.can\s*\(/,
  ja:['権限','認可','管理','所有者','作成者','投稿者','編集者','閲覧者','許可','拒否','禁止','付与','特権','公開範囲','非公開','限定公開','ロール','役割','アクセス','オーナー','メンバー','テナント','ユーザ','利用者','使用者','アカウント','本人','会員','担当者','職員','スタッフ','操作者','ポリシー']},
 {category:'a sign-in, a session, a token or a refusal',part:(w,i,parts)=>ACCESS_WORDS.has(w)||(SIGN.has(w)&&IN_OUT.has(parts[i+1])),pattern:/(?<![\w.#])(?:401|403)(?![\w.])/,
  ja:['ログイン','ログアウト','ログオン','サインイン','サインアウト','サインアップ','サインオン','セッション','トークン','パスワード','認証','資格情報','秘密','クッキー','APIキー']},
 {category:'an amount of money',part:w=>MONEY_WORDS.has(w),
  ja:['税','価格','値段','料金','金額','代金','合計','小計','総額','総計','割引','クーポン','請求','支払','返金','円','通貨','為替','手数料','送料','配送料','単価','原価','売上','収益','収入','利益','給与','賃金','報酬','手当','残高','差額','率','割合','パーセント','見積','課金','決済','入金','出金','送金','振込','預金','現金','購入','注文','受注','発注','カート','費用','予算','数量','個数','利息','金利']},
 {category:'stored data',part:w=>STORED_WORDS.has(w),whole:true,ja:['保存','保管','格納','蓄積','永続','移行','マイグレーション','スキーマ','データベース','ストレージ','ストア','リポジトリ','トランザクション','書き込','書込','書き出','書出','挿入','更新','登録','直列化','シリアライズ'],pattern:/\b(?:INSERT\s+INTO|DELETE\s+FROM|ALTER\s+TABLE|CREATE\s+(?:TABLE|INDEX|UNIQUE\s+INDEX)|DROP\s+(?:TABLE|COLUMN|INDEX))\b|\bUPDATE\s+\S+\s+SET\b/i}
];
export const LIGHT_TEXT_MAX=1024*1024;
/** The first name of each kind in the text, as {category, name}. */
function namesIn(text,found){
 const split=new Map();
 for(const m of text.matchAll(/[A-Za-z][A-Za-z0-9_]*/g)){
  const id=m[0];let parts=split.get(id);if(!parts){parts=words(id);split.set(id,parts);}
  for(const k of LIGHT_NAMES){
   if(found.has(k.category))continue;
   const at=parts.findIndex((w,i)=>k.part(w,i,parts));
   if(at>=0){found.set(k.category,id);continue;}
   if(k.whole){const whole=id.toLowerCase().replace(/_/g,'');if(SAVE_NAMES.has(whole)||(RECEIVER_SAVES.has(whole)&&onReceiver(text,m.index)))found.set(k.category,id);}
  }
  if(found.size===LIGHT_NAMES.length)break;
 }
 for(const k of LIGHT_NAMES){
  if(!found.has(k.category)&&k.pattern?.test(text))found.set(k.category,k.pattern.exec(text)[0]);
  if(!found.has(k.category)){const w=k.ja.find(x=>text.includes(x));if(w)found.set(k.category,w);}
 }
 return found;
}
/** #2179 (design C): why a changed file that is not a plain document cannot be light by its text: the text before or
 * after the change is not read (absent, or over LIGHT_TEXT_MAX bytes), or it or the path names a kind of LIGHT_NAMES.
 * risk-check (localFiles) and merge-check --light both give the texts as oldText and newText (textFacts). */
export function lightTextReasons(f){
 if(PLAIN_DOCS.test(f.path))return [];
 if(f.textUnread)return [`${f.path}: ${f.textUnread}`];
 const texts=[f.oldText,f.newText];
 if(!texts.every(t=>typeof t==='string'))return [`${f.path}: the full text is not read (code is light only when its whole text is read)`];
 if(texts.some(t=>Buffer.byteLength(t)>LIGHT_TEXT_MAX))return [`${f.path}: the text is over ${LIGHT_TEXT_MAX} bytes (not read; code is light only when its whole text is read)`];
 const found=new Map();for(const t of [f.path,...texts])namesIn(t,found);
 return [...found].map(([category,name])=>`${f.path}: the file or its path names ${category} (${name.slice(0,60)}); code is light only when neither its text before and after the change nor its path names one`);
}
/** The facts riskGate reads from a changed file's text at both sides (risk-check's localFiles and merge-check alike). */
export function textFacts(was,now){
 const over=[was,now].some(t=>Buffer.byteLength(t)>LIGHT_TEXT_MAX);
 return {...textDeltas(was,now),...(over?{textUnread:`the text is over ${LIGHT_TEXT_MAX} bytes (not read; code is light only when its whole text is read)`}:{oldText:was,newText:now})};
}
// #2179 (design C): an existing test that is changed is normal (its expectation or condition may be weakened, which the
// testCommand cannot see). Shown safe only in one shape (review M1, re-check M1): every old line stays, in its place,
// unchanged; an old import line may only gain new names (the same source, every old binding kept as it was, each new
// name unknown to the old text); and the lines appended after the old text bind no name the old text knows (no
// import, declaration or assignment that rebinds it), change no object or global (X.y =, expect.extend,
// Object.defineProperty, setattr) and set up no hook or test double (beforeEach, mock, spyOn, stub, patch). A line
// inserted between old lines (a return, an import inside a test) is not this shape.
const IMPORT_FORMS=[[/^import\s+(?:type\s+)?(?:(.+?)\s+from\s*)?(['"])([^'"]+)\2$/,1,3],[/^from\s+([\w.]+)\s+import\s+\(?(.+?)\)?$/,2,1],[/^import\s+([\w.]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w.]+(?:\s+as\s+\w+)?)*)$/,1,1],[/^(?:const|let|var)\s+(.+?)\s*=\s*require\((['"])([^'"]+)\2\)$/,1,3]];
/** An import statement as {source, bindings: ['imported>local', ...]}, or null. */
function importOf(statement){
 for(const [re,names,source] of IMPORT_FORMS){
  const m=re.exec(statement.trim());if(!m)continue;
  const bindings=String(m[names]??'').replace(/[{}]/g,'').split(',').map(x=>x.trim()).filter(Boolean).map(x=>{
   const p=x.split(/\s+as\s+|\s*:\s*/);return p.length===2?`${p[0].trim()}>${p[1].trim()}`:`${x}>${x}`;
  });
  return {source:m[source],bindings};
 }
 return null;
}
const statementsOf=line=>line.split(';').map(x=>x.trim()).filter(Boolean);
const identifiers=text=>new Set(text.match(/[A-Za-z_$][\w$]*/g)??[]);
const local=b=>b.split('>')[1];
/** Whether line `now` is line `was` with names only added to its imports. */
function extendsImports(was,now,known){
 const a=statementsOf(was),b=statementsOf(now);
 if(a.length!==b.length)return false;
 return a.every((x,i)=>{
  if(x===b[i])return true;
  const p=importOf(x),q=importOf(b[i]);
  if(!p||!q||p.source!==q.source||p.bindings.some(n=>!q.bindings.includes(n)))return false;
  return q.bindings.filter(n=>!p.bindings.includes(n)).every(n=>!known.has(local(n)));
 });
}
const TEST_DOUBLE=/\b(?:before|after)(?:Each|All)?\s*\(|\b(?:setUp|tearDown)\b|\b(?:mock|jest|vi|sinon|td)\s*\.|\bspyOn\b|\bstub\w*\s*\(|\bmonkeypatch\b|\bpatch(?:\.object)?\s*\(|@pytest\.fixture|@(?:Before|After)\w*\b/;
const MUTATES=/(?:^|[^\w$.])[\w$]+(?:\s*(?:\.|\?\.)\s*[\w$]+|\s*\[[^\]]*\])+\s*(?:[-+*\/%&|^]|\*\*|<<|>>>?|\?\?|&&|\|\|)?=(?!=)|\bexpect\s*\.\s*extend\b|\b(?:Object|Reflect)\s*\.\s*(?:defineProperty|defineProperties|assign|setPrototypeOf|set)\b|\b(?:setattr|delattr)\s*\(|\bglobal(?:This)?\b|\bwindow\s*\.|\bprototype\b|\b__builtins__\b|\bbuiltins\b|^\s*(?:global|nonlocal)\s/;
/** The names a line binds: imports, declarations, and plain assignments (x =, x += , a, b =). */
function bindsOf(line){
 const out=[];
 for(const st of statementsOf(line)){
  const imp=importOf(st);if(imp){out.push(...imp.bindings.map(local));continue;}
  // A declaration at the start of a statement (a for(const s of …) inside a test binds nothing outside it).
  const decl=/^(?:export\s+)?(?:async\s+)?(?:function\*?|class|def|const|let|var)\s+([A-Za-z_$][\w$]*)/.exec(st);if(decl)out.push(decl[1]);
  const d=/^(?:(?:const|let|var)\s+)?[[{(]?\s*([A-Za-z_$][\w$]*(?:\s*,\s*[A-Za-z_$][\w$]*)*)\s*[\]})]?\s*(?:[-+*\/%&|^]|\*\*|<<|>>>?|\?\?|&&|\|\||:)?=(?!=)/.exec(st);
  if(d)out.push(...d[1].split(',').map(x=>x.trim()));
 }
 return out;
}
function changesExistingTest(f){
 if(typeof f.oldText!=='string'||typeof f.newText!=='string')return true;
 const was=f.oldText.replace(/\n+$/,'').split('\n'),now=f.newText.split('\n'),known=identifiers(f.oldText);
 if(f.oldText.replace(/\n+$/,'')==='')return false;
 if(now.length<was.length)return true;
 if(was.some((line,i)=>line!==now[i]&&!extendsImports(line,now[i],known)))return true;
 return now.slice(was.length).some(line=>TEST_DOUBLE.test(line)||MUTATES.test(line)||bindsOf(line).some(n=>known.has(n)));
}
// #2179: a store or a db by its name (src/store.mjs, src/userStore.ts, src/mongodb.js, app/dao/user.java) changed the
// stored form on the light path. Code only (a plain document such as docs/storage.md is not code; review L1). Added
// only: no term of PROTECTED is narrowed (#2323's exceptions for author, oracle or clock let src/author.mjs through,
// astra H1). The words of a path are read as names too (lightTextReasons); these catch a name inside a word (userstore).
export const STORED_CODE_PATHS=rx('schema/migration/persistence','stor(?:e|age)','(^|[^a-z0-9])(dbs?|dao)([^a-z0-9]|$)','[a-z]db([^a-z0-9]|$)','allowlist','denylist');
const isTest=p=>TEST_FILE.some(r=>r.test(p)),isTestInfra=p=>TEST_INFRA.some(r=>r.test(p));
/** #2265: the files counted against maxFiles. Test files (the same narrow isTest as the line limit) are not counted:
 * adding tests must not by itself send a small change to the review. Every file is still checked one by one below
 * (status, mode, protected path, test weakening), and the testCommand still has to pass. A document is always counted,
 * also under a test or spec directory (specs/001-x/spec.md): no testCommand checks it, and a spec that drifts from the
 * code is what the review catches. */
export const countedFiles=files=>files.filter(f=>!isTest(f.path)||DOCS.test(f.path));
// Comment lines are not declarations: `// test('a')` must not stand in for a removed test.
const decls=lines=>(lines??[]).filter(l=>!/^\s*(?:\/\/|#(?!\[)|\*|\/\*)/.test(l)&&TEST_DECL.test(l)).length;
// Whole-file counts (new minus old) catch what the added lines hide: `skip:\n false` -> `skip:\n true` changes one line only.
const SKIP_G=new RegExp(SKIP.source,'gm'),joined=t=>t.replace(/([:(=,])\s*\n\s*/g,'$1 ');
export function textDeltas(oldText,newText){
 const n=t=>(joined(t).match(SKIP_G)??[]).length,d=t=>decls(t.split('\n'));
 return {skipDelta:n(newText)-n(oldText),declDelta:d(newText)-d(oldText)};
}

/** Pure gate over the changed files and the parsed config (null, or {invalid:true} for an unreadable one). */
export function riskGate(files,config){
 const reasons=[],cfg=config&&typeof config==='object'?config:null;
 // On by default (#2116 owner decision): no config file means enabled; enabled:false turns it off; any other enabled value
 // is invalid. Without a testCommand only a docs-only change can be light (riskGate below), so the default stays fail-closed.
 if(cfg?.invalid||(cfg&&cfg.enabled!==undefined&&typeof cfg.enabled!=='boolean'))reasons.push('invalid light-path.json (enabled must be true or false)');
 else if(cfg?.enabled===false)reasons.push('light path is disabled (.agent-skill-chain/light-path.json enabled:false)');
 if(cfg?.reviewRequired===true)reasons.push('reviewRequired is true in light-path.json');
 if(cfg?.deployOnMerge===true)reasons.push('deployOnMerge is true in light-path.json');
 if(!files.length)reasons.push('no change');
 const maxFiles=posInt(cfg?.maxFiles,3),maxLines=posInt(cfg?.maxLines,50);
 const nonTestFiles=countedFiles(files).length;
 if(nonTestFiles>maxFiles)reasons.push(`${nonTestFiles} non-test files changed (max ${maxFiles}; test files are not counted)`);
 const nonTestLines=files.filter(f=>!isTest(f.path)).reduce((n,f)=>n+(f.additions||0)+(f.deletions||0),0);
 if(nonTestLines>maxLines)reasons.push(`${nonTestLines} non-test lines changed (max ${maxLines})`);
 let extra=[];
 for(const s of Array.isArray(cfg?.protectedPaths)?cfg.protectedPaths:[]){try{extra.push(new RegExp(s,'i'));}catch{reasons.push(`protectedPaths has an invalid pattern: ${String(s).slice(0,80)}`);}}
 let anyProtected=false;
 for(const f of files){
  if(!['added','modified'].includes(f.status))reasons.push(`${f.path}: status ${f.status} (only added or modified files)`);
  if(f.binary)reasons.push(`${f.path}: binary file`);
  if(f.submodule)reasons.push(`${f.path}: submodule`);
  if(f.modeChange)reasons.push(`${f.path}: file mode change`);
  if(f.symlink)reasons.push(`${f.path}: symlink`);
  if(f.unreadable)reasons.push(`${f.path}: ${f.unreadable}`);
  if(changesAuthorization(f))reasons.push(`${f.path}: changes a line naming authorization (roles, owners, permissions, access)`);
  // #2179 (design C): a file whose kind and mode are already normal is not read for names (one reason is enough).
  if(['added','modified'].includes(f.status)&&!f.binary&&!f.submodule&&!f.symlink&&!f.unreadable)reasons.push(...lightTextReasons(f));
  if(!DOCS.test(f.path)&&((f.addedLines??[]).some(l=>SKIP.test(l))||(f.skipDelta??0)>0))reasons.push(`${f.path}: adds a test skip or disable marker`);
  if(isTestInfra(f.path)){
   if((f.deletions||0)>(f.additions||0))reasons.push(`${f.path}: removes more test lines than it adds`);
   // Editing a test's line removes and adds a declaration; only a net loss of declarations removes a test.
   if(decls(f.removedLines)>decls(f.addedLines)||(f.declDelta??0)<0)reasons.push(`${f.path}: removes a test declaration`);
   if(f.status==='modified'&&changesExistingTest(f))reasons.push(`${f.path}: changes an existing test (a changed, removed or inserted line, a changed import, or an appended hook or test double)`);
  }
  const hit=PROTECTED.find(p=>p.pattern.test(f.path))??(PLAIN_DOCS.test(f.path)?undefined:STORED_CODE_PATHS.find(p=>p.pattern.test(f.path)));
  if(hit){anyProtected=true;reasons.push(`${f.path}: protected path (${hit.category})`);}
  else if(extra.some(r=>r.test(f.path))){anyProtected=true;reasons.push(`${f.path}: protected path (config.protectedPaths)`);}
 }
 const docsOnly=files.length>0&&!anyProtected&&files.every(f=>PLAIN_DOCS.test(f.path));
 if(!docsOnly&&files.length&&!(Array.isArray(cfg?.testCommand)&&cfg.testCommand.length&&cfg.testCommand.every(s=>typeof s==='string')))reasons.push('testCommand is not set for a change that is not docs only');
 return {path:reasons.length?'normal':'light',reasons,stats:{files:files.length,nonTestFiles,nonTestLines,docsOnly}};
}

/** Workflows (as {name,text}) that run on push and look like deploy or release: such a merge ships the change. */
const MERGE_TRIGGER=/^\s*["']?(?:push|workflow_run|release)["']?\s*:|\bon["']?\s*:\s*\{[\s\S]*?\b(?:push|workflow_run|release)\b|\bon["']?\s*:\s*(?:push|workflow_run|release)\b|\bon["']?\s*:\s*\[[^\]]*\b(?:push|workflow_run|release)\b|^\s*-\s*(?:push|workflow_run|release)\s*$/m;
export function deployWorkflows(entries){
 // Merge-triggered: push, workflow_run, release, or a pull_request(_target) that reacts to `closed` (over-inclusive on purpose).
 return entries.filter(({text})=>(MERGE_TRIGGER.test(text)||(/\bpull_request(?:_target)?\b/.test(text)&&/\bclosed\b/.test(text)))&&DEPLOY.test(text)).map(e=>e.name);
}

// The repository is the one of cwd, read without inherited Git variables: no GIT_* (GIT_DIR=... from a hook or a shell,
// GIT_CONFIG_COUNT/KEY/VALUE, GIT_CONFIG_PARAMETERS) is passed (CodeRabbit on #2323). The change itself (localFiles:
// merge-base, diff, show) is read with the same isolated Git as host-session's review diff (ISOLATED_GIT_ARGS: no
// config, attributes or excludes of the user or the system; `*.mjs -diff` in the user's attributes file made a text
// file binary and its lines unread), so both read the same change the same way. The state of the working tree
// (status, untracked files) keeps the user's excludes, so a file the user ignores is not a change.
const GIT_ROUTING=/^GIT_/i;
function git(cwd,args,raw=false,isolated=false){
 const env=isolated?isolatedGitEnv():Object.fromEntries(Object.entries(process.env).filter(([key])=>!GIT_ROUTING.test(key)));
 const p=spawnSync('git',isolated?[...ISOLATED_GIT_ARGS,...args]:args,{cwd,env,maxBuffer:256*1024*1024});
 if(p.error||p.status!==0)return {ok:false,out:null,err:String(p.stderr??p.error?.message??'').trim()};
 return {ok:true,out:raw?p.stdout:p.stdout.toString('utf8')};
}
function must(cwd,args,raw,isolated=false){const r=git(cwd,args,raw,isolated);if(!r.ok)throw Error(`git ${args[0]} failed: ${r.err.slice(0,300)}`);return r.out;}
const mustIsolated=(cwd,args)=>must(cwd,args,false,true);
const mergeBaseOf=(wt,base)=>mustIsolated(wt,['merge-base',base,'HEAD']).trim();

/** The files changed between merge-base(base, HEAD) and HEAD (or `ref`, a commit or tree), with rename detection, binary
 * and submodule marks, and the text of each added or modified file at both sides (textFacts). `paths` limits the files
 * (a part of a split review reads its own paths only). */
export function localFiles(worktree,base,ref='HEAD',{paths}={}){
 const mb=mergeBaseOf(worktree,base),files=new Map(),only=paths?['--',...paths.map(p=>`:(literal)${p}`)]:[];
 // Paths are repo-root relative: run every command from the top, also when the worktree is a subdirectory.
 const top=mustIsolated(worktree,['rev-parse','--show-toplevel']).trim();worktree=top;
 const ns=mustIsolated(worktree,['diff','--no-ext-diff','--no-color','-M','--name-status','-z',mb,ref,...only]).split('\0');
 for(let i=0;i<ns.length&&ns[i];){
  const s=ns[i++][0],a=ns[i++],b=/[RC]/.test(s)?ns[i++]:a;
  files.set(b,{path:b,status:{A:'added',M:'modified',D:'removed',R:'renamed',C:'copied'}[s]??'other',additions:0,deletions:0,binary:false,submodule:false,modeChange:false,symlink:false,addedLines:[],removedLines:[]});
 }
 const nu=mustIsolated(worktree,['diff','--no-ext-diff','--no-color','-M','--numstat','-z',mb,ref,...only]).split('\0');
 for(let i=0;i<nu.length&&nu[i];){
  const rec=nu[i++],t1=rec.indexOf('\t'),t2=rec.indexOf('\t',t1+1),a=rec.slice(0,t1),d=rec.slice(t1+1,t2),p=rec.slice(t2+1);let path=p;
  if(p==='')path=(i++,nu[i++]);
  const f=files.get(path);if(!f)continue;
  if(a==='-'||d==='-')f.binary=true;else{f.additions=Number(a);f.deletions=Number(d);}
 }
 // --no-renames keeps every raw record at 2 -z fields (a rename is already normal through its status).
 const raw=mustIsolated(worktree,['diff','--no-ext-diff','--no-color','--no-renames','--raw','-z',mb,ref,...only]).split('\0');
 for(let i=0;i<raw.length&&raw[i];i+=2){
  const m=/^:(\d+) (\d+) /.exec(raw[i]),f=files.get(raw[i+1]);if(!m||!f)continue;
  if(m[1]==='160000'||m[2]==='160000')f.submodule=true;
  if(m[1]==='120000'||m[2]==='120000')f.symlink=true;
  if(m[1]!==m[2]&&m[1]!=='000000'&&m[2]!=='000000')f.modeChange=true;
 }
 for(const f of files.values()){
  // A removed text file's lines are read too: removing a line that names authorization or a test declaration counts
  // (the same lines host-session's diff gives the Reviewer). Its status already makes the path normal.
  if(f.binary||f.submodule)continue;
  const plain=f.status==='added'||f.status==='modified';
  const lines=mustIsolated(worktree,['diff','--no-ext-diff','--no-color','--no-textconv','-U0',mb,ref,'--',`:(literal)${f.path}`]).split('\n'),body=lines.slice(Math.max(0,lines.findIndex(l=>l.startsWith('@@'))));
  f.addedLines=body.filter(l=>l.startsWith('+')).map(l=>l.slice(1));f.removedLines=body.filter(l=>l.startsWith('-')).map(l=>l.slice(1));
  if(plain)Object.assign(f,textFacts(f.status==='added'?'':mustIsolated(worktree,['show',`${mb}:${f.path}`]),mustIsolated(worktree,['show',`${ref}:${f.path}`])));
 }
 return [...files.values()];
}

/** M3 of the #2323 consultation: the paths whose committed change (merge-base(base, HEAD)..`ref`) touches authorization by
 * the same detection as risk-check's authorization field (authorizationPaths over localFiles), limited to `paths` when
 * given. host-session gives them to the review request and records them, so the Reviewer and the remediation rules get
 * what risk-check said. A failure gives [] (the diff text is still read, as before). */
export function localAuthorizationPaths(worktree,base,paths,ref='HEAD'){
 try{const only=paths?new Set(paths):null;return authorizationPaths(localFiles(worktree,base,ref,{paths}).filter(f=>!only||only.has(f.path)));}catch{return [];}
}

export function parseLightConfig(text){
 try{const c=JSON.parse(text);return c&&typeof c==='object'&&!Array.isArray(c)?c:{invalid:true};}catch{return {invalid:true};}
}

/** The config at the BASE commit (never the working tree): null only when the base tree has no such file, {invalid:true} when unreadable. */
export function localConfig(worktree,base){
 // Absence enables the light path, so it is read from the tree listing, never inferred from a failed read (fail closed).
 const l=git(worktree,['ls-tree','--full-tree','--name-only',base,'--',CONFIG_FILE]);
 if(!l.ok)return {invalid:true};
 if(!l.out.trim())return null;
 const r=git(worktree,['show',`${base}:${CONFIG_FILE}`]);
 if(!r.ok)return {invalid:true};
 return parseLightConfig(r.out);
}

/** #2179 (x2179h): whether risk-check would take the change from merge-base(base, HEAD) to `ref` (the tree review-run
 * --pre-commit tests before the Host commits it) for a light docs-only change, the one path on which it runs no test and no review. */
export function docsOnlyLight(worktree,base,ref){
 try{
  const gate=riskGate(localFiles(worktree,base,ref),localConfig(worktree,base));
  return gate.path==='light'&&gate.stats.docsOnly&&!localDeployWorkflows(worktree,base).length;
 }catch{return false;}
}
/** Reasons for the base's workflows that deploy on merge; a workflow that cannot be read counts as a deploy (fail closed). */
function localDeployWorkflows(wt,base){
 const top=git(wt,['rev-parse','--show-toplevel']);
 if(!top.ok)return ['.github/workflows: repository top is unreadable (treated as deploy on merge)'];
 const cwd=top.out.trim(),l=git(cwd,['ls-tree','--full-name','--name-only',base,'--','.github/workflows/']);
 if(!l.ok)return ['.github/workflows: unreadable at the base (treated as deploy on merge)'];
 const entries=[],bad=[];
 for(const name of l.out.split('\n').filter(Boolean)){const t=git(cwd,['show',`${base}:${name}`]);if(t.ok)entries.push({name,text:t.out});else bad.push(`${name}: unreadable at the base (treated as deploy on merge)`);}
 return [...bad,...deployWorkflows(entries).map(w=>`${w}: runs on push and deploys or releases (deploy on merge)`)];
}

const MAX_LISTED=10,MAX_READ_FILES=200,MAX_READ_BYTES=1024*1024;
// #2179: the next step for a dirty tree. A work note left by a previous session (HANDOFF.md) made resumed Agents add it
// to .git/info/exclude, which every worktree of the repository shares, or move the user's file out of the repository.
export const UNCOMMITTED_NEXT='未commitの変更がある間はlight pathを判定しない（normalのまま、testCommandも実行しない）。変更に含めるfileはcommitしてから、もう一度risk-checkを実行する。'+
 '作業メモ等の変更に含めない未追跡のfileは、消さずにworktreeの外へ移すか、このworktreeだけで無視されるdirectory（中身が`*`の1行だけの`.gitignore`を置いたdirectory）へ移す。後者のdirectoryは、merge後の`post-merge-check`が無視されたfileとして示して片付けを止めるので、中身を確かめ（残すものは外へ移し）、`--allow-ignored <そのdirectory>`を渡す。追跡済みのfileへの変更を含めない場合は、そのfile（stage済みなら`git show :<path>`の内容も）をworktreeの外へ複製してから、`git restore --source=HEAD --staged --worktree -- <path>`でHEADの内容に戻す（移すだけでは削除が、`git restore <path>`だけではstage済みの変更が未commitで残る）。動かしたfileと移した先は報告に書く。'+
 '`.git/info/exclude`はすべてのworktreeに効くので使わない。';

/** The uncommitted entries of the worktree as `XY path` (`git status`, the same check as before), or null for a clean tree. */
export function uncommittedOf(worktree){
 const fields=must(worktree,['status','--porcelain=v1','-z','--untracked-files=all']).split('\0'),entries=[];
 for(let i=0;i<fields.length;i++){
  const f=fields[i];if(!f)continue;
  entries.push(`${f.slice(0,2).trim()} ${f.slice(3)}`);
  if(/[RC]/.test(f.slice(0,2)))i++;// the source path of a rename or copy
 }
 if(!entries.length)return null;
 return {count:entries.length,listed:entries.slice(0,MAX_LISTED),next:UNCOMMITTED_NEXT};
}

/** The uncommitted lines of a dirty worktree as files (tracked changes against HEAD, untracked text files as added);
 * `unread` holds the untracked paths not read (over the limits, binary, not a regular file, unreadable). */
function pendingFiles(worktree,unread){
 const top=must(worktree,['rev-parse','--show-toplevel']).trim();
 const files=diffFiles(must(top,['diff','--no-ext-diff','--no-color','--no-textconv','--src-prefix=a/','--dst-prefix=b/','-U0','HEAD']));
 const others=must(top,['ls-files','--others','--exclude-standard','-z']).split('\0').filter(Boolean);
 for(const p of others.slice(0,MAX_READ_FILES)){
  // Not read: the gate is normal anyway, and risk-check after the commit reads it from the diff; the path is shown.
  try{
   const st=fs.lstatSync(path.join(top,p));if(!st.isFile()||st.size>MAX_READ_BYTES){unread.push(p);continue;}
   const b=fs.readFileSync(path.join(top,p));if(b.includes(0)){unread.push(p);continue;}
   files.push({path:p,addedLines:b.toString('utf8').split('\n'),removedLines:[]});
  }catch{unread.push(p);}
 }
 // Over the count limit last, so the listed paths show the files that were skipped for what they are first.
 unread.push(...others.slice(MAX_READ_FILES));
 return files;
}

/** Gate over the local diff, plus the clean-tree, deploy-on-merge and testCommand checks. */
/** `tested` (#2179, review-run --pre-commit): {tree, command, logFile} of a declared test that already passed on the tree
 * now committed at HEAD; the same testCommand is then not run a second time, and its log is the testLog. */
export function riskCheck(worktree,base,{tested}={}){
 const out={schema:'asc-risk-check/v1',worktree,base,mergeBase:null,head:null,path:'normal',review:undefined,uncommitted:undefined,authorization:undefined,config:null,reasons:[],stats:{files:0,nonTestFiles:0,nonTestLines:0,docsOnly:false},files:[],digest:null};
 try{
  out.head=must(worktree,['rev-parse','HEAD']).trim();out.mergeBase=mergeBaseOf(worktree,base);
  const dirty=uncommittedOf(worktree);
  // #2179: a dirty tree is still normal (no testCommand, never light), but the refusal names the files and the next step,
  // and the rest of the output (files, authorization, review) is still given: a refusal used to end here with files []
  // and no authorization rules, and a resumed Agent took that for "no change" and went on to the review without them.
  const dirtyReasons=dirty?[`uncommitted changes (${dirty.count} ${dirty.count===1?'entry':'entries'}: ${dirty.listed.join(', ')}${dirty.count>dirty.listed.length?`, ${dirty.count-dirty.listed.length} more`:''}); commit before risk-check, then run it again (files and digest cover merge-base..HEAD only)`]:[];
  if(dirty){out.uncommitted=dirty;out.reasons.push(...dirtyReasons);}
  const files=localFiles(worktree,base),cfg=localConfig(worktree,base),gate=riskGate(files,cfg);
  // #2161: the authorization rules for the implementer before the review; undefined (left out of the JSON) otherwise.
  // A dirty tree adds its uncommitted lines, so the rules reach a change that is not committed yet (over-inclusive).
  const unread=[];
  out.authorization=riskAuthorization(dirty?[...files,...pendingFiles(worktree,unread)]:files);
  if(unread.length)Object.assign(out.uncommitted,{notReadForAuthorization:unread.slice(0,MAX_LISTED),notReadCount:unread.length});
  // Which config decided it: absent means on by default, so a stale local base is visible in the output.
  out.config=cfg===null?'absent (on by default)':cfg.invalid||(cfg.enabled!==undefined&&typeof cfg.enabled!=='boolean')?'invalid':cfg.enabled===false?'disabled':'present';
  Object.assign(out,{reasons:[...out.reasons,...gate.reasons],stats:gate.stats,files:files.map(f=>f.path),digest:createHash('sha256').update(must(worktree,['diff','--no-ext-diff','--no-color','--no-textconv',out.mergeBase,'HEAD'],true)).digest('hex')});
  out.reasons.push(...localDeployWorkflows(worktree,base));
  // #2179: what the implementer recorded before writing (src/method-check.mjs): a record beside the decision, never a
  // reason (a reason would make the path normal). Committed changes only; left out when there is none to read.
  if(!dirty)out.method=methodRecord(worktree,base)??undefined;
  const reused=!dirty&&tested&&JSON.stringify(tested.command)===JSON.stringify(cfg?.testCommand)&&git(worktree,['rev-parse','HEAD^{tree}']).out?.trim()===tested.tree;
  if(reused&&!out.reasons.length&&!out.stats.docsOnly){out.testLog=tested.logFile;}
  else if(!dirty&&!out.reasons.length&&!out.stats.docsOnly&&Array.isArray(cfg?.testCommand)){
   // #2179: the test log goes to a file outside the worktree, not to the terminal: printed before the decision it was cut
   // off by `| head` or mixed into `2>&1`, and the decision was missed. The path is in `testLog`.
   const logDir=path.resolve(fs.mkdtempSync(path.join(os.tmpdir(),'asc-risk-check-'))),logFile=path.join(logDir,'testCommand.log'),fd=fs.openSync(logFile,'w');
   let t;try{t=spawnSync(cfg.testCommand[0],cfg.testCommand.slice(1),{cwd:worktree,stdio:['ignore',fd,fd],timeout:30*60*1000});}finally{fs.closeSync(fd);}
   // (CodeRabbit 3rd on 970122229) The command that ran, as it ran: a caller does not read the declaration again.
   out.testLog=logFile;out.testCommand=[...cfg.testCommand];
   if(t.status!==0)out.reasons.push(`testCommand failed (${t.error?t.error.message:`exit ${t.status??t.signal}`}); log: ${logFile}`);
   else{
    const h=git(worktree,['rev-parse','HEAD']),s=git(worktree,['status','--porcelain']);
    if(!h.ok||!s.ok||h.out.trim()!==out.head||s.out.trim())out.reasons.push('testCommand changed the worktree; review, commit and run risk-check again');
   }
  }
 }catch(error){out.reasons.push(error.message);}
 out.path=out.reasons.length?'normal':'light';
 if(out.path==='normal')out.review=reviewLaunch(worktree,base);
 return out;
}
/**
 * #2179 (independent review M1): the outcome of the testCommand riskCheck ran, from its result: null when it did not run
 * the test. riskCheck runs it only when no reason was found, and a failed or worktree-changing run adds a reason, so a
 * result with testLog is light exactly when the test passed (testLog is kept on success too).
 */
export const riskTestOutcome=result=>result?.testLog?(result.path==='light'?'passed':'failed'):null;

/** #2179 (C4): the whole result as a file beside the testCommand log (a new directory when there is none; not removed here,
 * like the log), for the light path, whose stdout is the one verdict line. Returns the path, or null when it cannot be
 * written (the CLI then prints the JSON as before: nothing is lost). */
export function saveResult(result){
 try{
  const dir=result.testLog?path.dirname(result.testLog):path.resolve(fs.mkdtempSync(path.join(os.tmpdir(),'asc-risk-check-'))),file=path.resolve(dir,'risk-check.json'); // absolute even with a relative TMPDIR: the path is read from another cwd
  fs.writeFileSync(file,JSON.stringify(result)+'\n',{mode:0o600});return file;
 }catch{return null;}
}

/** #2179: the first line of the CLI's stdout: the decision and the next step, before the JSON (which starts on line 2). */
export function verdictLine(r,jsonFile){
 // #2179: the record comes before the pointer to the JSON: the path of the saved JSON stays the end of the line.
 const method=r.method?`${methodLine(r.method)} `:'';
 if(r.uncommitted)return `ASC risk-check: uncommitted changes (${r.uncommitted.count}) — commit them, then run risk-check again; this result is not the decision. JSONは2行目以降。`;
 if(r.path==='light')return `ASC risk-check: path=light head=${String(r.head).slice(0,9)} digest=${r.digest} — 独立レビューは省ける。次: 自己確認をして、PRに\`ASC path=light\`の1行を残す（light-path.md）。${method}${jsonFile?`全結果のJSON: ${jsonFile}`:'JSONは2行目以降。'}`;
 return `ASC risk-check: path=normal — 独立レビューを行う（手順はJSONの\`review\`）。理由: ${String(r.reasons[0]??'(none)').replace(/\s+/g,' ').slice(0,200)}${r.reasons.length>1?` ほか${r.reasons.length-1}件`:''}。${method}JSONは2行目以降。`;
}

// #2179: how to launch the independent review, where it is needed. On Claude Code the first launch of the distributed
// reviewer subagent was refused by the edit-context hook in every review trial, because the request had not been prepared
// by host-session claude-subagent. Named here, after the gate, the step comes before the launch; the hook is unchanged.
// One line right after path (before the authorization rules, whose long guidance lines pushed it past a `| head -15`).
// The v0.5.358 trials read this line and still started the subagent before preparing (6/7), ran route 1 under the
// shell's `timeout` (absent on macOS), without --model or into a fixed /tmp directory left by an earlier run (EEXIST),
// and gave the subagent /tmp/... where prepare had printed /private/tmp/...: numbered steps, a numbered --model line and a new
// output directory each run. #2260: the model is decided by host-session (a reviewer opus found a decimal-percent
// rounding bug 3/3 that sonnet found 0/3, and parents still chose sonnet), so the line no longer asks for --model.
// #2179 (v0.5.383): with the subagent steps here, 3/3 trials prepared or tried route 2 before route 1 and then switched
// (one passed --prompt, one an empty request); another piped the launch through `tail` and lost an inline
// `$(mktemp -d)/review`. So route 1 only, as one command that keeps the directory and reads the result; the route 2
// steps are in the failure.action of the two causes that allow it (host-session.mjs).
// #2179 (v0.5.417, 36 trials): what the request holds and the rules of the launch, in a few sentences after the command.
// They used to come twice and late: the stderr paragraph of review.md「独立レビューと提出」 beside this field, and the
// request block the hook gave with the review's result (no parent of 18 launched again after it). Here they come once,
// before the launch, also on a Host without hooks. The Reviewer's rules and the diff are added by host-session, so the
// request names neither. The rule ledger holds each sentence (test_rule_ledger).
// #2179 (first-review convergence): parents passed a summary, and Reviewers wrote "without the original I cannot tell
// whether the requirement reaches this" and still gave Medium; 5 or 6 of 9 initial Mediums answered an uncertain point the
// parent had listed untreated (2 were "no test for the behaviour the request asked to check"). So the original text
// itself, and each uncertain point with what the parent did about it (a test, or a decision with its basis); a point
// that cannot be checked is still written, so the Reviewer keeps the lead.
export const REVIEW_REQUEST_BRIEF='依頼（request.md）に書くのは、元要求の原文（Issue・依頼の本文を要約せずそのまま貼る。長ければ該当節と所在。受入条件・適用するproject規約の所在も。要約と原文が食い違えば原文に従うと添える）、対象（worktree・base・完全HEAD）、実行した検証のコマンドと結果、特に確かめてほしい不確実な点だけ。'+
 '不確実な点は依頼の前に、testにして確かめるか、処置（例：要求が定めないので既存の振る舞いのまま）と根拠を決め、「点・処置・根拠」で書く。確かめられない点はそう書いて残す。'+
 '差分とReviewer向けの規則は`host-session`が付けるので貼らず、`review.md`を読む指示も書かない。依頼の欠けに後で気づいたら、その結果を使わず、依頼を直して起動し直す。'+
 '独立レビューは現在のHostの新規Contextで行い（既定は1系統）、実装の会話履歴・自己評価は渡さない（Codexで`fork_turns`を選べる場合は`none`）。読取りの制限は`host-session`が起動設定で付ける（依頼文の「読取り専用」で代えない）。独立性はContextで確保し、レビュー用のworktree・snapshotは作らない。'+
 '起動が失敗したら独立レビューは未完了：失敗の出力の対処に従い、自己確認や別Hostへの切替えで代えない。指摘の是正と再確認は、結果の判定行の直前の「ASCの是正」の行に従う。';
// The CLI, worktree and base as nextCommand shows them (#2179: the managed runtime's launcher; single quotes on POSIX).
export function reviewLaunch(worktree,base,{packageRoot,platform=process.platform}={}){
 const q=x=>shellArg(x,platform),cli=q(ascCli(packageRoot)),wt=q(path.resolve(worktree));base=q(base);
 // #2179 (integration): review-run first: it builds the request (the original verbatim), runs the test, launches and summarizes in one call.
 return `独立レビューが要る（経路：${skillFile('skills/asc/references/review.md',packageRoot)}#独立レビューの経路を選ぶ）。Claude Codeでは\`node ${cli} review-run ${wt} --base ${base}\``+
  '（元要求の原文は会話の記録から取り込むので引数を足さない。本文が会話に無いIssueだけ--issue <N>。test・起動も行う）。使えなければ1回の呼出しで依頼を"$D/request.md"に書き、起動して結果を読む（固定の/tmp名を使わない）：'+
  `\`D=$(mktemp -d); <依頼を"$D/request.md"へ書く>; node ${cli} host-session claude ${wt} --name '<Issue> 独立レビュー' --diff-base ${base} --prompt-file "$D/request.md" --output-dir "$D/review" && cat "$D/review/result.txt"\``+
  '（出力の最後の行にも結果とstatus.jsonのpathが出る。モデルはASCが決めるので`--model`は付けない。待機の上限は`--timeout-ms`で指定し、外部の`timeout`で包まない）。'+
  REVIEW_REQUEST_BRIEF+
  '`host-session claude-subagent`とasc-independent-reviewerは、この起動が`unsupported-version`か`authentication`で失敗したときだけ、その失敗の出力の手順で使う。';
}
