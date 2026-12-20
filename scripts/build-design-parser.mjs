/** Reproduce the self-contained JavaScript and regular expression parsers and their bundled dependency licenses. */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {buildParserBundle} from './build-parser-bundle.mjs';

// Prettier 3.9.6's Babel plugin always normalizes the AST. Keep the pinned
// parser and its normalization, replacing only repeated whole-source comment
// masking and repeated annotation-list searches with bounded lookups.
// The exact file hash and exact matching snippets make dependency updates
// fail the build until these local corrections have been reassessed.
const babelSha256='b97b31d647e6a31e62fd2d69b02b28f257c4f7511b037d2a277138a83ef8f7d7';
const originalMask='function Rr(a,e){for(let t of e){let s=N(t),i=k(t);a=a.slice(0,s)+Is(a.slice(s,i))+a.slice(i)}return a}';
const linearMask=`function Rr(a,e){
 let ranges=[],ordered=true,last=-1;
 for(let t of e){
  let s=N(t),i=k(t);
  if(!Number.isInteger(s)||!Number.isInteger(i)||s<0||i<s||i>a.length)throw Error("Invalid comment range");
  if(s<last)ordered=false;
  last=s;ranges.push([s,i]);
 }
 // Babel comments are in source order. Preserve union-of-ranges masking even if
 // a normalizer supplies overlapping or out-of-order valid ranges.
 if(!ordered)ranges.sort((l,r)=>l[0]-r[0]);
 let parts=[],at=0;
 for(let [s,i] of ranges){
  if(i<=at)continue;
  s=Math.max(s,at);
  parts.push(a.slice(at,s),Is(a.slice(s,i)));
  at=i;
 }
 parts.push(a.slice(at));
 return parts.join("");
}`;
// The upstream search returns the last recorded annotation ending no later than
// the expression start. Comments normally follow source order. If a normalizer
// supplies them out of order, a prefix of greatest original indices preserves
// the same last-recorded selection without rescanning the list.
const originalAnnotationSearch='if(!n){n=[];for(let d of i)ws(d)&&n.push(k(d))}let f=bs(0,n,d=>d<=c);';
const indexedAnnotationSearch=`if(!n){
 let ends=[];
 for(let d of i)if(ws(d))ends.push(k(d));
 if(ends.every((end,index)=>index===0||end>=ends[index-1]))n={ends,values:ends};
 else{
  let positions=ends.map((end,index)=>({end,index})).sort((left,right)=>left.end-right.end);
  let latest=-1;
  n={ends:positions.map(position=>position.end),values:positions.map(position=>ends[latest=Math.max(latest,position.index)])};
 }
}
let low=0,high=n.ends.length;
while(low<high){
 let mid=Math.floor((low+high)/2);
 if(n.ends[mid]<=c)low=mid+1;else high=mid;
}
let f=n.values[low-1];`;
const corrections=[
 {name:'comment mask',original:originalMask,replacement:linearMask},
 {name:'annotation search',original:originalAnnotationSearch,replacement:indexedAnnotationSearch},
];
const efficientNormalization={
 name:'efficient-babel-normalization',
 setup(build){
  let patched=0;
  build.onLoad({filter:/[\\/]prettier[\\/]plugins[\\/]babel\.mjs$/},args=>{
   const bytes=fs.readFileSync(args.path);
   if(createHash('sha256').update(bytes).digest('hex')!==babelSha256)throw Error('Pinned Prettier Babel source changed; reassess the normalization corrections');
   if(++patched!==1)throw Error('Expected exactly one Babel source to be patched');
   let source=bytes.toString('utf8');
   for(const {name,original,replacement} of corrections){
    const index=source.indexOf(original);
    if(index<0||index!==source.lastIndexOf(original))throw Error(`Expected exactly one pinned Babel ${name}`);
    source=source.slice(0,index)+replacement+source.slice(index+original.length);
   }
   return {contents:source,loader:'js'};
  });
  build.onEnd(()=>patched===1?null:{errors:[{text:'Expected exactly one Babel source to be patched'}]});
 },
};
await buildParserBundle({
 name:'design-parser',
 contents:'export {parsers as scriptParsers} from "prettier/plugins/babel"; export {RegExpParser} from "@eslint-community/regexpp";',
 thirdPartyNotices:true,plugins:[efficientNormalization],
});
