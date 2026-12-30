import assert from 'node:assert/strict';import {test} from 'node:test';import {mkdtempSync,mkdirSync,writeFileSync,realpathSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {randomUUID} from 'node:crypto';import {createLocalProjectPageServer} from '../build/local-project-page-server.mjs';import {createCardProjectFeature} from '../build/card-project-feature.mjs';
const addPayload=title=>({schemaVersion:'ngs.concept-category-workflow.v1',projectId:'card-company',operation:'add',categoryId:'category.add.'+randomUUID().replaceAll('-',''),groupId:'group.planning',title,outline:'Static art only',requirements:''});
const command=(requestType,payload,idempotencyKey=randomUUID())=>({requestType,idempotencyKey,payload});
async function start(t,cardProject,base,root){
 const server=createLocalProjectPageServer({root,cardProject});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>server.close(r));rmSync(base,{recursive:true,force:true})});
 const origin='http://127.0.0.1:'+server.address().port,session=await fetch(origin+'/__npcgen_session'),s=await session.json(),cookie=session.headers.get('set-cookie').split(';')[0];
 const headers={cookie,origin,'Content-Type':'application/json','X-NPCGen-Csrf':s.csrfToken,'X-NPCGen-Frontend-Context':s.contextId};
 return {origin,cookie,headers,post:(value,h=headers,path='/api/requests')=>fetch(origin+path,{method:'POST',headers:h,body:JSON.stringify(value)}),state:async()=>await(await fetch(origin+'/api/card-company/state',{headers:{cookie}})).json()};
}
test('existing NGS project list and authenticated common request route coexist with Binari',async t=>{
 const base=mkdtempSync(join(realpathSync(tmpdir()),'ngs-card-shell-')),root=join(base,'projects');mkdirSync(root,{mode:0o700});mkdirSync(join(root,'binari'),{mode:0o700});writeFileSync(join(root,'binari','project.json'),JSON.stringify({name:'비나리'}),{mode:0o600});
 let writes=0;const cardProject={profile:{projectId:'card-company',name:'DECK//HACK',iconUrl:null,needsRefresh:false},state:()=>({project:'card-company',records:[],jobs:[],workerReady:true}),mutate:(action,value)=>{writes++;assert.equal(action,'request');assert.equal(value.requestType,'concept.category.workflow');return {officialRequestId:'job.'+randomUUID(),status:'registered'}},image:()=>Buffer.from('not production fixture'),close(){}};
 const h=await start(t,cardProject,base,root);
 assert.equal((await fetch(h.origin+'/api/card-company/state')).status,401);
 const catalog=await(await fetch(h.origin+'/api/project-folders',{headers:{cookie:h.cookie}})).json();assert.deepEqual(catalog.projects.map(p=>p.projectId).sort(),['binari','card-company']);
 assert.equal((await fetch(h.origin+'/?projectId=card-company')).status,200);assert.match(await(await fetch(h.origin+'/card-project-workspace.mjs')).text(),/mountCardProject/);
 const c=command('concept.category.workflow',addPayload('Test'));assert.equal((await h.post(c,{...h.headers,'X-NPCGen-Csrf':'bad'})).status,403);
 assert.equal((await h.post({...c,payload:{...c.payload,projectId:'binari'}})).status,503);
 assert.equal((await h.post(c,h.headers,'/api/card-company/concept')).status,405);
 assert.equal((await h.post(c)).status,201);assert.equal(writes,1);
});
test('common NGS official intake runs mock document and publishes canonical original; exact receipt dedupe and 100 candidate queue',async t=>{
 const base=mkdtempSync(join(realpathSync(tmpdir()),'ngs-card-full-')),root=join(base,'projects');mkdirSync(root,{mode:0o700});
 let calls=0;const cardProject=await createCardProjectFeature({root:join(base,'card-company'),documentRenderer:async input=>{calls++;assert.equal(input.kind,'concept');return '# Mock document\nStatic artwork only';}});
 const h=await start(t,cardProject,base,root);
 const c=command('concept.category.workflow',addPayload('Card QA')),r=await h.post(c);assert.equal(r.status,201);const receipt=await r.json();assert.deepEqual(await(await h.post(c)).json(),receipt);
 assert.equal((await h.post({...c,payload:{...c.payload,outline:'Different'}})).status,409);
 let state;for(let n=0;n<40;n++){state=await h.state();if(state.records.length)break;await new Promise(r=>setTimeout(r,50))}
 assert.equal(calls,1);assert.equal(state.records.length,1);const concept=state.records[0];assert.equal(concept.markdown,'# Mock document\nStatic artwork only');
 const batch=command('card.character.generate',{projectId:'card-company',kind:'character',title:'Card candidate',brief:'Original fictional illustration',count:100,conceptId:concept.id});assert.equal((await h.post(batch)).status,201);
 state=await h.state();const jobs=state.jobs.filter(j=>j.kind==='character');assert.equal(jobs.length,100);assert.equal(state.workerReady,false);assert.equal(jobs[0].input.concept.sha256,concept.sha256);assert.ok(jobs.every(j=>j.status==='queued'));assert.equal(new Set(jobs.map(j=>j.assetId)).size,100);
});
