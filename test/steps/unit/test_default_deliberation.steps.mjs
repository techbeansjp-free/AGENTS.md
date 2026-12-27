// Moved 1:1 from test/test_default_deliberation.mjs by scripts/bdd-codemod.mjs; the feature is test/features/unit/test_default_deliberation.feature.
import {Then,nodeTest} from '../../support/node-test.mjs';import assert from 'node:assert/strict';
import fs from 'node:fs';
// #2065: hard-to-reverse, wide-impact decisions are deliberated by default (decided by the decision's nature, not the
// Agent's doubt); small or ordinary decisions are not. The rules live in one engineering-judgment reference, which
// reaches the agent only through the purpose Skills that handle such decisions, the purpose-Skill index and one pointer in
// the ASC principle (v05/USAGE.md names its path for owners of an earlier optional adoption).
// These checks fix the text the delivery relies on; whether a Host actually triggers it is not measured here.
const read=p=>fs.readFileSync(p,'utf8');
const reference='skills/engineering-judgment/references/deliberation.md';
const section=(text,heading)=>{const start=text.indexOf(`\n## ${heading}\n`);assert.notEqual(start,-1,heading);const rest=text.slice(start+heading.length+5);const end=rest.indexOf('\n## ');return end===-1?rest:rest.slice(0,end);};

Then(...nodeTest('the reference states objective triggers, explicit non-triggers, a bounded parallel procedure and the output',undefined,()=>{
 const text=read(reference);
 const triggers=section(text,'起動する条件');
 assert.equal((triggers.match(/^\d\. /gmu)||[]).length,5,'five triggers judged by what reverting needs');
 for(const word of ['保存済みデータの移し替え','2つ以上の機能','外部サービス','認証・権限・信頼境界','段階移行の戦略'])assert.ok(triggers.includes(word),word);
 const non=section(text,'起動しない条件');
 assert.match(non,/上の条件に当たっても起動しない/u);
 // The revert-scope exclusion applies only to 2 and the library/service replacement of 3, which are defined by how much
 // must be rewritten; 1 (data migration), 4 (auth/trust boundary), 5 (migration strategy) and contract/billing exits are kept.
 assert.match(non,/^- 2と、3のうちlibrary・外部サービスの置換について、戻すのが1つのmodule・1つの変更の範囲で済む[^\n]*1・4・5と、3のうち契約・課金・アカウントの解除は[^\n]*この除外の対象にしない。$/mu);
 for(const [i,word] of [[1,'戻すのに、保存済みデータ'],[2,'戻すのに、2つ以上'],[3,'戻すのに、契約'],[4,'認証・権限・信頼境界'],[5,'段階移行の戦略']])assert.match(triggers,new RegExp(`^${i}\\. [^\\n]*${word}`,'mu'),String(i));
 for(const word of ['1つのmodule','前例','既に決まっている','協議済み','試作','利用者側が決める'])assert.ok(non.includes(word),word);
 const procedure=section(text,'手順');
 for(const word of ['2つ同時に起動','提案役','反証役','同じ問い','相手の結論は渡さない','往復は1回','1回追加','読取りだけ','省かない','止まらずに','探索専用のAgentは使わない','`Explore`のsubagentでなく、[`host-session`](../../asc/references/host-session.md)で読取りtoolに限って起動する別セッション'])assert.ok(procedure.includes(word),word);
 const output=section(text,'出力と記録');
 for(const word of ['推奨1つ','反例','意見が分かれた点と解消の仕方（無ければ無いこと）','解消しなかった不一致','不一致','利用者が決める点','質問は増やさない','独立レビュー'])assert.ok(output.includes(word),word);
 assert.match(text,/迷いの有無によらず/u);assert.match(text,/小さな変更や通常の設計判断には協議を足さない/u);
},{mayskip:false}));

Then(...nodeTest('model rules: same-model contexts are allowed but not called multi-model; Fable/Astra only on explicit designation; no fallback',undefined,()=>{
 const text=read(reference),models=section(text,'モデル'),explicit=section(text,'利用者が複数モデルの協議を明示した場合');
 assert.match(models,/同じモデルの独立Context/u);assert.match(models,/「複数モデル」と呼ばない/u);
 assert.match(models,/Fable・Astraは利用者がそのサブエージェント利用を明示指定した場合だけ/u);assert.match(models,/自動fallbackしない/u);
 assert.match(models,/subagent-model-selection\/SKILL\.md/u);
 assert.match(explicit,/協議の依頼をモデル・Hostの指定や許可と解釈しない/u);assert.match(explicit,/「複数モデル」と報告しない/u);
},{mayskip:false}));

Then(...nodeTest('the purpose Skills and the ASC principle point to the reference; the optional explicit-only Skill is gone',undefined,()=>{
 for(const [skill,link] of [['engineering-judgment','references/deliberation.md'],['project-foundation','../engineering-judgment/references/deliberation.md'],['migration-assurance','../engineering-judgment/references/deliberation.md'],['research-to-implementation','../engineering-judgment/references/deliberation.md']]){
  const text=read(`skills/${skill}/SKILL.md`);
  assert.ok(text.includes(`](${link})`),skill);
  assert.match(text,/後から変えにくく影響の広い決定（[^）]+）が未決なら、迷いの有無によらず/u,skill);
 }
 assert.match(read('skills/asc/SKILL.md'),/迷いの有無や準備の重さによらず\[協議の基準\]\(\.\.\/engineering-judgment\/references\/deliberation\.md\)/u,'the ASC pointer overrides the preparation-cost exception of the principle');
 assert.match(read('skills/engineering-judgment/SKILL.md'),/^description: [^\n]*後から変えにくい決定を協議するとき（複数モデルでの協議を含む）/mu,'the Skill is selectable for deliberation requests');
 assert.ok(read('skills/README.md').includes('](engineering-judgment/references/deliberation.md)'));
 assert.equal(fs.existsSync('v05/optional-skills'),false);
 const inventory=JSON.parse(read('src/runtime-files.json'));
 assert.ok(inventory.includes(reference));assert.equal(inventory.some(name=>name.includes('optional-skills')),false);
 for(const name of inventory.filter(n=>/\.md$/u.test(n)))assert.doesNotMatch(read(name),/optional-skills/u,name);
},{mayskip:false}));

Then(...nodeTest('the reference stays small and is read only where it applies',undefined,()=>{
 // Not loaded on every request: the four purpose Skills, the ASC principle and the purpose-Skill index link it;
 // v05/USAGE.md names its path for owners of an earlier optional adoption.
 assert.ok(Buffer.byteLength(read(reference))<=6000,'reference within 6000 B');
 const linking=JSON.parse(read('src/runtime-files.json')).filter(n=>n.endsWith('.md')&&n!==reference&&read(n).includes('references/deliberation.md'));
 assert.deepEqual(linking.sort(),['skills/README.md','skills/asc/SKILL.md','skills/engineering-judgment/SKILL.md','skills/migration-assurance/SKILL.md','skills/project-foundation/SKILL.md','skills/research-to-implementation/SKILL.md','v05/USAGE.md']);
},{mayskip:false}));
