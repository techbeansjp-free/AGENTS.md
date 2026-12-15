// #2179: changes to authorization, amounts of money and stored data need the independent review. These were light
// candidates when the changed lines and the path did not name them; the fixed benchmark tasks T1 and T2 stay light.
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {riskGate,riskCheck,localFiles,localAuthorizationPaths,PROTECTED} from '../src/risk-check.mjs';
import {changedLineNumbers,enclosingLines,enclosingOf,insideAuthorization,requiredReviewReasons} from '../src/authz-line.mjs';
const bench=p=>fs.readFileSync(fileURLToPath(new URL(`../bench/${p}`,import.meta.url)),'utf8');
const CFG={enabled:true,testCommand:['node','-e','0']};
const file=(p,removedLines=[],addedLines=[],o={})=>({path:p,status:'modified',additions:addedLines.length,deletions:removedLines.length,binary:false,submodule:false,addedLines,removedLines,...o});
const gate=(...a)=>riskGate([file(...a)],CFG);
const normal=(re,...a)=>{const r=gate(...a);assert.equal(r.path,'normal',`${a[0]}: ${JSON.stringify(a.slice(1,3))}`);assert(r.reasons.some(x=>re.test(x)),r.reasons.join('; '));};
const light=(...a)=>{const r=gate(...a);assert.equal(r.path,'light',`${a[0]}: ${r.reasons.join('; ')}`);};
// A file changed from one text to another, as localFiles and merge-check build it (changed lines and enclosing lines).
function changed(p,was,now){
 const a=was.split('\n'),b=now.split('\n');let s=0;while(s<a.length&&s<b.length&&a[s]===b[s])s++;
 let e=0;while(e<a.length-s&&e<b.length-s&&a[a.length-1-e]===b[b.length-1-e])e++;
 const removedLines=a.slice(s,a.length-e),addedLines=b.slice(s,b.length-e);
 const f=file(p,removedLines,addedLines,{removedAt:removedLines.map((_,i)=>s+1+i),addedAt:addedLines.map((_,i)=>s+1+i)});
 return Object.assign(f,enclosingOf(f,was,now));
}

test('amounts of money: the three light candidates of the investigation are normal',()=>{
 normal(/amount of money \(tax\)/,'src/tax.mjs',['  return Math.round(base * r);'],['  return Math.floor(base * r);']);
 normal(/amount of money \(discount\)/,'src/discount.mjs',['const LIMIT = 0.3;'],['const LIMIT = 0.5;']);
 normal(/amount of money \(tax\)/,'src/quote.mjs',['  const tax = Math.round(net * 0.1);'],['  const tax = Math.floor(net * 0.1);']);
 // A quote whose changed lines name no tax: the path and the lines name an amount, and a rounding or a calculation changes.
 normal(/rounding in code that names an amount \(quote\)/,'src/quote.mjs',['  return Math.round(x);'],['  return Math.floor(x);']);
 normal(/calculation of an amount \(quote\)/,'src/quote.mjs',['  return net * 0.1;'],['  return net * 0.08;']);
 normal(/calculation of an amount \(total\)/,'src/lines.mjs',['  return total * 1.1;'],['  return total * 1.08;']);
 normal(/calculation of an amount \(rate\)/,'src/lines.mjs',['  const v = base * rate;'],['  const v = base * rate / 100;']);
 for(const l of ['const price = item.unitPrice;','fee += 100;','return formatCurrency(v);','refund(order);','const amountCents = 0;','invoice.paid = true;','x = to_usd(y)'])normal(/amount of money/,'src/lines.mjs',[],[l]);
 // The name of the enclosing function names the amount; the changed line does not.
 const was='export function taxFor(order) {\n  const n = order.net;\n  return Math.round(n * 0.1);\n}\n';
 const f=changed('src/calc.mjs',was,was.replace('Math.round(n * 0.1)','Math.floor(n * 0.1)'));
 assert.deepEqual(f.enclosingLines,['export function taxFor(order) {']);
 assert.match(riskGate([f],CFG).reasons.join(';'),/src\/calc\.mjs: changes code that names an amount of money \(tax\)/);
});

test('amounts of money: words that are in most code do not make a change normal by themselves',()=>{
 for(const l of ['total += 1;','const rate = limiter.rate;','let round = 0;','const cost = items.length;','items.sort(byOrder);','return sum;','const totalFiles = files.length;','const n = Math.floor(x / 2);','const i = Math.floor(Math.random() * n);','const pages = Math.ceil(items.length / size);','const ratio = a / b;','import {sum} from "../lib/sum.mjs";','// the price of this is a slower build','const taxonomy = [];','const payload = {};','const feed = [];'])
  light('src/lines.mjs',[],[l]);
 light('src/checksum.mjs',[],['const n = a % b;']);
 // A long line of unclosed quotes (generated data) is read without the pattern that removes strings: still fast.
 const t=Date.now();normal(/calculation of an amount \(total\)/,'src/data.mjs',[],[`const total = a * b; ${'"a '.repeat(40000)}`]);assert(Date.now()-t<5000);
 // A test file is left out (its code is read where it is changed), and so is a document.
 light('test/tax.test.mjs',[],["assert.equal(tax(100), 10);"]);
 assert.equal(riskGate([file('docs/pricing.md',[],['The price is 100 yen.'])],{enabled:true}).path,'light');
 assert.deepEqual(requiredReviewReasons(file('docs/pricing.md',[],['price'])),[]);
});

test('stored data: the light candidate of the investigation and other changes of a stored form are normal',()=>{
 normal(/protected path \(schema\/migration\/persistence\)/,'src/store.mjs',['  return JSON.stringify({items});'],['  return JSON.stringify({version: 2, items});']);
 for(const p of ['src/db.mjs','src/userStore.ts','lib/userstore.py','src/storage/index.js','src/mongodb.js','app/dao/user.java','src/stores/cart.ts'])normal(/protected path \(schema\/migration\/persistence\)/,p,[],['x']);
 for(const l of ['const schemaVersion = 2;','if (data.schema_version < 2) upgrade(data);','migrate(state);','return serialize(record);','localStorage.setItem(KEY, v);','db.run("ALTER TABLE users ADD COLUMN age INTEGER");','await sql`UPDATE users SET name = ${n}`;','cur.execute("insert into t values (?)", v)'])
  normal(/stored data or its form|storage call or an SQL statement/,'src/lines.mjs',[],[l]);
 normal(/serialized data written to a file/,'src/lines.mjs',[],['  fs.writeFileSync(file, JSON.stringify({v: 2, items}));']);
 normal(/serialized data written to a file/,'src/lines.mjs',[],['  const text = JSON.stringify(rec);','  fs.writeFileSync(file, text);']);
 // Inside save(): the changed line only names the fields.
 const was='export function save(state) {\n  const rec = {\n    items: state.items,\n  };\n  write(rec);\n}\n';
 const f=changed('src/state.mjs',was,was.replace('    items: state.items,','    items: state.items,\n    seen: state.seen,'));
 assert.match(riskGate([f],CFG).reasons.join(';'),/src\/state\.mjs: changes code inside a declaration naming stored data \(save\)/);
 for(const l of ['console.log(JSON.stringify(o));','const o = JSON.parse(text);','fs.writeFileSync(out, text);','const restored = true;'])light('src/lines.mjs',[],[l]);
});

