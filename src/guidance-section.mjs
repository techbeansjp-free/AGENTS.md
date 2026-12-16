/** The ASC guidance sections that apply to changed paths (#2039 C4改; all matching sections since #2056): sections of the
 * packaged skills/asc/references/implementation.md, chosen from the paths by fixed patterns (no model; the project's files
 * are never read. The edit-context hook also reads the edit tool's own input for the authorization section and for the
 * stored-data, money and decision sections, #2179). The common section (変更前の確認) and the general one (実装と検証の実行) apply to every change except one
 * of documents only (#2076: build, tests and Docker say nothing to a change of documents); tests, stored-data shapes
 * and UI/API/persistence boundaries add theirs. The
 * writing sections (#2076, of skills/work-coordination/SKILL.md) apply to documents and to the text of a commit or a PR
 * (texts: 'commit' | 'pr'), never to code only. Each section is given whole or not at all (GUIDANCE_MAX_BYTES, held for
 * every section by a test). */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {authzPathName} from './authz-line.mjs';

/* #2179: whether a path or the text of an edit names a migration of stored data, or a calculation of money, so the
 * edit-context hook gives the rules for it (保存済みデータの形を変えるとき, 金額を計算するとき) with the first such edit,
 * before the independent review finds what they ask for. Like the narrow authorization words of src/authz-line.mjs:
 * fixed words as whole parts of an identifier (split at _ - and camelCase), comment lines not read, long lines not read,
 * the project's files never read. It only selects guidance: no decision depends on it. The words are of the two domains
 * in general (any business, file name, language or storage), never of one task. */
export const KIND_LINE_MAX=4000;
const words=id=>id.replace(/([A-Z]+)([A-Z][a-z])/g,'$1_$2').replace(/([a-z])([A-Z0-9])/g,'$1_$2').replace(/([0-9])([A-Za-z])/g,'$1_$2').toLowerCase().split(/[_0-9]+/).filter(Boolean);
const COMMENT_LINE=/^\s*(?:\/\/|#(?:\s|$)|\*(?:\s|$)|\/\*|<!--|--\s)/;
const IDENTIFIER=/[A-Za-z][A-Za-z0-9_]*/g;
// The code lines of a text (comment lines and inline /* */ dropped, lines over the cap not read).
const codeLines=text=>String(text).split('\n').filter(l=>l.length<=KIND_LINE_MAX).map(l=>l.replace(/\/\*.*?\*\//g,' ')).filter(l=>!COMMENT_LINE.test(l));
// A leading ASC worktree directory is not part of the file's own name (.worktrees/20260101-12-billing-fix/src/a.mjs).
const ownPath=p=>String(p).replace(/^(?:.*\/)?\.worktrees\/[^/]+\//,'');
const segments=p=>ownPath(p).split('/').map(s=>s.replace(/\.[^.]*$/,'').split(/[-._ ]+/).flatMap(words));
// Stored data: a migration (migrate, migration, migrator, backfill), a version of the stored shape (schemaVersion,
// schema_version, dataVersion, formatVersion, storageVersion, dbVersion; SQLite user_version; IndexedDB
// onupgradeneeded) and SQL that changes a table. Not: version alone, schema alone (validation schemas), upgrade alone.
const MIGRATION=new Set(['migrate','migrates','migrated','migrating','migration','migrations','migrator','migrators','backfill','backfills','backfilled','onupgradeneeded']);
const VERSIONED=new Set(['schema','data','format','storage','db','database','store','user']);
const storedPart=(parts,i)=>MIGRATION.has(parts[i])||parts[i]==='version'&&i>0&&VERSIONED.has(parts[i-1]);
const DDL=/\b(?:alter|create|drop)\s+table\b|\b(?:add|drop|rename)\s+column\b/i;
/** The first identifier (or SQL statement) of the text that names a migration or a version of stored data, or null. */
export function storedDataWord(text){
 for(const line of codeLines(text)){
  for(const id of line.match(IDENTIFIER)??[]){const parts=words(id);if(parts.some((w,i)=>storedPart(parts,i)))return id;}
  const sql=DDL.exec(line);if(sql)return sql[0];
 }
 return null;
}
// A file named for the stored data itself (src/db.ts, src/userRepository.ts, lib/local_storage.py): the change that
// forgets the migration never writes the word. Directories of these names are STORAGE_PATH already. Not store (a state
// store holds nothing saved), model or schema (validation, API).
const STORED_NAME=new Set(['db','database','databases','storage','persistence','persist','repository','repositories','dao']);
/** Whether a path names a migration or stored data: every path the risk-check gate protects as a migration (`migrat`
 * anywhere in it; the same loose match, so the implementer gets the rules for what the reviewer will be asked about),
 * and backfill, a versioned-shape name or a name of the stored data as a part of a segment. The caller limits it to code. */
export const storedDataPathName=p=>/migrat/i.test(ownPath(p))||segments(p).some(parts=>parts.some((w,i)=>storedPart(parts,i)||STORED_NAME.has(w)));
// Money. CALC: words of a calculation of money, enough alone. NAMES: words of money that are also in code which
// calculates nothing (a payment webhook, a price label), so they count only in a text and next to arithmetic or
// rounding; a path is read for CALC only (src/payments/webhook.ts and components/PriceTag.tsx give nothing by their
// names). Not: amount, total, rate, cost, charge, quote, balance, percent, round (in most code).
const CALC=new Set(['tax','taxes','taxed','taxable','vat','discount','discounts','discounted','subtotal','subtotals','surcharge','surcharges','payroll','salary','salaries','wage','wages','rebate','rebates','tariff','tariffs','proration','prorate','prorated']);
const NAMES=new Set(['price','prices','priced','pricing','fee','fees','invoice','invoices','invoicing','billing','payment','payments','refund','refunds','refunded','coupon','coupons','commission','commissions','currency','currencies','money','monetary','royalty','royalties','payout','payouts','cents','yen']);
const ARITHMETIC=/\b(?:round|floor|ceil|trunc|truncate|toFixed|quantize|setScale|BigDecimal|Decimal|divmod)\b|[\w)\]]\s*\*\s*[\w(]|[\w)\]]\s*\/\s*[\d(]|[\w)\]] \/ \w|%\s*\d/;
/** The first identifier of the text that names a calculation of money, or null. */
export function moneyWord(text){
 let name=null,arithmetic=false;
 for(const raw of codeLines(text)){
  const line=raw.replace(/\b(?:import|export)\s*\*/g,' ');
  for(const id of line.match(IDENTIFIER)??[]){
   const parts=words(id);
   if(parts.some(w=>CALC.has(w)))return id;
   if(!name&&parts.some(w=>NAMES.has(w)))name=id;
  }
  arithmetic||=ARITHMETIC.test(line);
 }
 return name&&arithmetic?name:null;
}
/** Whether a path names a calculation of money (src/tax.mjs, app/services/payroll/overtime.rb, web/discount_rules.ts). The caller limits it to code. */
export const moneyPathName=p=>segments(p).some(parts=>parts.some(w=>CALC.has(w)));
/* #2179: whether a path or the text of an edit writes a decision, a match or a parse of input (判定・照合・解析を変えるとき):
 * the changes the independent review kept finding counterexamples for, where a table of inputs and a property test
 * before the change find most of them. Read like the words above (code lines only, long lines not read, fixed patterns
 * that read each line once). It only selects guidance. In doubt it is not given (the reader pays for a section that does
 * not apply): one use of a pattern alone, a call of a parser, a file of tests.
 * A text is one when (a) it declares a function named for the work (DECIDE as a whole part of the name: parseLine,
 * tokenize, classify_row, matchesRoute, validateEmail; a call, an import, a string or a comment of the name is not a
 * declaration), (b) it writes two or more different patterns that decide (PATTERN_USE: a regular expression literal or
 * an upper-case constant with .test( or .exec(, .match(/…/), new RegExp(, and the same of Python, Go, Java, Rust and PHP;
 * not .replace(/…/), .split(/…/), db.exec(, an upper-case handle's .exec('sql') or a lower-case name), or (c) it holds a
 * set of words written out and looks a word up in a set (new Set(['a',…]) and .has().
 * Review M1 on #2179: (b) counts the patterns written, not the lines or the places that use them. An Edit gives the
 * replaced and the new text, so whatever is counted per line or per use counts twice when a line is rewritten: a changed
 * message beside one pattern was two uses by Edit and one by Write. Counted as the pattern itself (the literal, or the
 * constant, with its method; a call with its first argument), the unchanged pattern of a rewritten line is one pattern
 * in any tool: tools that carry the same lines of the same final file (Edit, MultiEdit, Write, Bash) give the same
 * answer. One pattern used in two places (/^a/.test(x) twice, RE.test(a)||RE.test(b)) is therefore one, and not given
 * (the cheaper side; counted per place, the unchanged pattern of a rewritten line would again be two by Edit).
 * Two things still depend on the tool, and both are what the tool's input holds, never the file (it is not read):
 * (1) an Edit or MultiEdit whose replaced text holds a pattern or a declaration that the new text does not (a pattern
 * changed or removed, a function renamed) counts it — /^a/ made /^b/ is two patterns and given, while a Write of the
 * result shows one and is not given, as every single pattern: only the tool that carries the replaced text can show
 * that a pattern changed; (2) a pattern on a line the Edit does not carry is not seen.
 * Not taken: reading only the new text (an Edit of one pattern's own change would never be given), and dropping
 * repeated lines after removing their strings (`return 1` to `return 2` beside a pattern still differs).
 * Known and left as they fall (a line is not parsed): pattern uses written in a string or after a comment mark count;
 * a line of a string that runs over lines is read as code. */
