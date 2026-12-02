/** A short, fact-phrased note for a Host's UserPromptSubmit hook (#2028 C5). It states where ASC is and which requests it
 * covers; it gives no instruction and reads nothing (no stdin, no Git, no network), so it is the same for every prompt. */
export const PROMPT_CONTEXT='このprojectにはASCが導入されている（本文：.agent-skill-chain/skills/asc/SKILL.md、Skill名：asc）。ASCの手順は、変更を伴う依頼（実装・修正・fileや画面の作成・Issue・PR・merge）で、fileを探す・変更する前の作業場所の決定と`start`から始まる。質問・説明・翻訳・調査だけの依頼はASCの対象ではない。';
// The JSON that Claude Code and Codex read from a UserPromptSubmit hook (hookSpecificOutput.additionalContext).
export function promptHookOutput(){
 return JSON.stringify({hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext:PROMPT_CONTEXT}});
}
// #2028 C7: the same kind of note for a Claude Code SubagentStart hook: a subagent does not get the parent's Skill
// listing decisions, so it is told where ASC is and that `start --path` returns the guidance for those paths (a pointer,
// no rule body; owner direction: only the needed guidance when needed). Facts only, no input read.
export const SUBAGENT_CONTEXT='ASCの本文は.agent-skill-chain/skills/asc/SKILL.md（Skill名：asc）。変更作業の入口は`node .agent-skill-chain/bin/asc.mjs start <worktree> --path <path>`で、そのpathに当てはまる案内だけを返す。';
export function subagentHookOutput(){
 return JSON.stringify({hookSpecificOutput:{hookEventName:'SubagentStart',additionalContext:SUBAGENT_CONTEXT}});
}
