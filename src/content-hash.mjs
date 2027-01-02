/**
 * #2904: the sha256 of bytes and of a JSON value (its keys sorted), and the check of a relative source path. The controller
 * and the package's install (project-assets) both use them; here the install reads them without loading the controller
 * and its verification runner. src/controller.mjs exports them as before.
 */
import path from 'node:path';
import {createHash} from 'node:crypto';

export const hash = data => createHash('sha256').update(data).digest('hex');
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v==='object') return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
  return v;
}
export const digest = value => hash(JSON.stringify(canonical(value)));
function demand(ok,message) {if(!ok) throw Error(message);}
export function safeName(name) {
  demand(typeof name==='string' && name && !name.includes('\\') && !name.includes(':') &&
    !name.includes('\0') && !path.isAbsolute(name) && name.split('/').every(p=>p && p!=='.' && p!=='..' && p.toLowerCase()!=='.git' && !/[. ]$/.test(p) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)), 'Unsafe source path');
}
