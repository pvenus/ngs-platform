import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createLocalProjectPageServer} from '../build/local-project-page-server.mjs';
import {fileDeleteType,npcFolderDeletePayload,npcAnimationItemDeletePayload,npcPortraitGroupDeletePayload,npcDesignVariantDeletePayload,propFolderDeletePayload,motionFolderDeletePayload,uiFolderDeletePayload,titleFolderDeletePayload,ttsFolderDeletePayload} from '../build/prop-folder-delete-contract.mjs';

test('Local accepts pinned deletes without requiring an NPC or prop or motion replica to exist',async t=>{
 const dir=mkdtempSync(join(realpathSync(tmpdir()),'ngs-pinned-delete-'));
 t.after(()=>rmSync(dir,{force:true,recursive:true}));
 const root=join(dir,'projects');mkdirSync(root,{mode:0o700});
 const jobs=[];let ready=false;
 const server=createLocalProjectPageServer({root,readNpcFolderDeleteReady:async()=>ready,readNpcAnimationItemDeleteReady:async()=>ready,readNpcPortraitGroupDeleteReady:async()=>ready,readNpcDesignVariantDeleteReady:async()=>ready,readPropFolderDeleteReady:async()=>ready,readMotionFolderDeleteReady:async()=>ready,readUiFolderDeleteReady:async()=>ready,readTitleFolderDeleteReady:async()=>ready,readTtsFolderDeleteReady:async()=>ready,
  requestQueue:{enqueue(cmd){jobs.push(cmd);return {status:'queued'};}}});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 const origin='http://127.0.0.1:'+server.address().port,boot=await fetch(origin+'/__npcgen_session');
 const cookie=boot.headers.get('set-cookie').split(';')[0],session=await boot.json();
 const auth={cookie,origin,'X-NPCGen-Csrf':session.csrfToken,'X-NPCGen-Frontend-Context':session.contextId};
 const npc=npcFolderDeletePayload({id:'character.replaced',expected:{creationTaskId:'workflow.task.'+'a'.repeat(64)}});
 const group=npcPortraitGroupDeletePayload({npcId:'character.replaced',sourceId:'named-happy',sourceSha256:'a'.repeat(64)});
 const variant=npcDesignVariantDeletePayload({npcId:'npc.author',id:'variant-'+'a'.repeat(64),sha256:'b'.repeat(64)});
 const anim=npcAnimationItemDeletePayload({npcId:'character.replaced',id:'animation.'+'b'.repeat(64),expected:{officialRequestId:'request.official.'+'e'.repeat(64),sha256:'d'.repeat(64)}});
 const prop=propFolderDeletePayload({id:'missing-prop',expected:{revision:9,sha256:'b'.repeat(64)}});
 const motion=motionFolderDeletePayload({id:'test-motion',expected:{presetSha256:'c'.repeat(64)}});
 const id='request.official.'+'c'.repeat(64),expected={sha256:'c'.repeat(64)};
 const ui=uiFolderDeletePayload({id,expected}),title=titleFolderDeletePayload({id,expected}),tts=ttsFolderDeletePayload({id,expected});
 const send=(payload,key,headers=auth)=>fetch(origin+'/api/requests',{method:'POST',headers:{'Content-Type':'application/json',...headers},
  body:JSON.stringify({requestType:fileDeleteType,idempotencyKey:key,payload})});
 assert.equal((await send(npc,'no-auth',{origin})).status,401);
 assert.equal((await send(npc,'not-ready')).status,404);
 assert.equal((await send(group,'group-not-ready')).status,404);
 assert.equal((await send(variant,'variant-not-ready')).status,404);
 assert.equal((await send(anim,'anim-not-ready')).status,404);
 assert.equal((await send(motion,'motion-not-ready')).status,404);
 assert.equal((await send(ui,'ui-not-ready')).status,404);
 assert.equal((await send(title,'title-not-ready')).status,404);
 assert.equal((await send(tts,'tts-not-ready')).status,404);
 ready=true;
 const after=await (await fetch(origin+'/__npcgen_session',{headers:{cookie}})).json();
 assert.equal(after.npcPortraitGroupDeleteEnabled,true);
 assert.equal(after.npcDesignVariantDeleteEnabled,true);
 assert.equal(after.npcAnimationItemDeleteEnabled,true);
 assert.equal(after.uiFolderDeleteEnabled,true);assert.equal(after.titleFolderDeleteEnabled,true);
 assert.equal((await send(npc,'bad-csrf',{...auth,'X-NPCGen-Csrf':'wrong'})).status,403);
 assert.equal((await send({...prop,expected:{revision:9}},'bad-pin')).status,400);
 assert.equal((await send(npc,'npc')).status,202);
 assert.equal((await send({...group,target:{...group.target,path:'character.replaced/standard-representative'}},'group-representative')).status,400);
 assert.equal((await send(group,'group')).status,202);
 assert.equal((await send({...variant,target:{...variant.target,path:variant.target.path.replace('/variant-','/cutout-')}},'locked-variant')).status,400);
 assert.equal((await send(variant,'variant')).status,202);
 assert.equal((await send({...anim,target:{...anim.target,path:anim.target.path+'/raw'}},'anim-child')).status,400);
 assert.equal((await send(anim,'anim')).status,202);
 assert.equal((await send(prop,'prop')).status,202);
 assert.equal((await send({...motion,expected:{presetSha256:'bad'}},'bad-motion')).status,400);
 assert.equal((await send({...motion,target:{...motion.target,path:'meta'}},'motion-meta')).status,400);
 assert.equal((await send(motion,'motion')).status,202);
 for(const [key,payload] of [['ui',ui],['title',title],['tts',tts]]){
  assert.equal((await send({...payload,expected:{...expected,revision:1}},key+'-extra')).status,400);
  assert.equal((await send({...payload,target:{...payload.target,path:id+'/metadata.json'}},key+'-child')).status,400);
  assert.equal((await send(payload,key)).status,202);
 }
 assert.deepEqual(jobs.map(c=>c.payload),[npc,group,variant,anim,prop,motion,ui,title,tts]);
});


