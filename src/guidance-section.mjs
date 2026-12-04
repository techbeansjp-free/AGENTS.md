/** The ASC guidance section that applies to changed paths (#2039 C4改, from the C3/C4 candidates of #2028 at f1e9dab24):
 * a section of the packaged skills/asc/references/implementation.md, chosen from the paths by fixed patterns (no model,
 * no file contents of the project). One section per choice; its whole text or nothing (GUIDANCE_MAX_BYTES). */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

export const GUIDANCE_MAX_BYTES=3000;
export const IMPLEMENTATION='skills/asc/references/implementation.md';
// Paths of UI, API, persistence and input boundaries (skills/asc/SKILL.md: read 利用者操作と入力境界 before changing them).
export const BOUNDARY_PATH=/\.(?:tsx|jsx|vue|svelte|html?|css|scss|sass|less)$|(?:^|\/)(?:api|routes?|controllers?|handlers?|pages|components|views|screens|ui|forms?|migrations?|db|database|models?|schemas?)(?:\/|$)|\.sql$|(?:^|\/)schema\.(?:prisma|rb|graphql)$/i;
// Documents about those parts (docs/db/tables.md) are not the parts themselves.
const DOCUMENT_PATH=/(?:^|\/)docs?\/|\.(?:md|mdx|txt|rst|adoc)$/i;
export const SECTIONS=[
 {id:'boundary',heading:'業務操作を単位にした実装と完了',match:paths=>paths.some(p=>BOUNDARY_PATH.test(p)&&!DOCUMENT_PATH.test(p))},
 {id:'implementation',heading:'実装と検証の実行',match:()=>true},
];
// The section of the paths; no path (a write whose path is not known statically) gives the last, general section.
export const sectionFor=paths=>SECTIONS.find(s=>s.match(paths));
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
