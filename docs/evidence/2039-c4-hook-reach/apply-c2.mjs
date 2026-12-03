// #2039 measurement copy only: put the C2 read-trigger text (Claude Code; #2028 candidate f1e9dab24, v05/USAGE.md line
// 639, the fact-phrased block of 984 B) into an extracted source tree before packing candidate Q. The product C2 is
// #2028 PR1's (branch fix/2028-skill-reach); this branch does not change the text. Refuses unless the current text is
// the main text exactly once. Usage: node apply-c2.mjs <extracted-source-directory>
import fs from 'node:fs';
import path from 'node:path';
const OLD = 'このプロジェクトでASCを使う。実装・修正・画面やファイルの新規作成など変更を伴う依頼（依頼の中身がBRIEF.md等のfileにある場合を含む）と、開発の開始・再開・PR提出・許可されたmergeと後片付け・ASCの更新の依頼では、fileを探す・読む前に.agent-skill-chain/skills/asc/SKILL.mdを読み、依頼に必要なreferenceだけを参照する。変更のレビュー・指摘の是正、調査、見積、検証の高速化などの依頼は、.agent-skill-chain/skills/README.mdの目的別一覧から該当するSkillを選んで読む。本文が欠落していれば導入状態を確認する。対象・規約・版が変わった場合は影響する箇所を読み直す。通常の質問・翻訳等には開発工程を追加しない。Skillの読取りから外部操作の許可を推定しない。';
const NEW = 'このプロジェクトでASCを使う。実装・修正・画面やファイルの新規作成など変更を伴う依頼（依頼の中身がBRIEF.md等のfileにある場合を含む）と、開発の開始・再開・PR提出・許可されたmergeと後片付け・ASCの更新の依頼の手順は.agent-skill-chain/skills/asc/SKILL.mdにあり、その手順はfileを探す・読む前の作業場所の決定と`start`から始まる。依頼に必要なreferenceは本文の各節が示す。変更のレビュー・指摘の是正、調査、見積、検証の高速化などの手順は.agent-skill-chain/skills/README.mdの目的別一覧にある。本文が無い場合は導入状態の確認が要る。対象・規約・版が変わった場合は、影響する箇所の読み直しが要る。通常の質問・翻訳等はASCの対象ではない。Skillの読取りは外部操作の許可ではない。';
const file = path.join(process.argv[2] ?? '', 'v05/USAGE.md');
const text = fs.readFileSync(file, 'utf8');
const lines = text.split('\n'), at = lines.flatMap((l, i) => (l === OLD ? [i] : []));
if (at.length !== 1) throw new Error(`the read-trigger text of main is not in ${file} exactly once (${at.length})`);
lines[at[0]] = NEW;
fs.writeFileSync(file, lines.join('\n'));
console.log(`C2 text applied to ${file} (line ${at[0] + 1})`);
