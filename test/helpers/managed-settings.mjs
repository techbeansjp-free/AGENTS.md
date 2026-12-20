// Child-process-only filesystem fixture. No product configuration override is added.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {syncBuiltinESMExports} from 'node:module';
import {MANAGED_SETTINGS_DIRS} from '../../src/project-assets.mjs';
export function managedSettingsArgs(directory){
 if(!path.isAbsolute(directory)||!fs.lstatSync(directory).isDirectory())throw Error('Expected an absolute managed-settings fixture directory');
 const preload=new URL(import.meta.url);preload.searchParams.set('fixture',directory);
 return ['--import',preload.href];
}
// Launchers may spawn another Node process. This test-only Node option carries
// the same fixture into those children without a product-specific environment knob.
export function managedSettingsEnv(env,directory){
 const [,preload]=managedSettingsArgs(directory);
 const previous=env.NODE_OPTIONS;
 const fixtureOption=`--import=${preload}`;
 return {...env,NODE_OPTIONS:previous?`${previous} ${fixtureOption}`:fixtureOption};
}
const fixture=new URL(import.meta.url).searchParams.get('fixture');
if(fixture){
 if(!path.isAbsolute(fixture)||!fs.lstatSync(fixture).isDirectory())throw Error('Invalid managed-settings fixture');
 const root=MANAGED_SETTINGS_DIRS[process.platform];
 if(root){
  const dropIns=path.join(root,'managed-settings.d');
  const redirect=file=>{
   const name=file instanceof URL?fileURLToPath(file):Buffer.isBuffer(file)?file.toString():file;
   if(typeof name!=='string')return file;
   if(name===path.join(root,'managed-settings.json'))return path.join(fixture,'managed-settings.json');
   if(name===dropIns)return path.join(fixture,'managed-settings.d');
   if(path.dirname(name)===dropIns&&name.endsWith('.json'))return path.join(fixture,'managed-settings.d',path.basename(name));
   if(name===root||name.startsWith(root+path.sep))throw Error('Unexpected managed-settings fixture read');
   return file;
  };
  for(const method of ['readFileSync','readdirSync']){
   const read=fs[method];fs[method]=(file,...args)=>read(redirect(file),...args);
  }
  syncBuiltinESMExports();
 }
}
