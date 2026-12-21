import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';

// #2421: on macOS /usr/bin/git is an xcrun shim that looks up the developer directory and then runs the real git. The
// lookup costs about 20 ms of every call (measured 2026-12-22: 27.6 ms through the shim, 8.4 ms direct), and a review-run
// test makes thousands of git calls, so the shim was most of a test file's time. The directory of the git the shim runs
// (xcrun --find git: the same binary, with DEVELOPER_DIR honored as the shim honors it) is put just before /usr/bin, so
// `git` from the tests, the product code and their child processes is that same binary without the lookup. The whole
// directory is added (review L1): its other tools (python3, make, clang, ...) also come before /usr/bin, where they are
// the same xcrun shims of these binaries. Only /usr/bin is passed over: a directory earlier in PATH (a fake gh, a pyenv)
// keeps its place, and nothing changes elsewhere.
export function directGit(env=process.env){
 if(process.platform!=='darwin')return null;
 const dirs=(env.PATH??'').split(path.delimiter),at=dirs.indexOf('/usr/bin');
 if(at<0)return null;
 const found=spawnSync('/usr/bin/xcrun',['--find','git'],{encoding:'utf8',env});
 const real=found.status===0?found.stdout.trim():'';
 if(!path.isAbsolute(real)||real==='/usr/bin/git'||!fs.existsSync(real))return null;
 const dir=path.dirname(real);
 if(dirs.indexOf(dir)<0||dirs.indexOf(dir)>at)env.PATH=[...dirs.slice(0,at).filter(d=>d!==dir),dir,...dirs.slice(at).filter(d=>d!==dir)].join(path.delimiter);
 return dir;
}
