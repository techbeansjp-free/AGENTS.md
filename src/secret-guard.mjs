/**
 * `secret-guard --hook` (#2073, #2115): a Claude Code UserPromptSubmit hook, registered by project-assets by default,
 * that stops a prompt containing a secret-like string before it is sent to the model.
 *
 * Only a detection blocks: it prints {"decision":"block","reason":...} and exits 0. Every other path (no detection,
 * broken input, a read failure) prints nothing and exits 0, so work unrelated to secrets never stops. The reason names
 * the kinds found, never the value. Detection is local regular expressions; nothing is sent anywhere.
 */
import {readHookInput,LATE_INPUT_WAIT_MS} from './resume-context.mjs';

// A pasted log can be long; a larger prompt is not read and passes (v05/USAGE.md lists it as a slip-through).
const MAX_INPUT=4*1024*1024;

// A value that only names a secret (a variable, a template, a mask) is not a secret.
// #2186 R6 (owner, 2026-12-08): the generic kinds (an assignment, a URL's credentials, an Authorization value) skip what is
// not a usable secret in practice, while the strong signatures above them (a private key, AKIA/ASIA, ghp_/github_pat_, xox,
// sk-) stay blocked whatever the value: a value shorter than 8 characters, a known test value (test, dummy, sample,
// changeme... alone or with digits, or as a part of a value whose separated parts are each one-case letters or digits) and the credentials of a URL whose host is loopback or a
// reserved example/test name (RFC 2606, 6761). Not entropy: the owner accepted that a weak real password such as test1234 or
// a password on a local database slips through.
const MIN_VALUE=8;
const TEST_WORD='test|dummy|sample|example|changeme|change_me|placeholder|fake|mock|redacted|foo|foobar|hoge|fuga|password|passw0rd|secret|pass|admin|root|letmein|qwerty';
// A value made of a test word (with digits), or of separated parts that are each one-case letters or digits, one of them a
// test word (dummy-api-key-value, sample_token_value; not Kq7v-test-9xW4, sk_test_4eC39Hq…, test1Xk9q…).
const TEST_PART=/^(?:test|dummy|sample|example|changeme|placeholder|fake|mock|redacted)$/i;
const testValue=v=>new RegExp(`^(?:${TEST_WORD})[-_.]?\\d*$`,'i').test(v)||/^[A-Za-z0-9]+(?:[-_.][A-Za-z0-9]+)+$/.test(v)&&v.split(/[-_.]/).every(p=>/^(?:[a-z]+|[A-Z]+|\d+)$/.test(p))&&v.split(/[-_.]/).some(p=>TEST_PART.test(p));
const LOCAL_HOST=/^(?:localhost|127\.0\.0\.1|\[::1\]|(?:[\w-]+\.)+(?:example|test|invalid|localhost)|(?:[\w-]+\.)*example\.(?:com|net|org))$/i;
// What follows the host when it stops at '\' or a non-ASCII character. Without a port, URL reads that character as part
// of the host (localhostｃｏｒｐ, localhosté, localhost。corp, localhostに繋ぐ are other hosts): not local. After a port the
// host has ended, so Japanese text there (…:6379に繋ぐ。) is local; '\' (the client reads the host after it) and a name
// with '.' are not.
const localTail=(t,host)=>!t||/:\d+$/.test(host)&&!/^[\\({|]/.test(t)&&!t.includes('.');
// The hosts of a URL's authority (a multi-host string lists several, host:port,host:port): local only when every one is.
const localHosts=a=>{const hs=a.replace(/,+$/,'').split(',');return hs.every(h=>LOCAL_HOST.test(h.replace(/:\d*$/,'')));};
const PLACEHOLDER=/^(?:\$|%|<|\{|\*+$|x+$|\.\.\.|process\.env|os\.environ|env\.|secrets\.|true$|false$|null$|none$|undefined$|string$|required$|optional$|your[_-]?)/i;
// In pasted code an assignment often reads another value: a member path whose last part names a secret (response.data.token,
// this.apiKey, settings.OPENAI_API_KEY, config.client.secret) or a call, also on a lowercase receiver chain, with no argument (digit-free name) or one lowercase-start argument
// (getPassword(), this.getToken(), bcrypt.hash(pw)).
// Such a value of the assignment kind is code, not a secret (#2115: the guard is on by default, so these false positives
// would hit everyone pasting code). The match is case-sensitive and code-shaped: a lowercase-start identifier chain whose
// last part is a whole name word (token, api_key, apiKey, API_KEY, Password), so a password-like value is still stopped:
// Hello.Monkey, hello.monkey (monkey is not the word key), Summer(2024), love(Kitty), summer2024(), a bare identifier
// (hashedPassword), a dotted value not ending in a name (Correct.Horse.Battery, ya29.…), an unclosed call (Xk9(q!Lm) and a
// JSON Web Token (eyJ…). Known false positive, the cost of stopping capitalized values: BuildConfig.API_KEY, this._apiKey
// (ASC_SECRET_GUARD=0 turns the guard off for that session). Known slips: a lowercase argument (love(kitty)) and a name-like word (top.secret).
const NAME='(?:[a-z0-9_]*_)?(?:token|passw(?:or)?d|pwd|secret|key)|[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)*(?:Token|Passw(?:or)?d|Pwd|Secret|Key)|(?:[A-Z][a-z0-9]*)*(?:Token|Passw(?:or)?d|Pwd|Secret|Key)|(?:[A-Z0-9]+_)*(?:TOKEN|PASSW(?:OR)?D|PWD|SECRET|KEY)';
const CODE_VALUE=new RegExp(`^(?!eyJ)(?:[a-z][\\w]*(?:\\.[a-z_][\\w]*)*\\.(?:${NAME})|[a-z][\\w]*(?:\\.[a-z_][\\w]*)*\\.[a-z][A-Za-z_]*\\(\\)|[a-z][A-Za-z_]*\\(\\)|[a-z][\\w]*(?:\\.[a-z_][\\w]*)*\\.[a-z][\\w]*\\([a-z_][\\w]*(?:\\.[a-z_][\\w]*)*\\)|[a-z][\\w]*\\([a-z_][\\w]*(?:\\.[a-z_][\\w]*)*\\))$`);
const ASSIGNMENT='パスワード等の代入',AUTHORIZATION='Authorizationの値',URL_CREDENTIAL='URL内の認証情報';
const PATTERNS=[
 ['秘密鍵',/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/],
 ['AWSのアクセスキー',/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
 ['GitHubのtoken',/\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/],
 ['Slackのtoken',/\bxox[abposr]-[A-Za-z0-9-]{10,}/],
 ['APIキー（sk-）',/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
 [AUTHORIZATION,/\bauthorization["']?\s*:\s*["']?(?:basic|bearer)\s+([A-Za-z0-9+/=._~-]{8,})/gi],
 [URL_CREDENTIAL,/\b[a-z][a-z0-9+.-]{0,31}:\/\/[^\s:/@]+:([^\s/?#\\"'`<>]+|[^\s/@]+)@(?=([^\s/?#;"'`<>(){}|\\\u0080-\uffff]*)([\\({|\u0080-\uffff][^\s/?#]*)?)/gi],
 [ASSIGNMENT,/(?<![A-Za-z0-9])(?:password|passwd|pwd|secret|client_secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token|token)["']?\s*(?:=|:\s*["'])\s*["']?([^\s"'`,;&]+)/gi]
];

/** Returns the kinds of secret-like strings in text (never the values). */
export function detectSecrets(text){
 if(typeof text!=='string'||!text)return [];
 const kinds=[];
 for(const [kind,pattern] of PATTERNS){
  if(!pattern.global){if(pattern.test(text))kinds.push(kind);continue;}
  for(const match of text.matchAll(pattern)){
   // A URL password is read up to the last '@' of the authority (it ends at / ? # or a quote), as URL does; one that has
   // such a character itself (Xk9q?Lm2Rw7@host) is read up to its first '@', as before. A '\' ends the authority of an
   // http(s) URL too, so the last '@' is not looked for beyond it (u:pw@remote\@localhost names remote).
   // When another '@' follows before '/' or a space, what was read may be a piece of the password (K9@vT#2mQxL7wR): the
   // length and the test-value exclusions then look at everything up to that last '@', so a piece is never short.
   // A quote, ';' or ')' does not end the authority for URL: localhost"@db.corp.internal names db.corp.internal and
   // localhost;corp.internal is one other host. So a host is local only when nothing but punctuation or non-ASCII text
   // (no ASCII letter, digit or '@') follows it before a space or / ? #. A minified "…@localhost","port":5432 is stopped.
   // URL maps full-width letters to ASCII (localhost;ｃｏｒｐ is localhost;corp), so what follows is checked in NFKC form,
   // and without a port no non-ASCII character may follow at all (after a port, …:6379に繋ぐ。 is text, not a host).
   let value=match[1];
   const after=kind===URL_CREDENTIAL?/^[^\s/?#]*/.exec(text.slice(match.index+match[0].length))[0]:'',rest=after.slice((match[2]??'').length);
   if(kind===URL_CREDENTIAL){const span=/^[^\s/]*/.exec(text.slice(match.index+match[0].length-1-value.length))[0],full=span.slice(0,span.lastIndexOf('@'));if(full.length>value.length)value=full;}
   if(value.length>=MIN_VALUE&&!(kind!==AUTHORIZATION&&PLACEHOLDER.test(value))&&!testValue(value)&&!(kind===ASSIGNMENT&&CODE_VALUE.test(value))&&!(match[2]!==undefined&&localTail(match[3],match[2])&&localHosts(match[2])&&!/[A-Za-z0-9@]/.test(rest.normalize('NFKC'))&&(/:\d+$/.test(match[2])||!/[\u0080-￿]/.test(rest)))){kinds.push(kind);break;}
  }
 }
 return kinds;
}

export function blockReason(kinds){
 return `ASC secret-guard: 入力に秘密らしい文字列（${kinds.join('・')}）があるため、この送信だけを取り消した（会話のモデルへは送っていない。sessionは続いている）。値を消し、環境変数名やパスワードマネージャーの項目名で伝えて送り直す。本物の値を貼った場合は発行し直しを勧める。誤検知なら該当部分を伏せるか書き換えて送る（この保護を自分だけ外すにはASC_SECRET_GUARD=0）。`;
}

/** ASC_SECRET_GUARD=0 (off, false, no) turns the guard off for one person, also in a shared registration. */
export const secretGuardOff=(env=process.env)=>/^(?:0|off|false|no)$/i.test(env.ASC_SECRET_GUARD??'');

/** The hook entry: blocks only on a detection, otherwise resolves without output. */
export async function runSecretGuardHook(stream,{write=s=>process.stdout.write(s),env=process.env}={}){
 try{
  // Read first: the Host never writes a long prompt into a closed pipe.
  const raw=await readHookInput(stream,{timeoutMs:LATE_INPUT_WAIT_MS,maxBytes:MAX_INPUT,untilJson:true});
  if(secretGuardOff(env))return;
  let input;try{input=JSON.parse(raw);}catch{return;}
  if(!input||typeof input!=='object'||typeof input.prompt!=='string')return;
  const kinds=detectSecrets(input.prompt);
  if(kinds.length)write(`${JSON.stringify({decision:'block',reason:blockReason(kinds)})}\n`);
 }catch{/* fail open: a broken hook never stops unrelated work */}
 finally{process.exitCode=0;}
}
