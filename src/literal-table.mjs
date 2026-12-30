/**
 * #2778: whether a change to a source file only adds literal entries to tables the base declares (risk-check's small
 * tier for a guard's table that narrows what is allowed). The distributed package has no parser, so this reads the
 * structure it needs and no more: each declared table is the one array literal of a top-level-looking declaration
 * `[export] const|let|var NAME = [ ... ]` (also `new Set([ ... ])` and `Object.freeze([ ... ])`), found exactly once at
 * both sides. Every byte outside the tables must be the same at both sides, every entry of the old table must stay, in
 * its order and with the same tokens, and each new entry must be one literal (a string, a number, a regular expression,
 * a template without `${`, or an array of those). Anything else, and anything this cannot read, is not such a change.
 */
const escapeRegExp=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const REGEX_BEFORE=new Set(['[','(','{',',',':',';','!','&','|','?','=','+','-','*','%','<','>','~','^']);

/**
 * The tokens of text[from..to), each with its start (`at`), or null where the text cannot be read (an unterminated
 * string, comment or regular expression, a template with `${`). With `balance`, reading stops at the token that closes
 * the bracket the text starts with.
 */
function tokens(text,from,to,{balance=false}={}){
 const out=[];let i=from,depth=0;
 const prev=()=>{for(let k=out.length-1;k>=0;k--)if(out[k].type!=='comment')return out[k];return null;};
 const push=(type,end)=>{out.push({type,text:text.slice(i,end),at:i});i=end;};
 while(i<to){
  const c=text[i];
  if(/\s/.test(c)){i++;continue;}
  if(c==='/'&&text[i+1]==='/'){const e=text.indexOf('\n',i);push('comment',e<0||e>to?to:e);continue;}
  if(c==='/'&&text[i+1]==='*'){const e=text.indexOf('*/',i+2);if(e<0||e+2>to)return null;push('comment',e+2);continue;}
  if(c==='"'||c==="'"){
   let j=i+1;for(;j<to&&text[j]!==c;j++){if(text[j]==='\\')j++;if(text[j]==='\n')return null;}
   if(j>=to)return null;push('literal',j+1);continue;
  }
  if(c==='`'){
   let j=i+1;for(;j<to&&text[j]!=='`';j++){if(text[j]==='\\'){j++;continue;}if(text[j]==='$'&&text[j+1]==='{')return null;}
   if(j>=to)return null;push('literal',j+1);continue;
  }
  if(c==='/'){
   const p=prev();
   if(!p||(p.type==='punct'&&REGEX_BEFORE.has(p.text))){
    let j=i+1,cls=false;
    for(;j<to;j++){const d=text[j];if(d==='\n')return null;if(d==='\\'){j++;continue;}if(d==='[')cls=true;else if(d===']')cls=false;else if(d==='/'&&!cls)break;}
    if(j>=to)return null;let k=j+1;while(k<to&&/[a-z]/i.test(text[k]))k++;
    push('literal',k);continue;
   }
  }
  const head=text.slice(i,Math.min(to,i+256));
  const num=/^(?:0[xob][0-9a-f_]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)n?/i.exec(head);
  if(num){push('literal',i+num[0].length);continue;}
  const word=/^[A-Za-z_$][\w$]*/.exec(head);
  if(word){push('word',i+word[0].length);continue;}
  push('punct',i+1);
  if(balance){if('[({'.includes(c))depth++;else if('])}'.includes(c)&&--depth<=0)return out;}
 }
 return balance?null:out;
}

/** The index of the `]` that closes the `[` at `open`, or -1. */
function closeOf(text,open){
 const list=tokens(text,open,text.length,{balance:true}),last=list?.at(-1);
 return last&&last.type==='punct'&&last.text===']'?last.at:-1;
}