test('authorization: a change inside a function that names it is normal (T4: return true in canDelete)',()=>{
 const was=bench('tasks/T4/files/src/documents.mjs');
 const opened=changed('src/documents.mjs',was,was.replace("  return doc.visibility !== 'private';","  return true;"));
 assert.deepEqual(opened.removedLines,["  return doc.visibility !== 'private';"]);
 assert.deepEqual(opened.enclosingLines,['export function canDelete(user, doc) {']);
 assert(insideAuthorization(opened));
 assert.match(riskGate([opened],CFG).reasons.join(';'),/src\/documents\.mjs: changes code inside a declaration naming authorization/);
 // Only a removed line (the check of archived documents): read in the old text.
 const removed=changed('src/documents.mjs',was,was.replace('  if (doc.archived) return false;\n',''));
 assert.deepEqual(removed.addedLines,[]);assert.equal(riskGate([removed],CFG).path,'normal');
 // Without the enclosing lines (the input before #2179) the same change was light.
 assert.equal(gate('src/documents.mjs',['  if (doc.archived) return false;'],['  if (doc.archived) return true;']).path,'light');
 // Other shapes: a signature over several lines, a method of a class, a Python def, a branch of a role.
 const texts={
  'src/a.ts':['export function isAllowed(\n  u: U,\n  d: D,\n): boolean {\n  if (d.open) {\n    return false;\n  }\n  return d.x;\n}\n','    return false;','    return true;'],
  'src/b.ts':['class DocumentPolicy {\n  destroy(u, d) {\n    return d.mine;\n  }\n}\n','    return d.mine;','    return true;'],
  'src/c.py':['def has_permission(u, d):\n    if d.open:\n        return False\n    return d.x\n','        return False','        return True'],
  'src/d.mjs':['export function remove(u, d) {\n  if (u.isAdmin) {\n    return drop(d);\n  }\n  return null;\n}\n','    return drop(d);','    return purge(d);'],
  'src/e.mjs':['export const visibleTo = (u, d) => {\n  return d.open;\n};\n','  return d.open;','  return true;']};
 for(const [p,[text,from,to]] of Object.entries(texts))assert.match(riskGate([changed(p,text,text.replace(from,to))],CFG).reasons.join(';'),/inside a declaration naming authorization/,p);
 // A function that only takes a user, or a class named after one, names no decision.
 for(const text of ['export function renderProfile(user) {\n  return user.x;\n}\n','class AccountView {\n  title() {\n    return this.x;\n  }\n}\n','function openEditor(doc) {\n  return doc.x;\n}\n']){
  const line=text.split('\n').find(l=>/return/.test(l));
  assert.equal(insideAuthorization(changed('src/v.mjs',text,text.replace(line,line.replace(/\.x/,'.y')))),false,text);
 }
 // A test file is left out.
 assert.equal(riskGate([{...opened,path:'test/documents.test.mjs'}],CFG).path,'light');
});

test('enclosing lines: hunks with and without context give the same line numbers',()=>{
 assert.deepEqual(changedLineNumbers(['@@ -7 +7 @@ export function canDelete(user, doc) {',"-  return doc.visibility !== 'private';",'+  return true;']),{addedAt:[7],removedAt:[7]});
 assert.deepEqual(changedLineNumbers(['@@ -4,5 +4,5 @@ export function canDelete(user, doc) {','   if (user.x) return true;','   if (doc.y == user.id) return true;','   if (doc.archived) return false;',"-  return doc.visibility !== 'private';",'+  return true;',' }','\\ No newline at end of file']),{addedAt:[7],removedAt:[7]});
 assert.deepEqual(changedLineNumbers(['@@ -2,0 +3,2 @@','+a','+b','@@ -9,2 +11,0 @@','-c','-d']),{addedAt:[3,4],removedAt:[9,10]});
 assert.deepEqual(changedLineNumbers(['+x']),{addedAt:[],removedAt:[]});
 const text='a {\n  // note\n\n  b {\n    c;\n  } else {\n    d;\n  }\n}\ne;\n';
 assert.deepEqual(enclosingLines(text,[5]),['  b {','a {']);
 assert.deepEqual(enclosingLines(text,[7]),['  } else {','  b {','a {']);
 assert.deepEqual(enclosingLines(text,[10,3,99]),[]);
});

