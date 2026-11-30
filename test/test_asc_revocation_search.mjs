import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// #1930: the revocation search that SKILL.md requires before a merge under a recorded "always" grant must not use a `>=`
// range, which Claude Code 2.1.323 sends to approval even when sandboxed commands are auto-allowed
// (docs/evidence/1930-revocation-search/README.md). The same range is written as `<date>..*`; scope and fallback stay.
test('the revocation search of the merge grant uses the ..* range and keeps its scope and fallback', () => {
  const skill = fs.readFileSync(new URL('../skills/asc/SKILL.md', import.meta.url), 'utf8');
  const commands = [...skill.matchAll(/`(gh search issues '"asc-merge-grant-revoked"'[^`]*)`/g)].map((m) => m[1]);
  assert.equal(commands.length, 1);
  const [command] = commands;
  assert.match(command, / --repo <owner\/repo> --include-prs --updated "<付与日の前日>\.\.\*" --limit 1000$/);
  assert.doesNotMatch(command, />=|<=/);
  assert(skill.includes('範囲がownerなら`--repo`に代えて`--owner <owner>`'));
  assert(skill.includes('検索できない、結果が上限に達した、または範囲のrepositoryを列挙できなければ既定の段階とし'));
});
