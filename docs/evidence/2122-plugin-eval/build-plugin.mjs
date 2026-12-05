// 配布物（repoのskills/）を評価用pluginへコピーする。配布物は変更しない。
// symlinkはplugin外を指すため拒否される（loading.md）ので、コピーする。
// Skillのdirectoryを指すsymlinkは辿り、リンク先の実体をコピーする。Skillの中のsymlinkは書き換えずにそのままコピーする。
import {cpSync,existsSync,mkdirSync,readdirSync,realpathSync,rmSync,statSync} from 'node:fs';
import {dirname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const src=resolve(process.argv[2]||join(here,'..','..','..','skills'));
const dst=join(here,'plugin','skills');
if(!existsSync(src)||!statSync(src).isDirectory()){console.error(`skills directoryが無い: ${src}`);process.exit(1);}
// 入力と出力が同じ、または一方が他方の中にあると、削除が入力を消す。削除の前に拒否する。
const real=p=>{try{return realpathSync(p);}catch{return resolve(p);}};
const rs=real(src),rd=real(dst);
if(rs===rd||rs.startsWith(rd+sep)||rd.startsWith(rs+sep)){console.error(`入力と出力が重なる: ${rs} / ${rd}`);process.exit(1);}
rmSync(dst,{recursive:true,force:true});
mkdirSync(dst,{recursive:true});
for(const name of readdirSync(src).sort()){
  const d=join(src,name);
  if(statSync(d).isDirectory()&&existsSync(join(d,'SKILL.md')))cpSync(realpathSync(d),join(dst,name),{recursive:true,dereference:false,verbatimSymlinks:true});
}
console.log(readdirSync(dst).sort().join('\n'));