const DECIDE=new Set(['parse','parses','parser','tokenize','tokenise','tokenizer','lex','lexer','classify','classifier','normalize','normalise','normalizer','match','matches','matcher','validate','validator']);
// Review L1: match and matches are also nouns (startMatch, create_match, JoinMatch, listMatches: a game, a result). They
// count where they stand as the verb: first in the name (matchRoute, matchesRoute, Match) or after an auxiliary
// (isMatch, does_match). The other words are verbs or name the code itself wherever they stand (tryParse, createParser).
// Not told apart by the position, and left as they fall: a noun first (matchCount: given), a subject before the verb
// (pathMatches: not given, as getMatches).
const VERB_FIRST=new Set(['match','matches']),AUXILIARY=new Set(['is','does','can','should','try']);
const namesDecision=id=>{const parts=words(id);return parts.some((w,i)=>DECIDE.has(w)&&(!VERB_FIRST.has(w)||i===0||AUXILIARY.has(parts[i-1])));};
// The name may follow a receiver (Go `func (r *T) Name`, Ruby `def self.name`, Kotlin `fun String.name`).
const DECLARED=/\b(?:function\*?|def|func|fn|fun)\s+(?:\([^)]{0,200}\)\s*)?(?:[A-Za-z_$][\w$]{0,80}\.)?([A-Za-z_$][\w$]*)|\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|(?:<[^>]{0,80}>\s*)?\([^)]{0,200}\)\s*(?::[^=]{0,80})?=>|[A-Za-z_$][\w$]*\s*=>)/g;
// Review L1: a declaration is not read inside a string closed on its line, nor after a comment mark on its line
// (`const help = "use function parseArgs first";`, `x = 1 // function parseArgs`, `x = 1  # def parse_row`). For the
// declarations only: a pattern is written inside strings and slashes (new RegExp('x'), /["']/, /\/\//).
const QUOTED=/(?<!\\)(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)/g,TRAILING_COMMENT=/\/\/.*$|(?:^|\s)#\s.*$/;
const withoutText=line=>line.replace(QUOTED,'""').replace(TRAILING_COMMENT,'');
// Each match is one pattern as written: `/^a/i.test(`, `.match(/^a/`, `RE.test(`, `new RegExp("^a"`, `re.match(r"^a"`,
// `regexp.MustCompile(\`^a\``. Never more of the line than the pattern (the value it is applied to and the words around
// it are not part of it; a call's argument that is not a string is read to the first , or )). A handle's .exec( of a
// string written out is a statement run, not a pattern (DB.exec("delete from t")).
// The body of a literal: a character class whole (a / in it does not end the literal: /^a[^/]+$/), an escaped
// character, or any other character but /. The first argument of a call: strings whole and what joins them
// (new RegExp("^(" + a + ")$", "g") is `new RegExp("^(" + a + ")$"`), to the first , or ) outside a string.
// Each character is read one way only (a [ is a class when one closes within 100 characters, else itself), so a line
// that never ends its literal is given up in one pass; a literal does not begin at an escaped / (nor a string at an
// escaped quote, QUOTED), so a line of them is not read again from each.
const CLASS=String.raw`\[(?:[^\]\\]|\\.){0,100}\]`,BODY=String.raw`(?:${CLASS}|\[(?!(?:[^\]\\]|\\.){0,100}\])|[^\/\\\[]|\\.)`,STRING=String.raw`'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|${'`[^`]*`'}`;
const PATTERN_USE=new RegExp([
 String.raw`(?<!\\)\/${BODY}+\/[a-z]*\.(?:test|exec)\(`,
 String.raw`\.(?:match\??|matchAll|search)\(\s*\/(?:${BODY}*\/[a-z]*)?`,
 String.raw`\b[A-Z][A-Z0-9_]*\.(?:test\(|exec\((?!\s*['"${'`'}]))`,
 String.raw`\b(?:new RegExp|re\.(?:match|search|fullmatch|compile|findall|finditer)|regexp\.(?:MustCompile|Compile|MatchString)|Pattern\.compile|Regex::new|preg_match(?:_all)?)\((?:${STRING}|[^,)'"${'`'}])*`,
].join('|'),'g');
// One pattern as the count holds it: as written (a space inside a literal or a string is part of the pattern), without
// the spaces after the opening ( and at the end.
const patternKey=m=>m.startsWith('/')?m:m.replace(/\(\s+/,'(').trimEnd();
const WORD_SET=/\bnew Set\(\[\s*['"`]/,SET_LOOKUP=/\.has\(/;
// What the header shows of a pattern use: `.test`, `.match`, `TEST_PATH.test`, `new RegExp`, `re.match`.
const useName=m=>/^[/.]/.test(m)?(m.startsWith('/')?m.slice(m.lastIndexOf('.'),-1):m.slice(0,m.indexOf('('))):m.slice(0,m.indexOf('('));
/** What in the text writes a decision, a match or a parse (the declared function's name, the first of two different
 * patterns, or `new Set`), or null. */
export function decisionWord(text){
 const patterns=new Set();let first=null,set=false,lookup=false;
 for(const line of codeLines(text)){
  for(const m of withoutText(line).matchAll(DECLARED)){const id=m[1]??m[2];if(namesDecision(id))return id;}
  for(const [m] of line.matchAll(PATTERN_USE)){patterns.add(patternKey(m));first??=useName(m);}
  set||=WORD_SET.test(line);lookup||=SET_LOOKUP.test(line);
 }
 return patterns.size>=2?first:set&&lookup?'new Set':null;
}
// A file named for such code (src/parser.mjs, lib/lexer.py, app/validators/user.rb): nouns only, as a whole part of a
// segment. Not the verbs (src/parse.mjs, src/match.ts: the text decides) nor words that hold them (matchmaking). Not
// guard: of the last 60 merged changes of this repository, 5 touched a *-guard file without writing a decision in the
// text, and 4 of those changed a message or a setting only; a guard that changes a decision is found by its text.
const DECISION_NAME=new Set(['parser','parsers','lexer','lexers','tokenizer','tokenizers','matcher','matchers','validator','validators','classifier','classifiers']);
/** Whether a path names code that decides, matches or parses. The caller limits it to code that is not a test. */
export const decisionPathName=p=>segments(p).some(parts=>parts.some(w=>DECISION_NAME.has(w)));

export const GUIDANCE_MAX_BYTES=3000;
export const IMPLEMENTATION='skills/asc/references/implementation.md';
// The rules for text people read (reports, PR bodies, commit messages, README; #2076): sections of this packaged Skill.
export const WRITING='skills/work-coordination/SKILL.md';
// Paths that define the shape of stored data: migrations (Django/Rails/Alembic/Prisma/Flyway/Liquibase/EF/TypeORM...),
// SQL, DB schema files, storage/persistence code, ORM models/entities and serializers (UserSerializer.java too).
export const STORAGE_PATH=/(?:^|\/)(?:migrations?|migrate|db|database|storage|persistence|models?|entit(?:y|ies)|serializ(?:ers?|ation)|liquibase|flyway)(?:\/|$)|(?:^|\/)(?:alembic\/versions|ent\/schema)\/|\.(?:sql|prisma)$|(?:^|\/)(?:schema\.rb|models\.py|db\.changelog[^/]*)$|\.(?:entity\.[cm]?[jt]s|hbm\.xml)$|(?:^|[/_.-])serializers?(?:[/_.-]|$)/i;
// Case-sensitive: a CamelCase type name (UserSerializer.java, userSerializer.ts, UserEntity.kt; not JsonSerializerOptions.cs).
const STORAGE_NAME=/[a-z0-9](?:Serializers?|Entity)\.[^/]+$/;
// API contracts (GraphQL, OpenAPI/Swagger, protobuf): a boundary, not stored data.
const API_SCHEMA=/\.(?:graphqls?|gql|proto)$|(?:^|\/)(?:openapi|swagger)[^/]*\.(?:ya?ml|json)$/i;
// Paths of UI, API and input boundaries (skills/asc/SKILL.md: read 利用者操作と入力境界 before changing them); stored
// data is a persistence boundary too (isStorage).
export const BOUNDARY_PATH=/\.(?:tsx|jsx|vue|svelte|astro|html?|css|scss|sass|less)$|(?:^|\/)(?:api|routes?|controllers?|handlers?|pages|components|views|screens|ui|forms?|schemas?)(?:\/|$)/i;
// Paths of tests: checked before the boundary (a.test.tsx is a test, not a screen). specs/ (plural) is where
// specification documents live, so only spec/ (RSpec) counts as a test directory. .cy. only with a script extension
// (messages.cy.xlf is the Welsh translation).
export const TEST_PATH=/(?:^|\/)(?:tests?|__tests__|__snapshots__|__mocks__|spec|testdata|e2e|cypress)\/|\.(?:test|spec)\.[^/]+$|\.cy\.[cm]?[jt]sx?$|_test\.[^/]+$|_spec\.(?:rb|[cm]?[jt]sx?|py|exs?|lua|cr)$|(?:^|\/)(?:test_[^/]+|conftest)\.py$|\.snap$/i;
// Case-sensitive: JUnit/xUnit/Spock names (UserServiceTest.java, UserTests.cs; not Latest.java).
// Spec only where it names tests (Spock, ScalaTest, Quick, phpspec; not a Kubernetes PodSpec.java/.kt).
const TEST_NAME=/[a-z0-9](?:Tests?\.(?:java|kts?|cs|scala|groovy|swift|php)|Spec\.(?:scala|groovy|swift|php))$/;
// Test data (Go testdata/, fixtures and golden files under a test directory) is a test even with a document extension.
// spec/ is left out of TEST_DIR_API: an API contract there (spec/openapi.yaml) is the contract, not an RSpec file.
const TEST_DIR_API=/(?:^|\/)(?:tests?|__tests__|__snapshots__|__mocks__|e2e|cypress)\//i;
// The data directory must be below the test directory (src/main/resources/spec/openapi.yaml is not test data), and the
// test directory not inside documents (docs/spec/data/retention.md; test/fixtures/docs/guide.md is test data).
const TEST_DATA_DIR=/(?:^|\/)(?:tests?|__tests__|__mocks__|e2e|cypress|spec)\/(?:[^/]+\/)*(?:__)?(?:fixtures|golden|resources|data)(?:__)?\//i;
// docs/ before the first test directory (a docs/ inside test data, test/fixtures/docs/spec/x.md, keeps it test data).
const DOCS_ABOVE_TEST=/^(?:(?!(?:tests?|__tests__|__mocks__|e2e|cypress|spec)\/)[^/]+\/)*docs?\//i;
const isTestData=p=>/(?:^|\/)testdata\//i.test(p)||TEST_DATA_DIR.test(p)&&!DOCS_ABOVE_TEST.test(p);
// Documents: document extensions, and other non-code files under docs/ (docs/docs-site/package.json is not one, nor
// src/docs/generator.ts or docs/swagger.yaml). A docs site's pages and styles at the top (docs/_layouts/default.html)
// are documents; under a docs/ that is not at the top (app/views/docs/index.html.erb, also packages/site/docs/) they are
// UI. Dependency manifests and build files are not documents (requirements.txt, backend/requirements/base.txt,
// CMakeLists.txt; docs/requirements/login.txt and specs/requirements/login.txt are), nor is test data.
const DOCUMENT_EXT=/\.(?:md|mdx|markdown|txt|rst|adoc)$/i;
const DOCUMENT_DIR=/(?:^|\/)docs?\//i;
const UI_EXT=/\.(?:html?|css|scss|sass|less|erb|hbs|ejs|astro)$/i;
const CODE_EXT=/\.(?:[cm]?[jt]sx?|py|rb|go|java|kts?|cs|rs|php|swift|scala|groovy|sh|vue|svelte|c|cc|cpp|h|hpp|exs?|sql|prisma|graphqls?|gql|proto)$/i;
const REQUIREMENTS_DIR=/(?:^|\/)requirements\/[^/]+\.(?:txt|in)$/i;
const BUILD_FILE=/(?:^|\/)(?:(?:requirements|constraints)[^/]*\.(?:txt|in)|CMakeLists\.txt|package(?:-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-(?:lock|workspace)\.yaml|bun\.lockb?|pyproject\.toml|setup\.(?:py|cfg)|Pipfile(?:\.lock)?|poetry\.lock|uv\.lock|go\.(?:mod|sum|work)|Gemfile(?:\.lock)?|[^/]+\.gemspec|Cargo\.(?:toml|lock)|pom\.xml|(?:build|settings)\.gradle(?:\.kts)?|gradle\.properties|composer\.(?:json|lock)|[^/]+\.csproj|Directory\.(?:Build|Packages)\.props|packages\.lock\.json|mix\.(?:exs|lock)|Package\.(?:swift|resolved)|Podfile(?:\.lock)?|Dockerfile|Makefile)$/i;
const isBuild=p=>BUILD_FILE.test(p)||REQUIREMENTS_DIR.test(p)&&!/(?:^|\/)(?:docs?|specs)\//i.test(p);
const isDocument=p=>!isBuild(p)&&!API_SCHEMA.test(p)&&!isTestData(p)&&(DOCUMENT_EXT.test(p)||DOCUMENT_DIR.test(p)&&!CODE_EXT.test(p)&&(!UI_EXT.test(p)||/^docs?\//i.test(p)));
// An API contract is a test only under a test directory (spec/openapi.yaml is the contract, not an RSpec file).
const isTest=p=>isTestData(p)||!isDocument(p)&&!(API_SCHEMA.test(p)&&!TEST_DIR_API.test(p))&&(TEST_PATH.test(p)||TEST_NAME.test(p));
const code=p=>!isDocument(p)&&!isTest(p);
const isStorage=p=>code(p)&&!API_SCHEMA.test(p)&&(STORAGE_PATH.test(p)||STORAGE_NAME.test(p));
// Page templates are UI; a template of a config or source file (config/database.yml.erb, package.json.ejs) is not.
const PAGE_TEMPLATE=p=>/\.(?:erb|ejs|hbs)$/i.test(p)&&!/\.(?:ya?ml|json|conf|rb|sh|toml|ini|env|properties|xml|txt|[cm]?[jt]s|py)\.(?:erb|ejs|hbs)$/i.test(p);
// Code whose path names authorization (#2179: src/permissions.mjs, app/policies/, src/access.mjs; authzPathName). The
// edit-context hook also gives the section when an edit's own text names it (src/doc.mjs with canEdit).
// Tests count: the rules ask for tests of the counterexamples. A notebook (.ipynb) counts, also under docs/: NotebookEdit
// writes its code cells. Other languages outside CODE_EXT (.rego, .cedar, .lua, .dart...) are not read.
export const isCodePath=p=>/\.ipynb$/i.test(p)||!isDocument(p)&&CODE_EXT.test(p);
export const isAuthzPath=p=>isCodePath(p)&&authzPathName(p);
const isBoundary=p=>code(p)&&(BOUNDARY_PATH.test(p)||PAGE_TEMPLATE(p)||API_SCHEMA.test(p)||isStorage(p));
// #2179: a migration of stored data and a calculation of money, by the path's name or by the edit's own text (ctx.body
// of src/edit-context.mjs: the text an edit writes or replaces, without its path). The risk-check gate knew
// src/migrate.mjs as a migration while only the two general sections were chosen for it here, so the rules came to no one
// before the independent review. These give their own section only, never the boundary section (2.5 KB, about screens
// and APIs). Without ctx (the start listing), or with a text that could not be read (null), only the path decides: an
// unreadable text gives nothing more (unlike the logs paragraph, these are not part of every change).
// Tests count, as for authorization: the rules ask for tests, and a test may be written first.
export const isMigrationPath=p=>isCodePath(p)&&storedDataPathName(p);
export const isMoneyPath=p=>isCodePath(p)&&moneyPathName(p);
const bodyNames=(paths,ctx,word)=>typeof ctx?.body==='string'&&paths.some(isCodePath)&&!!word(ctx.body);
// #2179: a decision, a match or a parse, by the path's name or by the edit's own text, like the two above. Tests do not
// count here, by the path or by the text (a test is full of patterns, and an edit of tests only is not the change the
// rules are for); the text of a write to code and tests in one command counts.
const isDecisionCode=p=>isCodePath(p)&&!isTest(p);
export const isDecisionPath=p=>isDecisionCode(p)&&decisionPathName(p);
const decides=(paths,ctx)=>paths.some(isDecisionPath)||typeof ctx?.body==='string'&&paths.some(isDecisionCode)&&!!decisionWord(ctx.body);
// common: given with the first guidance of a session (or subagent) that changes more than documents (its checks are
// about changing behaviour; a typo fix in README.md does not need them).
// implementation: the same changes as common (its build, tests and Docker are not for documents; #2076). No path, or a
// write whose path is not known statically next to known ones (unknown), counts as more than documents.
export const changesCode=(paths,texts,unknown=false)=>unknown||!paths.length||paths.some(p=>!isDocument(p));
// writing: the three sections of the rules for text people read, given together (one set; #2076).
// Text documents only (README.md, docs/x.md, notes.txt; not an image under docs/).
// #2179: the whole three sections come with a text document and with the text of a PR or an Issue (texts 'pr', 'issue');
// a commit alone gets the brief (writing-brief below), whose blocks are what a commit message and the report that ends
// the work need.
const writes=(paths,texts=[])=>texts.some(t=>t!=='commit')||paths.some(p=>isDocument(p)&&DOCUMENT_EXT.test(p));
const commits=(paths,texts=[])=>texts.includes('commit');
// #2179: a section with leads is given as those blocks only (blockText, in the order of the file; the text given drops the blank lines between blocks); the blocks
// left out come at their own operation (STEP_SECTIONS of src/merge-guard.mjs) or are named in rest. A block with its own
// heading is taken from that section of the file. The edit-context hook gave about 13 KB per bench trial before.
// The Docker paragraph stays with the first change (review M1 on #2179): its rules (-p, labels, --rm) hold before the
// first docker command, and Docker run by an npm script or make has no command of its own to give it at. It, the logs
// paragraph and the snapshot paragraph are their own sections (impl-*), given only where they apply (C5).
// #2179 (C5): words of an edit that make the Docker and the logs/metrics/alerts paragraphs apply.
export const DOCKER_WORD=/docker|compose|container|devcontainer|コンテナ/i;
export const LOG_WORD=/(?:logger|logging|console\s*\.\s*(?:log|info|warn|error|debug)|\blog\s*\.\s*(?:info|warn|error|debug|trace)|slog|syslog|println|metrics?|alert|telemetry|tracing|prometheus|statsd|opentelemetry|sentry|datadog|grafana|pagerduty)|ログ|メトリクス|アラート/i;
export const SECTIONS=[
 {id:'precheck',heading:'変更前の確認',common:true,match:changesCode},
 // #2179: what is decided before writing (the scenarios, the design, the verification technique), one list for every
 // change of code: a list per kind of change would reach only the changes its words name. Given with the first read of
 // code or the first change (READ_SECTIONS of src/edit-context.mjs), so before the sections chosen by what an edit writes.
 {id:'method',heading:'書く前に',common:true,match:changesCode},
 // The paragraph on slow or costly CI comes when CI is checked (gh pr checks, gh run).
 {id:'test',heading:'テストを足すとき',leads:['テストを足す・変える前と'],rest:'CIの遅さ・費用の段落はCIを確かめる命令で届く',match:paths=>paths.some(isTest)},
 {id:'storage',heading:'保存済みデータの形を変えるとき',match:(paths,texts,unknown,ctx)=>paths.some(p=>isStorage(p)||isMigrationPath(p))||bodyNames(paths,ctx,storedDataWord)},
 {id:'boundary',heading:'業務操作を単位にした実装と完了',match:paths=>paths.some(isBoundary)},
 {id:'authz',heading:'認可を変えるとき',match:paths=>paths.some(isAuthzPath)},
 {id:'money',heading:'金額を計算するとき',match:(paths,texts,unknown,ctx)=>paths.some(isMoneyPath)||bodyNames(paths,ctx,moneyWord)},
 {id:'decision',heading:'判定・照合・解析を変えるとき',match:(paths,texts,unknown,ctx)=>decides(paths,ctx)},
 // worktree-verify comes with its own command (the paragraph is about its result).
 {id:'implementation',heading:'実装と検証の実行',leads:['入力が確定した独立の読取り','大きなツール出力でContextを埋めない','実装担当は変更前に'],
  rest:'`worktree-verify`・Docker・ログ・snapshotの段落は当てはまる命令・project・編集で届く',match:changesCode},
 // #2179 (C5): the three paragraphs that only some projects or edits need, each whole when it applies (ctx of
 // projectContext in src/edit-context.mjs; none is given where no ctx is passed, e.g. the start listing). An unreadable
 // project (null) gives them (fail-open); a mention in the edit's own text or path gives them too.
 {id:'impl-docker',heading:'実装と検証の実行',leads:['検証でDockerを使う場合は'],label:`${IMPLEMENTATION}#実装と検証の実行のDockerの段落`,when:'docker',
  match:(paths,texts,unknown,ctx)=>changesCode(paths,texts,unknown)&&!!ctx&&(ctx.docker!==false||DOCKER_WORD.test(`${paths.join(' ')} ${ctx.text??''}`))},
 {id:'impl-logs',heading:'実装と検証の実行',leads:['ログ・metric・alertを'],label:`${IMPLEMENTATION}#実装と検証の実行のログ・metric・alertの段落`,when:'logs',
  match:(paths,texts,unknown,ctx)=>changesCode(paths,texts,unknown)&&!!ctx&&(typeof ctx.text!=='string'||LOG_WORD.test(ctx.text))},
 {id:'impl-workspace',heading:'実装と検証の実行',leads:['ビルド・テストにsnapshot'],label:`${IMPLEMENTATION}#実装と検証の実行のsnapshotの段落`,when:'workspace',
  match:(paths,texts,unknown,ctx)=>changesCode(paths,texts,unknown)&&!!ctx&&ctx.workspace!==false},
 {id:'writing',heading:'人に読ませる文章を書く',file:WRITING,writing:true,match:writes},
 {id:'writing-facts',heading:'事実と意見を分け、短い文で書く',file:WRITING,writing:true,match:writes},
 {id:'writing-review',heading:'文章を推敲し、場面に合わせる',file:WRITING,writing:true,match:writes},
 // A commit: the blocks for a commit message and for the report of the work (about 2 KB instead of 6.9 KB); given only
 // while the whole three sections are not given (src/edit-context.mjs).
 {id:'writing-brief',heading:'人に読ませる文章を書く',file:WRITING,writing:true,brief:true,match:commits,
  leads:[{heading:'人に読ませる文章を書く',lead:'利用者が使っている言語で書く。'},
   {heading:'事実と意見を分け、短い文で書く',lead:'確認した事実は言い切る'},{heading:'事実と意見を分け、短い文で書く',lead:'推測や判断は、そうとわかる形で書く'},{heading:'事実と意見を分け、短い文で書く',lead:'未確認の点、未実施の作業'},
   {heading:'事実と意見を分け、短い文で書く',lead:'一文は短く、一文に一つの内容。'},
   {heading:'文章を推敲し、場面に合わせる',lead:'作業完了の報告：'},{heading:'文章を推敲し、場面に合わせる',lead:'commit message：'},
   {heading:'文章を推敲し、場面に合わせる',lead:'commit messageとPR本文で、Issueを閉じるkeyword'},
   // The reports a session may end with besides the report of the work (review M2 on #2179).
   {heading:'文章を推敲し、場面に合わせる',lead:'原因調査：'},{heading:'文章を推敲し、場面に合わせる',lead:'調査・比較・ベンチマークの報告：'}],
  label:`${WRITING}#人に読ませる文章を書く から3節の要点。PR本文・Issue・文書を書く操作では3節の全文が届く`},
];
// The ids of the whole writing sections (a brief is not needed once they are given or come in the same call).
export const WRITING_FULL=SECTIONS.filter(s=>s.writing&&!s.brief).map(s=>s.id);
// Every section that applies to the paths (and texts of a commit or a PR being written), in order; no path or an unknown
// one (a write or start whose path is not known statically) gives the common and the general section.
export const sectionsFor=(paths,texts=[],unknown=false,ctx)=>SECTIONS.filter(s=>s.match(paths,texts,unknown,ctx));
// The writing sections only: a Bash command that writes the text of a commit or a PR and changes no file.
export const textSectionsFor=texts=>SECTIONS.filter(s=>s.writing&&s.match([],texts));
// The most specific section of the paths (the first non-common match).
export const sectionFor=paths=>SECTIONS.find(s=>!s.common&&s.match(paths));
export function sectionText(markdown,heading){
 const lines=markdown.split('\n'),start=lines.indexOf(`## ${heading}`);
 if(start<0)return null;
 let end=lines.findIndex((l,i)=>i>start&&/^## /.test(l));if(end<0)end=lines.length;
 return lines.slice(start+1,end).join('\n').trim()||null;
}
const LIST_ITEM=/^\s*(?:[-*+]|\d+\.) /,FENCE=/^\s*(`{3,}|~{3,})/;
// A line that closes the fence opened by open (its run of ``` or ~~~): the same character, at least as many, and
// nothing but spaces after it.
const closes=(line,open)=>{const m=/^\s*(`{3,}|~{3,})\s*$/.exec(line);return !!m&&m[1][0]===open[0]&&m[1].length>=open.length;};
const indentOf=l=>l.length-l.trimStart().length;
// The paragraph or list item of a section's text that begins with lead (after its list marker), as written, with what
// belongs to it: a list item with the items, code and paragraphs indented below it; a paragraph with the lists and code
// blocks right after it (after blank lines: "依頼文には次を含める。" and its items). Code blocks are kept whole (blank
// lines and list-like lines inside a fence are code) and are never a lead. A lead that begins no block, or more than
// one, or text that ends inside an open fence, gives null: the rule's text is given whole or not at all.
export function blockText(text,lead,{verbatim=false}={}){
 const blocks=[],src=text.split('\n');let cur=null,fence=null;
 for(const [n,line] of src.entries()){
  if(fence){cur.lines.push(line);cur.end=n;if(closes(line,fence)){fence=null;cur=null;}continue;}
  if(!line.trim()){cur=null;continue;}
  const indent=indentOf(line),open=FENCE.exec(line);
  if(open){fence=open[1];cur={kind:'code',indent,lines:[line],start:n,end:n};blocks.push(cur);continue;}
  if(LIST_ITEM.test(line)){cur={kind:'item',indent,lines:[line],start:n,end:n};blocks.push(cur);continue;}
  if(cur){cur.lines.push(line);cur.end=n;continue;}
  // Indented text after a blank line continues the item above it (or is an indented code block).
  cur={kind:indent>0?'more':'para',indent,lines:[line],start:n,end:n};blocks.push(cur);
 }
 if(fence)return null;
 const at=blocks.map((b,i)=>b.kind!=='code'&&b.lines[0].replace(LIST_ITEM,'').trimStart().startsWith(lead)?i:-1).filter(i=>i>=0);
 if(at.length!==1)return null;
 const first=blocks[at[0]],d=first.indent,out=[first];
 const belongs=b=>b.indent>d||first.kind==='para'&&(b.kind==='item'||b.kind==='code');
 for(let i=at[0]+1;blocks[i]&&belongs(blocks[i]);i++)out.push(blocks[i]);
 // verbatim: the source lines from the first block to the last, blank lines kept (what a full read of the file holds).
 if(verbatim)return src.slice(first.start,out[out.length-1].end+1).join('\n');
 // Joined without the blank lines between blocks (an indented paragraph keeps one, so it stays a paragraph); dedented
 // by the first block's indent.
 return out.map((b,i)=>(i&&b.kind==='more'?'\n':'')+b.lines.map(l=>l.slice(Math.min(d,indentOf(l)))).join('\n')).join('\n');
}
export const defaultPackageRoot=()=>fileURLToPath(new URL('..',import.meta.url));
// A packaged Skill file: in a project the shared copy (.agent-skill-chain/<relative>) when the package is that project's
// managed runtime, so the path is the one the project's own instructions name; otherwise the package's file.
export function skillFile(relative,packageRoot=defaultPackageRoot()){
 const root=path.resolve(packageRoot);
 if(path.basename(root)==='managed-runtime'&&path.basename(path.dirname(root))==='.agent-skill-chain'){
  const shared=path.join(path.dirname(root),relative);
  if(fs.existsSync(shared))return shared;
 }
 return path.join(root,relative);
}
// #2179: the ASC CLI as the project runs it: its .agent-skill-chain/bin/asc.mjs launcher when the package is that
// project's managed runtime, else the package's bin/asc-v05.mjs (nextCommand and the risk-check review step name the same).
export function ascCli(packageRoot=defaultPackageRoot()){
 const root=path.resolve(packageRoot),launcher=path.join(path.dirname(root),'bin','asc.mjs');
 return path.basename(root)==='managed-runtime'&&path.basename(path.dirname(root))==='.agent-skill-chain'&&fs.existsSync(launcher)?launcher:path.join(root,'bin','asc-v05.mjs');
}
// One argument of a shown command. POSIX shells expand $ and ` inside double quotes (a path or ref may hold them):
// single quotes there, none for a plain word; Windows: double quotes.
export const shellArg=(x,platform=process.platform)=>platform==='win32'?`"${x}"`:/^[\w@%+=:,./-]+$/.test(x)?x:`'${x.replaceAll("'","'\\''")}'`;
/**
 * #2179: the one form of "test, commit, review" after an edit, ended onto the edit's own Bash call. The commit is the
 * Host's `git commit` in that call, run where the shell already is (the worktree), so the Host's permission rules and
 * PreToolUse hooks judge it (measured in Claude Code: a deny or ask rule `Bash(git commit:*)` stops it, and does not stop
 * `git -C <wt> commit` or a commit inside a child process such as an ASC CLI). No `cd` in the chain (#2313, real Host,
 * headless: Claude Code's own check of a version-control command after `cd` refused `cd <wt> && … git commit` 4 of 4
 * times): the shell moves to the worktree once, in a call of its own (cdFirst), and review-run --pre-commit stops when
 * it is not there. `review-run --pre-commit` runs the test on the working tree before it (a failure, or a test that
 * changes the tree, ends the && chain before the commit); the review-run after it does not run that test again when HEAD
 * holds the tested tree. `args`/`after`: the arguments of the two review-run calls after the worktree (each with a
 * leading space).
 */
export function commitChain(cli,worktree,{platform=process.platform,args='',after=args}={}){
 const q=x=>shellArg(x,platform),rr=`node ${q(cli)} review-run ${q(worktree)}`;
 return `${rr}${args} --pre-commit && git add -A && git commit -m '<msg>' && ${rr}${after}`;
}
/**
 * #2326: the form for a Host whose shell does not keep its directory between Bash calls (a Claude Code subagent returns
 * to its start directory at every call, so commitChain's --pre-commit stops there): one review-run call, from any
 * directory, that runs the test, `git -C <wt> add -A` and `git -C <wt> commit -F <file>` of the tested tree, then the
 * review. The commit is not the Host's own, so review-run itself refuses it where the Host would have stopped one (its
 * deny or ask rule on git commit or add) and on the default or merge-target branch. `args`: after the worktree.
 */
export const MESSAGE_FILE_PLACEHOLDER="'<commit messageのfile（worktreeの外）>'";
export function fileCommit(cli,worktree,{platform=process.platform,args=''}={}){
 return `node ${shellArg(cli,platform)} review-run ${shellArg(worktree,platform)}${args} --commit-message-file ${MESSAGE_FILE_PLACEHOLDER}`;
}
/** Whether the directory `cwd` is `dir` or below it (both resolved through symbolic links where they exist). */
export function shellInside(cwd,dir){
 if(typeof cwd!=='string'||!path.isAbsolute(cwd)||typeof dir!=='string'||!path.isAbsolute(dir))return false;
 const real=d=>{try{return fs.realpathSync(d);}catch{return path.resolve(d);}};
 const r=path.relative(real(dir),real(cwd));
 return r===''||(!r.startsWith('..')&&!path.isAbsolute(r));
}
/** #2313: what comes before commitChain when the shell is not in the worktree: the `cd` alone, in a Bash call of its own
 * (a read without git may follow it in that call). Claude Code asks before a version-control command that follows `cd`
 * in one call (headless: refused), so the chain itself never holds the `cd`. */
export const cdFirst=(worktree,platform=process.platform)=>`先に\`cd ${shellArg(worktree,platform)}\`だけを単独のBashで実行する（gitを含まない読取りを続けてよい）`;
// #2313: the placeholder of a chain where the base declares no testCommand (worktree-create's next and the hook's note).
export const TEST_PLACEHOLDER=" --test-command '<testの命令>'";
export const TEST_PLACEHOLDER_NOTE="baseのlight-path.jsonにtestCommandが無いので、<testの命令>はこのprojectのtestの命令（testが無いprojectなら代わりに--no-test '<理由>'）。";
/** The rule on `cd` every chain line carries: none in the chain's call (the Host's check would stop the commit). #2313
 * (real Host, headless, 2 of 3 natural trials): a chain written with `A=…; W=$A/…` was refused too ("A variable set in
 * this command can't be checked before it runs") and cost a turn: the printed absolute paths are kept as they are. */
export const NO_CD_IN_CHAIN='この命令と同じBashに`cd`と変数の代入（`W=…;`）を入れず、示した絶対pathのまま書く（`cd`の後の`git commit`と代入した変数を使う命令は、Claude Codeが確認を求め、headlessでは拒否する）';
// {source, text, parts, matches} of the section (matches: each block as written in the file, blank lines kept, for the
// already-read match only; leads sections), or null when the reference or the heading is missing or the text is over the
// limit. section.lead: only the block of the section that begins with it (blockText), e.g. one paragraph of
// skills/asc/SKILL.md. section.leads (#2179): only those blocks (a string: of section.heading; {heading, lead}: of that
// section), joined by a blank line; parts holds each block (a full read of the file holds each, not the joined text). A
// lead that begins no block gives null: the hook then gives nothing of the section, and a test holds every lead.
export function guidanceOf(section,packageRoot=defaultPackageRoot()){
 const file=section.file??IMPLEMENTATION;
 let markdown;try{markdown=fs.readFileSync(pathToFileURL(path.join(packageRoot,file)),'utf8');}catch{return null;}
 if(Array.isArray(section.leads)){
  const parts=section.leads.map(l=>typeof l==='string'?{heading:section.heading,lead:l}:l).map(({heading,lead})=>{const w=sectionText(markdown,heading);return w?blockText(w,lead):null;});
  if(!parts.length||parts.some(p=>!p))return null;
  // A list item right after another block needs no blank line (#2179: the writing brief is ten such blocks).
  const text=parts.map((p,i)=>i&&LIST_ITEM.test(p)?`\n${p}`:i?`\n\n${p}`:p).join('');
  // What the already-read match uses (#2179): each block as written in the file, blank lines kept; text is compact.
  const matches=section.leads.map(l=>typeof l==='string'?{heading:section.heading,lead:l}:l).map(({heading,lead})=>blockText(sectionText(markdown,heading),lead,{verbatim:true}));
  if(Buffer.byteLength(text)>GUIDANCE_MAX_BYTES)return null;
  const headings=[...new Set(section.leads.map(l=>typeof l==='string'?section.heading:l.heading))];
  return {source:section.label??`${file}#${headings.join('・#')}（要点。${section.rest??'全文はその節'}）`,text,parts,matches};
 }
 const whole=sectionText(markdown,section.heading);
 const text=whole&&section.lead?blockText(whole,section.lead):whole;
 if(!text||Buffer.byteLength(text)>GUIDANCE_MAX_BYTES)return null;
 return {source:`${file}#${section.heading}${section.lead?`（「${section.lead.replaceAll('**','')}」の段落）`:''}`,text,parts:[text]};
}
