// Development-only bookkeeping for a permission host operated by a person (#2333).
import fs from 'node:fs';
import path from 'node:path';
import {hashTree} from './lib.mjs';
import {randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline/promises';

export const HUMAN_SDK_VERSION = '0.3.348';
// npm public release, excluding optional platform binaries by using an external package prefix.
const HUMAN_SDK_TREE_SHA256 = 'a60873f443ea811f76b7aa49ec8e62a3cd6e6577b6a9d5d6a5338878300e98b6';
export function inspectHumanSdk(dir) {
  const root = fs.realpathSync(dir);
  const manifest = path.join(root,'package.json');
  if (!fs.lstatSync(manifest).isFile() || fs.statSync(manifest).size > 16000) throw new Error('SDKのpackage.jsonが通常のmanifestではありません');
  const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (pkg.name !== '@anthropic-ai/claude-agent-sdk' || pkg.version !== HUMAN_SDK_VERSION || pkg.main !== 'sdk.mjs') {
    throw new Error(`公式 Agent SDK ${HUMAN_SDK_VERSION} のpackage directoryが必要です`);
  }
  if (fs.readdirSync(root,{withFileTypes:true}).some(e=>!e.isFile())) throw new Error('SDK packageに未確認の資産があります');
  const sha256 = hashTree(root);
  if (sha256 !== HUMAN_SDK_TREE_SHA256) throw new Error('SDK packageが固定した公式配布物と一致しません');
  const entry = fs.realpathSync(path.join(root, pkg.main));
  if (path.dirname(entry) !== root || !fs.statSync(entry).isFile()) throw new Error('SDK entryがpackageの外にあります');
  return {entry, version: pkg.version, sha256};
}

const isId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);

// The request is displayed in full. Control and direction-changing characters must not alter the terminal UI.
export function permissionPromptText(request) {
  if (!isId(request?.id) || !isId(request?.tool) || !request.input || typeof request.input !== 'object' || Array.isArray(request.input)) return null;
  const content = JSON.stringify({input:request.input, ...(request.context ? {context:request.context} : {})}, null, 2);
  if (typeof content !== 'string' || content.length > 16000) return null;
  const escaped = content.replace(/[\u007f-\u009f\u2028-\u2029\p{Cf}]/gu, c => c.length === 1 ? `\\u${c.charCodeAt(0).toString(16).padStart(4,'0')}` : `\\u{${c.codePointAt(0).toString(16)}}`);
  return `\nClaude Code が ${request.tool} の許可を求めています。\n${escaped}\n今回だけ許可する場合は allow、拒否する場合は deny を入力してください。 [deny] `;
}

// Keep only counts, never tool input, human response text, or identifiers in benchmark results.
export class HumanPermissionObservations {
  #pending = new Set();
  #seen = new Set();
  #shown = new Set();
  #answered = 0;
  #displayed = 0;
  #denied = 0;
  #allowed = 0;
  #invalid = false;
  #started = false;
  #finished = false;
  #waitMs = 0;

