// A separate process keeps the SDK and Claude subprocess under the existing benchmark timeout.
// Only the benchmark parent has the interactive terminal. The SDK callback waits for its reply.
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import {inspectHumanSdk, createSdkPermissionBridge} from './human-permission.mjs';

const options = JSON.parse(process.argv[2]);
if (options.prompt !== fs.readFileSync(new URL('./tasks/T6/prompt.txt', import.meta.url),'utf8') || !['default','acceptEdits'].includes(options.mode)) throw new Error('human permission host is limited to the T6 benchmark');
const sdk = inspectHumanSdk(path.dirname(options.sdkEntry));
if (sdk.entry !== options.sdkEntry) throw new Error('SDK package changed before startup');
const {query} = await import(pathToFileURL(sdk.entry).href);
if (typeof process.send !== 'function' || typeof query !== 'function') throw new Error('human permission host unavailable');
const bridge = createSdkPermissionBridge();
bridge.start();
let initializedSession = null, resultSeen = false;
try {
  const session = query({prompt:options.prompt, options:{
    pathToClaudeCodeExecutable:options.claude, cwd:process.cwd(), env:process.env,
    model:options.model, maxBudgetUsd:options.budget, permissionMode:options.mode,
    settingSources:['project'], systemPrompt:{type:'preset', preset:'claude_code'},
    persistSession:options.persist, strictMcpConfig:true, mcpServers:{},
    disallowedTools:['WebSearch','WebFetch'],
    ...(options.observerSettings ? {settings:options.observerSettings, extraArgs:{'include-hook-events': null}} : {}),
    canUseTool:bridge.canUseTool,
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
  if (!resultSeen) throw new Error('human permission trial incomplete');
  bridge.finish();
} finally {
  if (process.connected) process.disconnect();
}