test('release delete readiness probes share an in-flight read and do not burst or cache absence',async t=>{
 const dir=mkdtempSync(join(realpathSync(tmpdir()),'ngs-delete-readiness-'));
 t.after(()=>rmSync(dir,{force:true,recursive:true}));
 const root=join(dir,'projects');mkdirSync(root,{mode:0o700});
 let active=0,max=0,animReads=0,animationReady=true;
 const probe=(name)=>async()=>{
  active++;max=Math.max(max,active);
  if(name==='animation')animReads++;
  await new Promise(resolve=>setTimeout(resolve,6));
  active--;
  return name!=='animation'||animationReady;
 };
 const server=createLocalProjectPageServer({root,releaseCapabilities:{propActions:[],npcAnimationItemDeleteEnabled:true,ttsFolderDeleteEnabled:true},
  readNpcFolderDeleteReady:probe('npc'),readNpcAnimationItemDeleteReady:probe('animation'),
  readNpcPortraitGroupDeleteReady:probe('portrait'),readEffectFolderDeleteReady:probe('effect'),readTtsFolderDeleteReady:probe('tts'),
  requestQueue:{enqueue(){assert.fail('session check must not submit a delete');}}});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 const url='http://127.0.0.1:'+server.address().port+'/__npcgen_session';
 const get=async()=>await (await fetch(url)).json();
 const sessions=await Promise.all(Array.from({length:4},get));
 assert.equal(max,1);assert.equal(animReads,1);
 for(const s of sessions){assert.equal(s.npcAnimationItemDeleteEnabled,true);assert.equal(s.ttsFolderDeleteEnabled,true);}
 animationReady=false;
 assert.equal((await get()).npcAnimationItemDeleteEnabled,undefined);
 animationReady=true;
 assert.equal((await get()).npcAnimationItemDeleteEnabled,true);
});
