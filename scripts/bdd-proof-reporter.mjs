// node:test reporter for scripts/bdd-proof.mjs: writes the top-level tests of a run ([{name, pass, skip}] in order)
// to BDD_PROOF_OUT.
import fs from 'node:fs';
export default async function*(source){
 const tests=[];
 for await (const e of source){
  if((e.type==='test:pass'||e.type==='test:fail')&&e.data.nesting===0&&e.data.details?.type!=='suite')
   tests.push({name:e.data.name,pass:e.type==='test:pass',skip:Boolean(e.data.skip||e.data.todo)});
 }
 fs.writeFileSync(process.env.BDD_PROOF_OUT,JSON.stringify(tests));
 yield '';
}
