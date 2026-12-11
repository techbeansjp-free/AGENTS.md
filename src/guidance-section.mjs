/** The ASC guidance sections that apply to changed paths (#2039 C4改; all matching sections since #2056): sections of the
 * packaged skills/asc/references/implementation.md, chosen from the paths by fixed patterns (no model; the project's files
 * are never read. The edit-context hook also reads the edit tool's own input for the authorization section, #2179). The common section (変更前の確認) and the general one (実装と検証の実行) apply to every change except one
 * of documents only (#2076: build, tests and Docker say nothing to a change of documents); tests, stored-data shapes
 * and UI/API/persistence boundaries add theirs. The
 * writing sections (#2076, of skills/work-coordination/SKILL.md) apply to documents and to the text of a commit or a PR
 * (texts: 'commit' | 'pr'), never to code only. Each section is given whole or not at all (GUIDANCE_MAX_BYTES, held for
 * every section by a test). */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {authzPathName} from './authz-line.mjs';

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
 // The paragraph on slow or costly CI comes when CI is checked (gh pr checks, gh run).
 {id:'test',heading:'テストを足すとき',leads:['テストを足す・変える前と'],rest:'CIの遅さ・費用の段落はCIを確かめる命令で届く',match:paths=>paths.some(isTest)},
 {id:'storage',heading:'保存済みデータの形を変えるとき',match:paths=>paths.some(isStorage)},
 {id:'boundary',heading:'業務操作を単位にした実装と完了',match:paths=>paths.some(isBoundary)},
 {id:'authz',heading:'認可を変えるとき',match:paths=>paths.some(isAuthzPath)},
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
