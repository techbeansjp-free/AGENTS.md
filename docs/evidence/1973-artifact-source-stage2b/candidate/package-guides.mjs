/** #1973段2bの条件B''の候補（評価用。配布しない）：startが変更pathから配布packageの案内を規則として出す。file名だけを見て中身は読まない。 */
// candidate/build-start-guide.mjsがsrc/package-guides.mjsとして入れ、src/worktree-execution.mjsのstartWorktreeから呼ぶ。
// 出す条件（どれか）：(a) 変更pathがDB・IaCの定義（migration（directoryを含む）・*.sql・schema.prisma・schema.rb・*.tf・*.tf.json）、
// (b) 変更pathがdocs/の下か.mdで、projectの追跡済みfileに定義がある、(c) --pathが無く、追跡済みfileに定義がある。
// 定義の無いproject（例：C0）では出さない。
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
export const GENERATED_DOCS='skills/project-foundation/references/generated-docs.md';
// 独立レビューL1：定義のdirectory（`--path migrations`・`db/migrate`、末尾の/はstartが外す）も定義とみなす。
export const DEFINITION=/(^|\/)(migrations?|db\/migrate)(\/|$)|\.sql$|(^|\/)schema\.(prisma|rb)$|\.tf$|\.tf\.json$/;
const DOC=/(^|\/)docs(\/|$)|\.md$/;
const WHEN='DBの項目表・ER図、IaCのresource表・依存図など、定義から機械的に取り出せる事実の仕様書・図を作る・更新する場合は、実装の前にこのfileを読む。';
function tracked(repo){
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.toUpperCase().startsWith('GIT_')));
 const p=spawnSync('git',['-c','core.hooksPath=/dev/null','ls-files','-z'],{cwd:repo,stdio:['ignore','pipe','pipe'],env,encoding:'utf8',maxBuffer:16*1024*1024});
 return p.error||p.status!==0?[]:p.stdout.split('\0').filter(Boolean);
}
export function packageGuides(repo,paths=[],gitManaged=true,list=null){
 const guide=fileURLToPath(new URL('../'+GENERATED_DOCS,import.meta.url));
 if(!fs.existsSync(guide))return [];
 const direct=paths.filter(p=>DEFINITION.test(p));
 let because='changed-definition',definitions=direct;
 if(!direct.length){
  if(paths.length&&!paths.some(p=>DOC.test(p)))return [];
  because=paths.length?'docs-with-definitions':'no-path-with-definitions';
  definitions=(list??(gitManaged?tracked(repo):[])).filter(p=>DEFINITION.test(p));
 }
 if(!definitions.length)return [];
 const shown=definitions.slice(0,5);
 return [{read:guide,when:WHEN,because,definitions:shown,
  notice:`Rule: ${WHEN} Read ${guide} (definitions: ${shown.join(', ')}${definitions.length>shown.length?', ...':''}).`}];
}
