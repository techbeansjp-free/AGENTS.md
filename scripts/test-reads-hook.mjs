/**
 * #2839: the preload (node --import, through NODE_OPTIONS) that records which files of the repository a test file
 * actually read while it ran: the modules loaded (ESM, CommonJS, JSON) and what the fs module opened, listed or looked
 * at. Development only (scripts/ is not distributed); run by scripts/test-shard.mjs --record-reads in CI.
 *
 * It is on only when ASC_TEST_READS_DIR (where the records go) and ASC_TEST_READS_ROOT (the repository) are set, and
 * only in a process that belongs to a test file: the file node --test started (a test/test_*.mjs under the root), or
 * any process it started (ASC_TEST_READS_KEY, inherited through the environment). A cucumber process of the BDD suite
 * records under the feature it runs (BDD_KEY), so a feature is chosen on its own.
 *
 * Each process appends one line per new read to a file of its own as it happens, so a process that is killed keeps
 * what it read. What it cannot see makes the test unmeasured (a line ["x", reason]), never a smaller set of reads:
 * - a node process started with an environment that drops this preload or its directory;
 * - a program other than node started in the repository, or given a path of it anywhere in an argument (git, a
 *   shell, bwrap read it unseen);
 * - a node process started with this preload that wrote no record (it could not start it: the collector checks every
 *   child's pid, written here, against the records);
 * - no module.registerHooks (an older Node), so module loads could not be seen.
 * It writes nothing to stdout or stderr and never throws into the test.
 */
import fs from 'node:fs';
import path from 'node:path';
import module from 'node:module';
import childProcess from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const DIR_ENV='ASC_TEST_READS_DIR',ROOT_ENV='ASC_TEST_READS_ROOT',KEY_ENV='ASC_TEST_READS_KEY';
export const HOOK_NAME='test-reads-hook.mjs';
export const BDD_SUITE='test/test_bdd_suite.mjs';
/** The key of a feature run by the BDD suite's cucumber processes. */
export const bddKey=feature=>`${BDD_SUITE}#${feature}`;

const dir=process.env[DIR_ENV],rootEnv=process.env[ROOT_ENV];
if(dir&&rootEnv){try{start(dir,rootEnv);}catch{/* a preload never breaks the test it measures */}}