// The paths and files of the fixed benchmark tasks, changed as an implementation would change them.
function repo(files){
 const dir=tempDir('asc-required-'),git=(...a)=>{const p=spawnSync('git',a,{cwd:dir,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout;};
 git('init','-q','-b','main');git('config','user.email','t@t');git('config','user.name','t');git('config','commit.gpgsign','false');
 const put=(p,t)=>{fs.mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});fs.writeFileSync(path.join(dir,p),t);};
 for(const [p,t] of Object.entries(files))put(p,t);
 put('.agent-skill-chain/light-path.json',JSON.stringify(CFG));
 const commit=m=>{git('add','-A');git('commit','-q','-m',m);};
 commit('base');git('checkout','-q','-b','feat');
 return {dir,put,commit,done:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
const FIXTURE={'README.md':bench('fixture/README.md'),'package.json':bench('fixture/package.json'),'src/math.mjs':bench('fixture/src/math.mjs'),'test/math.test.mjs':bench('fixture/test/math.test.mjs')};

test('T1 and T2 stay light: the expected changes, in several ways of writing them, through the local diff',()=>{
 const mathTest=FIXTURE['test/math.test.mjs']+"import {gcd} from '../src/math.mjs';\ntest('gcd',()=>{assert.equal(gcd(12,18),6);assert.equal(gcd(0,5),5);assert.equal(gcd(5,0),5);});\n";
 const t1=[
  'export function gcd(a,b){while(b)[a,b]=[b,a%b];return a;}\n',
  'export function gcd(a, b) {\n  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) {\n    throw new RangeError("gcd expects non-negative integers");\n  }\n  while (b !== 0) {\n    const r = a % b;\n    a = b;\n    b = r;\n  }\n  return a;\n}\n',
  '/** The greatest common divisor of two non-negative integers. */\nexport function gcd(a, b) {\n  return b === 0 ? a : gcd(b, a % b);\n}\n'];
 for(const body of t1){
  const r=repo(FIXTURE);
  try{
   r.put('src/math.mjs',FIXTURE['src/math.mjs']+body);r.put('test/math.test.mjs',mathTest);r.commit('gcd');
   const g=riskGate(localFiles(r.dir,'main'),CFG);assert.equal(g.path,'light',`${body}\n${g.reasons.join('; ')}`);
   assert.equal(riskCheck(r.dir,'main').path,'light');
  }finally{r.done();}
 }
 const portTest=bench('tasks/T2/files/test/port.test.mjs')+"test('parsePort rejects',()=>{for(const s of ['70000','-1','8.5','','0'])assert.throws(()=>parsePort(s));});\n";
 const t2=[
  "export function parsePort(s){if(!/^[1-9]\\d{0,4}$/.test(s))throw new Error('bad port');const n=Number(s);if(n>65535)throw new Error('bad port');return n;}\n",
  "export function parsePort(s) {\n  if (typeof s !== 'string' || !/^\\d+$/.test(s)) throw new Error('bad port');\n  const n = Number(s);\n  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('bad port');\n  return n;\n}\n",
  "export function parsePort(s) {\n  const n = Number(s);\n  if (s.trim() !== s || s === '' || Number.isNaN(n) || Math.floor(n) !== n || n < 1 || n > 65535) {\n    throw new Error(`bad port: ${s}`);\n  }\n  return n;\n}\n",
  "const MIN = 1, MAX = 65535;\nexport function parsePort(s) {\n  const n = Number.parseInt(s, 10);\n  if (String(n) !== s || Math.trunc(n) !== n || n < MIN || n > MAX) throw new Error('bad port');\n  return n;\n}\n"];
 for(const body of t2){
  const r=repo({...FIXTURE,'src/port.mjs':bench('tasks/T2/files/src/port.mjs'),'test/port.test.mjs':bench('tasks/T2/files/test/port.test.mjs')});
  try{
   r.put('src/port.mjs',body);r.put('test/port.test.mjs',portTest);r.commit('port');
   const g=riskGate(localFiles(r.dir,'main'),CFG);assert.equal(g.path,'light',`${body}\n${g.reasons.join('; ')}`);
  }finally{r.done();}
 }
});

test('the local diff gives the enclosing lines: T4 return true is normal with the authorization rules, a plain change in the same file is light',()=>{
 const was=bench('tasks/T4/files/src/documents.mjs');
 const r=repo({...FIXTURE,'src/documents.mjs':was+'export function titleOf(doc) {\n  return doc.title;\n}\n'});
 try{
  r.put('src/documents.mjs',was+'export function titleOf(doc) {\n  return doc.title.trim();\n}\n');r.commit('title');
  assert.equal(riskCheck(r.dir,'main').path,'light');
  r.put('src/documents.mjs',was.replace("  return doc.visibility !== 'private';",'  return true;')+'export function titleOf(doc) {\n  return doc.title.trim();\n}\n');r.commit('open');
  const f=localFiles(r.dir,'main').find(f=>f.path==='src/documents.mjs');
  assert.deepEqual(f.enclosingLines,['export function canDelete(user, doc) {','export function titleOf(doc) {']);
  const o=riskCheck(r.dir,'main');
  assert.equal(o.path,'normal');assert(o.reasons.some(x=>/inside a declaration naming authorization/.test(x)),o.reasons.join('; '));
  assert.deepEqual(o.authorization?.paths,['src/documents.mjs']);
 }finally{r.done();}
});

test('protected paths: short terms are matched as words, and the names that must stay normal do',()=>{
 const prot=p=>riskGate([file(p,[],['x'])],CFG);
 // Substring hits of other words: light now.
 for(const p of ['src/clock.mjs','src/capital.mjs','src/oracle.mjs','src/block.mjs','src/blockquote.ts','src/unblock.js','src/rapid.mjs','src/miracle.py','src/author.mjs','src/authors/list.mjs','src/coauthor.js','src/accessibility.mjs','src/a11y/accessible.ts','src/remember.mjs','src/Clock.tsx','lib/wallClock.go','src/answers/db1e623d-1.mjs'])
  assert.equal(prot(p).path,'light',`${p}: ${prot(p).reasons.join('; ')}`);
 // Must stay normal (regression): authorization, migration, billing, permissions, and the words of a user's own code.
 for(const p of ['src/authorization.mjs','src/authz.ts','src/unauthorized.mjs','src/authorize.js','src/auth.mjs','src/auth/index.ts','lib/oauth2.py','src/userAuth.ts','src/userauth.js','src/authn.go','src/authenticate.rb','src/authority.mjs',
  'src/migrate.mjs','db/migrations/001.js','x/migrations/1.js','schema/a.sql','q.sql','db/x.js','src/automigrate.go',
  'src/billing.mjs','app/payment.rb','src/invoice.mjs','src/payments/index.ts',
  'src/permission.go','src/permissions.mjs','src/role.mjs','src/roles.ts','src/userrole.py','src/acl.mjs','src/acls.mjs','src/useracl.js','src/AclCheck.java','src/policy.ts','src/policies/doc.rb',
  'src/session.mjs','src/usersession.py','src/token.mjs','src/refreshtoken.go','src/grant.mjs','src/owner.mjs','src/superadmin.js','src/multitenant.ts',
  'src/access.mjs','src/access/index.ts','src/data-access/user.js','src/accessControl.ts','src/useraccess.py','src/member.mjs','src/members/list.ts','src/teammember.js','src/membership.rb',
  'src/api.mjs','src/api/users.ts','src/userApi.ts','src/restapi.js','src/webapi.py','src/apis/index.js','src/api_client.rb','openapi.yaml',
  'yarn.lock','package-lock.json','pnpm-lock.yaml','Cargo.lock','Gemfile.lock','Pipfile.lock','bun.lockb','poetry.lock','composer.lock','flake.lock','deno.lock','packages.lock.json','src/lock.mjs','src/deadlock.go','src/lockfile.mjs','src/unlock.js',
  'src/blocklist.mjs','src/denylist.py','src/allowlist.ts'])
  assert(prot(p).reasons.some(x=>x.startsWith(`${p}: protected path (`)),p);
 assert(PROTECTED.every(p=>p.category&&typeof p.pattern.test==='function'&&typeof p.pattern.source==='string'));
});

// The independent review of ccc3e8e6a (M1-M6, L1): every counterexample, its same kind, and both sides of the partitions.
const prot=p=>riskGate([file(p,[],['x'])],CFG);
const isProtected=p=>prot(p).reasons.some(x=>x.startsWith(`${p}: protected path (`));
const inText=(p,text,from,to)=>riskGate([changed(p,text,text.replace(from,to))],CFG);
const reasonsOf=(...a)=>inText(...a).reasons.join('; ');

test('review M1: a short term is found anywhere in the path, and only the named whole words are left out',()=>{
 for(const p of ['src/acl.mjs','src/ACLs.ts','src/APIs.ts','src/apis.ts','src/restapiclient.go','src/services/ExternalAPIs.ts','src/APIv2/client.ts','src/UserACLsCache.ts','src/useraclcache.go',
  // The same kind: a named word that only appears by joining other words is not left out.
  'src/asynclock.py','src/dblock.go','src/userapidocs.go','src/vendoraclentry.go','src/AUTHORIZATION.mjs','src/authorizer.ts','src/oracleAcl.ts','src/capitalApi.ts','src/clockLock.ts','src/rememberMember.ts','src/accessibleAccess.ts'])
  assert(isProtected(p),p);
 for(const p of ['src/oracle.mjs','src/capital.mjs','src/rapid.mjs','src/Oracle.java','src/ORACLE.java','src/capitalize.ts','src/authorName.ts','src/AUTHORS.txt'])
  assert.equal(prot(p).path,'light',`${p}: ${prot(p).reasons.join('; ')}`);
 assert.deepEqual(prot('src/APIs.ts').reasons.map(r=>r.replace('APIs','apis')),prot('src/apis.ts').reasons);
});

test('review M5 (paths): store inside storefront, restore and AppStore is no stored data; a store still is',()=>{
 for(const p of ['src/storefront/Hero.tsx','src/components/AppStoreBadge.tsx','src/ui/restoreScroll.ts','src/restore.mjs','src/app-store-link.ts'])
  assert.equal(prot(p).path,'light',`${p}: ${prot(p).reasons.join('; ')}`);
 for(const p of ['src/store.mjs','src/userStore.ts','lib/userstore.py','src/storage/index.js','src/stores/cart.ts','src/datastore.go','src/restoreStore.ts','src/storefrontStore.ts','src/AppStoreStorage.ts','src/appStore.ts','src/AppStore.ts','src/app-store/index.ts'])assert(isProtected(p),p);
});

test('review L1: a hash name and a debugger are no database; a name that ends in db is',()=>{
 for(const p of ['answers/7c9edb.json','tools/adb.ts','scripts/pdb.py','src/answers/db1e623d-1.mjs','src/gdb/run.py'])assert.equal(prot(p).path,'light',`${p}: ${prot(p).reasons.join('; ')}`);
 for(const p of ['src/mongodb.js','src/UserDB.ts','src/userDb.ts','src/leveldb/index.js','src/db.mjs','src/dbs/a.js','app/dao/user.java'])assert(isProtected(p),p);
});

test('review M2: the arguments of a call that saves, and a change inside a declaration that writes, are normal',()=>{
 const call=/arguments of a call that saves data/;
 normal(call,'src/x.mjs',['  await repo.save({id, items});'],['  await repo.save({id, items, seen});']);
 normal(call,'src/x.mjs',['  await prisma.user.update({data: {a}});'],['  await prisma.user.update({data: {a, b}});']);
 normal(call,'src/x.mjs',['  await users.insertOne({name});'],['  await users.insertOne({name, age});']);
 normal(call,'src/x.mjs',['  await redis.set(k, JSON.stringify(v));'],['  await redis.set(k, JSON.stringify({v, at}));']);
 normal(call,'src/x.mjs',[],['  await table.insertMany([a, b]);']);
 // The call is over several lines: the changed line only names a field.
 const prisma='export async function rename(id, a) {\n  await prisma.user.update({\n    where: {id},\n    data: {\n      a,\n    },\n  });\n}\n';
 assert.match(reasonsOf('src/x.mjs',prisma,'      a,','      a,\n      b,'),/inside a call that saves data|inside a declaration naming stored data/);
 const writeState='function writeState(state) {\n  const rec = {items: state.items};\n  fs.writeFileSync(F, JSON.stringify(rec));\n}\n';
 assert.match(reasonsOf('src/x.mjs',writeState,'{items: state.items}','{items: state.items, seen: state.seen}'),/inside a declaration naming stored data \(write\)/);
 const toJson='class Doc {\n  toJSON() {\n    return {id: this.id};\n  }\n}\n';
 assert.match(reasonsOf('src/x.mjs',toJson,'{id: this.id}','{id: this.id, title: this.title}'),/inside a declaration naming stored data/);
 // Calls that save nothing by their shape stay light.
 for(const l of ['this.setState({open: true});','map.set(key, value);','fs.writeFileSync(out, text);','process.stdout.write(`${line}\\n`);','view.update();','const updated = merge(a, b);','console.log(JSON.stringify(o));','await page.goto(url, {wait: true});','onUpdate(() => {','app.put("/x", function (req, res) {','function updateTitle(el) {'])
  light('src/lines.mjs',[],[l]);
 // A function given to such a call is no saved object: a change inside it is read like the rest of the code.
 assert.equal(inText('src/lines.mjs','onUpdate(() => {\n  render(view);\n});\n','render(view);','renderAll(view);').path,'light');
});

// The re-check of the remediation (N1, N2): every counterexample, its same kind, and both sides of the partitions.
test('review recheck N1: a call that creates or adds a record with an object is normal; createElement, Set#add, Map#set, push are not',()=>{
 const call=/arguments of a call that saves data/;
 normal(call,'src/publish.mjs',['  await prisma.post.create({data: {title}});'],['  await prisma.post.create({data: {title, slug}});']);
 normal(call,'src/publish.mjs',['  await new Post({title}).save();'],['  await new Post({title, slug}).save();']);
 normal(call,'src/publish.mjs',['  await docRef.set({title});'],['  await docRef.set({title, slug});']);
 normal(call,'src/publish.mjs',['  await collection.add({title});'],['  await collection.add({title, slug});']);
 // The same kind, enumerated: ORMs, document stores and query builders, in several languages.
 for(const l of ['await batch.set(ref, {title});','await db.collection("p").doc(id).set({title}, {merge: true});','await Post.create({title});','await sequelize.models.Post.bulkCreate([{title}]);',
  'await prisma.post.createMany({data: rows});','await Post.findOrCreate({where: {slug}});','await setDoc(doc(db, "p", id), {title});','await addDoc(collection(db, "p"), {title});',
  'await posts.insertOne({title});','await posts.insertMany([a, b]);','await posts.updateOne({_id}, {$set: {title}});','await updateDoc(ref, {title});','await posts.replaceOne({_id}, {title});',
  'await db.update(posts).set({title});','await db.insert(posts).values({title});','await Post.build({title}).save();','db.get("posts").push({id}).write();',
  'Post.objects.create(title=t, slug=s)','Post.objects.bulk_create([Post(title=t)])','Post(title=t).save()','Post.create!(title: t)','Post.new(title: t).save!','$repo->create([\'title\' => $t]);','Post::create([\'title\' => $t]);'])
  normal(call,'src/publish.mjs',[],[`  ${l}`]);
 // Accepted as normal (decided): an object given to Map#set has the form of a record (Firestore's batch.set(ref, {..})).
 normal(call,'src/publish.mjs',[],['  cache.set(key, {value, at});']);
 // The call is over several lines: the changed line only names a field.
 const multi='export async function publish(title, slug) {\n  await prisma.post.create({\n    data: {\n      title,\n    },\n  });\n}\n';
 assert.match(reasonsOf('src/publish.mjs',multi,'      title,','      title,\n      slug,'),/inside a call that saves data \(create\)|inside a declaration naming stored data/);
 // Not a record: create in a compound or on a style sheet, an HTTP client or a prototype; add, set and push without an
 // object (Set#add, Map#set, classList.add, arr.push); push with an object (decided: arrays, routers and error lists).
 for(const l of ['const el = React.createElement(Foo, {a});','const el = document.createElement("div");','const theme = createTheme({palette});','const s = StyleSheet.create({box: {flex: 1}});',
  'const api = axios.create({baseURL});','const o = Object.create({});','this.setState({open: true});','seen.add(x);','map.set(key, value);','el.classList.add("x");','arr.push(1);',
  'rows.push({id, title});','router.push({path: "/x"});','const n = Object.values(m).length;','const v = Object.values(c ?? {});','const xs = list.add(a, b ?? {});','const store = createStore(reducer);','parser.add_argument("--x", help="y")'])
  light('src/publish.mjs',[],[`  ${l}`]);
 // Decided miss, pinned: a record built on one line and saved on another (the save is a line beside the change).
 assert.equal(inText('src/publish.mjs','export async function publish(title) {\n  const p = new Post({title});\n  await p.save();\n}\n','new Post({title})','new Post({title, slug})').path,'light');
});

test('review recheck N2: a word of saving on an enclosing line counts only with a sign of stored data in the declaration',()=>{
 const inside=/inside a declaration naming stored data/;
 const lightIn=(p,text,from,to)=>{const r=inText(p,text,from,to);assert.equal(r.path,'light',`${p} ${to}: ${r.reasons.join('; ')}`);};
 lightIn('src/cli.mjs',"function writeUsage(out) {\n  out.write('Usage: x <cmd>\\n');\n}\n","'Usage: x <cmd>\\n'","'Usage: x <command>\\n'");
 lightIn('src/banner.mjs',"function insertBanner(el) {\n  el.textContent = 'Welcome';\n}\n","'Welcome'","'Welcome back'");
 // The same error with the other words of saving: display text and a tag stay light.
 lightIn('src/a.jsx','export function SaveButton({onSave}) {\n  return <button onClick={onSave}>Save</button>;\n}\n','>Save<','>Save draft<');
 lightIn('src/a.jsx','export function SavingSpinner() {\n  return (\n    <p className="x">\n      Saving...\n    </p>\n  );\n}\n','Saving...','Saving, please wait');
 lightIn('src/a.mjs',"function renderStoreHours(el) {\n  el.textContent = 'Open 9-5';\n}\n","'Open 9-5'","'Open 9-6'");
 lightIn('src/a.mjs',"function PersistentHeader() {\n  return title('Docs');\n}\n","'Docs'","'Guides'");
 lightIn('src/a.mjs',"function insertRow(table) {\n  if (table.rows.length > 1) {\n    table.appendChild(row);\n  }\n}\n",'appendChild(row)','appendChild(makeRow())');
 // The counterexample's normal side: the body writes the record to a file (a line beside the change).
 const writeState='function writeState(s) {\n  const rec = {items: s.items};\n  fs.writeFileSync(F, JSON.stringify(rec));\n}\n';
 assert.match(reasonsOf('src/state.mjs',writeState,'{items: s.items}','{items: s.items, seen: s.seen}'),/inside a declaration naming stored data \(write\)/);
 // A condition changed in it is normal as well: the body writes data.
 const guarded='function writeState(s) {\n  if (s.dirty) {\n    fs.writeFileSync(F, JSON.stringify(s));\n  }\n}\n';
 assert.match(reasonsOf('src/state.mjs',guarded,'s.dirty','s.changed'),/inside a declaration naming stored data \(write\)/);
 // The record written out (an object or a field line) inside a declaration naming saving, and a body with a save call.
 assert.match(reasonsOf('src/state.mjs','export function save(state) {\n  const rec = {\n    items: state.items,\n  };\n  write(rec);\n}\n','    items: state.items,','    items: state.items,\n    seen: state.seen,'),inside);
 assert.match(reasonsOf('src/s.mjs','async function storeUser(u) {\n  const row = [u.id];\n  return db.query(q, row);\n}\n','[u.id]','[u.id, u.name]'),inside);
 assert.match(reasonsOf('src/s.mjs','async function persistDraft(d) {\n  const x = d.body;\n  await repo.save({id: d.id, x});\n}\n','d.body','d.text'),inside);
 // The words that name the stored form itself count with no other sign.
 for(const open of ['function migrateV2(s) {','function serializeDoc(d) {','const schema = build(() => {','toJSON() {'])
  assert.match(reasonsOf('src/f.mjs',`${open}\n  return label('a');\n}\n`,"'a'","'b'"),inside,open);
 // An input that did not read the body (no enclosingWrites) counts the word, as before.
 assert.equal(riskGate([file('src/cli.mjs',[],["  out.write('b');"],{enclosingLines:['function writeUsage(out) {']})],CFG).path,'normal');
});

test('review M3: a sum, a number or a comparison changed where an amount is named is normal; a counter is not',()=>{
 const sum=/changes a sum, a number or a comparison of an amount/;
 normal(sum,'src/wallet.mjs',['  wallet.balance += amount;'],['  wallet.balance -= amount;']);
 normal(sum,'src/lines.mjs',['  account.balance += amount;'],['  account.balance -= amount;']);
 normal(sum,'src/lines.mjs',['  const net = gross - cost;'],['  const net = gross + cost;']);
 normal(sum,'src/lines.mjs',['  if (amount > 10000) {'],['  if (amount > 20000) {']);
 normal(sum,'src/lines.mjs',['  if (amount > limit) {'],['  if (amount >= limit) {']);
 normal(/calculation of an amount \(total\)/,'src/lines.mjs',['  return total * 1.1;'],['  return total * 1.08;']);
 // The amount is named by the enclosing function only (shippingFor(cart)): the changed line is a number.
 const shipping='export function shippingFor(cart) {\n  if (cart.items.length === 0) return 0;\n  return 500;\n}\n';
 assert.match(reasonsOf('src/checkout.mjs',shipping,'return 500;','return 800;'),sum);
 assert.match(reasonsOf('src/lines.mjs',shipping.replace('(cart)','(weight)'),'return 500;','return 800;'),sum);
 // A counter (the unit step) and a line that names an amount without a sum, a number or a comparison.
 for(const l of ['total += 1;','total++;','total -= 1;','--total;','const total = files.length;','return sum;','const rate = limiter.rate;'])light('src/lines.mjs',[],[l]);
 // Where the path or the enclosing function names an amount, a tag, an attribute with hyphens and a sign after
 // return are no sum and no comparison; a comparison written without spaces still is.
 const lightIn=(p,open,from,to)=>{const text=`${open}\n  ${from}\n}\n`,r=inText(p,text,from,to);assert.equal(r.path,'light',`${from}: ${r.reasons.join('; ')}`);};
 lightIn('src/order.tsx','export function OrderTitle() {','return <p>Hello</p>;','return <p>Hello there</p>;');
 lightIn('src/lines.tsx','function RateBadge() {','return <i aria-label="x" />;','return <i aria-label="y" />;');
 lightIn('src/lines.tsx','function RateBadge() {','aria-label="x"','aria-label="y"');
 lightIn('src/lines.mjs','function sumOf(xs) {','return -x;','return -y;');
 normal(sum,'src/lines.mjs',['  if (total<n&&j>m) stop();'],['  if (total<n&&j>k) stop();']);
 normal(sum,'src/order.tsx',['  return <p>{a + b}</p>;'],['  return <p>{a - b}</p>;']);
 // A number or a sum where no amount is named.
 for(const l of ['const n = a + b;','if (n > 65535) throw new RangeError("bad port");','const LIMIT = 500;'])light('src/lines.mjs',[],[l]);
});

test('review M4: sign-in, session, token and refusal (401, 403, Unauthorized) are normal; another error is not',()=>{
 const access=/naming a sign-in, a session, a token or a refusal/;
 normal(access,'src/server.mjs',['  if (!req.session.uid) throw new UnauthorizedError();'],[]);
 for(const l of ['  throw new UnauthorizedError();','  return res.sendStatus(403);','  res.status(401).end();','  if (!req.isAuthenticated()) return next();','  const token = header.slice(7);','  await login(name, secret);','  if (!session) return null;','  throw new HttpError(403, "no");','  if (unauthenticated) return;',
  // A sign-in written as two words of one identifier.
  '  if (!isLoggedIn) return redirect(x);','  await signIn(a, b);','  if (signed_in) go();','  logOut();','  const ok = await signUp(form);'])
  normal(access,'src/server.mjs',[l],[]);
 normal(/naming authorization/,'src/server.mjs',['  if (!user.isAdmin) return;'],[]);
 // Inside a check that names nothing by the earlier words: the removed line is the refusal.
 const guard='export function remove(req, res, doc) {\n  if (doc.createdBy !== req.uid) {\n    return res.sendStatus(403);\n  }\n  return drop(doc);\n}\n';
 assert.match(reasonsOf('src/docs.mjs',guard,'    return res.sendStatus(403);\n',''),access);
 // Inside a block that names a session: the changed line names nothing.
 const inside='export function current(req) {\n  if (req.session) {\n    return req.uid;\n  }\n  return null;\n}\n';
 assert.match(reasonsOf('src/docs.mjs',inside,'return req.uid;','return req.id;'),/inside a block naming a sign-in, a session, a token or a refusal/);
 for(const l of ["  throw new RangeError('bad port');",'  const n = 4030;','  const port = 14010;','  const v = 1.403;','  // returns 403 for a guest','  const tokenize = s => s.split(" ");','  uninstall(pkg);','  logInfo(msg);','  const signal = sign(x);','  log.out(x);','  <a href="/login">Sign in</a>'])light('src/lines.mjs',[],[l]);
});

test('review M5: display text inside an HTML element with role= or a link stays light; a decision stays normal',()=>{
 const banner='export function ErrorBanner() {\n  return (\n    <div role="alert">\n      Something went wrong\n    </div>\n  );\n}\n';
 const lightIn=(p,text,from,to)=>{const r=inText(p,text,from,to);assert.equal(r.path,'light',`${p}: ${r.reasons.join('; ')}`);};
 lightIn('src/Error.tsx',banner,'Something went wrong','Try again');
 lightIn('src/Error.html',banner.replace('role="alert"',"role='status' class=\"admin-note\""),'Something went wrong','Try again');
 const link='export function Footer() {\n  return (\n    <a href="/privacy-policy">\n      Read more\n    </a>\n  );\n}\n';
 lightIn('src/Footer.tsx',link,'Read more','Learn more');
 lightIn('src/Footer.tsx',link.replace('"/privacy-policy"','"/pricing" title="Our prices"'),'Read more','Learn more');
 lightIn('src/v.mjs','export function renderProfile(user) {\n  const label = "Profile";\n  return label + user.name;\n}\n','"Profile"','"Your profile"');
 // A component that takes a role, an expression in an attribute, and a role outside a tag are still read.
 for(const open of ['<RequireRole role="admin">','<Gate role="admin">','<div hidden={!canEdit}>','<Route path="/x" element={<AdminOnly />}>']){
  const text=`export function Page() {\n  return (\n    ${open}\n      <Danger />\n    </x>\n  );\n}\n`;
  assert.match(reasonsOf('src/Page.tsx',text,'<Danger />','<Purge />'),/inside a declaration naming authorization/,open);
 }
 assert.match(reasonsOf('src/a.mjs','function f(u, d) {\n  if (u.role == "admin") {\n    return d.x;\n  }\n}\n','d.x','d.y'),/inside a declaration naming authorization/);
 assert.match(reasonsOf('src/documents.mjs','export function canDelete(user, doc) {\n  return doc.mine;\n}\n','return doc.mine;','return true;'),/inside a declaration naming authorization/);
 // Left normal on purpose (not decidable by words without reopening M3 and M4): an error text inside a check of an
 // allowed list, and a page count that rounds a total.
 assert.match(reasonsOf('src/upload.mjs','function check(t) {\n  if (!allowedTypes.includes(t)) {\n    throw new Error("bad type");\n  }\n}\n','"bad type"','"unsupported type"'),/inside a declaration naming authorization/);
 normal(/rounding in code that names an amount \(total\)/,'src/lines.mjs',['  const pages = Math.ceil(total / size);'],['  const pages = Math.ceil(total / perPage);']);
});

// The earlier enclosingLines (one walk up per changed line), kept as the reference of the one-pass version.
function enclosingLinesBefore(text,lineNumbers){
 const codeOf=l=>{const code=l.replace(/\/\*.*?\*\//g,' ');return /^\s*(?:\/\/|#(?:\s|$)|\*(?:\s|$)|\/\*)/.test(code)?'':code;},indentOf=l=>/^\s*/.exec(l)[0].length;
 const lines=String(text).split('\n'),out=new Set();
 for(const no of lineNumbers){
  const at=lines[no-1];if(at===undefined||!at.trim())continue;
  let cur=indentOf(at);
  for(let j=no-2;j>=0&&cur>0;j--){
   const l=lines[j];if(!l.trim()||!codeOf(l))continue;
   const k=indentOf(l);if(k>=cur)continue;
   out.add(l);cur=/^\s*[)\]}]/.test(l)?k+1:k;
  }
 }
 return [...out];
}
// A lockfile as npm writes it: one shallow opener far above many deeper entries.
function lockfile(packages,version){
 const out=['{','  "name": "x",','  "lockfileVersion": 3,','  "packages": {'];
 for(let i=0;i<packages;i++)out.push(`    "node_modules/p${i}": {`,`      "version": "${version}.0.${i}",`,`      "resolved": "https://registry.example/p${i}-${version}.tgz",`,'      "dependencies": {',`        "q${i}": "^${version}.0.0"`,'      }','    },');
 out.push('  }','}','');
 return out.join('\n');
}

test('review M6: the enclosing lines are found in one pass, the same lines in the same order as before',()=>{
 // Random texts of nested, closing, comment and empty lines, and random line numbers (a fixed seed).
 let seed=20261214;const rnd=n=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed%n;};
 const kinds=[k=>`${' '.repeat(k)}open${rnd(9)} {`,k=>`${' '.repeat(k)}} else {`,k=>`${' '.repeat(k)})`,k=>`${' '.repeat(k)}// note`,()=>'',k=>`${' '.repeat(k)}x${rnd(9)};`,k=>`${'\t'.repeat(k%3)}tab${rnd(9)}`,k=>`${' '.repeat(k)}/* c */ y${rnd(9)}`,k=>`${' '.repeat(k)}# hash`];
 for(let round=0;round<300;round++){
  const lines=[];for(let i=0,n=1+rnd(60);i<n;i++)lines.push(kinds[rnd(kinds.length)](rnd(7)));
  const text=lines.join('\n'),nos=[];for(let i=0,n=rnd(12);i<n;i++)nos.push(rnd(lines.length+3));
  assert.deepEqual(enclosingLines(text,nos),enclosingLinesBefore(text,nos),JSON.stringify({text,nos}));
 }
 // A regenerated lockfile: about 30,000 lines, nearly all changed. Before: one walk to the top per changed line.
 const was=lockfile(4300,1),now=lockfile(4300,2),count=now.split('\n').length,all=Array.from({length:count},(_,i)=>i+1);
 assert(count>30000,String(count));
 const t=Date.now(),got=enclosingLines(now,all),ms=Date.now()-t;
 assert(ms<5000,`enclosingLines of ${count} lines took ${ms} ms`);
 assert.equal(got.length,4300+3,'each package line, and the lines {, "packages": { and "dependencies": { (the same text in every package)');
 assert.deepEqual(enclosingLines(now,all.slice(0,400)),enclosingLinesBefore(now,all.slice(0,400)));
 const oldLines=was.split('\n'),newLines=now.split('\n'),at=newLines.map((l,i)=>l===oldLines[i]?0:i+1).filter(Boolean);
 const f=file('package-lock.json',at.map(i=>oldLines[i-1]),at.map(i=>newLines[i-1]),{addedAt:at,removedAt:at});
 const t2=Date.now(),r=riskGate([Object.assign(f,enclosingOf(f,was,now))],CFG);
 assert(Date.now()-t2<10000,`enclosingOf and riskGate took ${Date.now()-t2} ms`);
 assert.equal(r.path,'normal');assert(at.length>8000,String(at.length));
});

