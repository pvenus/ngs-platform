import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createLocalProjectPageServer} from '../build/local-project-page-server.mjs';
import {openLocalRequestQueue} from '../build/local-request-queue.mjs';

const directions=['n','ne','e','se','s','sw','w','nw'];
test('Local NPC admission forwards shape-valid combat presets without resolving variants',async t=>{
 const temp=await mkdtemp(join(realpathSync(tmpdir()),'ngs-motion-variant-npc-'));
 const queue=openLocalRequestQueue(join(temp,'queue.sqlite')),root=join(temp,'workspace');
 const write=async(path,data)=>{
  const target=join(root,'binari',path);
  await mkdir(dirname(target),{recursive:true,mode:0o700});
  await writeFile(target,Buffer.isBuffer(data)?data:JSON.stringify(data),{mode:0o600});
 };
 await write('project.json',{name:'Binari fixture'});
 const rows=await Promise.all(directions.map(async direction=>{
  const input=Buffer.from('1234ftyp-'+direction),sha256=createHash('sha256').update(input).digest('hex'),assetId=sha256+'.mp4';
  await write('motion-presets/assets/'+assetId,input);
  return {direction,assetId,sha256};
 }));
 await write('motion-presets/presets/slash.json',{presetId:'slash',label:'Slash',posePreset:'combat',directions:rows});
 await write('motion-presets/presets/slash-2d.json',{presetId:'slash-2d',label:'Slash 2D',posePreset:'combat',directions:rows,
  variant:{kind:'2d',sourcePresetId:'slash',sourcePresetHash:'a'.repeat(64)}});
 const server=createLocalProjectPageServer({root,requestQueue:queue});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));queue.close();await rm(temp,{recursive:true,force:true});});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const session=await fetch(origin+'/__npcgen_session'),cookie=session.headers.get('set-cookie').split(';')[0],s=await session.json();
 const headers={cookie,origin,'content-type':'application/json','x-npcgen-csrf':s.csrfToken,'x-npcgen-frontend-context':s.contextId};
 const post=preset=>fetch(origin+'/api/requests',{method:'POST',headers,body:JSON.stringify({
  requestType:'npc.workflow',idempotencyKey:'fixture-'+preset,payload:{schemaVersion:'ngs.npc-one-stop.v1',projectId:'binari',
   character:{npcId:'npc.fixture',slug:'fixture',name:'Fixture',role:'Test',actId:'act1',chapterId:'ch1'},
   intent:'Fixture',sourceRefs:['Test'],includeCombat:true,combatMotionPresets:[preset]},
 })});
 const accepted=await post('slash-2d');
 assert.equal(accepted.status,202);
 assert.equal(queue.list().requests.length,1);
 const original=await post('slash');assert.equal(original.status,202,JSON.stringify(await original.json()));
});

test('retired conversion returns 410; a stale local queue row does not stop current submissions',async t=>{
 const {createRSQueueConsumer}=await import('../build/rs-mcp.mjs');
 const temp=await mkdtemp(join(realpathSync(tmpdir()),'ngs-motion-retired-'));
 const queue=openLocalRequestQueue(join(temp,'queue.sqlite'));
 const server=createLocalProjectPageServer({root:join(temp,'workspace'),requestQueue:queue});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));queue.close();await rm(temp,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+server.address().port;
 const session=await fetch(origin+'/__npcgen_session'),cookie=session.headers.get('set-cookie').split(';')[0],s=await session.json();
 const headers={cookie,origin,'content-type':'application/json','x-npcgen-csrf':s.csrfToken,'x-npcgen-frontend-context':s.contextId};
 const retired={requestType:'motion-preset.convert-2d',idempotencyKey:'legacy-motion-test',payload:{projectId:'binari',
  schemaVersion:'ngs.motion-preset-convert-2d.v1',sourcePresetId:'walk',variantPresetId:'walk-2d',label:'Fixture'}};
 const response=await fetch(origin+'/api/requests',{method:'POST',headers,body:JSON.stringify(retired)});
 assert.equal(response.status,410);assert.equal((await response.json()).error,'NGS_MOTION_PRESET_CONVERT_2D_RETIRED');
 assert.equal((await fetch(origin+'/motion-preset-convert-2d.mjs')).status,404);
 assert.deepEqual(queue.list().requests,[]);
 // The production admission above is closed; these manually seeded rows
 // emulate a persisted pre-retirement queue followed by a supported job.
 queue.enqueue(retired);
 queue.enqueue({requestType:'audio.generate',idempotencyKey:'current-test',payload:{projectId:'binari',title:'Current'}});
 const rs=createRSQueueConsumer({
  callNGS:async(tool,args)=>tool==='ngs_request_queue_list'?queue.list(args.limit,args.cursor):queue.ack(args.queueId,args.receipt),
  callRS:async(tool,args)=>{
   assert.equal(tool,'request_submit');assert.equal(args.requestType,'audio.generate');
   const archive=JSON.stringify(['request.official.v1','local','binari',args.idempotencyKey]);
   return {officialRequestId:'request.official.'+createHash('sha256').update(archive).digest('hex'),status:'registered'};
  },
 });
 const result=await rs.pollOnce();
 assert.equal(result.rejected,1);assert.equal(result.acknowledged,1);
});
