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
import {KIND_LINE_MAX,GUIDANCE_MAX_BYTES,SECTIONS,guidanceOf,isMigrationPath,isMoneyPath,moneyWord,sectionText,sectionsFor,storedDataWord} from '../src/guidance-section.mjs';
import {editContext,preToolUse} from '../src/edit-context.mjs';
import {commandBody} from '../src/bash-writes.mjs';
import {PROTECTED} from '../src/risk-check.mjs';
import {startGuidance} from '../src/worktree-execution.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const md=fs.readFileSync(path.join(root,'skills/asc/references/implementation.md'),'utf8');
const STORAGE='保存済みデータの形を変えるとき',MONEY='金額を計算するとき';
const state=t=>{const dir=tempDir('asc-kind-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return {stateDir:path.join(dir,'state'),probe:()=>({docker:false,workspace:false})};};
const ctx=out=>JSON.parse(out).hookSpecificOutput;
let n=0;
const edit=(file,new_string,{sid=`s${n++}`,cwd='/w',old_string='x'}={})=>({session_id:sid,cwd,tool_name:'Edit',tool_input:{file_path:`${cwd}/${file}`,old_string,new_string}});
const bash=(command,sid=`b${n++}`)=>({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command}});
const ids=(input,opts)=>editContext(input,opts).sections??[];
const BASE=['precheck','implementation'];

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
 const t0=Date.now();
 for(const text of ['a*'.repeat(32768),('a /'.repeat(1300)+'\n').repeat(16),('/*'.repeat(1999)+'\n').repeat(16)]){moneyWord(text);storedDataWord(text);}
 assert(Date.now()-t0<2000,`${Date.now()-t0} ms`);
});

