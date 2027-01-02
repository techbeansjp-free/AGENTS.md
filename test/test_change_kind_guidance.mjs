import {deliveredNotice} from './helpers/delivered-notice.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
/**
 * #2179: the rules for a migration of stored data (implementation.md 保存済みデータの形を変えるとき) and for a calculation
 * of money (金額を計算するとき) come with the first edit of code whose path or own text names one, once per session, as
 * guidance only. The choice is by words of the two domains in general: other businesses, file names, languages and
 * storage give the same sections, and edits of neither give nothing more.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {KIND_LINE_MAX,GUIDANCE_MAX_BYTES,SECTIONS,decisionWord,guidanceOf,isDecisionPath,isMigrationPath,isMoneyPath,moneyWord,sectionText,sectionsFor,storedDataWord} from '../src/guidance-section.mjs';
import {editContext as rawEditContext,preToolUse as rawPreToolUse} from '../src/edit-context.mjs';
import {commandBody} from '../src/bash-writes.mjs';
import {PROTECTED} from '../src/risk-check.mjs';
import {startGuidance} from '../src/worktree-execution.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
const editContext=deliveredNotice(rawEditContext,{object:true});
const preToolUse=deliveredNotice(rawPreToolUse);
const root=fileURLToPath(new URL('..',import.meta.url));
const md=fs.readFileSync(path.join(root,'skills/asc/references/implementation.md'),'utf8');
const STORAGE='保存済みデータの形を変えるとき',MONEY='金額を計算するとき',DECISION='判定・照合・解析を変えるとき';
const DECIDED=['precheck','method','decision','implementation'];
const state=t=>{const dir=tempDir('asc-kind-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return {stateDir:path.join(dir,'state'),probe:()=>({docker:false,workspace:false})};};
const ctx=out=>JSON.parse(out).hookSpecificOutput;
let n=0;
const edit=(file,new_string,{sid=`s${n++}`,cwd='/w',old_string='x'}={})=>({session_id:sid,cwd,tool_name:'Edit',tool_input:{file_path:`${cwd}/${file}`,old_string,new_string}});
const bash=(command,sid=`b${n++}`)=>({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command}});
const ids=(input,opts)=>editContext(input,opts).sections??[];
const BASE=['precheck','method','implementation'];

test('stored data: migration words, a version of the stored shape and SQL that changes a table hit; version or schema alone, comments and long lines do not',()=>{
 for(const [text,word] of [['export function migrate(data){','migrate'],['runMigrations(db)','runMigrations'],['class ProfileMigrator:','ProfileMigrator'],['def backfill_totals(rows):','backfill_totals'],
  ['if (d.schemaVersion < 3)','schemaVersion'],['schema_version = doc.get("schema_version", 0)','schema_version'],['const DATA_VERSION = 4','DATA_VERSION'],['formatVersion: 2,','formatVersion'],
  ['PRAGMA user_version = 5','user_version'],['req.onupgradeneeded = e => {','onupgradeneeded'],['db.Exec("ALTER TABLE settings ADD COLUMN theme TEXT")','ALTER TABLE'],['op.execute("create table if not exists t (id int)")','create table'],
  ['t.rename column :a, :b','rename column']])
  assert.equal(storedDataWord(text),word,text);
 // Decided misses (pinned): words that most code has, and what is not code.
 for(const text of ['const version = pkg.version','apiVersion: v1','const schema = z.object({})','validateSchema(input)','upgrade(deps)','immigrationForm.submit()','// migrate later','# schema_version bump',
  ' * ALTER TABLE in the docs','x(1 /* migrate */)','const table = createTableView(rows)','fs.writeFileSync(file, JSON.stringify(data))','const store = configureStore(reducers)'])
  assert.equal(storedDataWord(text),null,text);
 assert.equal(storedDataWord('x'.repeat(KIND_LINE_MAX)+' migrate()'),null,'a line over the cap is not read');
});

test('money: words of a calculation hit alone; words of money only next to arithmetic or rounding; words inside other words and generic words do not',()=>{
 for(const [text,word] of [['return Math.floor(amount * TAX_RATE)','TAX_RATE'],['def vat_for(order):','vat_for'],['applyDiscount(cart)','applyDiscount'],['const subtotal = sum(items)','subtotal'],
  ['gross_salary - deductions','gross_salary'],['prorated = days / total_days','prorated'],
  ['const shippingFee = Math.ceil(weight * perKg)','shippingFee'],['price.multiply(qty).setScale(2, RoundingMode.DOWN)','price'],['unit_price * quantity','unit_price'],
  ['refund = (paid / 3).round(2)','refund'],['const cents = total % 100','cents']])
  assert.equal(moneyWord(text),word,text);
 // Words of money in code that calculates nothing, words inside other words, and generic words (also with arithmetic).
 for(const text of ['await payments.capture(invoiceId)','<PriceTag price={item.price} />','onPaymentWebhook(event)','const currency = "JPY"',"import * as billing from './billing.js'",
  'const syntax = taxonomy(feedback)','concurrency = percent * 2','const totalCount = Math.round(amount * rate)','rateLimit(cost + balance)','const quote = `"${charge}"`','// tax is 10%','# discount applies later',
  'coffee.pricey()','const feed = feeder * 2'])
  assert.equal(moneyWord(text),null,text);
 assert.equal(moneyWord('x'.repeat(KIND_LINE_MAX)+' tax()'),null,'a line over the cap is not read');
 // The word and the arithmetic may be on different lines of one edit.
 assert.equal(moneyWord('const fee = base;\nreturn Math.round(x);'),'fee');
 const c0=process.cpuUsage();
 for(const text of ['a*'.repeat(32768),('a /'.repeat(1300)+'\n').repeat(16),('/*'.repeat(1999)+'\n').repeat(16)]){moneyWord(text);storedDataWord(text);}
 const used=process.cpuUsage(c0),ms=(used.user+used.system)/1000;assert(ms<2000,`${ms} ms of CPU (wall time is stretched by other processes)`);
});

test('paths: a migration or money name in a code path (tests too) gives its own section and not the boundary section; other names and documents give nothing more',()=>{
 const of=p=>sectionsFor([p]).filter(s=>!s.writing).map(s=>s.id);
 for(const p of ['src/migrate.mjs','lib/data_migration.py','scripts/migrate-users.ts','tools/backfill_orders.go','internal/store/schema_version.go','app/Services/ProfileMigrator.php'])
  assert.deepEqual(of(p),['precheck','method','storage','implementation'],p);
 assert.deepEqual(of('test/migrate.test.mjs'),['precheck','method','test','storage','implementation']);
 // A file named for the stored data itself (the change that forgets the migration never writes the word).
 for(const p of ['src/db.ts','src/database.py','src/storage.ts','src/persistence.mjs','src/userRepository.ts','lib/local_storage.py','internal/order_dao.go'])
  assert.deepEqual(of(p),['precheck','method','storage','implementation'],p);
 for(const p of ['src/tax.mjs','app/services/payroll/overtime.rb','internal/billing/proration.go','src/VatCalculator.java','web/discount_rules.ts','lib/salary.py'])
  assert.deepEqual(of(p),['precheck','method','money','implementation'],p);
 // Decided misses by the name alone (pinned): names of money in code that often calculates nothing; the edit's text decides.
 for(const p of ['src/invoice.mjs','src/payments/webhook.ts','lib/currency_format.py','lib/pricing.py','src/ShippingFee.java'])
  assert.deepEqual(of(p),BASE,p);
 assert.deepEqual(of('web/components/PriceTag.tsx'),['precheck','method','boundary','implementation']);
 assert.deepEqual(of('test/tax.test.mjs'),['precheck','method','test','money','implementation']);
 // A directory that held stored data before still gives both of its sections, and the new paragraph with them.
 assert.deepEqual(of('db/migrations/0002_rename.sql'),['precheck','method','storage','boundary','implementation']);
 // Neither: names that only look alike, generic names, a store that may hold no saved data, documents.
 for(const p of ['src/store.mjs','src/syntax.ts','src/taxonomy/tree.py','src/feedback.ts','src/quote.mjs','src/cart.mjs','src/rate-limit.ts','src/version.ts','src/total.go','src/reader.mjs','scripts/checkout.sh'])
  assert.deepEqual(of(p),BASE,p);
 for(const p of ['docs/migration-guide.md','docs/pricing.md','README.md'])assert.deepEqual(of(p),[],p);
 assert(!isMigrationPath('docs/migrate.md')&&!isMoneyPath('docs/tax.md')&&!isMoneyPath('config/tax.yaml'),'code only');
 // The name of an ASC worktree directory is not the file's name.
 for(const p of ['.worktrees/20260101_000000-12-migrate-billing-tax/src/a.mjs','repo/.worktrees/x-tax-fix/src/a.mjs'])assert(!isMigrationPath(p)&&!isMoneyPath(p),p);
 assert(isMoneyPath('.worktrees/x-1-a/src/tax.mjs')&&isMigrationPath('.worktrees/x-1-a/src/migrate.mjs'));
 // start --path names the sections (a Host without the hook reads them there).
 assert(startGuidance(['src/migrate.mjs']).sections.includes(STORAGE));
 assert(startGuidance(['src/tax.mjs']).sections.includes(MONEY));
 assert(!startGuidance(['src/a.mjs']).sections.some(h=>h===STORAGE||h===MONEY));
});

// Of the gate's schema/migration/persistence category, the file names of migrations and of the stored data are covered;
// model, schema and prisma names are covered only where STORAGE_PATH has them (decided: they name validation and API too).
test('every code path the risk-check gate protects as a migration gets the stored-data rules while it is written (the gap of #2179)',()=>{
 const gate=PROTECTED.find(p=>p.pattern.test('src/migrate.mjs'));
 assert(gate,'risk-check protects src/migrate.mjs');
 for(const p of ['src/migrate.mjs','src/migration.ts','lib/migrator.rb','app/data_migrations.py','cmd/migratectl/main.go','src/automigrate.ts','pkg/Migrations.cs']){
  assert(gate.pattern.test(p),p);
  assert(sectionsFor([p]).some(s=>s.id==='storage'),p);
 }
});