function start(dir,rootEnv){
 const roots=[path.resolve(rootEnv)];
 try{const real=fs.realpathSync(rootEnv);if(!roots.includes(real))roots.push(real);}catch{/* the plain path only */}
 const relOf=abs=>{
  for(const root of roots){const rel=path.relative(root,abs);if(rel===''||(!rel.startsWith('..')&&!path.isAbsolute(rel)))return rel.split(path.sep).join('/');}
  return null;
 };
 const toAbs=(p,cwd=process.cwd())=>{
  try{
   if(p instanceof URL)return p.protocol==='file:'?fileURLToPath(p):null;
   if(Buffer.isBuffer(p))p=p.toString();
   if(typeof p!=='string')return null;
   if(p.startsWith('file:'))return fileURLToPath(p);
   return path.resolve(cwd,p);
  }catch{return null;}
 };
 let key=process.env[KEY_ENV]||null;
 const main=process.argv[1]?toAbs(process.argv[1]):null;
 if(!key&&process.env.NODE_TEST_CONTEXT&&main){const rel=relOf(main);if(rel&&/^test\/test_[^/]+\.mjs$/.test(rel))key=rel;}
 if(key===BDD_SUITE){
  const feature=process.argv.slice(2).map(a=>{const abs=toAbs(a);return abs&&relOf(abs);}).find(r=>r&&/^test\/features\/.+\.feature$/.test(r));
  if(feature)key=bddKey(feature);
 }
 if(!key)return;
 process.env[KEY_ENV]=key;
 const writeSync=fs.writeSync;
 const fd=fs.openSync(path.join(dir,`reads-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.ndjson`),'a');
 const seen=new Set();
 const line=value=>{try{writeSync(fd,`${JSON.stringify(value)}\n`);}catch{/* the directory went away */}};
 line({key});
 const note=(kind,rel)=>{const k=`${kind}\0${rel}`;if(seen.has(k))return;seen.add(k);line([kind,rel]);};
 const record=(kind,p,cwd)=>{const abs=toAbs(p,cwd);if(abs===null)return;const rel=relOf(abs);if(rel!==null)note(kind,rel);};
 const unmeasured=reason=>note('x',reason);
 if(main)record('read',main);
 if(typeof module.registerHooks==='function')module.registerHooks({load(url,context,next){if(url.startsWith('file:'))record('read',url);return next(url,context);}});
 else unmeasured(`module.registerHooks が無い Node（${process.version}）なので、読み込んだ module を見られない`);

 // The fs functions whose first argument (and for a copy, the source) is a path that is read, listed or looked at.
 const wrap=(object,name,kind)=>{
  const original=object?.[name];
  if(typeof original!=='function')return;
  const wrapped=function(...args){
   try{
    const k=typeof kind==='function'?kind(args):kind;
    if(k)record(k,args[0]);
   }catch{/* recording never changes the call */}
   return Reflect.apply(original,this,args);
  };
  // Every own property, symbols included (util.promisify.custom of fs.exists and fs.read): a caller sees the same function.
  for(const key of [...Object.keys(original),...Object.getOwnPropertySymbols(original)])wrapped[key]=original[key];
  Object.defineProperty(wrapped,'name',{value:original.name});
  object[name]=wrapped;
 };
 const listKind=args=>args.slice(1).some(a=>a&&typeof a==='object'&&a.recursive)?'read':'list';
 for(const object of [fs,fs.promises]){
  for(const name of ['readFileSync','readFile','openSync','open','createReadStream','readlinkSync','readlink','copyFileSync','copyFile','cpSync','cp'])wrap(object,name,'read');
  for(const name of ['readdirSync','readdir','opendirSync','opendir'])wrap(object,name,listKind);
  for(const name of ['existsSync','exists','statSync','stat','lstatSync','lstat','accessSync','access','realpathSync','realpath'])wrap(object,name,'stat');
 }
 // fs.glob reads the tree under its cwd.
 for(const object of [fs,fs.promises])for(const name of ['globSync','glob']){
  const original=object?.[name];
  if(typeof original!=='function')continue;
  object[name]=function(...args){try{const options=args.find((a,i)=>i>0&&a&&typeof a==='object');record('read',options?.cwd??process.cwd());}catch{/* never changes the call */}return Reflect.apply(original,this,args);};
 }

 // Processes: a node process records itself when its environment keeps this preload; anything else is unseen.
 // Programs that read no file by themselves (a closed list): seen as reading nothing wherever they run, unless an
 // argument names the repository. Anything else started in the repository, or given a path of it, is unseen.
 const READS_NOTHING=new Set(['sleep','which','true','false','kill','id','uname','whoami','hostname','date','nproc','getconf','ps','mkfifo','printf','echo']);
 const nodeLike=file=>typeof file==='string'&&(file===process.execPath||/(^|[/\\])node(\.exe)?$/i.test(file)||/\.[cm]?js$/i.test(file));
 const keeps=env=>{const e=env??process.env;return e[DIR_ENV]===dir&&e[ROOT_ENV]===rootEnv&&String(e.NODE_OPTIONS??'').includes(HOOK_NAME);};
 const inRepo=(p,cwd)=>{const abs=toAbs(p,cwd);return abs!==null&&relOf(abs)!==null;};
 const inspect=(name,args)=>{
  let file,argv=[],options,shell=false;
  if(name==='exec'||name==='execSync'){shell=true;file=String(args[0]??'');options=args[1]&&typeof args[1]==='object'?args[1]:{};}
  else if(name==='fork'){file=process.execPath;argv=[args[0],...(Array.isArray(args[1])?args[1]:[])];options=(Array.isArray(args[1])?args[2]:args[1])??{};}
  else{file=args[0];if(Array.isArray(args[1])){argv=args[1];options=args[2]??{};}else options=args[1]&&typeof args[1]==='object'?args[1]:{};shell=Boolean(options?.shell);}
  const cwd=toAbs(options?.cwd??process.cwd())??process.cwd();
  const measured=keeps(options?.env);
  if(shell){
   const text=[file,...argv].join(' ');
   if(!measured)unmeasured(`実測の env なしで shell を起動した（${text.slice(0,120)}）`);
   else if(relOf(cwd)!==null||roots.some(r=>text.includes(r)))unmeasured(`repo の中で shell を起動した（${text.slice(0,120)}）`);
   return;
  }
  if(nodeLike(file)){if(!measured){unmeasured(`実測の env なしで node を起動した（${[file,...argv].join(' ').slice(0,120)}）`);return null;}return 'node';}
  const named=[file,...argv].some(a=>typeof a==='string'&&(roots.some(r=>a.includes(r))||(path.isAbsolute(a)&&inRepo(a,cwd))));
  if(!named&&typeof file==='string'&&READS_NOTHING.has(path.basename(file)))return null;
  if(relOf(cwd)!==null||inRepo(file,cwd)||named)unmeasured(`node でない program が repo を読み得る（${String(file).slice(0,80)}）`);
  return null;
 };
 for(const name of ['spawn','spawnSync','execFile','execFileSync','fork','exec','execSync']){
  const original=childProcess[name];
  if(typeof original!=='function')continue;
  const wrapped=function(...args){
   let kind=null;
   try{kind=inspect(name,args);}catch{/* never changes the call */}
   const child=Reflect.apply(original,this,args);
   // The node child must leave a record of its own: its pid is written, and the collector looks for it.
   try{if(kind==='node'&&Number.isInteger(child?.pid))note('c',String(child.pid));}catch{/* never changes the call */}
   return child;
  };
  for(const extra of Object.keys(original))wrapped[extra]=original[extra];
  for(const symbol of Object.getOwnPropertySymbols(original))wrapped[symbol]=original[symbol];
  childProcess[name]=wrapped;
 }
 module.syncBuiltinESMExports();
}
