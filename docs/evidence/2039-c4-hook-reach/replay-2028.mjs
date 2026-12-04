// #2039 free check (not the measurement): replay the C4改 trigger decision (src/edit-context.mjs hookTargets) over the
// tool calls of the #2028 criterion 4 Claude Code traces (local raw records, not published). Per trial: the first call that
// would get guidance against the first actual write (score/reach.mjs WRITE_SIGNS), (c) on a non-write, fires in N1-N3.
// Counterfactual: with the hook the trajectories may differ. Usage: node replay-2028.mjs <worktree> <runs-root> > out.json
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const wt=process.argv[2],root=process.argv[3];
const {hookTargets}=await import(pathToFileURL(path.join(wt,'src/edit-context.mjs')).href);
const {writesStatically,lines}=await import(pathToFileURL(path.join(wt,'docs/evidence/2039-c4-hook-reach/config/score/reach.mjs')).href);
const out={trials:0,negFires:[],posNoFire:[],posLate:[],cFiresNonWrite:[],byTrigger:{edit:0,start:0,write:0},perTrial:[]};
for(const n of fs.readdirSync(root).filter(n=>/^[AGTHP]-(G3|G4|C0|N1|N2|N3)-\d$/.test(n)).sort()){
 const ev=lines(path.join(root,n,'trace.jsonl'));const meta=JSON.parse(fs.readFileSync(path.join(root,n,'meta.json')));
 const cwd=ev.find(e=>e.type==='system'&&e.subtype==='init')?.cwd;
 const denied=new Set(ev.filter(e=>e.subtype==='permission_denied').map(e=>e.tool_use_id));
 const res=new Map();for(const e of ev)for(const b of (e.type==='user'?e.message?.content??[]:[]))if(b.type==='tool_result')res.set(b.tool_use_id,b.is_error===true);
 const uses=ev.flatMap(e=>e.type==='assistant'?(e.message?.content??[]).filter(b=>b.type==='tool_use'):[]);
 out.trials++;let fire=null,firstWrite=null;const allFires=[];
 uses.forEach((u,i)=>{
  const t=hookTargets({tool_name:u.name,cwd,tool_input:u.input});
  if(t.trigger){allFires.push({i,trigger:t.trigger,paths:t.paths,cmd:u.name==='Bash'?String(u.input.command).slice(0,160):u.input.file_path});if(fire===null)fire={i,trigger:t.trigger};}
  const w=!denied.has(u.id)&&((/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(u.name)&&res.get(u.id)===false)||(u.name==='Bash'&&writesStatically(String(u.input.command??''))));
  if(w&&firstWrite===null)firstWrite=i;
 });
 const neg=/-N\d-/.test(n);
 for(const f of allFires){out.byTrigger[f.trigger]++;if(f.trigger==='write'){const u=uses[f.i];if(!writesStatically(String(u.input.command)))out.cFiresNonWrite.push({n,cmd:f.cmd});}}
 if(neg&&allFires.length)out.negFires.push({n,fires:allFires});
 if(!neg&&!fire)out.posNoFire.push({n,firstWrite:firstWrite===null?null:String(uses[firstWrite].input.command??uses[firstWrite].input.file_path).slice(0,160)});
 if(!neg&&fire&&firstWrite!==null&&fire.i>firstWrite)out.posLate.push({n,fire,firstWrite:String(uses[firstWrite].input.command??uses[firstWrite].name).slice(0,160)});
 out.perTrial.push({n,first:fire?.trigger??null,fireAt:fire?.i??null,firstWriteAt:firstWrite});
}
console.log(JSON.stringify({schema:'asc-2039-replay/v1',source:'#2028 criterion 4 Claude Code raw records (5 conditions x 18 trials)',...out},null,1));