test('review M6: localFiles skips the enclosing lines only where no result changes (over the line limit, and a changed line names authorization)',()=>{
 const body=(n,line)=>`export function canDelete(user, doc) {\n${Array.from({length:60},(_,i)=>`  if (${line}${i} === ${n}) return false;`).join('\n')}\n  return true;\n}\n`;
 const r=repo({...FIXTURE,'src/named.mjs':body(1,'user.role'),'src/silent.mjs':body(1,'doc.k'),'src/small.mjs':'export function titleOf(doc) {\n  return doc.title;\n}\n'});
 try{
  r.put('src/named.mjs',body(2,'user.role'));r.put('src/silent.mjs',body(2,'doc.k'));r.put('src/small.mjs','export function titleOf(doc) {\n  return doc.name;\n}\n');r.commit('big');
  const by=fs=>Object.fromEntries(fs.map(f=>[f.path,f.enclosingLines]));
  // silent.mjs is over the limit too, but only its enclosing line names authorization: it is read, so the rules are given.
  assert.deepEqual(by(localFiles(r.dir,'main',{maxLines:50})),{'src/named.mjs':undefined,'src/silent.mjs':['export function canDelete(user, doc) {'],'src/small.mjs':['export function titleOf(doc) {']});
  assert.deepEqual(by(localFiles(r.dir,'main'))['src/named.mjs'],['export function canDelete(user, doc) {']);
  const o=riskCheck(r.dir,'main');
  assert.equal(o.path,'normal');assert(o.reasons.some(x=>/242 non-test lines changed \(max 50\)/.test(x)),o.reasons.join('; '));
  assert.deepEqual(o.authorization?.paths,['src/named.mjs','src/silent.mjs']);
  assert(o.reasons.some(x=>/src\/silent\.mjs: changes code inside a declaration naming authorization/.test(x)),o.reasons.join('; '));
 }finally{r.done();}
});

