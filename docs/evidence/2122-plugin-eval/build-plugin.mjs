// 配布物（repoのskills/）を評価用pluginへコピーする。配布物は変更しない。
// symlinkはplugin外を指すため拒否される（loading.md）ので、コピーする。
import {cpSync,existsSync,mkdirSync,readdirSync,rmSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const src=resolve(process.argv[2]??join(here,'..','..','..','skills'));
const dst=join(here,'plugin','skills');
rmSync(dst,{recursive:true,force:true});
mkdirSync(dst,{recursive:true});
for(const e of readdirSync(src,{withFileTypes:true})){
  if(e.isDirectory()&&existsSync(join(src,e.name,'SKILL.md')))cpSync(join(src,e.name),join(dst,e.name),{recursive:true});
}
console.log(readdirSync(dst).join('\n'));
