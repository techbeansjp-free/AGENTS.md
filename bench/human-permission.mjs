// Development-only bookkeeping for a permission host operated by a person (#2333).
import fs from 'node:fs';
import path from 'node:path';
import {hashTree} from './lib.mjs';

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
      allowed: this.#allowed, denied: this.#denied, incomplete: !complete, waitMs: this.#waitMs};
  }
}
