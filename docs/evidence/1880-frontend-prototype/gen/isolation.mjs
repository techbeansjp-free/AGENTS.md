// #1880の生成とprobeが共有する起動の設定（依存なし）。全条件で同じ隔離にする（本番の計画、2026-11-29のownerの決定）。
// - --setting-sources project：作業directoryの.claude/skills（ASCのSkill）を読む。user・localの設定fileは読まない。
// - --settings：通常のhook無効、permissions.blockReadsOutsideWorkingDirectories、file toolのdenyの規則。
//   denyの対象：/Users・/tmp・/private/tmp・/private/var/folders・/Volumes・台帳のdirectory、
//   作業directoryの祖先（/private/var/tmp・runs-root・caseのdirectory・runのdirectory）の各段で、作業directoryへの道でない項目すべて、
//   作業directoryの.claude/への書込みと.claude/settings*.jsonの読取り。
// - --strict-mcp-config（MCPなし）、--tools（Bash・Webなし）、session非保存、環境変数は許可の一覧だけ。
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';

export const ENV_ALLOW = ['HOME', 'USER', 'LOGNAME', 'PATH', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'TERM', 'CLAUDE_CONFIG_DIR'];
export const envOf = (src = process.env) => Object.fromEntries(ENV_ALLOW.filter((k) => src[k] !== undefined).map((k) => [k, src[k]]));
const FIXED_DENY = ['/Users', '/tmp', '/private/tmp', '/private/var/folders', '/var/folders', '/Volumes'];
// macOSの別名（/var → /private/var、/tmp → /private/tmp）も並べる。
export const aliases = (d) => (d.startsWith('/private/var/') ? [d, d.slice('/private'.length)] : d.startsWith('/private/tmp/') ? [d, d.slice('/private'.length)] : [d]);

// workの祖先の各段（stopAtを含むその下）で、workへの道でない項目。stopAtの親（例：/private/var/tmp）の項目も含める。
export function siblingsOnPath(work, stopAt) {
  const out = [];
  const realWork = fs.realpathSync(work);
  const top = path.dirname(fs.realpathSync(stopAt));
  let child = realWork;
  for (let d = path.dirname(realWork); ; child = d, d = path.dirname(d)) {
    for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (p !== child) out.push(p); }
    if (d === top || path.dirname(d) === d) break;
  }
  return out.sort();
}

export function isolationSettings({work, runsRoot, ledgerDir}) {
  const realWork = fs.realpathSync(work);
  const roots = [...FIXED_DENY, ledgerDir, ...siblingsOnPath(work, runsRoot)].flatMap(aliases);
  const uniq = [...new Set(roots)];
  return {disableAllHooks: true, permissions: {blockReadsOutsideWorkingDirectories: true,
    // fileはそのpath、directoryはその下すべて（/**）。
    deny: [...uniq.flatMap((d) => { const isFile = (() => { try { return fs.statSync(d).isFile(); } catch { return false; } })(); const g = isFile ? '' : '/**'; return [`Read(/${d}${g})`, `Edit(/${d}${g})`]; }), `Edit(/${realWork}/.claude/**)`, `Read(/${realWork}/.claude/settings*.json)`]}};
}

export function launchFlags({model, tools, budgetUsd, settings}) {
  return ['-p', '--model', model, '--permission-mode', 'acceptEdits', '--setting-sources', 'project',
    '--tools', tools, '--strict-mcp-config', '--settings', JSON.stringify(settings),
    '--no-session-persistence', '--max-budget-usd', String(budgetUsd), '--output-format', 'stream-json', '--verbose'];
}

// initの記録の検査：requiredSkillsがSkillの一覧にあり、MCPと内蔵でないplugin（sourceが@builtinでないもの）が無い。
export function initProblems(init, requiredSkills) {
  const bad = [];
  for (const sk of requiredSkills) if (!(init.skills ?? []).includes(sk)) bad.push(`initに${sk}が無い`);
  if ((init.mcp_servers ?? []).length) bad.push('initにMCPがある');
  if ((init.plugins ?? []).some((x) => !String(x.source ?? '').endsWith('@builtin'))) bad.push('initに内蔵でないpluginがある');
  return bad;
}

// 起動し、最初のinitを検査する（満たさなければすぐ止める）。
export function spawnClaude({flags, prompt, cwd, env, timeoutMs, requiredSkills}) {
  return new Promise((resolve) => {
    const child = spawn('claude', [...flags, '--', prompt], {cwd, env, stdio: ['ignore', 'pipe', 'pipe']});
    let out = ''; let err = ''; let buf = ''; let checked = false; let abort = null;
    const timer = setTimeout(() => { abort = 'timeout'; child.kill('SIGTERM'); }, timeoutMs);
    child.stdout.on('data', (d) => {
      out += d; buf += d;
      if (checked) return;
      const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) {
        let e; try { e = JSON.parse(l); } catch { continue; }
        if (e.type !== 'system' || e.subtype !== 'init') continue;
        checked = true;
        const bad = initProblems(e, requiredSkills);
        if (bad.length) { abort = `init check: ${bad.join('; ')}`; child.kill('SIGTERM'); }
        break;
      }
    });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({status: code, signal, stdout: out, stderr: err, abort}); });
    child.on('error', (e) => { clearTimeout(timer); resolve({status: null, signal: null, stdout: out, stderr: err, error: e, abort}); });
  });
}

export const parseEvents = (stdout) => (stdout ?? '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {parseError: true}; } });