test('an edit gives the section by its path or by its own text, whole, once per session; nothing more for an edit of neither',t=>{
 const opts=state(t);
 const storage=sectionText(md,STORAGE),money=sectionText(md,MONEY);
 // By the path, with a text that names nothing.
 const m=editContext(edit('src/migrate.mjs','const a = 1;'),opts);
 assert.deepEqual(m.sections,['precheck','method','storage','implementation']);
 assert(ctx(m.output).additionalContext.includes(`【skills/asc/references/implementation.md#${STORAGE}】\n${storage}`),'the whole section');
 assert.equal(ctx(m.output).permissionDecision,undefined);
 const x=editContext(edit('src/tax.mjs','const a = 1;'),opts);
 assert.deepEqual(x.sections,['precheck','method','money','implementation']);
 assert(ctx(x.output).additionalContext.includes(`【skills/asc/references/implementation.md#${MONEY}】\n${money}`));
 // By the text, in a path that names nothing: other businesses, languages and storage.
 for(const [file,text] of [['lib/upgrade_profiles.py','if doc.get("schema_version", 0) < 3:\n    doc = to_v3(doc)'],['internal/settings/file.go','_, err := db.Exec("ALTER TABLE settings ADD COLUMN theme TEXT")'],
  ['src/prefs.ts','req.onupgradeneeded = () => upgrade(req.result)'],['app/jobs/nightly.rb','ProfileMigrator.new(rows).run']])
  assert.deepEqual(ids(edit(file,text),opts),['precheck','method','storage','implementation'],file);
 for(const [file,text] of [['src/shipping.ts','const shippingFee = Math.ceil(weight * perKg);'],['app/hr/overtime.rb','(hours * wage * 1.25).floor'],['core/order.py','vat = (net * Decimal("0.2")).quantize(CENT)'],
  ['src/quote.mjs','const tax = taxOf(sub);'],['src/invoice.mjs','const due = net - discountFor(net, code);'],['lib/pricing.py','price = round(base * factor, 2)']])
  assert.deepEqual(ids(edit(file,text),opts),['precheck','method','money','implementation'],file);
 // The text being replaced counts (old_string), and Write, MultiEdit and a Bash here-document are read the same way.
 assert(ids(edit('src/a.mjs','x',{old_string:'return Math.round(amount * TAX_RATE)'}),opts).includes('money'));
 assert(ids({session_id:`s${n++}`,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs',content:'export const LATEST = 2;\nexport function migrate(d){return d;}\n'}},opts).includes('storage'));
 assert(ids({session_id:`s${n++}`,cwd:'/w',tool_name:'MultiEdit',tool_input:{file_path:'/w/src/a.mjs',edits:[{old_string:'a',new_string:'b'},{old_string:'c',new_string:'const discount = 0;'}]}},opts).includes('money'));
 assert(ids(bash("cat > src/a.mjs <<'E'\nexport const schemaVersion = 2;\nE"),opts).includes('storage'));
 assert(ids(bash("sed -i '' 's/Math.round(sub \\* TAX_RATE)/taxOf(sub)/' src/a.mjs"),opts).includes('money'));
 // A division in a here-document is not taken for an absolute path.
 assert(ids(bash("cat > src/a.mjs <<'E'\nconst fee = total / 3;\nE"),opts).includes('money'));
 // Both in one edit.
 assert.deepEqual(ids(edit('src/a.mjs','if (d.schemaVersion < 2) d.tax = Math.floor(d.net * 0.1);'),opts),['precheck','method','storage','money','implementation']);
 // Neither: the same as before this change, byte for byte of the section list.
 for(const [file,text] of [['src/a.mjs','const a = 1;'],['src/reader.mjs','const syntax = taxonomy(feedback); const totalCount = Math.round(x * 2);'],['src/store.mjs','const note = {id, title, labels: [...labels]};'],
  ['src/api-client.ts','await payments.capture(invoiceId)'],['src/release.mjs','const version = pkg.version; const schema = z.object({});'],['src/a.mjs','// migrate and tax are only in this comment']])
  assert.deepEqual(ids(edit(file,text),opts),BASE,`${file}: ${text}`);
 // A document that names them gets no code section.
 assert.deepEqual(ids(edit('docs/notes.md','migrate the schemaVersion and the tax'),opts).filter(id=>!id.startsWith('writing')),[]);
 // An ASC or Host file gets nothing.
 assert.equal(editContext(edit('.claude/hooks/x.mjs','migrate(); tax()'),opts).output,'');
});

test('once per session, sharing one marker between the path and the text; a later edit adds only the section that is new; a subagent gets its own',t=>{
 const opts=state(t);
 const s={sid:'one'};
 assert.deepEqual(ids(edit('src/a.mjs','const a = 1;',s),opts),BASE);
 // After every other section and conditional paragraph was given, the text is still read.
 assert.deepEqual(ids(edit('src/a.mjs','export function migrate(d){return d;}',s),opts),['storage']);
 assert.equal(editContext(edit('src/migrate.mjs','steps[2] = d => d;',s),opts).output,'','the path after the text: not again');
 assert.equal(editContext(edit('src/b.mjs','if (d.schemaVersion === 1) {}',s),opts).output,'');
 assert.deepEqual(ids(edit('src/b.mjs','const tax = Math.floor(net * rate);',s),opts),['money']);
 assert.equal(editContext(edit('src/tax.mjs','const a = 1;',s),opts).output,'');
 assert.deepEqual(ids({...edit('src/b.mjs','const tax = 1; migrate(d);',s),agent_id:'sub'},opts),['precheck','method','storage','money','implementation']);
 // start --path gives them at the start; the edits after it do not repeat them.
 const st=editContext(bash('node .agent-skill-chain/bin/asc.mjs start /w --path src/migrate.mjs --path src/tax.mjs','st'),opts);
 assert.deepEqual(st.sections,['precheck','method','storage','money','implementation']);
 assert.equal(editContext(edit('src/migrate.mjs','const tax = migrate(d);',{sid:'st'}),opts).output,'');
 // A read of code inside ASC work gives the general sections and (#2179 x2179h) the sections its paths choose (stored
 // data, money: what to decide before the change); the write after it does not repeat them.
 const rd=editContext({session_id:'rd',cwd:'/w/.worktrees/x-1-a',tool_name:'Bash',tool_input:{command:'cat src/migrate.mjs src/tax.mjs'}},opts);
 assert.deepEqual(rd.sections,['precheck','method','storage','money','implementation']);
 assert.equal(editContext(edit('src/migrate.mjs','const a = 1;',{sid:'rd',cwd:'/w/.worktrees/x-1-a'}),opts).output,'');
 // A read whose paths choose nothing gives the general sections only; the section of the path then comes with the write.
 const rp=editContext({session_id:'rp',cwd:'/w/.worktrees/x-1-a',tool_name:'Bash',tool_input:{command:'cat src/a.mjs'}},opts);
 assert.deepEqual(rp.sections,BASE);
 assert.deepEqual(ids(edit('src/migrate.mjs','const a = 1;',{sid:'rp',cwd:'/w/.worktrees/x-1-a'}),opts),['storage']);
});

test('names of directories do not count as what is written: the worktree, the project directory, an absolute path in a Bash command',t=>{
 const opts=state(t);
 // The file path of the edit tool is not part of the text, whatever the project or worktree is called.
 assert.deepEqual(ids(edit('src/a.mjs','const a = 1;',{cwd:'/home/u/tax-service/.worktrees/20260101_000000-9-migrate-billing'}),opts),BASE);
 assert.deepEqual(ids(edit('.worktrees/20260101_000000-9-migrate-billing/src/a.mjs','const a = 1;',{cwd:'/home/u/tax-service'}),opts),BASE);
 assert.deepEqual(ids(bash("cd /w && sed -i '' 's/a/b/' /w/src/a.mjs && cat /srv/tax-migration/notes.txt"),opts),BASE);
 // Accepted extra hit (as for authorization): a word elsewhere in a Bash command that writes code.
 assert(ids(bash("sed -i '' 's/a/b/' src/a.mjs && git commit -m 'fix tax rounding'"),opts).includes('money'));
});

// Review M1: the result must not depend on how a directory is spelled. Each command writes code inside the project (so
// the hook does give sections), through a directory whose name holds words of both domains.
test('a Bash command: a path is told by its position, in any spelling, and is not what is written; the content beside it still is',t=>{
 const opts=state(t);
 const SLUG='20260101_000000-9-tax-migrate-fix',BOTH=['precheck','method','storage','money','implementation'];
 const at=(command,cwd='/w')=>({session_id:`b${n++}`,cwd,tool_name:'Bash',tool_input:{command}});
 const here=(target,body)=>`cat > ${target} <<'E'\n${body}\nE`;
 const spellings={
  'relative, under .worktrees':b=>at(here(`.worktrees/${SLUG}/src/a.mjs`,b)),
  'absolute, under .worktrees':b=>at(here(`/w/.worktrees/${SLUG}/src/a.mjs`,b)),
  'absolute and quoted':b=>at(here(`"/w/.worktrees/${SLUG}/src/a.mjs"`,b)),
  'absolute, the project directory':b=>at(here('/home/u/tax-migrate-service/src/a.mjs',b),'/home/u/tax-migrate-service'),
  'cd to a relative directory':b=>at(`cd .worktrees/${SLUG} && ${here('src/a.mjs',b)}`),
  'cd to an absolute directory':b=>at(`cd /w/.worktrees/${SLUG} && ${here('src/a.mjs',b)}`),
  'cd in a subshell and a pipe to tee':b=>at(`(cd .worktrees/${SLUG} && printf '%s\\n' '${b}' | tee src/a.mjs)`),
  'sh -c':b=>at(`bash -c "${here(`.worktrees/${SLUG}/src/a.mjs`,b)}"`),
  'echo and a redirection':b=>at(`echo '${b}' >> .worktrees/${SLUG}/src/a.mjs`),
  'a copy to the home directory after it':b=>at(`${here('src/a.mjs',b)}\ncp src/a.mjs ~/x-tax-migrate/a.mjs`),
  'a directory made before it':b=>at(`mkdir -p tax-migrate && ${here('src/a.mjs',b)}`),
  'files read after it':b=>at(`${here('src/a.mjs',b)}\ncat tax-migrate/notes.txt ../tax-migrate.txt && ls tax-migrate`),
  'git in another directory, relative':b=>at(`${here('src/a.mjs',b)}\ngit -C .worktrees/${SLUG} add -A`),
  'git in another directory, absolute':b=>at(`${here('src/a.mjs',b)}\ngit -C /w/.worktrees/${SLUG} add -A`),
  'a variable in the path':b=>at(`${here('src/a.mjs',b)}\ncp src/a.mjs "$OUT/tax-migrate/a.mjs"`),
 };
 for(const [name,make] of Object.entries(spellings)){
  assert.deepEqual(ids(make('const a = 1;'),opts),BASE,`miss: ${name}`);
  assert.deepEqual(ids(make('const tax = 1; migrate(d);'),opts),BOTH,`hit: ${name}`);
  // The decision section (#2179) by the same rule: the text decides in every spelling, a directory's name never.
  assert.deepEqual(ids(make('function parseLine(s){return s;}'),opts),DECIDED,`decision: ${name}`);
 }
 assert.deepEqual(ids(at(`cd .worktrees/20260101_000000-9-parser-guard && ${here('src/a.mjs','const a = 1;')}`),opts),BASE);
 assert.deepEqual(ids(at(`mkdir -p parser && ${here('src/a.mjs','const a = 1;')}\ncat lexer/notes.txt`),opts),BASE);
 // sed and perl: the files are paths, the script is what is written (an address is not an absolute path).
 assert.deepEqual(ids(at(`sed -i '' 's/a/b/' .worktrees/${SLUG}/src/a.mjs`),opts),BASE);
 assert.deepEqual(ids(at(`perl -pi -e 's/a/b/' .worktrees/${SLUG}/src/a.mjs`),opts),BASE);
 assert.deepEqual(ids(at("sed -i '' '/tax/d' src/a.mjs"),opts),['precheck','method','money','implementation']);
 assert.deepEqual(ids(at("sed -i '' -e '/schemaVersion/d' src/a.mjs"),opts),['precheck','method','storage','implementation']);
 assert.deepEqual(ids(at("sed -i.bak '/migrate(/,/^}/d' /w/src/a.mjs"),opts),['precheck','method','storage','implementation']);
 assert.deepEqual(ids(at("perl -pi -e 's/tax/levy/' src/a.mjs"),opts),['precheck','method','money','implementation']);
 // The text itself: the commands run by find -exec and xargs are read the same way, and no path word is left.
 assert.equal(commandBody("find lib/tax-rules -name '*.mjs' -exec sed -i '' 's/tax/levy/' {} +"),"find -name *.mjs sed -i  s/tax/levy/");
 assert.equal(commandBody("ls src/tax | xargs -n1 sed -i.bak -e '/migrate/d'"),"ls\nxargs sed -i.bak -e /migrate/d");
 assert.equal(commandBody(`cd ~/x-tax && FOO=1 node -e "fs.writeFileSync('out/tax.txt', String(1))" > "$D/migrate.log" 2>&1`),"cd\nFOO=1 node fs.writeFileSync('', String(1))");
 // A regular expression, or a string that looks like a path, in what is written is content.
 assert.deepEqual(ids(at(here('src/a.mjs','if (/tax/.test(name)) return;')),opts),['precheck','method','money','implementation']);
 assert.deepEqual(ids(at(here('src/a.mjs',"const steps = load('/var/lib/app/migrate');")),opts),['precheck','method','storage','implementation']);
 // The literal path of an inline interpreter's write is cut where the write names it; the same letters in the code stay.
 assert.equal(commandBody(`python3 -c "open('tax','w').write(tax_table)"`),"python3 open('','w').write(tax_table)");
 assert.equal(commandBody("ls | xargs -n 1 sed -i.bak 's/tax/levy/'"),"ls\nxargs sed -i.bak s/tax/levy/");
 // A long word of slashes does not slow the reading down (the cap of the text is 65,536 characters).
 const c0=process.cpuUsage();
 for(const word of ['/'.repeat(60000)+' x','a/'.repeat(30000)+'"','/a'.repeat(30000)+'!'])commandBody(`run '${word}' && git add '${word}'`);
 const used=process.cpuUsage(c0),ms=(used.user+used.system)/1000;assert(ms<2000,`${ms} ms of CPU (wall time is stretched by other processes)`);
 // A directory that is not known statically gives the general sections only, also when its name holds the words.
 assert.deepEqual(ids(at(`cd "$WT/tax-migrate-service" && ${here('src/a.mjs','const a = 1;')}`),opts),BASE);
});

// Branch review M1: a project is usually below the home directory, so `~` and `$HOME` are neither inside nor outside by
// their spelling: they are resolved with the home directory and read like the absolute path they name.
test('the home directory in a Bash command: ~ and $HOME are resolved and read like the same absolute path; what cannot be resolved is not known',t=>{
 const HOME='/Users/u',APP=`${HOME}/projects/app`;
 const opts={...state(t),home:HOME};
 const at=(command,cwd=APP)=>({session_id:`h${n++}`,cwd,tool_name:'Bash',tool_input:{command}});
 const here=(target,body='const a = 1;')=>`cat > ${target} <<'E'\n${body}\nE`;
 const STORED=['precheck','method','storage','implementation'];
 // rewrite: every spelling of the same directory gives the same sections as the absolute one.
 for(const [file,want] of [['src/migrate.mjs',STORED],['src/a.mjs',BASE]]){
  const absolute=ids(at(`cd ${APP} && ${here(file)}`),opts);
  assert.deepEqual(absolute,want,file);
  for(const command of [`cd ~/projects/app && ${here(file)}`,`cd ~ && cd projects/app && ${here(file)}`,`cd && cd projects/app && ${here(file)}`,
   `cd "$HOME/projects/app" && ${here(file)}`,`cd \${HOME}/projects && cd app && ${here(file)}`,here(`~/projects/app/${file}`),here(`"$HOME/projects/app/${file}"`),
   `cd /tmp && ${here(`~/projects/app/${file}`)}`,`bash -c "cd ~/projects/app && ${here(file)}"`,`cd ~/projects/app/src && sed -i '' 's/a/b/' ../${file}`])
   assert.deepEqual(ids(at(command),opts),want,command);
 }
 // inside: the name of a directory above cwd is not the file's name, however it is spelled.
 assert.deepEqual(ids(at(`cd ~/tax-migrate-service && ${here('src/a.mjs')}`,`${HOME}/tax-migrate-service`),opts),BASE);
 // outside: resolved to a directory that is not under cwd, nothing is given (as for the absolute path).
 for(const [command,cwd] of [[`cd ~/proj/tax-migrate-service && ${here('src/a.mjs')}`,'/w'],[`cd "$HOME/tax-migrate-service" && ${here('src/migrate.mjs')}`,'/w'],[here('~/proj/tax-service/src/a.mjs'),'/w'],
  [`cd ~/projects/other && ${here('src/migrate.mjs')}`,APP],[`cd && ${here('notes.mjs')}`,APP],[`cp src/a.mjs ~/backup/`,APP]]){
  assert.equal(editContext(at(command,cwd),opts).output,'',command);
  assert.equal(editContext(at(command.replaceAll('~',HOME).replaceAll('$HOME',HOME).replace(/^cd &&/,`cd ${HOME} &&`),cwd),opts).output,'',`absolute: ${command}`);
 }
 // A target that is not static: outside only when its static directory can neither hold cwd nor be in it (as before for
 // the home directory; the same target written as an absolute path is not known, also as before).
 assert.equal(editContext(at(here('"$HOME/.cache/$name/migrate.mjs"')),opts).output,'');
 assert.equal(editContext(at(here('~/.cache/$name/migrate.mjs')),opts).output,'');
 // unknown: the default sections, never none (and never a section by the unresolved directory's name).
 for(const command of [`cd ~+/sub && ${here('src/a.mjs')}`,`cd ~- && ${here('src/a.mjs')}`,`cd ~other/tax-migrate && ${here('src/a.mjs')}`,here('~other/tax-migrate/src/a.mjs'),
  here('"$HOME/projects/$name/src/a.mjs"'),here('~/projects/app/$dir/a.mjs'),`cd "$HOME/$name" && ${here('src/a.mjs')}`])
  assert.deepEqual(ids(at(command),opts),BASE,command);
 // An unknown home directory: not known, the default sections.
 for(const home of [null,'','relative/home'])for(const command of [`cd ~/projects/app && ${here('src/migrate.mjs')}`,`cd "$HOME/projects/app" && ${here('src/migrate.mjs')}`,here('~/projects/app/src/migrate.mjs'),here('"$HOME/x/$name"')])
  assert.deepEqual(ids(at(command),{...opts,home}),BASE,`${home}: ${command}`);
 // The temp directory stays outside.
 assert.equal(editContext(at(here('"$TMPDIR/migrate.mjs"')),opts).output,'');
 // A read of code through the home directory counts like the absolute one (inside ASC work).
 const read=cmd=>ids({...at(cmd,`${APP}/.worktrees/x-1-a`)},opts);
 assert.deepEqual(read('cat ~/projects/app/.worktrees/x-1-a/src/a.mjs'),BASE);
 assert.deepEqual(read('cat ~/projects/other/src/a.mjs'),[]);
});

// Review L1: a section chosen by what is written says so, and that it arrives after that edit (as the authorization section does).
test('a section chosen by the written text names the word and says it arrives after the edit; one chosen by the path keeps the plain header',t=>{
 const opts=state(t);
 const s={sid:'late'};
 assert.deepEqual(ids(edit('src/a.mjs','const a = 1;',s),opts),BASE);
 const late=ctx(editContext(edit('src/a.mjs','export function migrate(d){return d;}',s),opts).output).additionalContext;
 assert(late.startsWith(`ASCの案内（skills/asc/references/implementation.md#${STORAGE}。書き込む内容に`),late.slice(0,80));
 assert(late.includes('`migrate`')&&late.includes('この案内はその編集の後に届く')&&late.includes('1回だけ示す'),late.slice(0,200));
 assert(!late.includes('に当てはまる節'),'not said to be chosen by the path');
 assert(late.endsWith(sectionText(md,STORAGE)),'the whole section follows');
 const money=ctx(editContext(bash("cat > src/a.mjs <<'E'\nconst tax = Math.floor(net * rate);\nE",'late'),opts).output).additionalContext;
 assert(money.startsWith(`ASCの案内（skills/asc/references/implementation.md#${MONEY}。書き込む内容に`)&&money.includes('`tax`')&&money.includes('この案内はその編集の後に届く'),money.slice(0,200));
 // One by the path and one by the text in the same edit: each with its own header.
 const mixed=ctx(editContext(edit('src/migrate.mjs','const tax = 1;'),opts).output).additionalContext;
 assert(mixed.includes(`【skills/asc/references/implementation.md#${STORAGE}】\n`),'by the path');
 assert(mixed.includes(`ASCの案内（skills/asc/references/implementation.md#${MONEY}。書き込む内容に`),'by the text');
 assert(mixed.startsWith('ASCの案内（編集するpath src/migrate.mjs に当てはまる節。')||mixed.includes('\nASCの案内（編集するpath src/migrate.mjs に当てはまる節。'),mixed.slice(0,120));
 // A path that names it: the plain header, also when the text names it too.
 const byPath=ctx(editContext(edit('src/tax.mjs','const tax = 1;'),opts).output).additionalContext;
 assert(byPath.includes(`【skills/asc/references/implementation.md#${MONEY}】\n`)&&!byPath.includes('書き込む内容に'));
});

test('fail-open and limits: a text that cannot be read or is over the cap leaves the path to decide; the hook never denies or asks an edit',t=>{
 const opts=state(t);
 const bad={get old_string(){throw new Error('boom');}};
 const unread=input=>({session_id:`s${n++}`,cwd:'/w',tool_name:'MultiEdit',tool_input:{...input,edits:[bad]}});
 assert.deepEqual(ids(unread({file_path:'/w/src/a.mjs'}),opts),['precheck','method','implementation','impl-logs'],'unreadable: nothing more than before');
 assert.deepEqual(ids(unread({file_path:'/w/src/tax.mjs'}),opts),['precheck','method','money','implementation','impl-logs'],'the path still decides');
 const big=`${'x'.repeat(65536)}\nmigrate(); const tax = 1;`;
 assert.deepEqual(ids({session_id:`s${n++}`,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs',content:big}},opts),['precheck','method','implementation','impl-logs'],'over the cap: not read');
 // Without ctx (the start listing, other callers) only the path decides.
 assert.deepEqual(sectionsFor(['src/a.mjs']).map(s=>s.id),BASE);
 assert.deepEqual(sectionsFor(['src/a.mjs'],[],false,{docker:false,workspace:false,text:'',body:null}).map(s=>s.id),BASE);
 assert.deepEqual(sectionsFor(['README.md'],[],false,{body:'migrate(); tax()'}).filter(s=>!s.writing).map(s=>s.id),[],'a document');
 assert.deepEqual(sectionsFor([],[],true,{docker:false,workspace:false,text:'',body:'migrate(); tax()'}).map(s=>s.id),BASE,'an unknown path');
 for(const tool_name of ['Edit','Write','MultiEdit']){
  const out=preToolUse({session_id:`p-${tool_name}`,cwd:'/w',tool_name,tool_input:{file_path:'/w/src/migrate.mjs',old_string:'a',new_string:'const tax = 1;',content:'const tax = 1;',edits:[{old_string:'a',new_string:'const tax = 1;'}]}},opts);
  const h=ctx(out);
  assert.equal(h.permissionDecision,undefined,tool_name);
  assert(h.additionalContext.includes(`#${STORAGE}`)&&h.additionalContext.includes(`#${MONEY}`),tool_name);
 }
});

/* #2179: the rules for a change of a decision, a match or a parse (判定・照合・解析を変えるとき) come once per session with
 * the first edit of code (not a test, not a document) whose path names such code or whose own text writes it. The table
 * below is the specification of that choice: what gives it, what does not, by the path alone, by the text alone, and
 * the same thing written another way. Where it was in doubt the cheaper side was taken (not given): one pattern test
 * alone, a call of a parser, a test file. */
// [text, the word named] — given: a declared function named for the work, two or more uses of a pattern, a list of words with its lookup.
const DECISION_HITS=[
 ['export function parseVerdictLine(line){','parseVerdictLine'],['def tokenize(source):','tokenize'],['func (l *Scanner) Lex() Token {','Lex'],['fn classify_row(r: &Row) -> Kind {','classify_row'],
 ['const normalizePath = p => p.trim();','normalizePath'],['const matchesRoute = (a, b) => a === b;','matchesRoute'],['let validateEmail = function (v) {','validateEmail'],['async function parseBody(req){','parseBody'],
 ['if (/^a/.test(x) && /b$/i.test(y)) return;','.test'],['const isTest=p=>TEST_PATH.test(p)||TEST_NAME.test(p);','TEST_PATH.test'],
 ['const re = new RegExp(src);\nreturn OTHER.exec(s);','new RegExp'],['m = re.match(p, s)\nif re.search(q, s):','re.match'],['if (a.match(/x/) || b.match(/y/)) return;','.match'],
 ['const KEYWORDS = new Set(["if","else"]);\nreturn KEYWORDS.has(w);','new Set'],['var re = regexp.MustCompile(`^a`)\nvar other = regexp.MustCompile(`b$`)','regexp.MustCompile'],
];
// Not given (decided, pinned): ordinary edits, and one sign alone.
const DECISION_MISSES=[
 "const s2 = s.replace('a','b');","const s2 = s.replace(/a/g,'b');",'const parts = name.split(/\\s+/);','const data = JSON.parse(text);','const n = parseInt(v, 10);','const m = str.match(x);',
 'if (/^\\d+$/.test(id)) return;','const re = new RegExp(src);','db.exec("select 1");','child.exec(cmd);','const seen = new Set();\nif (seen.has(id)) return;','const tags = new Set(["a","b"]);',
 'const label = "parse error";','const title = t("validate.title");','timeout: 3000,','// function parseLine(s) {','/* validate */ const a = 1;','const ast = parser.parse(input);','const result = normalize(input);',
 'export const matchCount = 3;','const parsed = useMemo(() => x, []);','function render(items){ return items.map(format); }','const message = `no match for ${name}`;','import {parse} from "./parse.js";',
 // A method written short in a class is not read as a declaration (it looks like a call).
 '  parse(input) {','  static validate(v) { return v; }',
];
/* Review M1 and L1 on #2179 (the tables above are kept as they were). What is counted is the pattern written, not the
 * line that holds it, and a name counts by where its word stands.
 * [a line holding one pattern, the line with its other words changed, the line with its pattern changed, the word the
 * header names] — one form of a pattern use each; an Edit that rewrites the line gives both texts to the hook. */
const PATTERN_FORMS=[
 ['if (!/^\\d+$/.test(id)) throw new Error("bad id");','if (!/^\\d+$/.test(id)) throw new Error("ID must be digits");','if (!/^[a-z]+$/.test(id)) throw new Error("bad id");','.test'],
 ['const m = s.match(/^a/) || "x";','const m = s.match(/^a/) || "y";','const m = s.match(/^b/) || "x";','.match'],
 ['if (RE.test(a)) return 1;','if (RE.test(a)) return 2;','if (OTHER_RE.test(a)) return 1;','RE.test'],
 ['const found = /^a/i.exec(s) ?? "none";','const found = /^a/i.exec(s) ?? "nothing";','const found = /^a/.exec(s) ?? "none";','.exec'],
 ['const re = new RegExp("^a"); // old','const re = new RegExp("^a"); // new','const re = new RegExp("^b"); // old','new RegExp'],
 ['const re = new RegExp(src, "g"), label = "a";','const re = new RegExp(src, "g"), label = "b";','const re = new RegExp(other, "g"), label = "a";','new RegExp'],
 ['if re.match(r"^a", s): raise ValueError("bad")','if re.match(r"^a", s): raise ValueError("worse")','if re.match(r"^b", s): raise ValueError("bad")','re.match'],
 ['ok := regexp.MustCompile(`^a`).MatchString(s) // old','ok := regexp.MustCompile(`^a`).MatchString(s) // new','ok := regexp.MustCompile(`^b`).MatchString(s) // old','regexp.MustCompile'],
 ['if (preg_match("/^a/", $s)) { echo "x"; }','if (preg_match("/^a/", $s)) { echo "y"; }','if (preg_match("/^b/", $s)) { echo "x"; }','preg_match'],
 ['return name.match?(/^a/) ? "x" : "z"','return name.match?(/^a/) ? "y" : "z"','return name.match?(/^b/) ? "x" : "z"','.match?'],
 // The whole pattern is read: a / inside a character class, an escaped /, a pattern joined from parts, a space in it.
 ['if (/^a[^/]+$/.test(p)) return "x";','if (/^a[^/]+$/.test(p)) return "y";','if (/^b[^/]+$/.test(p)) return "x";','.test'],
 ['const m = p.match(/[^/]+a$/) ?? "x";','const m = p.match(/[^/]+a$/) ?? "y";','const m = p.match(/[^/]+b$/) ?? "x";','.match'],
 ['if (/^a\\/[\\]/]x/.test(p)) return "x";','if (/^a\\/[\\]/]x/.test(p)) return "y";','if (/^b\\/[\\]/]x/.test(p)) return "x";','.test'],
 ['const re = new RegExp("^" + a), label = "x";','const re = new RegExp("^" + a), label = "y";','const re = new RegExp("^" + b), label = "x";','new RegExp'],
 ['const re = new RegExp("^(" + a + ")$", "g"), label = "x";','const re = new RegExp("^(" + a + ")$", "g"), label = "y";','const re = new RegExp("^(" + a + ")+$", "g"), label = "x";','new RegExp'],
 ['if (/^a b$/.test(p)) return "x";','if (/^a b$/.test(p)) return "y";','if (/^ab$/.test(p)) return "x";','.test'],
 ['m = re.compile(PREFIX + r"\\d+") # old','m = re.compile(PREFIX + r"\\d+") # new','m = re.compile(PREFIX + r"\\w+") # old','re.compile'],
];
// Given: the word that decides stands as a verb (first in the name, or after is/does/can/should/try), in any language.
const DECISION_HITS_MORE=[
 ['function matchesRoute(a,b){}','matchesRoute'],['function matchRoute(a,b){}','matchRoute'],['function validateEmail(v){}','validateEmail'],['function parseLine(s){}','parseLine'],
 ['def match_route(pattern, path):','match_route'],['func (r *Router) MatchRoute(req *Request) bool {','MatchRoute'],['func Match(pattern, name string) bool {','Match'],['def is_match(a, b):','is_match'],
 ['const doesMatch = (a, b) => a === b;','doesMatch'],['def _parse_line(s):','_parse_line'],['function tryParse(s){}','tryParse'],['function createParser(opts){}','createParser'],
 // A receiver before the name (Ruby, Kotlin) is not the name.
 ['def self.parse_line(s)','parse_line'],['fun String.parseCsv(): List<String> {','parseCsv'],['def match?(other)','match'],
 // A declaration next to a string or before a comment is still one.
 ['const sep = ","; function parseRow(s){ return s.split(sep); } // rows','parseRow'],['def parse_row(s):  # one row','parse_row'],['const parseQ = (s, q = \'"\') => s.split(q);','parseQ'],
 // An upper-case constant with .test( or .exec( of a value.
 ['if (RE.test(x) && PATTERN.exec(s)) return;','RE.test'],['const m = PATTERN.exec(s) ?? OTHER.exec(s);','PATTERN.exec'],['if (RE.test("abc") || OTHER.test(s)) return;','RE.test'],
 // Known and left given (not told apart by the position of the word): a noun first, a handle with a value.
 ['function matchCount(list){ return list.length; }','matchCount'],['DB.exec(sql);\nCONN.exec(other);','DB.exec'],
 // Known and left given (a line is not parsed): two patterns written in a string or after a comment mark, a line of a
 // string that runs over lines (a template, a docstring).
 ['const doc = "use A.test(x) or B.test(y)";','A.test'],['const a = 1; // A.test(x) || B.test(y)','A.test'],['  then function parseArgs reads them','parseArgs'],
];
// Not given: match as a noun (not first), SQL run on an upper-case handle, a declaration in a string or after a comment
// mark, one pattern used twice, and the forms decided as not read.
const DECISION_MISSES_MORE=[
 'function startMatch(room){ return room; }','def create_match(players):','func (s *Server) JoinMatch(id string) {','function listMatches(user){ return user.matches; }','const bestMatch = (a, b) => a;',
 'function findMatch(queue){ return queue[0]; }','def end_match(self):','function hasMatch(room){ return !!room.match; }',
 // Decided not given (the cheaper side; not told apart from the nouns by the position): a subject or a kind before the
 // word (getMatches and listMatches read the same; bestMatch and globMatch do).
 'function pathMatches(p){ return true; }','function globMatch(pattern, name){ return true; }','def fuzzy_match(a, b):','func wildcardMatch(p, s string) bool {',
 'DB.exec("delete from t");\nDB.exec("vacuum");',"DB.exec('delete from t');\nCONN.exec(`vacuum`);",'DB.exec(a);\nDB.exec(b);',
 'const help = "use function parseArgs first";',"const usage = 'def parse_args(argv): see below';",'const tip = `function validateInput is next`;','const a = 1; // function parseArgs comes later','x = 1  # def parse_row comes later',
 'log("x"); // const parseLine = s => s;','const s = "a" + "function parseLine(s){}" + "b";',
 // One pattern in two places is one pattern.
 'if (/^a/.test(x)) return 1;\nif (/^a/.test(y)) return 2;','const ok = RE.test(a) || RE.test(b);','m = re.match(P, a)\nn = re.match(P, b)','a.match(/x/) || b.match(/x/)',
 // Decided not read (pinned): Ruby and Perl =~, a compiled pattern held in a name (Python RE.match, Go re.MatchString).
 'return 1 if a =~ /^x/ or b =~ /y$/','if RE.match(a) or OTHER.search(b):','if re.MatchString(a) || other.MatchString(b) {',
];

test('a decision: a declared function named for it, two or more pattern uses, or a word list with its lookup hit; ordinary edits and one sign alone do not',()=>{
 for(const [text,word] of DECISION_HITS)assert.equal(decisionWord(text),word,text);
 for(const text of DECISION_MISSES)assert.equal(decisionWord(text),null,text);
 assert.equal(decisionWord('x'.repeat(KIND_LINE_MAX)+' function parseLine(){}'),null,'a line over the cap is not read');
 // rewrite: one decision written in other ways gives the same answer (given, or not given).
 for(const two of ['/x/.test(a)||/y/.test(b)','X.test(a)||Y.test(b)',"new RegExp('x').test(a)||new RegExp('y').test(b)",'a.match(/x/)||b.match(/y/)','/x/.exec(a)??/y/.exec(b)','X.test(a)||\n Y.test(b)'])assert(decisionWord(two),two);
 for(const one of ['/x/.test(a)','X.test(a)',"new RegExp('x').test(a)",'a.match(/x/)','/x/.exec(a)'])assert.equal(decisionWord(one),null,one);
 for(const decl of ['function parseX(s){}','export function parseX(s){}','async function parseX(s){}','function* parseX(s){}','const parseX = s => s;','const parseX = (s) => s;','const parseX = async (s) => s;','const parseX = function (s) {};','def parseX(s):','func parseX(s string) int {',
  'const parseX = (s: string): number => Number(s);','const parseX = <T>(s: T): T => s;','export const parseX = async (s: string): Promise<number> => 1;'])
  assert.equal(decisionWord(decl),'parseX',decl);
 // A line is one use however often it is written (an Edit repeats the unchanged lines around a change on both sides).
 assert.equal(decisionWord('if (/^a/.test(x)) return;\nconst a = 1;\nif (/^a/.test(x)) return;\nconst a = 2;'),null);
 assert.equal(decisionWord('  if (/^a/.test(x)) return;\nif (/^a/.test(x)) return;'),null,'indentation aside');
 assert.equal(decisionWord('if (/^a/.test(x)) return;\nif (/^b/.test(x)) return;'),'.test','a changed pattern is two');
 // Review M1 and L1: the tables of the names by position and of the patterns written.
 for(const [text,word] of DECISION_HITS_MORE)assert.equal(decisionWord(text),word,text);
 for(const text of DECISION_MISSES_MORE)assert.equal(decisionWord(text),null,text);
 for(const [before,wording,pattern,word] of PATTERN_FORMS){
  for(const one of [before,wording,pattern])assert.equal(decisionWord(one),null,`one pattern: ${one}`);
  assert.equal(decisionWord(`${before}\n${wording}`),null,`the words around one pattern changed: ${wording}`);
  assert.equal(decisionWord(`${wording}\n${before}`),null,`the other order: ${wording}`);
  assert.equal(decisionWord(`${before}\n${pattern}`),word,`the pattern itself changed: ${pattern}`);
 }
 // Spacing aside, one pattern is one.
 assert.equal(decisionWord('if (RE.test(a)) return;\nif ( RE.test( a ) ) return;'),null);
 assert.equal(decisionWord('re.match(P, a)\nre.match( P, a )'),null);
 // The same name called, read or in a string is not a declaration.
 for(const use of ['parseX(s)','return parseX(s);','const v = parseX(s);','items.map(parseX)','const name = "parseX";','export {parseX};'])assert.equal(decisionWord(use),null,use);
 // The bound is on this process's CPU time (a backtracking pattern spends CPU), not on the wall clock, which other
 // processes on a loaded machine stretch (2026-12-15: 4.9 s of wall time at a load average over 600).
 const c0=process.cpuUsage();
 const lines=unit=>(unit.repeat(Math.floor((KIND_LINE_MAX-1)/unit.length))+'\n').repeat(16);
 for(const text of ['function ('.repeat(6000),('const a = ('.repeat(360)+'\n').repeat(16),('A'.repeat(3999)+'\n').repeat(16),'/a.test('.repeat(8000),('new Set(['.repeat(440)+'\n').repeat(16),'a.match( '.repeat(7000),
  // Lines under the cap that open what they do not close (a pattern, a string, an argument).
  ...['/a.test(','/[','/','\\/','a.match(/','new RegExp(\'','new RegExp("a\\','re.match(r"','regexp.MustCompile(`','new RegExp(','\'','"\\','`','\'"`','// ',' # ','function parseX(\'','def (','DB.exec( ',
   '/[[[[[[[[','/[\\]','a.match(/[','new RegExp("a" + \'','new RegExp(a + ','re.compile(r"a" + `','/a[^/]+',
   // Classes that close, in a literal that does not: each must be read one way only.
   '[a]','/[a]','[a][','a.match(/[a]','/[\\]]','/[[','/a\\','x.match(/a['].map(lines),`/${'[a]'.repeat(1300)}`,`x.match(/${'[a]'.repeat(1300)}`,`/${'[a]'.repeat(40)}\n`.repeat(400)])decisionWord(text);
 const used=process.cpuUsage(c0),ms=(used.user+used.system)/1000;
 assert(ms<2000,`${ms} ms of CPU`);
});

test('a decision by the path: code named parser, lexer, tokenizer, matcher, validator or classifier; not guard, tests, documents, other names or the worktree name',()=>{
 const of=p=>sectionsFor([p]).filter(s=>!s.writing).map(s=>s.id);
 for(const p of ['src/parser.mjs','lib/lexer.py','internal/tokenizer/scan.go','src/url-matcher.ts','src/SpamClassifier.java','lib/input_validator.py','src/parsers/csv.ts'])
  assert.deepEqual(of(p),DECIDED,p);
 // With the sections the path had before.
 assert.deepEqual(of('app/validators/user.rb'),DECIDED);
 assert.deepEqual(of('web/components/FormValidator.tsx'),['precheck','method','boundary','decision','implementation']);
 // Not given: verbs and other words (the text decides), guard (measured: mostly not a change of a decision), words
 // inside other words, tests, documents, config.
 for(const p of ['src/a.mjs','src/parse.mjs','src/match.ts','src/delete-guard.mjs','src/guards/session.ts','src/guardian.ts','src/sparse.ts','src/matchmaking/queue.ts','src/classification.py','src/format.mjs','src/safeguards.ts'])assert.deepEqual(of(p),BASE,p);
 for(const p of ['test/parser.test.mjs','src/parser.test.ts','tests/test_lexer.py','spec/validators/user_spec.rb'])assert(!of(p).includes('decision'),p);
 for(const p of ['docs/parser.md','README.md','config/validator.yaml'])assert(!of(p).includes('decision'),p);
 assert(!isDecisionPath('.worktrees/20260101_000000-9-parser-guard/src/a.mjs')&&isDecisionPath('.worktrees/x-1-a/src/parser.mjs'));
 // start --path names the section (a Host without the hook reads it there).
 assert(startGuidance(['src/parser.mjs']).sections.includes(DECISION));
 assert(!startGuidance(['src/a.mjs']).sections.includes(DECISION)&&!startGuidance(['test/parser.test.mjs']).sections.includes(DECISION));
});

test('an edit gives the decision section by its path or by its own text, whole, once per session; not for a test, a document or an ordinary edit',t=>{
 const opts=state(t);
 const whole=sectionText(md,DECISION);
 // By the path alone (a text that writes nothing of it).
 const p=editContext(edit('src/parser.mjs','const a = 1;'),opts);
 assert.deepEqual(p.sections,DECIDED);
 assert(ctx(p.output).additionalContext.includes(`【skills/asc/references/implementation.md#${DECISION}】\n${whole}`),'the whole section');
 assert.equal(ctx(p.output).permissionDecision,undefined);
 // By the text alone, in a path that names nothing.
 for(const [text] of DECISION_HITS)assert.deepEqual(ids(edit('src/a.mjs',text),opts),DECIDED,text);
 for(const text of DECISION_MISSES)assert.deepEqual(ids(edit('src/a.mjs',text),opts),BASE,text);
 for(const [text] of DECISION_HITS_MORE)assert.deepEqual(ids(edit('src/a.mjs',text),opts),DECIDED,text);
 for(const text of DECISION_MISSES_MORE)assert.deepEqual(ids(edit('src/a.mjs',text),opts),BASE,text);
 // Review M1 (the counterexample as reported): an Edit that changes only the message of a line holding one pattern.
 assert.deepEqual(ids(edit('src/a.mjs',"if (!/^\\d+$/.test(id)) throw new Error('ID must be digits');",{old_string:"if (!/^\\d+$/.test(id)) throw new Error('bad id');"}),opts),BASE);
 assert.deepEqual(ids(edit('src/a.mjs',"const m = s.match(/^a/) || 'y';",{old_string:"const m = s.match(/^a/) || 'x';"}),opts),BASE);
 assert.deepEqual(ids({session_id:`s${n++}`,cwd:'/w',tool_name:'MultiEdit',tool_input:{file_path:'/w/src/a.mjs',edits:[{old_string:'if (RE.test(a)) return 1;',new_string:'if (RE.test(a)) return 2;'}]}},opts),BASE);
 // The header of a section chosen by the text names the word and says it arrives after the edit.
 const s={sid:'dec'};
 assert.deepEqual(ids(edit('src/a.mjs','const a = 1;',s),opts),BASE);
 const late=ctx(editContext(edit('src/a.mjs','export function parseLine(s){return s;}',s),opts).output).additionalContext;
 assert(late.startsWith(`ASCの案内（skills/asc/references/implementation.md#${DECISION}。書き込む内容に`)&&late.includes('`parseLine`')&&late.includes('この案内はその編集の後に届く')&&late.includes('1回だけ示す'),late.slice(0,200));
 assert(late.endsWith(whole));
 // Once: neither the text nor the path again; a subagent gets its own.
 assert.equal(editContext(edit('src/b.mjs','function tokenize(s){}',s),opts).output,'');
 assert.equal(editContext(edit('src/parser.mjs','const a = 1;',s),opts).output,'');
 assert.deepEqual(ids({...edit('src/b.mjs','function tokenize(s){}',s),agent_id:'sub'},opts),DECIDED);
 // start --path gives it at the start; the edits after it do not repeat it.
 assert.deepEqual(editContext(bash('node .agent-skill-chain/bin/asc.mjs start /w --path src/parser.mjs','dst'),opts).sections,DECIDED);
 assert.equal(editContext(edit('src/parser.mjs','function parseLine(s){}',{sid:'dst'}),opts).output,'');
 // The text being replaced counts (old_string), as for the other sections: a changed pattern is two uses.
 assert(ids(edit('src/a.mjs','if (/^b/.test(x)) return;',{old_string:'if (/^a/.test(x)) return;'}),opts).includes('decision'));
 // One pattern in the unchanged lines around a change (on both sides of an Edit or a MultiEdit) is one use: not given,
 // as for the same file written whole by Write.
 const CONTEXT='if (/^a/.test(x)) return;\n';
 assert.deepEqual(ids(edit('src/a.mjs',`${CONTEXT}const a = 2;`,{old_string:`${CONTEXT}const a = 1;`}),opts),BASE);
 assert.deepEqual(ids({session_id:`s${n++}`,cwd:'/w',tool_name:'MultiEdit',tool_input:{file_path:'/w/src/a.mjs',edits:[{old_string:`${CONTEXT}const a = 1;`,new_string:`${CONTEXT}const a = 2;`}]}},opts),BASE);
 assert.deepEqual(ids({session_id:`s${n++}`,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs',content:`${CONTEXT}const a = 2;`}},opts),BASE);
 // A test only, a document, an ASC or Host file: never, whatever is written.
 assert.deepEqual(ids(edit('test/a.test.mjs','function parseLine(s){} X.test(a)||Y.test(b)'),opts),['precheck','method','test','implementation']);
 assert.deepEqual(ids(edit('test/parser.test.mjs','const a = 1;'),opts),['precheck','method','test','implementation']);
 assert.deepEqual(ids(edit('docs/notes.md','function parseLine(s){}'),opts).filter(id=>!id.startsWith('writing')),[]);
 assert.equal(editContext(edit('.claude/hooks/parser.mjs','function parseLine(s){}'),opts).output,'');
 // With another section of the same edit.
 assert.deepEqual(ids(edit('src/a.mjs','function parseTax(s){ return Math.floor(s * TAX_RATE); }'),opts),['precheck','method','money','decision','implementation']);
 // A test written with the code in one Bash command: the code counts.
 assert(ids(bash("cat > src/a.mjs <<'E'\nexport function parseLine(s){return s;}\nE\ncat > test/a.test.mjs <<'E'\nimport {parseLine} from '../src/a.mjs';\nE"),opts).includes('decision'));
});

// The property: what is written decides, not the tool or the spelling of the command that writes it.
test('the same text written by Edit, Write, MultiEdit or Bash (here-document, echo, printf and tee, sh -c) gives the same sections',t=>{
 const opts=state(t);
 const writers={
  Edit:b=>edit('src/a.mjs',b),
  Write:b=>({session_id:`s${n++}`,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs',content:b}}),
  MultiEdit:b=>({session_id:`s${n++}`,cwd:'/w',tool_name:'MultiEdit',tool_input:{file_path:'/w/src/a.mjs',edits:[{old_string:'a',new_string:'b'},{old_string:'c',new_string:b}]}}),
  'here-document':b=>bash(`cat > src/a.mjs <<'E'\n${b}\nE`),
  'here-document, appended, absolute':b=>bash(`cat >> /w/src/a.mjs <<'E'\n${b}\nE`),
  echo:b=>bash(`echo '${b}' >> src/a.mjs`),
  'printf and tee after cd':b=>bash(`cd /w/src && printf '%s\\n' '${b}' | tee a.mjs`),
  'sh -c':b=>bash(`bash -c 'cat > src/a.mjs <<E\n${b}\nE'`),
 };
 // Texts without single quotes, $ or backticks, so that each writer holds them unchanged.
 const given=['export function parseLine(s){return s;}','if(RE.test(a)||OTHER_RE.test(b))return;','const WORDS = new Set(["if","else"]); const ok = w => WORDS.has(w);','const fee = Math.ceil(weight * perKg); function classify(x){return x;}'];
 const not=['const a = 1;','if(RE.test(a))return;','const v = parseLine(s);','const out = JSON.parse(text);','const s2 = s.replace(/a/g,1);'];
 for(const body of [...given,...not]){
  const want=ids(writers.Edit(body),opts);
  assert.equal(want.includes('decision'),given.includes(body),body);
  for(const [name,make] of Object.entries(writers))assert.deepEqual(ids(make(body),opts),want,`${name}: ${body}`);
 }
});

/* Review M1 on #2179. The property over rewritten lines: one final file gives one answer, whichever tool writes it and
 * however the tool splits it. Each case is a file of two lines of which the second is rewritten; every writer carries
 * both lines, with the replaced text (Edit, MultiEdit: the hook reads old_string too) or only the result (Write, Bash).
 * One class is apart, and is named: an Edit that changes the pattern itself shows two patterns (the replaced one and
 * the new one) and is given, while the result alone shows one and is not (a Write of one pattern is never given, and a
 * tool that shows only the result cannot show that a pattern changed). Every other class must agree across all writers. */
test('a rewritten line: the same final file gives the same answer by Edit, MultiEdit, Write and Bash, except that only a tool carrying the replaced text shows a changed pattern',t=>{
 const opts=state(t);
 const FILE='/w/src/a.mjs',call=(tool_name,tool_input)=>({session_id:`s${n++}`,cwd:'/w',tool_name,tool_input:{file_path:FILE,...tool_input}});
 // {head, before, after}: head is the unchanged first line of the file.
 const carrying={
  Edit:c=>call('Edit',{old_string:`${c.head}\n${c.before}`,new_string:`${c.head}\n${c.after}`}),
  'MultiEdit, one edit':c=>call('MultiEdit',{edits:[{old_string:`${c.head}\n${c.before}`,new_string:`${c.head}\n${c.after}`}]}),
  'MultiEdit, an edit per line':c=>call('MultiEdit',{edits:[{old_string:c.head,new_string:c.head},{old_string:c.before,new_string:c.after}]}),
 };
 const result={
  Write:c=>call('Write',{content:`${c.head}\n${c.after}\n`}),
  'here-document':c=>bash(`cat > src/a.mjs <<'E'\n${c.head}\n${c.after}\nE`),
  'here-document, absolute':c=>bash(`cat > /w/src/a.mjs <<'E'\n${c.head}\n${c.after}\nE`),
  'redirected printf':c=>bash(`printf '%s\\n' '${c.head}' '${c.after}' > src/a.mjs`),
 };
 const PLAIN='const limit = 3;',ONE='const HEX = /^[0-9a-f]+$/; const isHex = s => HEX.test(s);';
 const cases=[];
 // The kinds of line (PATTERN_FORMS: every form of a pattern use) by what the rewrite changes, by what the line above holds.
 for(const [before,wording,pattern] of PATTERN_FORMS){
  if(before.includes("'"))continue;
  cases.push({kind:'wording, one pattern',head:PLAIN,before,after:wording,want:false});
  cases.push({kind:'wording, the same pattern above',head:before,before,after:wording,want:false});
  cases.push({kind:'wording, another pattern above',head:ONE,before,after:wording,want:true});
  cases.push({kind:'pattern changed',head:PLAIN,before,after:pattern,want:'carrying'});
  cases.push({kind:'pattern changed, another pattern above',head:ONE,before,after:pattern,want:true});
 }
 cases.push({kind:'no pattern',head:PLAIN,before:'const label = "Save";',after:'const label = "Store";',want:false});
 cases.push({kind:'unchanged pattern above',head:'if (/^a/.test(x)) return;',before:'const a = 1;',after:'const a = 2;',want:false});
 cases.push({kind:'two patterns on the line, wording',head:PLAIN,before:'if (A.test(x) || B.test(y)) throw new Error("bad");',after:'if (A.test(x) || B.test(y)) throw new Error("worse");',want:true});
 cases.push({kind:'a second pattern added',head:PLAIN,before:'const ok = A.test(x);',after:'const ok = A.test(x) || B.test(y);',want:true});
 cases.push({kind:'a pattern removed',head:PLAIN,before:'const ok = A.test(x) || B.test(y);',after:'const ok = A.test(x);',want:'carrying'});
 cases.push({kind:'declaration, wording',head:PLAIN,before:'function parseLine(s){ throw new Error("bad"); }',after:'function parseLine(s){ throw new Error("worse"); }',want:true});
 cases.push({kind:'a declaration renamed away',head:PLAIN,before:'function parseLine(s){ return s; }',after:'function readLine(s){ return s; }',want:'carrying'});
 cases.push({kind:'word list, wording',head:'const STOP = new Set(["a","the"]);',before:'if (STOP.has(w)) throw new Error("bad");',after:'if (STOP.has(w)) throw new Error("worse");',want:true});
 assert.equal(cases.length,PATTERN_FORMS.length*5+8);
 let apart=0;
 for(const c of cases){
  const name=`${c.kind}: ${c.before} -> ${c.after}`;
  for(const [writer,make] of Object.entries(carrying))assert.equal(ids(make(c),opts).includes('decision'),c.want!==false,`${writer}: ${name}`);
  for(const [writer,make] of Object.entries(result))assert.equal(ids(make(c),opts).includes('decision'),c.want===true,`${writer}: ${name}`);
  // The same final file, the same sections otherwise.
  const want=ids(result.Write(c),opts).filter(id=>id!=='decision');
  for(const make of [...Object.values(carrying),...Object.values(result)])assert.deepEqual(ids(make(c),opts).filter(id=>id!=='decision'),want,name);
  if(c.want==='carrying')apart++;
 }
 // Only the named classes differ by the tool: the replaced text held a pattern or a declaration the result does not.
 assert.equal(apart,PATTERN_FORMS.filter(f=>!f[0].includes("'")).length+2);
 // The hook reads the tool's input, never the file: an Edit that carries the rewritten line alone is judged by that
 // line (a pattern elsewhere in the file is not seen).
 assert(!ids(call('Edit',{old_string:PATTERN_FORMS[0][0],new_string:PATTERN_FORMS[0][1]}),opts).includes('decision'));
 assert(ids(call('Edit',{old_string:PATTERN_FORMS[0][0],new_string:PATTERN_FORMS[0][2]}),opts).includes('decision'));
});

test('the decision section is guidance only and fail-open: an unreadable or oversized text leaves the path to decide; the hook never denies or asks',t=>{
 const opts=state(t);
 const bad={get old_string(){throw new Error('boom');}};
 const unread=input=>({session_id:`s${n++}`,cwd:'/w',tool_name:'MultiEdit',tool_input:{...input,edits:[bad]}});
 assert.deepEqual(ids(unread({file_path:'/w/src/a.mjs'}),opts),['precheck','method','implementation','impl-logs']);
 assert.deepEqual(ids(unread({file_path:'/w/src/parser.mjs'}),opts),['precheck','method','decision','implementation','impl-logs'],'the path still decides');
 const big=`${'x'.repeat(65536)}\nfunction parseLine(s){}`;
 assert.deepEqual(ids({session_id:`s${n++}`,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs',content:big}},opts),['precheck','method','implementation','impl-logs'],'over the cap: not read');
 assert.deepEqual(sectionsFor([],[],true,{docker:false,workspace:false,text:'',body:'function parseLine(s){}'}).map(s=>s.id),BASE,'an unknown path');
 assert.deepEqual(sectionsFor(['README.md'],[],false,{body:'function parseLine(s){}'}).filter(s=>!s.writing).map(s=>s.id),[],'a document');
 for(const tool_name of ['Edit','Write','MultiEdit']){
  const h=ctx(preToolUse({session_id:`d-${tool_name}`,cwd:'/w',tool_name,tool_input:{file_path:'/w/src/a.mjs',old_string:'a',new_string:'function parseLine(s){}',content:'function parseLine(s){}',edits:[{old_string:'a',new_string:'function parseLine(s){}'}]}},opts));
  assert.equal(h.permissionDecision,undefined,tool_name);
  assert(h.additionalContext.includes(`#${DECISION}`),tool_name);
 }
 // A missing section in the packaged reference gives no such section and nothing else changes (guidanceOf null).
 const dir=tempDir('asc-kind-pkg-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.mkdirSync(path.join(dir,'skills/asc/references'),{recursive:true});
 fs.writeFileSync(path.join(dir,'skills/asc/references/implementation.md'),md.replace(`## ${DECISION}`,'## 別の見出し'));
 assert.deepEqual(ids(edit('src/a.mjs','function parseLine(s){}'),{...opts,packageRoot:dir}),BASE);
});

test('the decision section is short and general, and the entry does not grow',()=>{
 const g=guidanceOf(SECTIONS.find(s=>s.id==='decision'));
 assert(g);
 assert(Buffer.byteLength(g.text)<=1300&&Buffer.byteLength(g.text)<=GUIDANCE_MAX_BYTES,`${Buffer.byteLength(g.text)} B`);
 // #2179: the partitions, the properties and the old-new comparison are chosen from「書く前に」(one list for every change);
 // the section keeps what is particular to a decision.
 for(const want of ['「書く前に」のscenarioと技法（partition・table・property・old-new）','判断できない入力','別の書き方','再利用','設計','弱めて','担う層（OS・Host・入力の形式・この関数）','確立した方法'])assert(g.text.includes(want),want);
 // General rules: no file name, identifier, tool or task word.
 for(const w of [/\.mjs|\.js|src\//,/[A-Za-z_]{3,}\(/,/guard|hook|risk-check|bench|rescore|verdict|light|worktree|glob|sed\b/i,/Reviewer|Medium|High|Low/])assert(!w.test(g.text),`${w}`);
 const skill=fs.readFileSync(path.join(root,'skills/asc/SKILL.md'),'utf8');
 assert(!skill.includes(DECISION));
});

test('the rules are short, general, and add nothing to the entry: sizes, no words of one task, SKILL.md unchanged in size',()=>{
 const storage=guidanceOf(SECTIONS.find(s=>s.id==='storage')),money=guidanceOf(SECTIONS.find(s=>s.id==='money'));
 assert(storage&&money);
 // The whole of what a session can get more than before: the new paragraph of the stored-data section and the money section.
 const added=storage.text.split('\n\n').at(-1);
 assert(added.startsWith('移し替えの処理と、移し替え後のデータへの書込み口'),added.slice(0,20));
 // #2179 (first-review convergence): +80 B over the earlier 600 B / 1400 B for the writer side (3 of 3 trials of a
 // stored-shape task got the same finding: a writer saved the old shape, null or an unnormalized value). Only the
 // migration is kept from saving the old shape (the coexistence period may write both shapes); every writer, the
 // migration and the add/update paths, normalizes or rejects a null the contract forbids and an unnormalized input.
 assert(Buffer.byteLength(added)<=680,`${Buffer.byteLength(added)} B`);
 // #2179: the migration and every writer (the add and update paths) decide their behaviour by the scenarios and the
 // techniques of「書く前に」. What is particular to stored data stays: both shapes are there, a migration may run again,
 // the inputs of a stored shape are scenarios, no writer saves a null the contract forbids, other readers of the data.
 for(const want of ['書込み口（追加・更新）','「書く前に」のscenarioと技法（partition・invariant・property・impact）','旧い形と新しい形が混じり','再び実行されうる','同じデータを読む他の処理'])assert(added.includes(want),want);
 assert(money.text.includes('「書く前に」のscenarioと技法（repr・partition・property）')&&money.text.includes('要求から読み取る')&&money.text.includes('式を写した箇所'));
 assert(!added.includes('書込みは新しい形だけ'),'not every write: the coexistence period may write both shapes');
 assert(Buffer.byteLength(money.text)<=900,`${Buffer.byteLength(money.text)} B`);
 assert(Buffer.byteLength(storage.text)<=GUIDANCE_MAX_BYTES&&Buffer.byteLength(storage.text)<=1420,`${Buffer.byteLength(storage.text)} B`);
 // General rules: no file name, identifier or value of a task (the bench tasks' own words are the examples here).
 for(const text of [added,money.text])for(const w of [/\.mjs|\.js|src\//,/[A-Za-z_]{3,}\(/,/schemaVersion|tags?|notes?|invoice|quote|coupon|クーポン|タグ|メモ|請求書|見積/i,/10%|1円|円未満/])
  assert(!w.test(text),`${w}: ${text.slice(0,30)}`);
 // The entry does not grow: it names the stored-data section already, and the money section comes by the hook and start.
 const skill=fs.readFileSync(path.join(root,'skills/asc/SKILL.md'),'utf8');
 assert(!skill.includes(MONEY));
 assert(skill.includes(`#${STORAGE})`));
});

// #2179: one list for every change of code, given once and before the first change; the sections of a kind of change keep
// what is particular to the kind and do not list inputs or techniques again.
// (PR #2313 initial review part-01 M1) What the kind's own section keeps beside the list: the inputs particular to the
// kind are named as scenarios (a list of labels did not ask for them), a writer never saves a null the contract forbids,
// and a fix is checked red first with its opposite side. Each is only in its kind's section (no other copy in skills/).
test('the sections of a kind keep the inputs and the rules particular to the kind: stored data, money, a fix of a decision',()=>{
 const text=id=>guidanceOf(SECTIONS.find(s=>s.id===id)).text;
 for(const want of ['旧い形','版の印が無い','null・空','既に新しい形','知らない版','契約上無効なnull・正規化前の入力を保存せず','正規化か拒否'])assert(text('storage').includes(want),`storage: ${want}`);
 for(const want of ['0・空の明細','端数の出る値と出ない値','上限・下限とその超過','率の両端（0%・100%）','対象が無い'])assert(text('money').includes(want),`money: ${want}`);
 for(const want of ['反例のtestが修正前に落ちることを確かめてから直し','反対側の入力（通るべき入力・止めるべき入力）も同じtestに足す'])assert(text('decision').includes(want),`decision: ${want}`);
});

const METHOD='書く前に';
test('the list before writing comes once with the first read or change of code of every kind, before the sections chosen by what an edit writes, and not with documents',t=>{
 const opts=state(t),text=sectionText(md,METHOD);
 const given=r=>r.output?ctx(r.output).additionalContext:'';
 // Every kind of change (by path or by what the edit writes), and a plain one: the list is in the first guidance.
 for(const [file,body] of [['src/a.mjs','const a = 1;'],['src/tax.mjs','const a = 1;'],['db/migrate/001_add.rb','x'],['src/parser.mjs','x'],['src/permissions.mjs','x'],['web/A.tsx','x'],['test/a.test.mjs','x'],
  ['src/a.mjs','if (d.schemaVersion < 2) migrate(d);'],['src/a.mjs','return Math.floor(amount * TAX_RATE);'],['src/a.mjs','function parseLine(s){}']]){
  const sid=`m${n++}`,first=editContext(edit(file,body,{sid}),opts);
  assert(first.sections.includes('method'),`${file}: ${first.sections}`);
  assert.equal(first.sections.indexOf('method'),1,'right after the check before a change');
  assert.equal(given(first).split(text).length,2,`${file}: the whole section, once`);
  assert(given(first).includes(`【skills/asc/references/implementation.md#${METHOD}。変更の前に1回】`));
  const again=editContext(edit(file,body,{sid}),opts);
  assert(!(again.sections??[]).includes('method')&&!given(again).includes(text),'once per session');
 }
 // A read of code inside ASC work gives it with the read, so before the first change; the sections chosen by what the
 // later edit writes (which arrive after that edit) come without it.
 const sid=`m${n++}`,read=editContext({session_id:sid,cwd:'/w/.worktrees/20260101_000000-9-x',tool_name:'Bash',tool_input:{command:'cat src/a.mjs'}},opts);
 assert.deepEqual(read.sections,['precheck','method','implementation']);
 assert(given(read).includes(text));
 const later=editContext({session_id:sid,cwd:'/w/.worktrees/20260101_000000-9-x',tool_name:'Edit',tool_input:{file_path:'/w/.worktrees/20260101_000000-9-x/src/a.mjs',old_string:'x',new_string:'function parseLine(s){}'}},opts);
 assert.deepEqual(later.sections,['decision']);
 assert(!given(later).includes(text)&&given(later).includes('「書く前に」のscenarioをtestにする'),'the late header names the list already given');
 // Documents only, and the text of a commit: no list.
 assert(!(editContext(edit('docs/a.md','x'),opts).sections??[]).includes('method'));
 assert(!(editContext(bash("git commit -m 'x'"),opts).sections??[]).includes('method'));
 // A Host without the hook: start names the section for every change of code.
 for(const paths of [['src/a.mjs'],['src/tax.mjs'],['db/migrate/001_add.rb'],[]])assert.equal(startGuidance(paths,{env:{}}).sections[1],METHOD,paths.join());
 assert.equal(startGuidance(['docs/a.md'],{env:{}})?.sections,undefined);
});

test('the sections of a kind of change do not list inputs or techniques again: they name the list and keep what is particular to the kind',()=>{
 const text=id=>guidanceOf(SECTIONS.find(s=>s.id===id)).text;
 const kinds=['storage','money','decision'];
 for(const id of kinds){
  assert(text(id).includes('「書く前に」のscenarioと技法（'),id);
  // No list of inputs to test, and no description of a technique (the names alone point to the list).
  for(const w of [/次の入力をテストにする/,/境界の値をテストにする：/,/入力の区分を1つのテストの表にする/,/性質を1つ以上/,/2度行って|往復で同じ|全書込み口|決定表|状態遷移/,/Given|When|Then/])assert(!w.test(text(id)),`${id}: ${w}`);
 }
 // Within the bounds of the earlier tests. (PR #2313 initial review part-01 M1) +235 B storage, +165 B money, +236 B
 // decision over the sizes with labels only: the inputs particular to the kind and the red-first fix are kept.
 // #2348: +144 B decision (900 before): the layer and the established method are checked before a decision is added.
 assert(Buffer.byteLength(text('storage'))<=1420&&Buffer.byteLength(text('money'))<=880&&Buffer.byteLength(text('decision'))<=1040);
 // The check before a change no longer holds the unverified-premise rule: it is in the list (asked of every change).
 const pre=text('precheck'),list=sectionText(md,METHOD);
 assert(!pre.includes('未確認の前提')&&list.includes('結果を左右する前提は許可の範囲で最小の実行で先に確かめる'));
 // The authorization section and the questions for a test are unchanged by the list (pinned by their text).
 assert(text('authz').startsWith('認可の関数（利用者に操作を許すかを返す関数）を変える前に、次の反例をテストにし'));
 assert(text('authz').includes('空の利用者（`{}`）')&&text('authz').includes('fail-closed')&&!text('authz').includes(METHOD));
 assert(text('test').startsWith('テストを足す・変える前と、機能を消すときに、次を確かめる。'));
});

// #2179: every way of starting the work, and when the list arrives (the hook's context comes with the result of the call
// it is attached to, so "before the first change" means with an earlier call than the first change).
test('the list arrives before the first change whichever way the work starts inside ASC, once; the two ways it cannot are pinned',t=>{
 const opts=state(t),W='/w/.worktrees/20260101_000000-9-x';
 const call=(sid,tool_name,tool_input,cwd='/w')=>editContext({session_id:sid,cwd,tool_name,tool_input},opts).sections??[];
 const create='node .agent-skill-chain/bin/asc.mjs worktree-create . 9 feature x main';
 const editOf=(dir='/w')=>['Edit',{file_path:`${dir}/src/a.mjs`,old_string:'a',new_string:'b'}];
 // [name, the calls in order (the Read tool has no hook: it is not a call here), the index of the call that gives the list, the index of the first change]
 const routes=[
  ['worktree-create alone, then the Read tool, then an edit',[['Bash',{command:create}],editOf(W)],0,1],
  ['worktree-create with the first read in one call',[['Bash',{command:`${create} && cd .worktrees/*-9-x && cat src/a.mjs`}],editOf(W)],0,1],
  ['worktree-create, then a read by Bash, then an edit',[['Bash',{command:create}],['Bash',{command:'cat src/a.mjs'},W],editOf(W)],0,2],
  ['worktree-create, then a write by Bash straight away',[['Bash',{command:create}],['Bash',{command:"cat >> src/a.mjs <<'E'\nx\nE"},W]],0,1],
  ['resuming: start of the worktree, then an edit',[['Bash',{command:'node .agent-skill-chain/bin/asc.mjs start . --path src/a.mjs'},W],editOf(W)],0,1],
  ['resuming without start: a read by Bash in the worktree, then an edit',[['Bash',{command:'cat src/a.mjs'},W],editOf(W)],0,1],
  // The two that cannot be before: the hook sees no call before the change.
  ['no start at all: the first call is the edit',[editOf()],0,0],
  ['resuming without start, only the Read tool, then an edit',[editOf(W)],0,0],
 ];
 for(const [name,calls,gives,firstChange] of routes){
  const sid=`route${n++}`,got=calls.map(([tool,input,cwd])=>call(sid,tool,input,cwd));
  const at=got.map((s,i)=>s.includes('method')?i:-1).filter(i=>i>=0);
  assert.deepEqual(at,[gives],`${name}: given once, with call ${gives} (${JSON.stringify(got)})`);
  assert.equal(gives<firstChange,name.startsWith('no start at all')||name.includes('only the Read tool')?false:true,name);
 }
 // worktree-create alone gives the list only (the kind of the work is not known yet); a worktree for documents gives nothing.
 assert.deepEqual(call(`route${n++}`,'Bash',{command:create}),['method']);
 assert.deepEqual(call(`route${n++}`,'Bash',{command:'node .agent-skill-chain/bin/asc.mjs worktree-create . 9 docs x main'}),[]);
 const text=ctx(editContext({session_id:`route${n++}`,cwd:'/w',tool_name:'Bash',tool_input:{command:create}},opts).output).additionalContext;
 assert.match(text,/^ASCの案内（worktree-createで作った作業場所でコードを書く前に読む節。各節はこのsessionで1回だけ示す）\n【skills\/asc\/references\/implementation\.md#書く前に。変更の前に1回】\n/);
 // A Host without the hook: the output of start (worktree-create runs it) names the section, for every change of code.
 assert(startGuidance(['src/a.mjs'],{env:{}}).sections.includes(METHOD)&&startGuidance([],{env:{}}).sections.includes(METHOD));
});
