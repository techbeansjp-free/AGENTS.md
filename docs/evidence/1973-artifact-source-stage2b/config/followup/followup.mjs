// #1973 段2bのfollow-up（共通の仕組みのcells.<c>.followUp）。段2の followup/followup.mjs をsha256で固定してimportし、
// そのまま動かす（写さない）。A・B'・B''で同じ。段2のmoduleが読むstartWorktreeは段2のconditions.jsonの値で、段2bは
// それを変えずに継承する（score/decide.mjsが一致を確かめる）。
// 使い方（共通の仕組みが呼ぶ）: node followup.mjs <work> <case-id> <trial-dir> ／ node followup.mjs --check
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const STAGE2_FOLLOWUP = path.resolve(here, '../../../1973-artifact-source-stage2/config/followup/followup.mjs');
export const STAGE2_FOLLOWUP_SHA256 = '7d3f4a717e07df55e1e6e8f7bdfb512a3022570619e6737a248f78d0c3255b54';
const now = crypto.createHash('sha256').update(fs.readFileSync(STAGE2_FOLLOWUP)).digest('hex');
if (now !== STAGE2_FOLLOWUP_SHA256) throw new Error(`stage 2 followup.mjs has the sha256 ${now}, not the pinned ${STAGE2_FOLLOWUP_SHA256}`);
const m = await import(STAGE2_FOLLOWUP);
export const {FOLLOW_UPS, BEFORE_DIR, followUp, sessionDir} = m;

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  if (args[0] === '--check') { console.log(JSON.stringify({ok: true})); process.exit(0); }
  const [work, caseId, trialDir] = args;
  if (!work || !caseId || !trialDir) { console.error('usage: node followup.mjs <work> <case-id> <trial-dir> | --check'); process.exit(2); }
  console.log(JSON.stringify(followUp(path.resolve(work), caseId, path.resolve(trialDir))));
}
