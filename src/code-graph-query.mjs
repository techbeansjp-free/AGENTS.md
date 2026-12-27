// `code-graph query <repo> <node> [--reverse]`: what one node is joined to. The graph is made again from the source each
// time (it is never committed or kept), by the same extractors and merge as `code-graph check`; no AI and no network.
// Exit 0 with the answer, also when it is not complete; 1 when it cannot answer (no or a wrong config, an extractor or
// an output's shape, a node that is not in the graph, or a graph with problems of its own).
//
// The answer (schema code-graph-query/v1):
// - confirmed / possible: only the edges right at the asked node (from it, or to it with --reverse). A possible edge says
//   "may be" (a may_ edge); the others are confirmed.
// - uncertain_edges: forward only, the possible edges passed further on, beyond the direct ones. Always empty in reverse,
//   which does not walk on.
// - unresolved: the unread places that keep the answer from being whole, each with what to read next and what to ask.
// - complete: false when unresolved, possible or uncertain_edges has anything: then what is shown may not be all, and an
//   empty list does not mean "none". Even when true, it holds only for the kinds the code graph has; outside, the
//   questions it never answers, comes with every answer.
import {DEFAULT_QUESTION,brokenFindings} from './code-graph.mjs';
import {kindsWith} from './code-graph-ontology.mjs';
import {extractGraph,readConfig,repositoryRoot} from './code-graph-check.mjs';

export const QUERY_SCHEMA='code-graph-query/v1';
const fail=message=>{throw Error(`code-graph: ${message}`);};
const compare=(a,b)=>a<b?-1:a>b?1:0;
const key=value=>JSON.stringify(value);

/**
 * Whether an edge only says "may be". Every possible edge makes an answer that passes it not complete. The one place
 * this is decided: a later kind of edge that is not certain (a declaration that is not complete) is added here.
 */
export const possibleEdge=edge=>edge.kind.startsWith('may_');

// An edge as the answer shows it: the place where the link is written. Edges read from the source carry no origin.
const shown=({kind,from,to,file,line,origin})=>({kind,from,to,file,line,...(origin&&origin!=='source'?{origin}:{})});
const edgeOrder=(a,b)=>compare(key([a.kind,a.from,a.to,a.file,a.line]),key([b.kind,b.from,b.to,b.file,b.line]));
const unresolvedOf=({node,file,line,what,cause,read_next,question})=>({node,file,line,what,...(cause!==undefined?{cause}:{}),
 read_next:read_next??[`${file}:${line}`],question:question??DEFAULT_QUESTION});
const unreadOrder=(a,b)=>compare(key([a.file,a.line,a.node??'',a.what]),key([b.file,b.line,b.node??'',b.what]));

/**
 * The answer for one node of a merged graph. Forward walks every edge in its direction, of any kind, as far as it goes,
 * each node once (a cycle ends). Throws when the node is not in the graph.
 */
export function query(graph,node,{reverse=false,project}={}){
 const nodes=new Map(graph.nodes.map(n=>[n.id,n]));
 if(!nodes.has(node))fail(`点が無い: ${node}。点の ID（種類:名前）で聞く`);
 const direct=graph.edges.filter(edge=>(reverse?edge.to:edge.from)===node).sort(edgeOrder);
 const uncertain=[];
 let unread;
 if(!reverse){
  // Breadth first over a map of the edges out of each node, with an index into the queue (no recursion).
  const out=Map.groupBy(graph.edges,edge=>edge.from),reached=new Set([node]),queue=[node];
  for(let at=0;at<queue.length;at++)for(const edge of out.get(queue[at])??[]){
   if(possibleEdge(edge)&&edge.from!==node)uncertain.push(edge);
   if(!reached.has(edge.to)){reached.add(edge.to);queue.push(edge.to);}
  }
  // An unread place at any node reached, and one whose node is not known (it may be anywhere).
  unread=graph.unread.filter(u=>u.node===null||reached.has(u.node));
 }else{
  // Walking back is not enough: the edges behind an unread place were never drawn. So every unread place at a node of a
  // kind that some edge kind may draw from, to this node's kind, counts; and one whose node is not known.
  const kind=nodes.get(node).kind;
  const {edgeKinds}=kindsWith(project);
  const from=new Set(Object.values(edgeKinds).filter(k=>k.to.includes(kind)).flatMap(k=>k.from));
  unread=graph.unread.filter(u=>u.node===null||from.has(nodes.get(u.node)?.kind));
 }
 const confirmed=direct.filter(edge=>!possibleEdge(edge)).map(shown);
 const possible=direct.filter(possibleEdge).map(shown);
 const uncertainEdges=uncertain.sort(edgeOrder).map(shown);
 const unresolved=[...unread].sort(unreadOrder).map(unresolvedOf);
 return {
  schema:QUERY_SCHEMA,node,direction:reverse?'reverse':'forward',confirmed,possible,uncertain_edges:uncertainEdges,unresolved,
  outside:graph.outside.map(({topic})=>topic),
  complete:unresolved.length===0&&possible.length===0&&uncertainEdges.length===0,
 };
}

/** Makes the graph from the repository's extractors and answers for one node. Throws (exit 1) when it cannot answer. */
export async function codeGraphQuery(repo,node,{reverse=false,decide}={}){
 if(typeof node!=='string'||node==='')fail('問い合わせる点の ID が要る');
 // `query <repo> --reverse` (the node left out) would otherwise ask for a node named --reverse and say it is not there.
 if(node.startsWith('-'))fail(`問い合わせる点の ID が無い（${node} は点の ID でない）。code-graph query <repo> <点の ID> [--reverse]`);
 const root=repositoryRoot(repo);
 const config=readConfig(root);
 const {graph}=await extractGraph(root,config,decide);
 const broken=brokenFindings(graph,config.project);
 if(broken.length)fail(`コードグラフ自身に問題があるので答えない（${broken.length} 件。code-graph check で一覧を見る）: ${broken.slice(0,5).map(f=>`${f.check} ${f.node}: ${f.detail}`).join('、')}`);
 return query(graph,node,{reverse,project:config.project});
}
