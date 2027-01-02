/**
 * pushShape reads a git push by one table copied from git's builtin/push.c (PUSH_OPTIONS) and git's parse-options rules
 * (#2716 N2). This test compares its reading with what the installed git does, option by option: the positive form,
 * the negation, a prefix, an ambiguous prefix and combinations, on a push of a diverged branch to a local bare remote.
 * What git does is observed from the remote and the configuration after the push: the branch forced or rejected, a
 * branch deleted (--delete, --mirror), a branch only the clone has created (--all, --mirror), nothing written (a dry
 * run), the upstream set (-u), and git stopping at a word before it pushes (exit 129, or its usage for -h).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {pushShape,parseOptions,PUSH_OPTIONS,PUSH_OPTIONS_GIT_VERSION} from '../src/exec-shim.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const env={...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0'};
const run=(cwd,args)=>spawnSync('git',args,{cwd,encoding:'utf8',env,stdio:['ignore','pipe','pipe']});
const git=(cwd,...args)=>{const r=run(cwd,args);assert.equal(r.status,0,`git ${args.join(' ')}: ${r.stderr}`);return r.stdout.trim();};

// remote.git: t and gone at B, its HEAD on an unborn branch (so that deleting t or gone is not refused as deleting the
// current branch). local: t at A (diverged from B: a push of t is not a fast-forward), onlylocal, origin
// given as ../remote.git so that a copy of the pair is a pair of its own.
function template(t){
 const root=tempDir('asc-push-options-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const base=path.join(root,'template'),remote=path.join(base,'remote.git'),local=path.join(base,'local');
 fs.mkdirSync(base);
 git(base,'init','-q','--bare','-b','t',remote);
 git(base,'init','-q','-b','t',local);
 for(const [k,v] of [['user.email','t@example.invalid'],['user.name','t'],['commit.gpgsign','false']])git(local,'config',k,v);
 git(local,'commit','-q','--allow-empty','-m','base');
 git(local,'remote','add','origin','../remote.git');
 git(local,'commit','-q','--allow-empty','-m','B');
 git(local,'push','-q','origin','t','t:gone');
 git(remote,'symbolic-ref','HEAD','refs/heads/none');
 git(local,'reset','-q','--hard','HEAD~1');
 git(local,'commit','-q','--allow-empty','-m','A');
 git(local,'branch','onlylocal');
 return {root,base};
}
function observe(tpl,i,words,positional){
 const dir=path.join(tpl.root,`c${i}`);fs.cpSync(tpl.base,dir,{recursive:true});
 const remote=path.join(dir,'remote.git'),local=path.join(dir,'local');
 const before=git(remote,'rev-parse','t');
 const r=run(local,['push','--porcelain',...words,...positional]);
 const refs=Object.fromEntries(git(remote,'for-each-ref','--format=%(refname:short) %(objectname)','refs/heads').split('\n').filter(Boolean).map(l=>l.split(' ')));
 const config=fs.readFileSync(path.join(local,'.git','config'),'utf8');
 fs.rmSync(dir,{recursive:true,force:true});
 // git stops before it pushes: exit 129 (a word it does not take), or the usage it prints for -h, --help and --help-all
 // (exit 129 in git 2.50.1; 0 in git 2.56.1, the CI runner's)
 return {stopped:r.status===129||/^usage: git push/m.test(`${r.stdout}${r.stderr}`),tUpdated:!!refs.t&&refs.t!==before,tDeleted:!refs.t,goneDeleted:!refs.gone,onlylocalCreated:!!refs.onlylocal,
  upstream:/\[branch "t"\][^[]*merge\s*=/.test(config),status:r.status,stderr:r.stderr};
}
// What git does by pushShape's reading (and the FORCE bit of the same reading: pushShape counts a mirror push as a
// force push, since it may delete and rewrite every ref, while git forces a non-fast-forward only with FORCE).
function expected(words,positional){
 const all=[...words,...positional],s=pushShape(all),forceBit=parseOptions(PUSH_OPTIONS,all).bits.has('FORCE');
 const none={stopped:false,tUpdated:false,tDeleted:false,goneDeleted:false,onlylocalCreated:false,upstream:false};
 if(s.invalid)return {...none,stopped:true};
 if(s.repository!=='origin')return null;
 if(s.dryRun)return none;
 if(s.mirror)return {...none,tUpdated:forceBit,goneDeleted:true,onlylocalCreated:true};
 if(s.delete)return {...none,tDeleted:true};
 const tUpdated=s.force;
 return {...none,tUpdated,onlylocalCreated:s.all,upstream:s.setUpstream&&tUpdated};
}
const T=['origin','t'],O=['origin'];
// [words, positional words]: every option of the table, positive and negated, prefixes, ambiguous prefixes, combinations.
const CASES=[
 // force (-f, --force: FORCE), --force-with-lease, --force-if-includes, a +refspec
 [[],T],[[],['origin','+t']],[['--force'],T],[['-f'],T],[['--forc'],T],[['--force-w'],T],[['--fo'],T],[['--f'],T],
 [['--no-force'],T],[['--force','--no-force'],T],[['--no-force','--force'],T],[['-f','--no-force'],T],[['--no-f'],T],[['--no-forc'],T],
 [['--force-with-lease'],T],[['--force-with-lease=t'],T],[['--force-with-lease='],T],[['--force-with-lease','--force-with-lease='],T],
 [['--force-with-lease=','--force-with-lease'],T],[['--force-with-lease=t:origin/t'],T],[['--force-with-lease=t','--no-force-with-lease'],T],[['--force-with-lease','--no-force-with-lease'],T],[['--no-force-with-lease','--force-with-lease'],T],
 [['--force-with-lease','--no-force'],T],[['-f','--no-force-with-lease'],T],[['--no-force-w','--force'],T],
 [['--force-if-includes'],T],[['--force-i'],T],[['--force-with-lease','--force-if-includes'],T],[['--no-force-if-includes','-f'],T],
 [['--force=x'],T],[['--no-force=x'],T],
 // --mirror (MIRROR|FORCE): its negation clears both
 [['--mirror'],O],[['--mir'],O],[['--mirror','--no-mirror'],O],[['--force','--no-mirror'],T],[['--no-mirror','--force'],T],[['--mirror','--no-force'],O],
 // --delete, -d
 [['--delete'],T],[['-d'],T],[['--del'],T],[['--delete','--no-delete'],T],[['--no-delete','-d'],T],[['--d'],T],
 // --dry-run, -n
 [['--dry-run','-f'],T],[['-n','-f'],T],[['-nf'],T],[['--dry','--force'],T],[['--dry-run','--no-dry-run','-f'],T],[['-n','--no-dry','-f'],T],
 [['--no-d'],T],[['-n','--delete'],T],[['--dry-run','--mirror'],O],
 // --all, --branches (OPT_ALIAS of --all)
 [['--all'],O],[['--branches'],O],[['--b'],O],[['--al'],O],[['--a'],O],[['--all','--no-all','-f'],T],[['--branches','--no-all','-f'],T],[['--no-branches','-f'],T],
 // -u, --set-upstream
 [['-u','-f'],T],[['-fu'],T],[['-uf'],T],[['--set','-f'],T],[['--se','-f'],T],[['--s','-f'],T],[['--no-s','-f'],T],
 [['--set-upstream','--no-set-upstream','-f'],T],[['-u','--no-set','-f'],T],
 // no-verify (an option whose name starts with no-), verbose, quiet
 [['--no-verify','-f'],T],[['--verify','-f'],T],[['--no-no-verify','-f'],T],[['--no-v','-f'],T],[['--no-ver','-f'],T],[['--no-verb','-f'],T],
 [['-v','-f'],T],[['-q','-f'],T],[['-vq','-f'],T],[['--quiet','--no-quiet','-f'],T],[['--verbose','-f'],T],
 // the other options: read, with or without a value, as git reads them
 [['--porcelain','-f'],T],[['--no-porcelain','-f'],T],[['--tags','-f'],T],[['--no-tags','-f'],T],[['--thin','-f'],T],[['--no-thin','-f'],T],
 [['--progress','-f'],T],[['--no-progress','-f'],T],[['--prune','-f'],T],[['--no-prune','-f'],T],[['--follow-tags','-f'],T],[['--atomic','-f'],T],
 [['--signed=if-asked','-f'],T],[['--no-signed','-f'],T],[['--ipv4','-f'],T],[['-4','-f'],T],[['--ipv6','-f'],T],[['--no-ipv4','-f'],T],[['--no-ipv6'],T],
 [['--recurse-submodules=no','-f'],T],[['--recurse-submodules','no','-f'],T],[['--no-recurse-submodules','-f'],T],
 [['--receive-pack=git-receive-pack','-f'],T],[['--exec','git-receive-pack','-f'],T],[['--repo=origin','-f'],T],[['--repo','origin','-f'],T],
 [['--receive-pack'],[]],[['--porcelain=x'],T],
 // stops: unknown options, -h, --no- alone, very short prefixes
 [['--unknown-option'],T],[['-x'],T],[['-h'],T],[['--no-'],T],[['--n'],T],[['--no'],T],[['--p'],T],[['--r'],T],[['--t'],T],
 // options after the positional words, and -- or --end-of-options ending them
 [[],['origin','t','-f']],[['--'],['origin','t']],[['--end-of-options'],['origin','t']],[['-f','--end-of-options'],['origin','t']],[['--end-of-options'],['origin','+t']],
 [['--end-of-options'],['origin','t','-f']],
 // a bundle that spells a long option is a typo git stops at (check_typos); a short bundle is read letter by letter
 [['-force'],T],[['-dry'],T],[['-no-force'],T],[['-fun'],T],[['-fuv'],T],[['-fq'],T],[['--help'],T],[['--help-all'],T],
];

// The installed git is the oracle from the version the table was copied from: an older git lacks options such as
// --branches, so it skips the comparison (no failure of the reading). A newer git is compared (git v2.56.1 has the same
// table in builtin/push.c): a difference there means git changed its options, and the table is to be copied again.
const gitVersion=(spawnSync('git',['--version'],{encoding:'utf8'}).stdout.match(/(\d+)\.(\d+)\.(\d+)/)??[]).slice(1).map(Number);
const tableVersion=PUSH_OPTIONS_GIT_VERSION.slice(1).split('.').map(Number);
const older=(a,b)=>{for(let i=0;i<3;i++){if((a[i]??0)!==(b[i]??0))return (a[i]??0)<(b[i]??0);}return false;};
const oracle={skip:gitVersion.length!==3||older(gitVersion,tableVersion)?`installed git ${gitVersion.join('.')||'unknown'} is older than ${PUSH_OPTIONS_GIT_VERSION}`:false};

test(`pushShape reads every option of git push as git ${PUSH_OPTIONS_GIT_VERSION} builtin/push.c does (installed git as the oracle)`,oracle,t=>{
 const tpl=template(t),wrong=[];
 CASES.forEach(([words,positional],i)=>{
  const got=observe(tpl,i,words,positional),want=expected(words,positional);
  const {status,stderr,...seen}=got;
  // a word read as the repository other than origin (git push --repo origin -f t: t is the repository): git fails
  // to find it, after reading the options
  if(want===null){if(status===129||status===0)wrong.push(`git push ${[...words,...positional].join(' ')}: exit ${status}`);return;}
  if(JSON.stringify(seen)!==JSON.stringify(want))wrong.push(`git push ${[...words,...positional].join(' ')}: git ${JSON.stringify(seen)} (exit ${status}: ${stderr.trim().split('\n')[0]}) / pushShape ${JSON.stringify(want)}`);
 });
 assert.deepEqual(wrong,[]);
});

test('-o, --push-option: the value is the rest of the word or the next word (git then refuses push options on this remote)',oracle,t=>{
 const tpl=template(t);
 for(const [words,positional,stops] of [[['-o','x'],T,false],[['-ox'],T,false],[['-fox'],T,false],[['--push-option=x'],T,false],[['--push-option','x'],T,false],
  [['--no-push-option','-f'],T,false],[[],['origin','t','-o'],true],[[],['origin','t','--push-option'],true]]){
  const got=observe(tpl,`o${[...words,...positional].join('')}`,words,positional);
  assert.equal(got.stopped,stops,[...words,...positional].join(' '));
  assert.equal(pushShape([...words,...positional]).invalid,stops,[...words,...positional].join(' '));
 }
 // -o takes the next word as its value: origin is the push option, t the repository
 assert.equal(pushShape(['-o','origin','t']).repository,'t');
 assert.equal(pushShape(['-fox','origin','t']).force,true);
 assert.deepEqual(pushShape(['-ox','origin','t']).refspecs,['t']);
});

test('the table is the one of builtin/push.c: every long option once, each short letter once',()=>{
 const longs=PUSH_OPTIONS.map(o=>o.long),shorts=PUSH_OPTIONS.map(o=>o.short).filter(Boolean);
 assert.equal(new Set(longs).size,longs.length);
 assert.equal(new Set(shorts).size,shorts.length);
 assert.deepEqual(shorts.sort(),['4','6','d','f','n','o','q','u','v']);
 assert.equal(longs.length,27);
});
