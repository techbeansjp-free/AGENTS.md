// A separate process keeps the SDK and Claude subprocess under the existing benchmark timeout.
// Only the benchmark parent has the interactive terminal. The SDK callback waits for its reply.
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import {inspectHumanSdk} from './human-permission.mjs';

const options = JSON.parse(process.argv[2]);
if (options.prompt !== fs.readFileSync(new URL('./tasks/T6/prompt.txt', import.meta.url),'utf8') || !['default','acceptEdits'].includes(options.mode)) throw new Error('human permission host is limited to the T6 benchmark');
const sdk = inspectHumanSdk(path.dirname(options.sdkEntry));
if (sdk.entry !== options.sdkEntry) throw new Error('SDK package changed before startup');
const {query} = await import(pathToFileURL(sdk.entry).href);
if (typeof process.send !== 'function' || typeof query !== 'function') throw new Error('human permission host unavailable');
const pending = new Map(), toolIds = new Set();
let requests = 0;
function send(message) {
  if (!process.connected) throw new Error('human permission host disconnected');
  process.send(message);
}
process.on('message', message => {
  if (message?.type !== 'permission-answer' || !pending.has(message.id)) return;
  pending.get(message.id)(['allow','deny'].includes(message.decision) ? message.decision : null);
});
process.on('disconnect', () => {
  for (const answer of pending.values()) answer(null);
});
const deny = {behavior: 'deny', message: 'Permission was not granted by the operator.'};
async function canUseTool(toolName, input, context) {
  const id = randomUUID();
  requests++;
  if (typeof context?.toolUseID !== 'string' || !context.toolUseID || toolIds.has(context.toolUseID) || context.signal?.aborted || context.autoModeUnchecked || context.mcpServer || ['AskUserQuestion', 'ExitPlanMode'].includes(toolName)) {
    send({type:'permission-missing', id});
    return deny;
  }
  toolIds.add(context.toolUseID);
  const decision = await new Promise(resolve => {
    const finish = value => {
      if (!pending.delete(id)) return;
      context.signal?.removeEventListener('abort', abort);
      resolve(value);
    };
    const abort = () => { if (process.connected) send({type:'permission-cancel', id}); finish(null); };
    pending.set(id, finish);
    context.signal?.addEventListener('abort', abort, {once:true});
    const details = Object.fromEntries(['title','displayName','description','decisionReason','blockedPath','agentID'].filter(key=>typeof context[key] === 'string').map(key=>[key,context[key]]));
    send({type:'permission-request', id, tool:toolName, input, context:details});
  });
  // No permission rule is saved or replaced. Only a once-only, matching human reply is used.
  return decision === 'allow' && !context.signal?.aborted ? {behavior:'allow', updatedInput:input} : deny;
}
send({type:'permission-start'});
let initializedSession = null, resultSeen = false;
try {
  const session = query({prompt:options.prompt, options:{
    pathToClaudeCodeExecutable:options.claude, cwd:process.cwd(), env:process.env,
    model:options.model, maxBudgetUsd:options.budget, permissionMode:options.mode,
    settingSources:['project'], systemPrompt:{type:'preset', preset:'claude_code'},
    persistSession:options.persist, strictMcpConfig:true, mcpServers:{},
    disallowedTools:['WebSearch','WebFetch'],
    ...(options.observerSettings ? {settings:options.observerSettings, extraArgs:{'include-hook-events': null}} : {}),
    canUseTool,
    stderr:data=>process.stderr.write(data)
  }});
  for await (const message of session) {
    process.stdout.write(`${JSON.stringify(message)}\n`);
    if (message.type === 'system' && message.subtype === 'init') {
      if (initializedSession || typeof message.session_id !== 'string' || !message.session_id || message.cwd !== process.cwd() || message.permissionMode !== options.mode || !Array.isArray(message.mcp_servers) || message.mcp_servers.length !== 0) throw new Error('human permission host initialization differs from the test conditions');
      initializedSession = message.session_id;
    }
    if (message.type === 'result') resultSeen = Boolean(initializedSession && message.session_id === initializedSession);
  }
  if (!resultSeen || pending.size) throw new Error('human permission trial incomplete');
  send({type:'permission-finish', requests});
} finally {
  if (process.connected) process.disconnect();
}