/** The [open, close] of the one array literal declared as `name`, or {why}. */
export function tableSpan(text,name){
 if(typeof name!=='string'||!/^[A-Za-z_$][\w$]*$/.test(name))return {why:`${String(name).slice(0,40)} is not a name`};
 const re=new RegExp(`(?:^|[\\n;])[ \\t]*(?:export[ \\t]+)?(?:const|let|var)[ \\t]+${escapeRegExp(name)}[ \\t]*=[ \\t]*(?:new[ \\t]+Set[ \\t]*\\([ \\t]*|Object\\.freeze[ \\t]*\\([ \\t]*)?\\[`,'g');
 const hits=[...text.matchAll(re)];
 if(hits.length!==1)return {why:`${name} is declared as an array literal ${hits.length} times (exactly 1 is read)`};
 const open=hits[0].index+hits[0][0].length-1,close=closeOf(text,open);
 if(close<0)return {why:`the array of ${name} cannot be read to its end`};
 return {open,close};
}

/** The entries of the array text[open..close] as token texts (comments left out), or null when unreadable. */
function entries(text,open,close){
 const list=tokens(text,open+1,close);
 if(!list)return null;
 const out=[];let cur=[],depth=0;
 for(const t of list){
  if(t.type==='comment')continue;
  if(t.type==='punct'&&'[({'.includes(t.text))depth++;
  if(t.type==='punct'&&'])}'.includes(t.text))depth--;
  if(depth===0&&t.type==='punct'&&t.text===','){out.push(cur);cur=[];continue;}
  cur.push(t);
 }
 if(depth!==0)return null;
 if(cur.length)out.push(cur);
 return out;
}
const key=entry=>entry.map(t=>t.text).join(' ');
/** One literal, or an array of literals ([a, b] with an optional trailing comma). */
function literalEntry(entry){
 if(entry.length===1)return entry[0].type==='literal';
 if(entry.length===2&&entry[0].text==='-'&&entry[1].type==='literal'&&/^\d/.test(entry[1].text))return true;
 if(entry.length<2||entry[0].text!=='['||entry.at(-1).text!==']')return false;
 const inner=entry.slice(1,-1);
 for(let k=0;k<inner.length;k++){const t=inner[k];if(k%2===0?t.type!=='literal':!(t.type==='punct'&&t.text===','))return false;}
 return true;
}

/**
 * Whether newText is oldText with only literal entries added to the tables `names`. Returns {ok:true, added} or
 * {ok:false, why}.
 */
export function tableAdditionOnly(oldText,newText,names){
 if(typeof oldText!=='string'||typeof newText!=='string')return {ok:false,why:'the text is unreadable'};
 if(!Array.isArray(names)||!names.length)return {ok:false,why:'no table is declared for the file'};
 const spans=(text)=>{const out=[];for(const n of names){const s=tableSpan(text,n);if(s.why)return s;out.push({...s,name:n});}
  out.sort((a,b)=>a.open-b.open);for(let k=1;k<out.length;k++)if(out[k].open<=out[k-1].close)return {why:`${out[k].name} and ${out[k-1].name} overlap`};return out;};
 const was=spans(oldText),now=spans(newText);
 if(!Array.isArray(was))return {ok:false,why:`at the base: ${was.why}`};
 if(!Array.isArray(now))return {ok:false,why:`at the HEAD: ${now.why}`};
 const skeleton=(text,list)=>{let s='',at=0;for(const t of list){s+=text.slice(at,t.open+1)+`\0${t.name}\0`;at=t.close;}return s+text.slice(at);};
 if(skeleton(oldText,was)!==skeleton(newText,now))return {ok:false,why:'the file changes outside its declared tables'};
 let added=0;
 for(const w of was){
  const n=now.find(x=>x.name===w.name),a=entries(oldText,w.open,w.close),b=entries(newText,n.open,n.close);
  if(!a||!b)return {ok:false,why:`the entries of ${w.name} cannot be read`};
  let k=0;
  for(const e of b){
   if(k<a.length&&key(a[k])===key(e)){k++;continue;}
   if(!literalEntry(e))return {ok:false,why:`${w.name} gets an entry that is not a literal (${key(e).slice(0,60)})`};
   added++;
  }
  if(k<a.length)return {ok:false,why:`${w.name} loses or changes an entry (${key(a[k]).slice(0,60)})`};
 }
 return {ok:true,added};
}