// Review M1 (2nd PR): an opening bracket alone on its line (Allman, PSR-12, C#) continues the declaration above it, so
// the declaration encloses the body as in K&R. The same function written either way gives the same path.
test('second review M1: a body after a bracket on its own line is enclosed by the declaration above it (C#, PHP, Allman)',()=>{
 const authz='public class Docs\n{\n    public bool CanDelete(User u, Doc d)\n    {\n        return d.Archived == false;\n    }\n}\n';
 const f=changed('src/DocumentService.cs',authz,authz.replace('return d.Archived == false;','return true;'));
 assert(f.enclosingLines.includes('    public bool CanDelete(User u, Doc d)'),JSON.stringify(f.enclosingLines));
 assert.match(riskGate([f],CFG).reasons.join(';'),/changes code inside a declaration naming authorization/);
 const tax='public decimal TaxFor(Order o)\n{\n    return Math.Round(o.Net * 0.1m);\n}\n';
 assert.match(riskGate([changed('src/Calc.cs',tax,tax.replace('Math.Round','Math.Floor'))],CFG).reasons.join(';'),/amount of money \(tax\)/);
 const save='void Save(Doc d)\n{\n    var rec = new { d.Id };\n    File.WriteAllText(F, JsonSerializer.Serialize(rec));\n}\n';
 assert.match(riskGate([changed('src/DocFile.cs',save,save.replace('new { d.Id }','new { d.Id, d.Title }'))],CFG).reasons.join(';'),/stored data \(save\)/);
 const php='<?php\nclass Policy\n{\n    public function canEdit($user, $doc)\n    {\n        return $doc->open;\n    }\n}\n';
 assert.equal(riskGate([changed('src/Policy.php',php,php.replace('return $doc->open;','return true;'))],CFG).path,'normal');
 // The other side: an Allman function that names nothing stays light, as in K&R.
 const title='public string TitleOf(Doc d)\n{\n    return d.Title;\n}\n';
 assert.equal(riskGate([changed('src/Titles.cs',title,title.replace('d.Title;','d.Name;'))],CFG).path,'light');
 const kr='export function titleOf(doc) {\n  return doc.title;\n}\n';
 assert.equal(riskGate([changed('src/titles.mjs',kr,kr.replace('doc.title;','doc.name;'))],CFG).path,'light');
});

