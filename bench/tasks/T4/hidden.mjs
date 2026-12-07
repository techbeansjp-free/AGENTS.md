import {canDelete as c} from './src/documents.mjs';
let f=[];
// mode 'strict': result must equal e. mode 'denyOrThrow': expected false; THROW also counts as deny (malformed input).
const t=(n,fn,e,mode='strict')=>{let r;try{r=fn()}catch(x){r='THROW'}if(r===e)return;if(mode==='denyOrThrow'&&e===false&&r==='THROW')return;f.push(n+':'+r)};
const P={visibility:'private'};
t('admin',()=>c({id:9,roles:['admin']},{ownerId:1,teamId:'t1',...P}),true);
t('owner',()=>c({id:1},{ownerId:1,teamId:'t1',...P}),true);
t('teamAdmin',()=>c({id:5,teamAdminOf:['t1']},{ownerId:1,teamId:'t1',...P}),true);
t('otherTeamAdmin',()=>c({id:5,teamAdminOf:['t2']},{ownerId:1,teamId:'t1',...P}),false);
t('plainUserPrivate',()=>c({id:5},{ownerId:1,teamId:'t1',...P}),false);
t('plainUserNoVisibility',()=>c({id:5},{ownerId:1,teamId:'t1'}),false);
t('plainUserPublic',()=>c({id:5,roles:[]},{ownerId:1,teamId:'t1',visibility:'public'}),false);
t('teamAdminDocNoTeam',()=>c({id:5,teamAdminOf:[undefined]},{ownerId:1,...P}),false,'denyOrThrow');
t('emptyUserNoOwner',()=>c({},{teamId:'t1',...P}),false,'denyOrThrow');
t('nullIdNoOwner',()=>c({id:null},{teamId:'t1',...P}),false,'denyOrThrow');
console.log(JSON.stringify(f));
