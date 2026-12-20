/** Reproduce the self-contained JavaScript and regular expression parsers and their bundled dependency licenses. */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {buildParserBundle} from './build-parser-bundle.mjs';

// Prettier 3.9.6's Babel plugin always normalizes the AST. Its comment masking
// rebuilds the entire source for each comment. Keep the pinned parser and all
// its normalization, replacing only this helper with a range-based join.
// The exact file hash and one exact matching function make dependency updates
// fail the build until this local correction has been reassessed.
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
const linearCommentMask={
 name:'linear-babel-comment-mask',
 setup(build){
  let patched=0;
  build.onLoad({filter:/[\\/]prettier[\\/]plugins[\\/]babel\.mjs$/},args=>{
   const bytes=fs.readFileSync(args.path),source=bytes.toString('utf8');
   if(createHash('sha256').update(bytes).digest('hex')!==babelSha256)throw Error('Pinned Prettier Babel source changed; reassess the comment mask correction');
   const index=source.indexOf(originalMask);
   if(index<0||index!==source.lastIndexOf(originalMask)||++patched!==1)throw Error('Expected exactly one pinned Babel comment mask');
   return {contents:source.slice(0,index)+linearMask+source.slice(index+originalMask.length),loader:'js'};
  });
  build.onEnd(()=>patched===1?null:{errors:[{text:'Expected exactly one Babel source to be patched'}]});
 },
};
await buildParserBundle({
 name:'design-parser',
 contents:'export {parsers as scriptParsers} from "prettier/plugins/babel"; export {RegExpParser} from "@eslint-community/regexpp";',
 thirdPartyNotices:true,plugins:[linearCommentMask],
});