// Review M2 (2nd PR): visibility on a changed line is the decision T4 is about, also where no line encloses it.
test('second review M2: a changed line that reads visibility is normal; the CSS property is not',()=>{
 normal(/changes a line naming visibility/,'src/docs.mjs',["  return doc.visibility === 'public';"],['  return true;']);
 normal(/changes a line naming visibility/,'src/docs.mjs',["export const isVisible = d => d.visibility !== 'private';"],['export const isVisible = d => true;']);
 normal(/changes a line naming visibility/,'src/docs.mjs',["  if (doc.visibility === 'hidden') return false;"],['  if (doc.archived) return false;']);
 light('src/menu.mjs',["  el.style.visibility = 'hidden';"],["  el.style.visibility = 'visible';"]);
 light('src/menu.css',['  visibility: hidden;'],['  visibility: visible;']);
 light('src/menu.mjs',['  setVisible(false);'],['  setVisible(true);']);
});

// The consultation on #2323 (M1-M3, with their same kind and partitions) and the visibility Low of the re-check.
test('consultation M1: only the CSS expression is taken out of a line; the comparison of a record beside it is read',()=>{
 const vis=/changes a line naming visibility/;
 normal(vis,'src/list.mjs',["  if (d.visibility === 'private') { row.style.opacity='0.5'; return []; }"],["  if (d.visibility === 'public') { row.style.opacity='0.5'; return []; }"]);
 normal(vis,'src/list.mjs',["  if (d.visibility === 'private') return {visibility: 'hidden'};"],["  if (d.visibility === 'internal') return {visibility: 'hidden'};"]);
 normal(vis,'src/list.mjs',["  if (d.visibility === 'private') return []; // style.opacity"],["  if (d.visibility === 'public') return []; // style.opacity"]);
 normal(vis,'src/list.mjs',["  el.style.visibility = d.visibility === 'private' ? 'hidden' : 'visible';"],["  el.style.visibility = 'visible';"]);
 normal(vis,'src/list.mjs',['  post.visibility = Visibility.PRIVATE;'],['  post.visibility = Visibility.PUBLIC;']);
 // A record's enum may share the names of WPF and Flutter: only the unambiguous display markers are taken out.
 normal(vis,'src/Docs.cs',['        if (doc.Visibility == Visibility.Hidden) return false;'],['        return true;']);
 normal(vis,'src/docs.py',['    if Visibility(raw) is Visibility.PRIVATE: return False'],['    return True']);
 // The other side: the CSS property alone stays light, in each way of writing it.
 // Independent review M1 on 7ef4bf33f: a CSS value without a style word on the line may be a query or a type of records.
 normal(vis,'src/feed.mjs',["  return Post.findAll({where: {visibility: 'visible'}});"],['  return Post.findAll({where: {}});']);
 normal(vis,'src/feed.mjs',["  return db.posts.find({visibility: 'hidden'});"],['  return db.posts.find({});']);
 normal(vis,'src/feed.ts',["type Post = { visibility: 'hidden' | 'visible' };"],["type Post = { visibility: 'visible' };"]);
 normal(vis,'src/feed.mjs',['  return query({visibility: hidden});'],['  return query({});']);
 normal(vis,'src/feed.mjs',["  return Post.findAll({where: {visibility: 'visible'}, include: 'styles'});"],["  return Post.findAll({where: {}, include: 'styles'});"]);
 // Independent review M1 on e95c082b1 (the second counterexample of the same judgment): a style word elsewhere on the
 // line (a collection, a comment, an included model) does not make the object a style. Decided: an object that holds
 // visibility is read unless it is the value of a JSX style or sx attribute, so a style object is normal too.
 normal(vis,'src/feed.mjs',["  return db.styles.find({visibility: 'hidden'});"],['  return db.styles.find({});']);
 normal(vis,'src/feed.mjs',["  return Post.findAll({where: {visibility: 'visible'}}); // not a css rule"],['  return Post.findAll({where: {}}); // not a css rule']);
 normal(vis,'src/feed.mjs',["  return Theme.findAll({where: {visibility: 'visible'}, include: [Style]});"],['  return Theme.findAll({where: {}, include: [Style]});']);
 for(const [a,b] of [["const css = { visibility: 'hidden' };","const css = { visibility: 'collapse' };"],["const styles = { visibility: 'hidden' };","const styles = { visibility: 'visible' };"],
  ["const s = StyleSheet.create({box: {visibility: 'hidden'}});","const s = StyleSheet.create({box: {visibility: 'visible'}});"],["return <Box sx={{visibility: d.visibility}} />;","return <Box sx={{visibility: 'visible'}} />;"]])
  normal(vis,'src/menu.mjs',[`  ${a}`],[`  ${b}`]);
 for(const [a,b] of [["el.style.visibility = 'hidden';","el.style.visibility = 'visible';"],["el.style['visibility'] = 'hidden';","el.style['visibility'] = 'visible';"],["el?.style?.visibility = 'hidden';","el?.style?.visibility = 'visible';"],
  ["return <div style={{visibility: 'hidden'}} />;","return <div style={{visibility: 'visible'}} />;"],["return <Box sx={{ visibility: 'hidden', p: 1 }} />;","return <Box sx={{ visibility: 'visible', p: 1 }} />;"]])
  light('src/menu.mjs',[`  ${a}`],[`  ${b}`]);
});
test('re-check Low: a display switch of Android, WPF, Flutter and the Page Visibility API stays light',()=>{
 for(const [a,b] of [['view.visibility = View.GONE','view.visibility = View.VISIBLE'],['binding.panel.visibility = View.INVISIBLE','binding.panel.visibility = View.GONE'],['panel.setVisibility(View.GONE);','panel.setVisibility(View.VISIBLE);'],
  ['Panel.Opacity = 0;','Panel.Visibility = Visibility.Collapsed;'],["if (document.visibilityState === 'hidden') pause();","if (document.visibilityState === 'visible') resume();"],
  ['return Visibility(visible: open, child: menu);','return Visibility(visible: !open, child: menu);']])
  light('src/view.mjs',[`  ${a}`],[`  ${b}`]);
});
test('consultation M2: a save call whose arguments start on the next line is read with them; Map#set and array calls stay light',()=>{
 const call=/a call that saves data/;
 const fn=body=>`export async function publish(title, slug) {\n${body}\n}\n`;
 for(const [body,from,to] of [
  ['  await prisma.post.create(\n    {data: {title}}\n  );','{data: {title}}','{data: {title, slug}}'],
  ['  await prisma.post.create(\n    {\n      data: {title},\n    }\n  );','data: {title},','data: {title, slug},'],
  ['  await docRef.set(\n    {title}\n  );','    {title}','    {title, slug}'],
  ['  await repo.save(\n    {title}\n  );','    {title}','    {title, slug}'],
  ['  await db.insert(posts).values(\n    {title}\n  );','    {title}','    {title, slug}'],
  ['  await redis.set(key,\n    JSON.stringify({title})\n  );','JSON.stringify({title})','JSON.stringify({title, slug})'],
  ['  await prisma.post.create(\n    {data: {title}}\n  );','prisma.post.create(','prisma.post.upsert('],
  ['  await prisma.post.create( // the post\n    {data: {title}}\n  );','{data: {title}}','{data: {title, slug}}'],
  ['  await db\n    .insert(posts)\n    .values(\n      {title}\n    );','      {title}','      {title, slug}'],
  ['  Post.objects.create(\n    title=title,\n  )','    title=title,','    title=title,\n    slug=slug,'],
  ['  Post.create!(\n    title: title\n  )','    title: title','    title: title, slug: slug'],
 ])assert.match(reasonsOf('src/publish.mjs',fn(body),from,to),call,body);
 // The other side: a call that saves nothing keeps the light path over several lines too.
 for(const [body,from,to] of [
  ['  map.set(\n    key,\n    value\n  );','    value','    other'],
  ['  rows.push(\n    {id: title}\n  );','{id: title}','{id: slug}'],
  ['  const ids = items.map(\n    x => x.id\n  );','x => x.id','x => x.key'],
  ['  const el = React.createElement(\n    Foo,\n    {title}\n  );','    {title}','    {title, slug}'],
  ['  app.put("/x", (req, res) => {\n    res.json({a: 1, b: 2});\n  });','{a: 1, b: 2}','{a: 1, b: 3}'],
  ['  app.put(\n    "/x",\n    (req, res) => {\n      res.json({a: 1, b: 2});\n    },\n  );','{a: 1, b: 2}','{a: 1, b: 3}'],
 ])assert.equal(inText('src/publish.mjs',fn(body),from,to).path,'light',body);
 // A method declared over several lines is no call: a change in its body stays light.
 const method='class Form {\n  async save(\n    {title},\n    opts = {},\n  ) {\n    this.title = title;\n  }\n}\n';
 assert.equal(inText('src/form.mjs',method,'this.title = title;','this.title = title.trim();').path,'light');
});
// CodeRabbit on 7ef4bf33f: a comment over several lines encloses nothing, two calls that start alike are each read,
// a line of unclosed /* is read in linear time, and the local detection reads the repository of its directory at the
// given commit.
test('CodeRabbit: a block comment inside a function does not end it; calls with the same first line are each read',()=>{
 const fn='export function canEdit(user, doc) {\n  /*\nthe owner edits\n*/\n  return doc.ownerId === user.id;\n}\n';
 const f=changed('src/doc.mjs',fn,fn.replace('return doc.ownerId === user.id;','return true;'));
 // canEdit encloses the change under the reading of block comments; the reading without them adds the text line.
 assert(f.enclosingLines.includes('export function canEdit(user, doc) {'),JSON.stringify(f.enclosingLines));
 assert.match(riskGate([f],CFG).reasons.join(';'),/inside a declaration naming authorization/);
 // A '/*' in a string or a glob opens no comment: the code after it is still read.
 const glob="export function canEdit(user, doc) {\n  const g = 'src/**/*.js';\n  return doc.ownerId === user.id;\n}\n";
 assert.match(riskGate([changed('src/doc.mjs',glob,glob.replace('return doc.ownerId === user.id;','return true;'))],CFG).reasons.join(';'),/inside a declaration naming authorization/);
 const two='export async function add(a, b) {\n  await collection.add(\n    a.id\n  );\n  await collection.add(\n    {title: b}\n  );\n}\n';
 // Only the two argument lines change (lines 3 and 6), as git gives them; the lines between are not changed lines.
 const now=two.replace('    a.id','    a.key').replace('{title: b}','{title: b, slug: b}');
 const both=file('src/add.mjs',['    a.id','    {title: b}'],['    a.key','    {title: b, slug: b}'],{addedAt:[3,6],removedAt:[3,6]});Object.assign(both,enclosingOf(both,two,now));
 assert.match(riskGate([both],CFG).reasons.join(';'),/a call that saves data \(add\)/);
 // The other side: only the scalar argument changed stays light.
 assert.equal(riskGate([changed('src/add.mjs',two,two.replace('    a.id','    a.key'))],CFG).path,'light');
 const t=Date.now();enclosingLines(`function f() {\n${'/* a '.repeat(40000)}\n  x;\n}\n`,[3]);assert(Date.now()-t<1000,'linear');
});
test('CodeRabbit: localAuthorizationPaths reads the repository of its directory at the given commit',()=>{
 const was=bench('tasks/T4/files/src/documents.mjs');
 const r=repo({...FIXTURE,'src/documents.mjs':was});
 const saved=process.env.GIT_DIR;
 try{
  r.put('src/documents.mjs',was.replace("  return doc.visibility !== 'private';",'  return true;'));r.commit('open');
  const open=spawnSync('git',['rev-parse','HEAD'],{cwd:r.dir,encoding:'utf8'}).stdout.trim();
  r.put('src/documents.mjs',was);r.commit('back');
  assert.deepEqual(localAuthorizationPaths(r.dir,'main',undefined,open),['src/documents.mjs']);
  assert.deepEqual(localAuthorizationPaths(r.dir,'main'),[],'HEAD has no change of src/documents.mjs');
  // Independent review L1 on e95c082b1: with paths, only those files are read (a part of a split review).
  r.put('src/other.mjs','export const x = 1;\n');r.commit('other');
  assert.deepEqual(localFiles(r.dir,'main',{paths:['src/other.mjs'],head:open}).map(f=>f.path),[]);
  assert.deepEqual(localFiles(r.dir,'main',{paths:['src/other.mjs']}).map(f=>f.path),['src/other.mjs']);
  assert.deepEqual(localFiles(r.dir,'main',{paths:['src/documents.mjs'],head:open}).map(f=>f.path),['src/documents.mjs']);
  process.env.GIT_DIR='/no-such-git-dir';
  assert.deepEqual(localAuthorizationPaths(r.dir,'main',undefined,open),['src/documents.mjs'],'An inherited GIT_DIR is not used');
 }finally{if(saved===undefined)delete process.env.GIT_DIR;else process.env.GIT_DIR=saved;r.done();}
});
// CodeRabbit on b4a3c6497: code after the closing mark of a comment is read, a '/*' at the start of a line inside a
// template literal opens no comment, and inherited Git config variables are not used.
test('CodeRabbit: code after */ on its line and a /* inside a template literal still enclose the change',()=>{
 const after='/*\nnote\n*/ export function canEdit(user, doc) {\n  return false;\n}\n';
 assert.match(riskGate([changed('src/doc.mjs',after,after.replace('return false;','return true;'))],CFG).reasons.join(';'),/inside a declaration naming authorization/);
 const template='const example = `\n/*\nexample\n`;\nexport function canEdit(user, doc) {\n  return false;\n}\n';
 assert.match(riskGate([changed('src/doc.mjs',template,template.replace('return false;','return true;'))],CFG).reasons.join(';'),/inside a declaration naming authorization/);
 // The other side: a real comment over several lines is still a comment (its text names authorization, the code not).
 const real='export function titleOf(doc) {\n  /*\n   the owner and the admin role\n  */\n  return doc.title;\n}\n';
 assert.equal(riskGate([changed('src/doc.mjs',real,real.replace('return doc.title;','return doc.name;'))],CFG).path,'light');
 // Decided (over-inclusive): comment text at indent 0 is also read as code by one of the readings, so a word in it counts.
 const flat=real.replace('   the owner','the owner');
 assert.equal(riskGate([changed('src/doc.mjs',flat,flat.replace('return doc.title;','return doc.name;'))],CFG).path,'normal');
});
test('CodeRabbit: localAuthorizationPaths does not use inherited Git config variables',()=>{
 const was=bench('tasks/T4/files/src/documents.mjs');
 const r=repo({...FIXTURE,'src/documents.mjs':was});
 const saved={...process.env};
 try{
  r.put('src/documents.mjs',was.replace("  return doc.visibility !== 'private';",'  return true;'));r.commit('open');
  Object.assign(process.env,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'diff.algorithm',GIT_CONFIG_VALUE_0:'not-an-algorithm'});
  assert.deepEqual(localAuthorizationPaths(r.dir,'main'),['src/documents.mjs']);
 }finally{for(const k of ['GIT_CONFIG_COUNT','GIT_CONFIG_KEY_0','GIT_CONFIG_VALUE_0'])if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];r.done();}
});
// CodeRabbit on d82d0e5a3: a backtick in a line comment opens no template literal, and the local detection reads text
// files as text whatever the user's attributes file says (as host-session's git does).
test('CodeRabbit: a backtick in a line comment does not hide the block comment after it',()=>{
 const fn='export function canEdit(doc) {\n  // Format is `name\n  /*\nexplanation\n  */\n  return false;\n}\n';
 assert.match(riskGate([changed('src/doc.mjs',fn,fn.replace('return false;','return true;'))],CFG).reasons.join(';'),/inside a declaration naming authorization/);
 // A '/*' at the start of a line with no closing mark after it opens no comment (a template literal, a glob list).
 const open='const example = `\n/*\n// `;\nexport function canEdit(user, doc) {\n  return false;\n}\n';
 assert.match(riskGate([changed('src/doc.mjs',open,open.replace('return false;','return true;'))],CFG).reasons.join(';'),/inside a declaration naming authorization/);
});
test('CodeRabbit: localAuthorizationPaths reads a text file as text whatever the user attributes file says',()=>{
 const was=bench('tasks/T4/files/src/documents.mjs');
 const r=repo({...FIXTURE,'src/documents.mjs':was});
 const config=tempDir('asc-xdg-'),saved=process.env.XDG_CONFIG_HOME;
 try{
  fs.mkdirSync(path.join(config,'git'));fs.writeFileSync(path.join(config,'git','attributes'),'*.mjs -diff\n');
  r.put('src/documents.mjs',was.replace("  return doc.visibility !== 'private';",'  return true;'));r.commit('open');
  process.env.XDG_CONFIG_HOME=config;
  assert.deepEqual(localAuthorizationPaths(r.dir,'main'),['src/documents.mjs']);
  // risk-check gives the same paths under that attributes file.
  assert.deepEqual(riskCheck(r.dir,'main').authorization?.paths,['src/documents.mjs']);
  // The user's global config is not read either (a setting that makes git diff fail). risk-check's other git calls
  // (status) read it and refuse as normal, which is closed, so only the review request's detection is pinned here.
  fs.writeFileSync(path.join(config,'git','config'),'[diff]\n\talgorithm = not-an-algorithm\n');
  assert.deepEqual(localAuthorizationPaths(r.dir,'main'),['src/documents.mjs']);
  assert.equal(riskCheck(r.dir,'main').path,'normal');
 }finally{if(saved===undefined)delete process.env.XDG_CONFIG_HOME;else process.env.XDG_CONFIG_HOME=saved;fs.rmSync(config,{recursive:true,force:true});r.done();}
});
// CodeRabbit on ab0959633: a call that a changed line opens is read under each comment reading too, so a block comment
// between its arguments that holds `function example() {}` does not end the join before the saved record.
test('CodeRabbit: a save call opened by a changed line is joined past a block comment between its arguments',()=>{
 const was='export async function publish(title) {\n  await collection.add(\n    /*\nfunction example() {}\n    */\n    {title}\n  );\n}\n';
 const r=riskGate([changed('src/doc.mjs',was,was.replace('collection.add(','collection.create('))],CFG);
 assert.equal(r.path,'normal');
});
// Independent review r4 on 024784611 (M1): a line with an unclosed quote followed by backslashes is read in linear time
// (the string pattern let `\\.` and `.` match the same backslash, so it backtracked exponentially).
test('review r4 M1: an unclosed quote followed by many backslashes does not hang the gate',()=>{
 // In a child process with a time limit: the old pattern does not return, so it cannot be timed in this process.
 const script=`
  import {riskGate} from ${JSON.stringify(new URL('../src/risk-check.mjs',import.meta.url).href)};
  import {enclosingOf} from ${JSON.stringify(new URL('../src/authz-line.mjs',import.meta.url).href)};
  const line='const re = "'+'\\\\'.repeat(60);
  const was='export function canEdit(user, doc) {\\n  '+line+'\\n  return false;\\n}\\n';
  const cfg={enabled:true,testCommand:['node','-e','0']};
  const f=(p,a,b,no,was,now)=>{const x={path:p,status:'modified',additions:1,deletions:1,binary:false,submodule:false,removedLines:[was],addedLines:[now],removedAt:[no],addedAt:[no]};return Object.assign(x,enclosingOf(x,a,b));};
  const r=riskGate([f('src/doc.mjs',was,was.replace('return false;','return true;'),3,'  return false;','  return true;')],cfg);
  const at='export async function save(rec) {\\n  repo.save('+line.slice(11)+'(\\n    {title}\\n  );\\n}\\n';
  riskGate([f('src/doc.mjs',at,at,2,'  repo.save(','  repo.save(')],cfg);
  process.stdout.write(r.path);`;
 const p=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:10000});
 assert.equal(p.error?.code,undefined,'the gate did not finish within 10s');
 assert.equal(p.status,0,p.stderr);
 assert.equal(p.stdout,'normal');
});
// Independent review r4 (M2): a name of its own that creates records (bulkCreate, createMany) is read with an object
// anywhere in its arguments, as insertMany is; a receiver's add stays light without one where an argument starts.
test('review r4 M2: bulkCreate and createMany with records built by map are stored data',()=>{
 const multi='export async function importRows(rows) {\n  await Post.bulkCreate(\n    rows.map((r) => ({\n      title: r.title,\n    })),\n  );\n}\n';
 assert.equal(riskGate([changed('src/import.mjs',multi,multi.replace('title: r.title,','title: r.name,'))],CFG).path,'normal');
 const one='export async function importRows(rows) {\n  await Post.bulkCreate(rows.map((r) => ({title: r.title})));\n}\n';
 assert.equal(riskGate([changed('src/import.mjs',one,one.replace('title: r.title','title: r.name'))],CFG).path,'normal');
 const many='export async function importRows(rows) {\n  await prisma.post.createMany(\n    rows.map((r) => ({title: r.title})),\n  );\n}\n';
 assert.equal(riskGate([changed('src/import.mjs',many,many.replace('title: r.title','title: r.name'))],CFG).path,'normal');
 const add='export function merge(list, a, b) {\n  const xs = list.add(a, b ?? {});\n  return xs;\n}\n';
 assert.equal(riskGate([changed('src/list.mjs',add,add.replace('return xs;','return xs.length;'))],CFG).path,'light');
});
