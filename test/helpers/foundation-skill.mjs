import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Reviewed distribution bytes, including the subsequently requested scope refinements.
export const foundationHashes={
 'SKILL.md':'dd709f1094a3431df4ac274362fe02c5e9936ee15bcbefb98112457dc6fa251b',
 'references/foundation-decisions.md':'a191bf48e6ad0fd6c0e881e851767a51d92a31ec6a4c1106d936dbf8334ac301',
 'references/contracts-and-ui.md':'f057771389fcadfe16f3fd2461e19f3e534691ec3279febdf8abf2a1de25b110',
 'references/containers-and-worktrees.md':'039ca0ed4dc4ee741b5652b190706787ca07fcdb018206b2cb6fc3d915dd68d4',
 'references/ui-dependencies.md':'b3ed386cf06e5274a47a830c48073462a2310af26b21de86086a94fb043a524b',
 'references/verification-and-security.md':'f6a9801ea63918905053a901d2d855afa28e82a1eed380fdc728b39064d23d0e',
 'agents/openai.yaml':'e6f37911eb5101ba3b446133beadaa4ad5bf7afc452d7958afa61d53e7312ea1'
};
export function assertFoundation(root){
 const files=fs.readdirSync(root,{recursive:true}).filter(name=>fs.statSync(path.join(root,name)).isFile()).map(name=>name.split(path.sep).join('/'));
 assert.deepEqual(files.sort(),Object.keys(foundationHashes).sort());
 for(const [name,digest] of Object.entries(foundationHashes)){
  const file=path.join(root,name),bytes=fs.readFileSync(file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),digest,name);
  if(name.endsWith('.md'))for(const [,link] of bytes.toString().matchAll(/\]\(([^)]+)\)/g))assert(fs.existsSync(path.resolve(path.dirname(file),link)),`${name}: ${link}`);
 }
}
export function assertFoundationEntry(project){
 const file=path.join(project,'.agents/skills/project-foundation/SKILL.md'),entry=fs.readFileSync(file,'utf8');
 const canonical=path.join(project,'.agent-skill-chain/skills/project-foundation/SKILL.md');
 const frontmatter=/^---\n[\s\S]*?\n---\n/;
 assert.equal(entry.match(frontmatter)[0],fs.readFileSync(canonical,'utf8').match(frontmatter)[0]);
 const links=[...entry.matchAll(/\]\(([^)]+)\)/g)];assert.equal(links.length,1);
 assert.equal(fs.realpathSync(path.resolve(path.dirname(file),links[0][1])),fs.realpathSync(canonical));
}
