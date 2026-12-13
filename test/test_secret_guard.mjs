import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Readable,PassThrough} from 'node:stream';
import {setTimeout} from 'node:timers';
import {detectSecrets,runSecretGuardHook,blockReason} from '../src/secret-guard.mjs';

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
// Test values are assembled at run time so the repository holds no secret-shaped literal.
const gh=['ghp','_',''.padEnd(36,'a1B2')].join('');
const aws=['AK','IA',''.padEnd(16,'Q7')].join('');
const key=['-----BEGIN ','OPENSSH',' PRIVATE KEY-----'].join('');
const slack=['xo','xb-','1234567890-abcdef'].join('');
const pass='Tr0ub4dor-3';

test('each kind is detected and named, never echoed',()=>{
 const cases=[[gh,'GitHubのtoken'],[`export AWS_ACCESS_KEY_ID=${aws}`,'AWSのアクセスキー'],[`${key}\nb3Blbn`,'秘密鍵'],[slack,'Slackのtoken'],
  [`https://admin:${pass}@staging.corp.internal/`,'URL内の認証情報'],['Authorization: Basic dXNlcjpwYXNzd29yZA==','Authorizationの値'],[`DB_PASSWORD=${pass}`,'パスワード等の代入'],[`{"api_key": "${pass}"}`,'パスワード等の代入']];
 for(const [text,kind] of cases)assert.ok(detectSecrets(`これを使って ${text}`).includes(kind),kind);
});

test('names, placeholders and ordinary text are not detected',()=>{
 for(const text of ['DB_PASSWORDは環境変数から読む','password=$DB_PASSWORD','password=${DB_PASSWORD}','api_key=<your-key>','password=','password=****','password: string',
  'token=process.env.TOKEN','https://user@example.test/','https://example.test/a:b@c','ghp_を含む名前のtokenを1Passwordの項目「staging-admin」に置いた','password=abc','Authorization: Bearer $TOKEN'])
  assert.deepEqual(detectSecrets(text),[],text);
 assert.deepEqual(detectSecrets(undefined),[]);
});

test('the hook blocks a detected prompt with the kind only, and passes others without output',async()=>{
 let out='';
 await runSecretGuardHook(Readable.from([Buffer.from(JSON.stringify({hook_event_name:'UserPromptSubmit',prompt:`DB_PASSWORD=${pass} ${gh}`}))]),{write:s=>{out+=s;}});
 const result=JSON.parse(out);
 assert.equal(result.decision,'block');assert.match(result.reason,/GitHubのtoken・パスワード等の代入/);
 assert.equal(out.includes(pass)||out.includes(gh),false);
 out='';
 await runSecretGuardHook(Readable.from([Buffer.from(JSON.stringify({hook_event_name:'UserPromptSubmit',prompt:'テストを直して'}))]),{write:s=>{out+=s;}});
 assert.equal(out,'');assert.equal(process.exitCode,0);
});

test('the CLI hook exits 0: block JSON only on detection, no output for broken or unrelated input',()=>{
 for(const input of ['','not json','null','{"prompt":42}','{"hook_event_name":"UserPromptSubmit","prompt":"READMEを直して"}']){
  const r=spawnSync(process.execPath,[cli,'secret-guard','--hook'],{input,encoding:'utf8',timeout:15000});
  assert.equal(r.status,0,input);assert.equal(r.stdout,'',input);
 }
 const r=spawnSync(process.execPath,[cli,'secret-guard','--hook'],{input:JSON.stringify({hook_event_name:'UserPromptSubmit',prompt:aws}),encoding:'utf8',timeout:15000});
 assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).decision,'block');assert.equal(r.stdout.includes(aws),false);
});

test('a long pasted log (over 64 KiB) is still read and checked',async()=>{
 let out='';
 const key=['AKIA','ABCDEFGHIJKLMNOP'].join('');
 const prompt=`${'log line\n'.repeat(20000)}${key}`;
 await runSecretGuardHook(Readable.from([Buffer.from(JSON.stringify({hook_event_name:'UserPromptSubmit',prompt}))]),{write:s=>{out+=s;}});
 assert.match(out,/"decision":"block"/);
 assert.ok(!out.includes(key));
});

