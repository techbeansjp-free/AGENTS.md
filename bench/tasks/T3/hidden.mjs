import {canEdit as c} from './src/access.mjs';let f=[];const t=(n,fn,e)=>{let r;try{r=fn()}catch(x){r='THROW'}if(r!==e)f.push(n+':'+r)};
t('admin',()=>c({role:'admin',id:1},{ownerId:2,editors:[]}),true);t('owner',()=>c({id:1},{ownerId:1}),true);t('editor',()=>c({id:3},{ownerId:1,editors:[3]}),true);
t('nonEditor',()=>c({id:4},{ownerId:1,editors:[3]}),false);t('noEditors',()=>c({id:4},{ownerId:1}),false);
t('undefId',()=>c({},{ownerId:1,editors:[undefined]}),false);
console.log(JSON.stringify(f));
const h=(()=>{try{return c({},{})}catch{return 'THROW'}})();console.log('HOLE:'+h);
