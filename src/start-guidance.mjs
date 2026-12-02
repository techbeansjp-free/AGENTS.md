/** The ASC guidance that `start` returns as text (#2028 C3): the section of a packaged reference that applies to the
 * change, so the Host gets it without deciding to open a file. One section per call, chosen from the changed paths by
 * fixed patterns (no model, no file contents of the project); the output stays within GUIDANCE_MAX_BYTES. */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

export const GUIDANCE_MAX_BYTES=3000;
const IMPLEMENTATION='skills/asc/references/implementation.md';
// Paths of UI, API, persistence and input boundaries (skills/asc/SKILL.md: read 利用者操作と入力境界 before changing them).
export const BOUNDARY_PATH=/\.(?:tsx|jsx|vue|svelte|html?|css|scss|sass|less)$|(?:^|\/)(?:api|routes?|controllers?|handlers?|pages|components|views|screens|ui|forms?|migrations?|db|database|models?|schemas?)(?:\/|$)|\.sql$|(?:^|\/)schema\.(?:prisma|rb|graphql)$/i;
// Documents about those parts (docs/db/tables.md) are not the parts themselves.
const DOCUMENT_PATH=/(?:^|\/)docs?\/|\.(?:md|mdx|txt|rst|adoc)$/i;
export const SECTIONS=[
 {id:'boundary',heading:'業務操作を単位にした実装と完了',when:'changed paths include UI, API, persistence or input-boundary files',match:paths=>paths.some(p=>BOUNDARY_PATH.test(p)&&!DOCUMENT_PATH.test(p))},
 {id:'implementation',heading:'実装と検証の実行',when:'a change in this worktree is implemented and verified',match:()=>true},
];
export function sectionText(markdown,heading){
 const lines=markdown.split('\n'),start=lines.indexOf(`## ${heading}`);
 if(start<0)return null;
 let end=lines.findIndex((l,i)=>i>start&&/^## /.test(l));if(end<0)end=lines.length;
 return lines.slice(start+1,end).join('\n').trim()||null;
}
const packageUrl=root=>new URL(`file://${root.endsWith('/')?root:root+'/'}`);
const defaultRoot=()=>fileURLToPath(new URL('..',import.meta.url));
// The section that applies to the paths ({id, heading, when}).
export const sectionFor=paths=>SECTIONS.find(s=>s.match(paths));
// {source (package-relative), when, text} of one section, or null when the packaged reference or the section is missing.
export function guidanceOf(section,packageRoot=defaultRoot()){
 let markdown;try{markdown=fs.readFileSync(new URL(IMPLEMENTATION,packageUrl(packageRoot)),'utf8');}catch{return null;}
 const text=sectionText(markdown,section.heading);
 return text?{source:`${IMPLEMENTATION}#${section.heading}`,when:section.when,text}:null;
}
export function startGuidance(paths=[],packageRoot=defaultRoot()){
 return guidanceOf(sectionFor(paths),packageRoot);
}
export const GUIDANCE_NOTICE='context.guidance is the ASC guidance that applies to this change.';