  start() { if (this.#started || this.#finished) this.#invalid = true; this.#started = true; }
  request(id) {
    if (!this.#started || this.#finished || !isId(id) || this.#seen.has(id)) { this.#invalid = true; return false; }
    this.#seen.add(id); this.#pending.add(id); return true;
  }
  displayed(id) {
    if (!this.#pending.has(id) || this.#shown.has(id)) { this.#invalid = true; return; }
    this.#shown.add(id); this.#displayed++;
  }
  answer(id, decision, waitMs = 0) {
    if (!this.#pending.delete(id) || !this.#shown.has(id) || !['allow', 'deny'].includes(decision) || !Number.isFinite(waitMs) || waitMs < 0) { this.#invalid = true; return; }
    this.#answered++; this.#waitMs += waitMs;
    if (decision === 'allow') this.#allowed++; else this.#denied++;
  }
  interrupt(id) { this.#pending.delete(id); this.#invalid = true; }
  finish(requests) {
    if (this.#finished || !this.#started || !Number.isSafeInteger(requests) || requests !== this.#seen.size) this.#invalid = true;
    this.#finished = true;
  }
  snapshot({exitCode = null, timedOut = false, startFailed = false} = {}) {
    const complete = this.#started && this.#finished && !this.#invalid && !this.#pending.size &&
      this.#displayed === this.#seen.size && this.#answered === this.#displayed && exitCode === 0 && !timedOut && !startFailed;
    return {count: complete ? this.#displayed : null, displayed: this.#displayed, answered: this.#answered,
      allowed: this.#allowed, denied: this.#denied, incomplete: !complete, waitMs: complete ? this.#waitMs : null};
  }
}

// The child cannot write answers itself. Only this parent reads from the operator's terminal.
export function handleHumanPermissions(child, observations, onInterrupt) {
  let queue = Promise.resolve(), active = null, closed = false;
  const cancelled = new Set();
  const close = () => { closed = true; active?.controller.abort(); };
  child.once('disconnect', close);
  const reply = (id, decision) => {
    if (child.connected) child.send({type:'permission-answer', id, decision}, error => { if (error) observations.interrupt(id); });
    else observations.interrupt(id);
  };
  child.on('message', message => {
    if (message?.type === 'permission-start') { observations.start(); return; }
    if (message?.type === 'permission-finish') { observations.finish(message.requests); return; }
    if (message?.type === 'permission-missing') { observations.request(message.id); observations.interrupt(message.id); return; }
    if (message?.type === 'permission-cancel') {
      cancelled.add(message.id); observations.interrupt(message.id);
      if (active?.id === message.id) active.controller.abort();
      return;
    }
    if (message?.type !== 'permission-request' || !observations.request(message.id)) return;
    queue = queue.then(async () => {
      const {id} = message;
      if (closed || !child.connected || cancelled.has(id)) { observations.interrupt(id); return; }
      const text = permissionPromptText(message);
      if (!text) { observations.interrupt(id); reply(id, 'deny'); return; }
      const controller = new AbortController();
      const terminal = createInterface({input:process.stdin, output:process.stderr, terminal:true});
      terminal.once('close', () => controller.abort());
      terminal.once('SIGINT', () => {
        observations.interrupt(id);
        close();
        terminal.close();
        onInterrupt();
      });
      active = {id, controller};
      const start = Date.now();
      try {
        observations.displayed(id);
        const answer = await terminal.question(text, {signal:controller.signal});
        if (!['allow','deny',''].includes(answer) || closed || cancelled.has(id)) { observations.interrupt(id); reply(id, 'deny'); return; }
        const decision = answer === 'allow' ? 'allow' : 'deny';
        observations.answer(id, decision, Date.now() - start);
        reply(id, decision);
      } catch {
        observations.interrupt(id);
        if (!closed && !cancelled.has(id)) reply(id, 'deny');
      } finally { terminal.close(); active = null; }
    }).catch(() => { observations.interrupt(message.id); reply(message.id, 'deny'); });
  });
  return close;
}


// The SDK invokes this bridge only for its unresolved permission requests.
export function createSdkPermissionBridge() {
  if (typeof process.send !== 'function' || !process.connected) throw new Error('human permission host unavailable');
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
    if (!process.connected || !isId(context?.toolUseID) || toolIds.has(context.toolUseID) || !(context.signal instanceof AbortSignal) || context.signal.aborted || context.autoModeUnchecked || context.mcpServer || ['AskUserQuestion', 'ExitPlanMode'].includes(toolName)) {
      if (process.connected) send({type:'permission-missing', id});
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
    return decision === 'allow' && process.connected && !context.signal.aborted ? {behavior:'allow', updatedInput:input} : deny;
  }
  return {canUseTool, start:()=>send({type:'permission-start'}), finish:()=>{
    if (pending.size) throw new Error('human permission request still pending');
    send({type:'permission-finish', requests});
  }};
}
