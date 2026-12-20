/** Reproduce the self-contained JavaScript and regular expression parsers and their bundled dependency licenses. */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {buildParserBundle} from './build-parser-bundle.mjs';

// Prettier 3.9.6's Babel plugin always normalizes the AST. Preserve the
// pinned parser's AST transformations while indexing its source range queries.
// The file hash and exact matching snippets require reassessment on updates.
const babelSha256='b97b31d647e6a31e62fd2d69b02b28f257c4f7511b037d2a277138a83ef8f7d7';
const originalRanges='function Rr(a,e){for(let t of e){let s=N(t),i=k(t);a=a.slice(0,s)+Is(a.slice(s,i))+a.slice(i)}return a}var Ur=new WeakMap;function Ns(a){let e=a[Bt];return nt(Ur,e,t=>Rr(a.originalText,t))}';
// All positions are UTF-16 offsets. The original and comment-masked views
// share maximal whitespace ranges; masking maps every comment character to
// whitespace. Each view is built lazily and used throughout one normalization.
// Sorted pairs keep the sparse index proportional to the number of runs.
const indexedRanges=`function ascWhitespaceRanges(text){
 let ranges=[];
 for(let match of text.matchAll(/\\s+/g))ranges.push(match.index,match.index+match[0].length);
 return ranges;
}
function ascRank(positions,offset,stride){
 let low=0,high=positions.length/stride;
 while(low<high){
  let mid=Math.floor((low+high)/2);
  if(positions[mid*stride]<=offset)low=mid+1;else high=mid;
 }
 return low;
}
function ascTrimEnd(ranges,end){
 let index=2*(ascRank(ranges,end-1,2)-1);
 return index>=0&&end<=ranges[index+1]?ranges[index]:end;
}
function ascMaskRanges(text,comments,whitespace){
 let commentRanges=[],ordered=true,last=-1;
 for(let comment of comments){
  let start=N(comment),end=k(comment);
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>text.length)throw Error("Invalid comment range");
  if(start<last)ordered=false;
  last=start;
  if(end>start)commentRanges.push([start,end]);
 }
 if(!ordered)commentRanges.sort((left,right)=>left[0]-right[0]);
 let ranges=[],wi=0,ci=0;
 while(wi<whitespace.length||ci<commentRanges.length){
  let start,end;
  if(ci===commentRanges.length||(wi<whitespace.length&&whitespace[wi]<=commentRanges[ci][0])){
   start=whitespace[wi++];end=whitespace[wi++];
  }else{
   [start,end]=commentRanges[ci++];
  }
  let lastIndex=ranges.length-1;
  if(lastIndex>=0&&start<=ranges[lastIndex])ranges[lastIndex]=Math.max(ranges[lastIndex],end);
  else ranges.push(start,end);
 }
 return ranges;
}
function ascAnnotationIndex(comments){
 let ends=[];
 for(let comment of comments)if(ws(comment))ends.push(k(comment));
 if(ends.every((end,index)=>index===0||end>=ends[index-1]))return {ends,values:ends};
 // Preserve last-recorded annotation even if comments are out of source order.
 let positions=ends.map((end,index)=>({end,index})).sort((left,right)=>left.end-right.end);
 let latest=-1;
 return {ends:positions.map(position=>position.end),values:positions.map(position=>ends[latest=Math.max(latest,position.index)])};
}
function ascSourceIndex(text,comments){
 let original,masked,annotations;
 let whitespace=()=>original??=ascWhitespaceRanges(text);
 return {
  annotated(offset){
   annotations??=ascAnnotationIndex(comments);
   let end=annotations.values[ascRank(annotations.ends,offset,1)-1];
   return end&&ascTrimEnd(whitespace(),offset)<=end;
  },
  contentEnd(start,end){
   masked??=ascMaskRanges(text,comments,whitespace());
   return Math.min(end,Math.max(start,ascTrimEnd(masked,end)));
  },
 };
}`;
// A merged doc comment remains a doc comment: its joining characters preserve
// the leading star on every line. Form each adjacent group once, keeping the
// first comment's metadata and the last one's end, then compact in source order.
const originalComments='function Ls(a){if(a.length<2)return;let e;for(let t=a.length-1;t>=0;t--){let s=a[t];if(e&&k(s)===N(e)&&Ne(s)&&Ne(e)&&(a.splice(t+1,1),s.value+="*//*"+e.value,s.range=[N(s),k(e)],vs(s)),!Es(s)&&!at(s))throw new TypeError(`Unknown comment type: "${s.type}".`);e=s}}';
const groupedComments=`function Ls(a){
 if(a.length<2)return;
 for(let index=a.length-1;index>=0;index--){
  let comment=a[index];
  if(!Es(comment)&&!at(comment))throw new TypeError('Unknown comment type: "'+comment.type+'".');
 }
 let write=0;
 for(let first=0;first<a.length;){
  let last=first;
  while(last+1<a.length&&k(a[last])===N(a[last+1])&&Ne(a[last])&&Ne(a[last+1]))last++;
  let comment=a[first];
  if(last>first){
   let values=[];
   for(let index=first;index<=last;index++)values.push(a[index].value);
   comment.value=values.join("*//*");
   comment.range=[N(comment),k(a[last])];
   vs(comment);
  }
  a[write++]=comment;
  first=last+1;
 }
 a.length=write;
}`;
const originalIndexUse='let n;return a=Bs(a,{onEnter(o){switch(Kr(o,i,t),o.type)';
const indexedUse='let n=ascSourceIndex(t,i);return a=Bs(a,{onEnter(o){switch(Kr(o,t,n),o.type)';
const originalAnnotation='if(!n){n=[];for(let d of i)ws(d)&&n.push(k(d))}let f=bs(0,n,d=>d<=c);p=f&&t.slice(f,c).trim().length===0';
const originalContentEnd='function Kr(a,e,t){if(!Ie(a))return;let s=rt(a);if(t[s-1]!==";")return;let i=Ns({[Bt]:e,originalText:t});s-=1;let r=i.slice(N(a),s),n=r.trimEnd();a.__contentEnd=s-(r.length-n.length)}';
const corrections=[
 {name:'source ranges',original:originalRanges,replacement:indexedRanges},
 {name:'adjacent doc comments',original:originalComments,replacement:groupedComments},
 {name:'shared index',original:originalIndexUse,replacement:indexedUse},
 {name:'annotation query',original:originalAnnotation,replacement:'p=n.annotated(c)'},
 {name:'content end',original:originalContentEnd,replacement:'function Kr(a,t,index){if(!Ie(a))return;let s=rt(a);if(t[s-1]!==";")return;a.__contentEnd=index.contentEnd(N(a),s-1)}'},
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
