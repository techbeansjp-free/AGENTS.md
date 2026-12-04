/**
 * `secret-guard --hook` (#2073): an optional Claude Code UserPromptSubmit hook that stops a prompt containing a
 * secret-like string before it is sent to the model.
 *
 * Only a detection blocks: it prints {"decision":"block","reason":...} and exits 0. Every other path (no detection,
 * broken input, a read failure) prints nothing and exits 0, so work unrelated to secrets never stops. The reason names
 * the kinds found, never the value. Detection is local regular expressions; nothing is sent anywhere.
 */
import {readHookInput} from './resume-context.mjs';

// A pasted log can be long; a larger prompt is not read and passes (v05/USAGE.md lists it as a slip-through).
const MAX_INPUT=4*1024*1024;
// A busy Host may write the input late (#2063); a 2 s wait let such a prompt through unchecked. 8 s stays below the
// registered timeout (10 s, v05/USAGE.md).

// A value that only names a secret (a variable, a template, a mask) is not a secret.
const PLACEHOLDER=/^(?:\$|%|<|\{|\*+$|x+$|\.\.\.|process\.env|os\.environ|env\.|secrets\.|true$|false$|null$|none$|undefined$|string$|required$|optional$|your[_-]?)/i;
const PATTERNS=[
 ['秘密鍵',/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/],
 ['AWSのアクセスキー',/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
 ['GitHubのtoken',/\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/],
 ['Slackのtoken',/\bxox[abposr]-[A-Za-z0-9-]{10,}/],
 ['APIキー（sk-）',/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
 ['Authorizationの値',/\bauthorization["']?\s*:\s*["']?(?:basic|bearer)\s+[A-Za-z0-9+/=._~-]{8,}/i],
 ['URL内の認証情報',/\b[a-z][a-z0-9+.-]{0,31}:\/\/[^\s:/@]+:([^\s/@]+)@/gi],
 ['パスワード等の代入',/(?<![A-Za-z0-9])(?:password|passwd|pwd|secret|client_secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token|token)["']?\s*(?:=|:\s*["'])\s*["']?([^\s"'`,;&]+)/gi]
];

/** Returns the kinds of secret-like strings in text (never the values). */
export function detectSecrets(text){
 if(typeof text!=='string'||!text)return [];
 const kinds=[];
 for(const [kind,pattern] of PATTERNS){
  if(!pattern.global){if(pattern.test(text))kinds.push(kind);continue;}
  for(const match of text.matchAll(pattern)){
   const value=match[1];
   if(value.length>=6&&!PLACEHOLDER.test(value)){kinds.push(kind);break;}
  }
 }
 return kinds;
}

export function blockReason(kinds){
 return `ASC secret-guard: 入力に秘密らしい文字列（${kinds.join('・')}）があるため送信を止めた（会話のモデルへは送っていない）。値を消し、環境変数名やパスワードマネージャーの項目名で伝えて送り直す。本物の値を貼った場合は発行し直しを勧める。誤検知なら該当部分を伏せるか書き換えて送る。`;
}

/** The hook entry: blocks only on a detection, otherwise resolves without output. */
export async function runSecretGuardHook(stream,{write=s=>process.stdout.write(s)}={}){
 try{
  const raw=await readHookInput(stream,{timeoutMs:8000,maxBytes:MAX_INPUT});
  let input;try{input=JSON.parse(raw);}catch{return;}
  if(!input||typeof input!=='object'||typeof input.prompt!=='string')return;
  const kinds=detectSecrets(input.prompt);
  if(kinds.length)write(`${JSON.stringify({decision:'block',reason:blockReason(kinds)})}\n`);
 }catch{/* fail open: a broken hook never stops unrelated work */}
 finally{process.exitCode=0;}
}