test('paths: a migration or money name in a code path (tests too) gives its own section and not the boundary section; other names and documents give nothing more',()=>{
 const of=p=>sectionsFor([p]).filter(s=>!s.writing).map(s=>s.id);
 for(const p of ['src/migrate.mjs','lib/data_migration.py','scripts/migrate-users.ts','tools/backfill_orders.go','internal/store/schema_version.go','app/Services/ProfileMigrator.php'])
  assert.deepEqual(of(p),['precheck','storage','implementation'],p);
 assert.deepEqual(of('test/migrate.test.mjs'),['precheck','test','storage','implementation']);
 // A file named for the stored data itself (the change that forgets the migration never writes the word).
 for(const p of ['src/db.ts','src/database.py','src/storage.ts','src/persistence.mjs','src/userRepository.ts','lib/local_storage.py','internal/order_dao.go'])
  assert.deepEqual(of(p),['precheck','storage','implementation'],p);
 for(const p of ['src/tax.mjs','app/services/payroll/overtime.rb','internal/billing/proration.go','src/VatCalculator.java','web/discount_rules.ts','lib/salary.py'])
  assert.deepEqual(of(p),['precheck','money','implementation'],p);
 // Decided misses by the name alone (pinned): names of money in code that often calculates nothing; the edit's text decides.
 for(const p of ['src/invoice.mjs','src/payments/webhook.ts','lib/currency_format.py','lib/pricing.py','src/ShippingFee.java'])
  assert.deepEqual(of(p),BASE,p);
 assert.deepEqual(of('web/components/PriceTag.tsx'),['precheck','boundary','implementation']);
 assert.deepEqual(of('test/tax.test.mjs'),['precheck','test','money','implementation']);
 // A directory that held stored data before still gives both of its sections, and the new paragraph with them.
 assert.deepEqual(of('db/migrations/0002_rename.sql'),['precheck','storage','boundary','implementation']);
 // Neither: names that only look alike, generic names, a store that may hold no saved data, documents.
 for(const p of ['src/store.mjs','src/syntax.ts','src/taxonomy/tree.py','src/feedback.ts','src/quote.mjs','src/cart.mjs','src/rate-limit.ts','src/version.ts','src/total.go','src/parser.mjs','scripts/checkout.sh'])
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
 assert.deepEqual(m.sections,['precheck','storage','implementation']);
 assert(ctx(m.output).additionalContext.includes(`【skills/asc/references/implementation.md#${STORAGE}】\n${storage}`),'the whole section');
 assert.equal(ctx(m.output).permissionDecision,undefined);
 const x=editContext(edit('src/tax.mjs','const a = 1;'),opts);
 assert.deepEqual(x.sections,['precheck','money','implementation']);
 assert(ctx(x.output).additionalContext.includes(`【skills/asc/references/implementation.md#${MONEY}】\n${money}`));
 // By the text, in a path that names nothing: other businesses, languages and storage.
 for(const [file,text] of [['lib/upgrade_profiles.py','if doc.get("schema_version", 0) < 3:\n    doc = to_v3(doc)'],['internal/settings/file.go','_, err := db.Exec("ALTER TABLE settings ADD COLUMN theme TEXT")'],
  ['src/prefs.ts','req.onupgradeneeded = () => upgrade(req.result)'],['app/jobs/nightly.rb','ProfileMigrator.new(rows).run']])
  assert.deepEqual(ids(edit(file,text),opts),['precheck','storage','implementation'],file);
 for(const [file,text] of [['src/shipping.ts','const shippingFee = Math.ceil(weight * perKg);'],['app/hr/overtime.rb','(hours * wage * 1.25).floor'],['core/order.py','vat = (net * Decimal("0.2")).quantize(CENT)'],
  ['src/quote.mjs','const tax = taxOf(sub);'],['src/invoice.mjs','const due = net - discountFor(net, code);'],['lib/pricing.py','price = round(base * factor, 2)']])
  assert.deepEqual(ids(edit(file,text),opts),['precheck','money','implementation'],file);
 // The text being replaced counts (old_string), and Write, MultiEdit and a Bash here-document are read the same way.
 assert(ids(edit('src/a.mjs','x',{old_string:'return Math.round(amount * TAX_RATE)'}),opts).includes('money'));
 assert(ids({session_id:`s${n++}`,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs',content:'export const LATEST = 2;\nexport function migrate(d){return d;}\n'}},opts).includes('storage'));
 assert(ids({session_id:`s${n++}`,cwd:'/w',tool_name:'MultiEdit',tool_input:{file_path:'/w/src/a.mjs',edits:[{old_string:'a',new_string:'b'},{old_string:'c',new_string:'const discount = 0;'}]}},opts).includes('money'));
 assert(ids(bash("cat > src/a.mjs <<'E'\nexport const schemaVersion = 2;\nE"),opts).includes('storage'));
 assert(ids(bash("sed -i '' 's/Math.round(sub \\* TAX_RATE)/taxOf(sub)/' src/a.mjs"),opts).includes('money'));
 // A division in a here-document is not taken for an absolute path.
 assert(ids(bash("cat > src/a.mjs <<'E'\nconst fee = total / 3;\nE"),opts).includes('money'));
 // Both in one edit.
 assert.deepEqual(ids(edit('src/a.mjs','if (d.schemaVersion < 2) d.tax = Math.floor(d.net * 0.1);'),opts),['precheck','storage','money','implementation']);
 // Neither: the same as before this change, byte for byte of the section list.
 for(const [file,text] of [['src/a.mjs','const a = 1;'],['src/parser.mjs','const syntax = taxonomy(feedback); const totalCount = Math.round(x * 2);'],['src/store.mjs','const note = {id, title, labels: [...labels]};'],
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
 assert.deepEqual(ids({...edit('src/b.mjs','const tax = 1; migrate(d);',s),agent_id:'sub'},opts),['precheck','storage','money','implementation']);
 // start --path gives them at the start; the edits after it do not repeat them.
 const st=editContext(bash('node .agent-skill-chain/bin/asc.mjs start /w --path src/migrate.mjs --path src/tax.mjs','st'),opts);
 assert.deepEqual(st.sections,['precheck','storage','money','implementation']);
 assert.equal(editContext(edit('src/migrate.mjs','const tax = migrate(d);',{sid:'st'}),opts).output,'');
 // A read of code inside ASC work gives only the two general sections; the section of the path stays with the write.
 const rd=editContext({session_id:'rd',cwd:'/w/.worktrees/x-1-a',tool_name:'Bash',tool_input:{command:'cat src/migrate.mjs src/tax.mjs'}},opts);
 assert.deepEqual(rd.sections,BASE);
 assert.deepEqual(ids(edit('src/migrate.mjs','const a = 1;',{sid:'rd',cwd:'/w/.worktrees/x-1-a'}),opts),['storage']);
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
 const SLUG='20260101_000000-9-tax-migrate-fix',BOTH=['precheck','storage','money','implementation'];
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
 }
 // sed and perl: the files are paths, the script is what is written (an address is not an absolute path).
 assert.deepEqual(ids(at(`sed -i '' 's/a/b/' .worktrees/${SLUG}/src/a.mjs`),opts),BASE);
 assert.deepEqual(ids(at(`perl -pi -e 's/a/b/' .worktrees/${SLUG}/src/a.mjs`),opts),BASE);
 assert.deepEqual(ids(at("sed -i '' '/tax/d' src/a.mjs"),opts),['precheck','money','implementation']);
 assert.deepEqual(ids(at("sed -i '' -e '/schemaVersion/d' src/a.mjs"),opts),['precheck','storage','implementation']);
 assert.deepEqual(ids(at("sed -i.bak '/migrate(/,/^}/d' /w/src/a.mjs"),opts),['precheck','storage','implementation']);
 assert.deepEqual(ids(at("perl -pi -e 's/tax/levy/' src/a.mjs"),opts),['precheck','money','implementation']);
 // The text itself: the commands run by find -exec and xargs are read the same way, and no path word is left.
 assert.equal(commandBody("find lib/tax-rules -name '*.mjs' -exec sed -i '' 's/tax/levy/' {} +"),"find -name *.mjs sed -i  s/tax/levy/");
 assert.equal(commandBody("ls src/tax | xargs -n1 sed -i.bak -e '/migrate/d'"),"ls\nxargs sed -i.bak -e /migrate/d");
 assert.equal(commandBody(`cd ~/x-tax && FOO=1 node -e "fs.writeFileSync('out/tax.txt', String(1))" > "$D/migrate.log" 2>&1`),"cd\nFOO=1 node fs.writeFileSync('', String(1))");
 // A regular expression, or a string that looks like a path, in what is written is content.
 assert.deepEqual(ids(at(here('src/a.mjs','if (/tax/.test(name)) return;')),opts),['precheck','money','implementation']);
 assert.deepEqual(ids(at(here('src/a.mjs',"const steps = load('/var/lib/app/migrate');")),opts),['precheck','storage','implementation']);
 // The literal path of an inline interpreter's write is cut where the write names it; the same letters in the code stay.
 assert.equal(commandBody(`python3 -c "open('tax','w').write(tax_table)"`),"python3 open('','w').write(tax_table)");
 assert.equal(commandBody("ls | xargs -n 1 sed -i.bak 's/tax/levy/'"),"ls\nxargs sed -i.bak s/tax/levy/");
 // A long word of slashes does not slow the reading down (the cap of the text is 65,536 characters).
 const t0=Date.now();
 for(const word of ['/'.repeat(60000)+' x','a/'.repeat(30000)+'"','/a'.repeat(30000)+'!'])commandBody(`run '${word}' && git add '${word}'`);
 assert(Date.now()-t0<2000,`${Date.now()-t0} ms`);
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
 const STORED=['precheck','storage','implementation'];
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
 assert.deepEqual(ids(unread({file_path:'/w/src/a.mjs'}),opts),['precheck','implementation','impl-logs'],'unreadable: nothing more than before');
 assert.deepEqual(ids(unread({file_path:'/w/src/tax.mjs'}),opts),['precheck','money','implementation','impl-logs'],'the path still decides');
 const big=`${'x'.repeat(65536)}\nmigrate(); const tax = 1;`;
 assert.deepEqual(ids({session_id:`s${n++}`,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs',content:big}},opts),['precheck','implementation','impl-logs'],'over the cap: not read');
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

test('the rules are short, general, and add nothing to the entry: sizes, no words of one task, SKILL.md unchanged in size',()=>{
 const storage=guidanceOf(SECTIONS.find(s=>s.id==='storage')),money=guidanceOf(SECTIONS.find(s=>s.id==='money'));
 assert(storage&&money);
 // The whole of what a session can get more than before: the new paragraph of the stored-data section and the money section.
 const added=storage.text.split('\n\n').at(-1);
 assert(added.startsWith('移し替えの処理を書く・変える前に'),added.slice(0,20));
 assert(Buffer.byteLength(added)<=600,`${Buffer.byteLength(added)} B`);
 assert(Buffer.byteLength(money.text)<=900,`${Buffer.byteLength(money.text)} B`);
 assert(Buffer.byteLength(storage.text)<=GUIDANCE_MAX_BYTES&&Buffer.byteLength(storage.text)<=1400);
 // General rules: no file name, identifier or value of a task (the bench tasks' own words are the examples here).
 for(const text of [added,money.text])for(const w of [/\.mjs|\.js|src\//,/[A-Za-z_]{3,}\(/,/schemaVersion|tags?|notes?|invoice|quote|coupon|クーポン|タグ|メモ|請求書|見積/i,/10%|1円|円未満/])
  assert(!w.test(text),`${w}: ${text.slice(0,30)}`);
 // The entry does not grow: it names the stored-data section already, and the money section comes by the hook and start.
 const skill=fs.readFileSync(path.join(root,'skills/asc/SKILL.md'),'utf8');
 assert(!skill.includes(MONEY));
 assert(skill.includes(`#${STORAGE})`));
});
