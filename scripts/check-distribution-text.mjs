/** Find development-side records in text that reaches users: Issue/PR numbers and names of records that exist only
 * in this repository. Code files are skipped: their comments are not read as working rules. Meaning-level mixing
 * (history written as prose, measurement imposed on users) is not detectable here and is left to review. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const developmentMarkers=[
 // A bare #NNNN needs four or five digits: three-digit values such as #333 are colours in design templates.
 {name:'Issue or PR number',pattern:/(?<![\w&/]|\]\()#[1-9]\d{3,4}(?![\w-])|\b(?:PR|Issue|issue|pull request)\s*#?\d{2,5}\b|\/(?:issues|pull)\/\d+/u},
 {name:'acceptance record',pattern:/RELEASE_READINESS|受入記録/u},
 {name:'private evaluation record',pattern:/NODE_[A-Z_]*EVIDENCE|V05_COMPLEXITY_ACCEPTANCE|評価リポジトリ|IMPORT_PROVENANCE/u},
 {name:'repository-only path',pattern:/docs\/evidence|ARCHITECTURE_DECISION_\d{4}|trusted-quality-proposals|report_workflow\.mjs/u},
];
const codeFile=/\.(?:mjs|js|ts)$/u;

/** Text lines of the given file contents that carry a development marker. */
export function findDevelopmentText(files){
 const found=[];
 for(const [name,text] of files){
  if(codeFile.test(name))continue;
  text.split(/\r?\n/u).forEach((line,index)=>{
   for(const marker of developmentMarkers)if(marker.pattern.test(line))found.push({file:name,line:index+1,marker:marker.name,text:line.slice(0,160)});
  });
 }
 return found;
}

/** Distributed text of a checkout: every runtime inventory entry except code. */
export function distributedText(root){
 const inventory=JSON.parse(fs.readFileSync(path.join(root,'src/runtime-files.json'),'utf8'));
 return inventory.filter(name=>!codeFile.test(name)).map(name=>[name,fs.readFileSync(path.join(root,name),'utf8')]);
}

/** Every regular text file under an installed project directory (for checking an actual installation). */
export function installedText(directory){
 const files=[];
 const walk=relative=>{for(const entry of fs.readdirSync(path.join(directory,relative),{withFileTypes:true})){
  const name=relative?relative+'/'+entry.name:entry.name;
  if(entry.isDirectory())walk(name);else if(entry.isFile())files.push([name,fs.readFileSync(path.join(directory,name),'utf8')]);
 }};
 walk('');return files;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const target=process.argv[2];
 const found=findDevelopmentText(target?installedText(target):distributedText(process.cwd()));
 console.log(JSON.stringify({checked:target??'runtime inventory',found},null,2));
 if(found.length)process.exitCode=1;
}
