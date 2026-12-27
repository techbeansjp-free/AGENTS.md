// `code-graph gaps <repo>`: whether the Issues the code-graph-gap exceptions name are still open. The only code graph
// command that uses the network (gh); `code-graph check` and `query` stay offline, so a test run never depends on it.
// A gap whose Issue is closed is a known gap that should have been fixed by now: fix it, or write why it stays.
// Exit 0: every Issue named is open (also when there is no gap); 2: an Issue is closed; 1: could not confirm (no or a
// wrong configuration, a gap without an Issue number, the repository or an Issue that gh could not read). Not being able
// to read an Issue is never taken as open.
import {defaultGh,defaultGit,originRepository} from './delegation-check.mjs';
import {exceptionsOf,readConfig,repositoryRoot} from './code-graph-check.mjs';

export const GAPS_SCHEMA='code-graph-gaps/v1';
const oneLine=text=>String(text).replace(/\s+/g,' ').trim().slice(0,200);
const NAME_CHAR=/[A-Za-z0-9_./-]/,PART=/^[A-Za-z0-9_.-]+$/;
/**
 * The Issues one reason names: {repo (owner/name, or null for this repository), number}. The name before # is read
 * backwards, one character at a time (one scan). A path before # that is not owner/name (a/b/c#4) names no Issue that
 * can be told: it is marked malformed (unknown), never read as this repository's #4.
 */
export const issueRefs=reason=>{
 const text=String(reason??''),refs=[];
 for(const m of text.matchAll(/#(\d+)\b/g)){
  let at=m.index;
  while(at>0&&NAME_CHAR.test(text[at-1]))at--;
  const before=text.slice(at,m.index),number=Number(m[1]);
  if(!before.includes('/'))refs.push({repo:null,number});
  else{
   const parts=before.split('/');
   refs.push(parts.length===2&&parts.every(part=>PART.test(part))?{repo:before,number}:{repo:null,number,malformed:`${before}#${m[1]}`});
  }
 }
 return refs;
};

/**
 * The state of each gap's Issues. options: {gh(args) -> {status, stdout, stderr, error}, git(args) -> stdout or null,
 * sshHostname} (tests replace them). Returns {exitCode, report, gaps}.
 */
export function codeGraphGaps(repo,{gh=defaultGh,git,sshHostname}={}){
 const root=repositoryRoot(repo);
 const config=readConfig(root);
 const gaps=exceptionsOf(root,config).filter(item=>item.known);
 const read=git??(args=>{const r=defaultGit(root,args);return r.status===0?r.stdout.trim():null;});
 let own=null;
 const ownRepo=()=>own??=originRepository(read,sshHostname?{sshHostname}:{});
 const states=new Map();
 const stateOf=(host,name,number)=>{
  const id=`${host}/${name}#${number}`;
  if(states.has(id))return states.get(id);
  const r=gh(['issue','view',String(number),'--repo',`${host}/${name}`,'--json','state,url']);
  let state;
  if(r.error||r.status!==0)state={unknown:`gh issue view が失敗した（${oneLine(r.error?.message??r.stderr??'')||`exit ${r.status}`}）`};
  else{
   let answer=null;try{answer=JSON.parse(r.stdout);}catch{/* below */}
   const want=`https://${host}/${name}/issues/${number}`.toLowerCase();
   if(typeof answer?.state!=='string')state={unknown:'gh の答えに state が無い'};
   else if(String(answer.url??'').trim().toLowerCase()!==want)state={unknown:`gh の答えが ${want} でない（Pull Request の番号か、別の repo）`};
   else state={state:answer.state.toUpperCase()};
  }
  states.set(id,state);
  return state;
 };
 const rows=gaps.map(gap=>{
  const place=`${gap.file}:${gap.line}`,label=`code-graph-gap(${gap.check}${gap.only?` ${gap.only}`:''})（${place}）`;
  const refs=issueRefs(gap.reason);
  if(!gap.reason||refs.length===0)return {label,result:'unknown',issues:[],why:'Issue の番号が無い'};
  const issues=refs.map(({repo:other,number,malformed})=>{
   if(malformed)return {ref:malformed,unknown:'owner/repo#番号 の形でない'};
   let host,name;
   if(other){const o=ownRepo();host=o.host??'github.com';name=other;}
   else{const o=ownRepo();if(!o.repo)return {ref:`#${number}`,unknown:`この repo の GitHub の repository が分からない（${o.reason}）`};host=o.host;name=o.repo;}
   return {ref:`${other??''}#${number}`,...stateOf(host,name,number)};
  });
  const result=issues.some(i=>i.unknown)?'unknown':issues.some(i=>i.state==='CLOSED')?'closed':'open';
  return {label,result,issues};
 });
 const lines=[`コードグラフの分かっている抜け（code-graph-gap）の Issue: ${root}`];
 const count=what=>rows.filter(r=>r.result===what).length;
 const closed=count('closed'),unknown=count('unknown');
 lines.push(`${closed||unknown?'✖ ':''}結果: gap ${rows.length}、Issue が閉じた ${closed}、確かめられない ${unknown}、開いている ${count('open')}`+
  (unknown?'。確かめられない物があるので失敗（終了コード 1）':closed?'。閉じた Issue の抜けがあるので失敗（終了コード 2）。直すか、例外を書き直す':'（終了コード 0）'));
 for(const what of ['closed','unknown','open']){
  const title={closed:'Issue が閉じた（抜けを直したか確かめ、直したら例外を消す）',unknown:'確かめられない（開いているとは読まない）',open:'Issue が開いている'}[what];
  const mine=rows.filter(r=>r.result===what);
  lines.push('',`## ${title}（${mine.length} 件）`);
  if(!mine.length)lines.push('- なし');
  for(const r of mine)lines.push(`${what==='open'?'-':'✖'} ${r.label}: ${r.why??r.issues.map(i=>`${i.ref} ${i.unknown??i.state}`).join('、')}`);
 }
 lines.push('','この命令だけが通信する（gh）。code-graph check は Issue を見ない。');
 return {exitCode:unknown?1:closed?2:0,report:lines.join('\n')+'\n',gaps:rows};
}
