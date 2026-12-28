/** A GitHub of one ready PR (o/r#7 at SHA, one required check linux of app 15368) for the merge-check tests of
 * test/test_merge_no_dead_end.mjs, answered by route; w.down(args) makes a read fail as GitHub's 503 does. Run as a
 * program (a fake gh for the CLI), it answers the call in its arguments, and every call while the file named by
 * ASC_TEST_GH_DOWN exists fails. */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
export const ID='PR_kwDOAbc123';
// As a program, the HEAD and the base tip may be commits of a real checkout (ASC_TEST_HEAD, ASC_TEST_MAIN), which merge-check
// run by the CLI reads for the open review findings.
export const SHA=process.env.ASC_TEST_HEAD||'a'.repeat(40),MAIN=process.env.ASC_TEST_MAIN||'c'.repeat(40);
export function world(){
 return {pr:{id:ID,number:7,state:'OPEN',isDraft:false,merged:false,headRefOid:SHA,headRefName:'feature',headRepository:{nameWithOwner:'o/r'},baseRefName:'main',baseRefOid:MAIN,mergeStateStatus:'CLEAN',mergeable:'MERGEABLE',isMergeQueueEnabled:false,isInMergeQueue:false,mergeQueueEntry:null,autoMergeRequest:null,mergeCommit:null,body:'Relates to #1',comments:{totalCount:0},closingIssuesReferences:{totalCount:0,nodes:[]}},
  threads:[{id:'t1',isResolved:true}],rules:[{type:'required_status_checks',parameters:{strict_required_status_checks_policy:true,required_status_checks:[{context:'linux',integration_id:15368}]}}],
  runs:[{id:1,name:'linux',status:'completed',conclusion:'success',app:{id:15368},head_sha:SHA}],statuses:[],statusList:[],
  rollup:[{__typename:'CheckRun',name:'linux',status:'COMPLETED',conclusion:'SUCCESS',isRequired:true,checkSuite:{app:{databaseId:15368}}}]};
}
export function runner(w,log=[]){
 return args=>{
  log.push(args);
  const ok=data=>({status:0,stdout:JSON.stringify(data),stderr:''});
  if(w.down?.(args))return {status:1,stdout:'',stderr:'gh: HTTP 503 Service Unavailable'};
  if(args[1]==='graphql'&&args[3].includes('statusCheckRollup'))return ok({data:{repository:{object:{oid:SHA,statusCheckRollup:{state:'SUCCESS',contexts:{totalCount:w.rollup.length,pageInfo:{hasNextPage:false,endCursor:null},nodes:w.rollup}}}}}});
  if(args[1]==='graphql')return ok({data:{repository:{autoMergeAllowed:true,pullRequest:{...w.pr,reviewThreads:{totalCount:w.threads.length,pageInfo:{hasNextPage:false,endCursor:null},nodes:w.threads}}}}});
  const route=args[1].split('?')[0];
  if(route==='repos/o/r/rules/branches/main')return ok(/page=1(?:&|$)/.test(args[1])?w.rules:[]);
  if(route==='repos/o/r/branches/main')return ok({protected:false,commit:{sha:MAIN}});
  if(route===`repos/o/r/commits/${SHA}/check-runs`)return ok({total_count:w.runs.length,check_runs:w.runs});
  if(route===`repos/o/r/commits/${SHA}/status`)return ok({total_count:w.statuses.length,statuses:w.statuses});
  if(route===`repos/o/r/commits/${SHA}/statuses`)return ok(w.statusList);
  if(/^apps\//.test(route))return {status:1,stdout:'',stderr:'gh: Not Found (HTTP 404)'};
  if(route.startsWith('repos/o/r/compare/'))return ok({status:'ahead',files:[],merge_base_commit:{sha:MAIN}});
  if(route==='repos/o/r/contents/.agent-skill-chain/review-evidence.json')return {status:1,stdout:'',stderr:'gh: Not Found (HTTP 404)'};
  if(route===`repos/o/r/commits/${SHA}`)return ok({sha:SHA,parents:[{sha:MAIN}],commit:{tree:{sha:'t'}}});
  if(route==='repos/o/r/pulls/7/commits')return ok([{sha:SHA,commit:{message:'x'}}]);
  if(/^repos\/o\/r\/issues\/7$/.test(route))return ok({body:'Relates to #1',comments:0,pull_request:{}});
  if(/^repos\/o\/r\/issues\/1$/.test(route))return ok({state:'open'});
  return {status:1,stdout:'',stderr:`unknown route ${args[1]}`};
 };
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const asked=process.argv.slice(2),args=asked[0]==='api'&&asked[1]==='--hostname'?[asked[0],...asked.slice(3)]:asked;
 const w=world(),down=process.env.ASC_TEST_GH_DOWN;if(down&&fs.existsSync(down))w.down=()=>true;
 const p=runner(w)(args);process.stdout.write(p.stdout);process.stderr.write(p.stderr);process.exitCode=p.status;
}
