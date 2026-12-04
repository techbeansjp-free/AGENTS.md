/** The ASC guidance sections that apply to changed paths (#2039 C4改; all matching sections since #2056): sections of the
 * packaged skills/asc/references/implementation.md, chosen from the paths by fixed patterns (no model, no file contents
 * of the project). The common section (変更前の確認) and the general one (実装と検証の実行) apply to every change; tests,
 * stored-data shapes and UI/API/persistence boundaries add theirs. Each section is given whole or not at all
 * (GUIDANCE_MAX_BYTES, held for every section by a test). */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

export const GUIDANCE_MAX_BYTES=3000;
export const IMPLEMENTATION='skills/asc/references/implementation.md';
// Paths of UI, API, persistence and input boundaries (skills/asc/SKILL.md: read 利用者操作と入力境界 before changing them).
export const BOUNDARY_PATH=/\.(?:tsx|jsx|vue|svelte|html?|css|scss|sass|less)$|(?:^|\/)(?:api|routes?|controllers?|handlers?|pages|components|views|screens|ui|forms?|migrations?|db|database|storage|persistence|models?|schemas?)(?:\/|$)|\.sql$|(?:^|\/)schema\.(?:prisma|rb|graphql)$/i;
// Paths of tests: checked before the boundary (a.test.tsx is a test, not a screen).
// specs/ (plural) is where specification documents live, so only spec/ (RSpec) counts as a test directory.
export const TEST_PATH=/(?:^|\/)(?:tests?|__tests__|spec)\/|\.(?:test|spec|cy)\.[^/]+$|_test\.[^/]+$|(?:^|\/)test_[^/]+\.py$/i;
// Paths that define the shape of stored data: migrations, SQL, schema files, storage/persistence code and serializers.
export const STORAGE_PATH=/(?:^|\/)(?:migrations?|db|database|storage|persistence)(?:\/|$)|(?:^|\/)alembic\/versions\/|\.sql$|(?:^|\/)schema\.(?:prisma|rb|graphql)$|(?:^|[\/_.-])serializers?(?:[\/_.-]|$)/i;
// Documents about those parts (docs/db/tables.md) are not the parts themselves.
const DOCUMENT_PATH=/(?:^|\/)docs?\/|\.(?:md|mdx|txt|rst|adoc)$/i;
const code=(p,re)=>re.test(p)&&!DOCUMENT_PATH.test(p)&&!TEST_PATH.test(p);
// common: given with the first guidance of a session (or subagent) that changes more than documents (its checks are
// about changing behaviour; a typo fix in README.md does not need them).
export const SECTIONS=[
 {id:'precheck',heading:'変更前の確認',common:true,match:paths=>!paths.length||paths.some(p=>!DOCUMENT_PATH.test(p))},
 {id:'test',heading:'テストを足すとき',match:paths=>paths.some(p=>TEST_PATH.test(p)&&!DOCUMENT_PATH.test(p))},
 {id:'storage',heading:'保存済みデータの形を変えるとき',match:paths=>paths.some(p=>code(p,STORAGE_PATH))},
 {id:'boundary',heading:'業務操作を単位にした実装と完了',match:paths=>paths.some(p=>code(p,BOUNDARY_PATH))},
 {id:'implementation',heading:'実装と検証の実行',match:()=>true},
];
// Every section that applies to the paths, in order; no path (a write whose path is not known statically) gives the
// common and the general section.
export const sectionsFor=paths=>SECTIONS.filter(s=>s.match(paths));
// The most specific section of the paths (the first non-common match).
export const sectionFor=paths=>SECTIONS.find(s=>!s.common&&s.match(paths));
export function sectionText(markdown,heading){
 const lines=markdown.split('\n'),start=lines.indexOf(`## ${heading}`);
 if(start<0)return null;
 let end=lines.findIndex((l,i)=>i>start&&/^## /.test(l));if(end<0)end=lines.length;
 return lines.slice(start+1,end).join('\n').trim()||null;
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
// {source, text} of the section, or null when the reference or the heading is missing or the text is over the limit.
export function guidanceOf(section,packageRoot=defaultPackageRoot()){
 let markdown;try{markdown=fs.readFileSync(pathToFileURL(path.join(packageRoot,IMPLEMENTATION)),'utf8');}catch{return null;}
 const text=sectionText(markdown,section.heading);
 if(!text||Buffer.byteLength(text)>GUIDANCE_MAX_BYTES)return null;
 return {source:`${IMPLEMENTATION}#${section.heading}`,text};
}
