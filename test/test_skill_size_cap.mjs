import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import {fileURLToPath} from 'node:url';
// #1987 K5: whole-file (frontmatter included) UTF-8 byte cap for skills/asc/SKILL.md. Decision (owner-delegated Fable+Codex
// deliberation, 2026-12-03): https://github.com/techbeansjp-free/AGENTS.md/issues/1987 (comment "owner判断3問の決定").
// Ratchet: when SKILL.md shrinks, lower this cap in the same PR to min(old cap, ceil500(current size)).
// Raising the cap requires the owner's reasoned decision recorded in the PR.
const SKILL_MD_BYTE_CAP=36000;
test('skills/asc/SKILL.md whole-file UTF-8 size stays within the K5 cap (#1987)',()=>{
 const bytes=fs.statSync(fileURLToPath(new URL('../skills/asc/SKILL.md',import.meta.url))).size;
 assert.ok(bytes<=SKILL_MD_BYTE_CAP,`skills/asc/SKILL.md is ${bytes} B > cap ${SKILL_MD_BYTE_CAP} B. Raising the cap needs the owner's reasoned decision recorded in the PR (#1987 K5).`);
});
