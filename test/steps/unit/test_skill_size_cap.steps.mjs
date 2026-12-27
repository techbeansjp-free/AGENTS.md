// Moved 1:1 from test/test_skill_size_cap.mjs by scripts/bdd-codemod.mjs; the feature is test/features/unit/test_skill_size_cap.feature.
const __origUrl=new URL('../../test_skill_size_cap.mjs',import.meta.url).href;
import {Then,nodeTest} from '../../support/node-test.mjs';import assert from 'node:assert/strict';
import fs from 'node:fs';import {fileURLToPath} from 'node:url';
// #1987 K5: whole-file (frontmatter included) UTF-8 byte cap for skills/asc/SKILL.md. Decision (owner-delegated Fable+Codex
// deliberation, 2026-12-03): https://github.com/techbeansjp-free/AGENTS.md/issues/1987 (comment "owner判断3問の決定").
// Ratchet: when SKILL.md shrinks, lower this cap in the same PR to min(old cap, ceil500(current size)).
// Raising the cap requires the owner's reasoned decision (recorded in the PR or the Issue).
// Raised 36000 -> 36500 by the owner's decision (2026-12-04) to point to the writing rules before a commit on Hosts
// without the edit-time hook (257 B): https://github.com/techbeansjp-free/AGENTS.md/issues/2076#issuecomment-7411727398
// (the earlier approval of about 500 B: https://github.com/techbeansjp-free/AGENTS.md/issues/2076#issuecomment-7409775259).
// Lowered 36500 -> 24600 by #2116 stage 3 (rules moved to references; kept tighter than ceil500 on purpose).
// Lowered 24600 -> 23500 by #2179 (the review and post-merge rules are printed by risk-check and merge-check).
// Lowered 23500 -> 18500 by #2179 (the merge-grant and model-selection rules are given whole by hooks and merge-check).
// Lowered 18500 -> 18000 by #2179 (duplicated links and the sentences risk-check prints left the entry).
// (#2179, astra・Fable on #2313: the permission boundaries of the merge and model-selection paragraphs stay in the entry as
// short sentences; the cap stays at 18000, the base's.)
const SKILL_MD_BYTE_CAP=18000;
Then(...nodeTest('skills/asc/SKILL.md whole-file UTF-8 size stays within the K5 cap (#1987)',undefined,()=>{
 const bytes=fs.statSync(fileURLToPath(new URL('../skills/asc/SKILL.md',__origUrl))).size;
 // ratchet: after a shrink the cap must be lowered in the same PR (ceil to 500 B of the current size).
 assert.equal(Math.min(SKILL_MD_BYTE_CAP,Math.ceil(bytes/500)*500),SKILL_MD_BYTE_CAP,`skills/asc/SKILL.md shrank to ${bytes} B: lower SKILL_MD_BYTE_CAP to ${Math.ceil(bytes/500)*500} in the same PR (#1987 K5 ratchet).`);
 assert.ok(bytes<=SKILL_MD_BYTE_CAP,`skills/asc/SKILL.md is ${bytes} B > cap ${SKILL_MD_BYTE_CAP} B. Raising the cap needs the owner's reasoned decision recorded in the PR (#1987 K5).`);
},{mayskip:false}));