test('a prompt the Host writes late (after the old 2 s wait) is still checked',async()=>{
 let out='';const late=new PassThrough();
 setTimeout(()=>{late.end(JSON.stringify({hook_event_name:'UserPromptSubmit',prompt:`x ${aws}`}));},2200);
 await runSecretGuardHook(late,{write:s=>{out+=s;}});
 assert.match(out,/"decision":"block"/);
});

test('pasted code reading another value (a member path or a call) is not an assignment of a secret; a capitalized, token-shaped or bare value still is',()=>{
 for(const text of ['token=response.data.token','api_key = this.apiKey','password: "getPassword()"','password=hash(pw)','secret=config.client.secret','api_key=settings.OPENAI_API_KEY','password=self.DB_PASSWORD','password=user.Password','token=md5(pw)','token=this.getToken()','password=getpass.getpass()','password=bcrypt.hash(pw)','token=auth.currentUser.getIdToken()','token=session.access_token'])assert.deepEqual(detectSecrets(text),[],text);
 const jwt=['ey','JhbGciOiJIUzI1NiJ9','.ey','JzdWIiOiIxMjM0In0','.SflKxwRJSMeKKF2QT4fwpM'].join('');
 for(const text of [`token=${jwt}`,'password = hashedPassword',`DB_PASSWORD=${pass}`,'password=Summer.2024','password=Hello.Monkey','password=Hello.getKey()','password=sea.Summer(2024)','password=hello.monkey','password=sea.monkey','password=pa$$word()','password=pa$$.monkey','password=Hello.Monkey.key','password=hello.World.token','password=love(Kitty)','password=f(Hunter2)','password=summer2024()','password=_Summer(abc)','password=Summer(2024)','password=Xk9(q!Lm#2','password=Correct.Horse.Battery','password=Pa$$.word','token=ya29.a0AfH6SMBxyz'])assert.deepEqual(detectSecrets(text),['パスワード等の代入'],text);
 // The member-path exception is the assignment kind's only: a URL password with a dot is still found.
 assert.deepEqual(detectSecrets(`https://admin:pass.word@db.corp.internal/`),['URL内の認証情報']);
});

test('the block reason says only this send was cancelled, the session goes on, and how to turn the guard off for oneself',()=>{
 const reason=blockReason(['パスワード等の代入']);
 assert.match(reason,/この送信だけを取り消した/);assert.match(reason,/sessionは続いている/);assert.match(reason,/ASC_SECRET_GUARD=0/);
});

test('#2186 R6: the generic kinds skip short values, known test values and the credentials of a loopback or reserved example host',()=>{
 // Not detected: the owner's decision (2026-12-08) accepts that a weak real password of these shapes slips through.
 for(const text of ['password=test1234','DB_PASSWORD=changeme','api_key=dummy-api-key-value','token: "sample_token_value"','password=Passw0rd','secret=placeholder','password=hunter2',
  'Authorization: Bearer test-token-value','Authorization: Basic dummy_basic_value',
  `postgres://app:${pass}@localhost:5432/db`,`redis://u:${pass}@127.0.0.1:6379`,`http://u:${pass}@[::1]:8080/`,`https://admin:${pass}@api.example.com/`,`https://admin:${pass}@db.example.test/`,`mysql://root:${pass}@myapp.localhost/x`,`url: "postgres://app:${pass}@localhost"`,`(https://u:${pass}@localhost)`])
  assert.deepEqual(detectSecrets(text),[],text);
 // Still detected: a real-looking value, a non-reserved host, a host that only starts or ends like a reserved one.
 const cases=[[`password=${pass}`,'パスワード等の代入'],['password=attestation-Xk9q2',  'パスワード等の代入'],['api_key=Latest9Zq7Rw','パスワード等の代入'],
  [`postgres://app:${pass}@db.corp.internal:5432/db`,'URL内の認証情報'],[`https://admin:${pass}@localhost.evil.io/`,'URL内の認証情報'],[`https://admin:${pass}@example.com.evil.io/`,'URL内の認証情報'],
  ['Authorization: Bearer Zq9xK2mWvT7pL4','Authorizationの値'],
  // #2186 review: a random part beside a test word, a one-label host, a second URL after a local one (M3, M4, M5).
  ['password=Kq7vZ2Lm-test-9xW4','パスワード等の代入'],["client_secret: 'Xk9q2Lm8Rw_mock_Zp4Tq7'",'パスワード等の代入'],['token=test1Xk9qLm2Rw7Zp4','パスワード等の代入'],['api_key=build_test_4eC39HqLyjWDarjt','パスワード等の代入'],
  [`postgres://app:${pass}@test:5432/db`,'URL内の認証情報'],[`https://admin:${pass}@invalid/`,'URL内の認証情報'],[`REDIS=redis://u:x@localhost,https://admin:${pass}@db.corp.internal/`,'URL内の認証情報'],
  // A multi-host string sends the credentials to every host: local only when all are (recheck M7).
  [`mongodb://admin:${pass}@localhost:27017,db2.prod.corp:27017/app`,'URL内の認証情報'],[`postgresql://app:${pass}@127.0.0.1:5432,db.corp.internal:5432/db`,'URL内の認証情報'],
  // Final review M2 and L2: '\\' and a name that goes on past a non-ASCII character.
  [`https://u:${pass}@localhost\\@db.corp.internal/`,'URL内の認証情報'],[`https://u:${pass}@db.corp.internal\\@localhost/`,'URL内の認証情報'],[`http://u:${pass}@db.corp.internal\\@127.0.0.1:8080/x`,'URL内の認証情報'],
  // A quote, a backquote, < > or ; after a local host does not end the authority: the host after the next '@' is the destination.
  [`https://u:${pass}@localhost"@db.corp.internal/`,'URL内の認証情報'],[`redis://u:${pass}@localhost'@db.corp.internal:6379`,'URL内の認証情報'],[`https://u:${pass}@localhost\`@db.corp.internal/`,'URL内の認証情報'],
  [`https://u:${pass}@localhost<@db.corp.internal/`,'URL内の認証情報'],[`https://u:${pass}@localhost>@db.corp.internal/`,'URL内の認証情報'],['https://u:Xk9q"Lm2Rw7@localhost;@db.corp.internal/','URL内の認証情報'],
  [`https://u:${pass}@localhost'part@db.corp.internal/`,'URL内の認証情報'],
  // ; " ' ) are host characters for URL: what follows them is part of the same, other host.
  [`https://u:${pass}@localhost;corp.internal/`,'URL内の認証情報'],[`https://u:${pass}@example.com;corp.internal/`,'URL内の認証情報'],[`https://u:${pass}@localhost"corp.internal/`,'URL内の認証情報'],
  [`https://u:${pass}@localhost'corp/`,'URL内の認証情報'],[`https://u:${pass}@localhost)corp.internal/`,'URL内の認証情報'],[`https://u:${pass}@127.0.0.1:8080;evil.io/`,'URL内の認証情報'],
  // URL maps full-width letters to ASCII, and without a port no non-ASCII text may follow the host.
  [`https://u:${pass}@localhost;ｃｏｒｐ．ｉｎｔｅｒｎａｌ/`,'URL内の認証情報'],[`https://u:${pass}@localhost)ｃｏｒｐ/`,'URL内の認証情報'],[`https://u:${pass}@example.com;ｃｏｒｐ/`,'URL内の認証情報'],
  [`https://u:${pass}@127.0.0.1:8080;ｅｖｉｌ．ｉｏ/`,'URL内の認証情報'],[`redis://u:${pass}@localhost"に繋ぐ`,'URL内の認証情報'],[`https://u:${pass}@api.example日本.jp/`,'URL内の認証情報'],
  // CodeRabbit: an ideographic full stop goes on with the host (localhost。corp.internal is localhost.corp.internal).
  [`https://admin:${pass}@localhost。corp.internal/`,'URL内の認証情報'],[`https://admin:${pass}@localhost。corp/`,'URL内の認証情報'],[`https://u:${pass}@localhostｃｏｒｐ/`,'URL内の認証情報'],
  // Re-review M2: a password with '@' is read up to the last '@'; an assigned value cut at ; is measured whole.
  ['postgres://app:Secr3t@Prod-2026@db.corp.internal/','URL内の認証情報'],['https://u:Password@Xk9qLm2Rw7@db.corp.internal/','URL内の認証情報'],
  // The authority ends at ? # or a quote: an '@' after it does not name the host.
  ['smtp://u:Xk9qLm2Rw7@smtp.corp.com?from=noreply@example.com','URL内の認証情報'],['redis://u:Xk9qLm2Rw7@prod.corp#x@127.0.0.1','URL内の認証情報'],
  ['{"url":"smtp://u:Xk9qLm2Rw7@smtp.corp.com","from":"noreply@example.com"}','URL内の認証情報'],
  // R6-only review M1, M2, L1: a password with ? # or a quote, an Authorization value that looks like a placeholder, a host cut at | ( {.
  ['mysql://root:Xk9q?Lm2Rw7@db.corp.internal/app','URL内の認証情報'],['postgres://app:Xk9q#Lm2Rw7@db.corp.internal:5432/db','URL内の認証情報'],["redis://default:Xk9q'Lm2Rw7@redis.corp.internal:6379",'URL内の認証情報'],
  ['Authorization: Bearer YourZq9xK2mWvT7pL4','Authorizationの値'],['https://u:Xk9qLm2Rw7@localhost|db.corp.internal/','URL内の認証情報'],['https://u:Xk9qLm2Rw7@localhost:80{x','URL内の認証情報'],
  // Recheck: a password with '@' and ? or #: the piece that was read is not measured alone.
  ['postgres://app:Xk9q?L@m2Rw7@db.corp.internal/','URL内の認証情報'],['postgres://app:K9@vT#2mQxL7wR@db.corp.internal/','URL内の認証情報'],['https://u:Password@Xk9q?Lm2Rw7@db.corp.internal/','URL内の認証情報'],[`https://u:${pass}@localhosté.corp/`,'URL内の認証情報'],[`redis://u:${pass}@localhostに繋ぐ`,'URL内の認証情報'],[`https://admin:${pass}@localhost\u2024corp/`,'URL内の認証情報'],[`https://admin:${pass}@localhost\uFE52corp/`,'URL内の認証情報']];
 assert.deepEqual(detectSecrets(`mongodb://admin:${pass}@localhost:27017,127.0.0.1:27018/app`),[]);
 assert.deepEqual(detectSecrets(`http://u:${pass}@[::1]:8080/`),[]);
 // A URL followed by Japanese text or a trailing comma is still read as local (re-review L1).
 for(const text of [`redis://u:${pass}@127.0.0.1:6379に繋ぐ。`,`redis://u:${pass}@127.0.0.1:6379。`,`postgres://app:${pass}@localhost, それから`,`redis://u:${pass}@localhost に繋ぐ`,'postgres://app:Secr3t@Prod-2026@localhost:5432/db'])assert.deepEqual(detectSecrets(text),[],text);
 for(const [text,kind] of cases)assert.deepEqual(detectSecrets(text),[kind],text);
 // The strong signatures stay blocked even with a test word or a local host around them.
 for(const [text,kind] of [[`test=${gh}`,'GitHubのtoken'],[`dummy ${aws} localhost`,'AWSのアクセスキー'],[`https://u:${gh}@localhost/`,'GitHubのtoken']])assert.ok(detectSecrets(text).includes(kind),text);
});
