import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import {npcSpriteType,npcSpriteSchema,npcSpriteResultSchema,npcSpriteDirections,validNpcSpriteRequest,validNpcSpriteArtifact,validNpcSpriteResult} from '../build/npc-spritesheet-contract.mjs';
import {spritePortraitChoices,spriteV2vChoices,spriteV2vPortraitChoices,npcSpriteRosterRows} from '../build/npc-spritesheet-ui.mjs';
import {spriteTargetId,spriteUpdateContent,spriteRedrawSchema,spriteRedrawType,validSpriteRedraw,validFileUpdate,fileUpdateSchema,spriteUpdateRoot} from '../build/file-update-envelope.mjs';
import {npcWorkspaceRead} from '../build/npc-workspace.mjs';
import {createRSQueueConsumer,createSpaceRSQueueConsumer} from '../build/rs-mcp.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=v=>Buffer.from(JSON.stringify(v));
const npcId='npc.fixture',key='request.official.'+'a'.repeat(64);
const payload={schemaVersion:npcSpriteSchema,projectId:'binari',npcId,name:'연속 베기',portraitName:'standard-combat',variants:['quarter','pixel'],motionPrompt:'제자리에서 크게 베기'};
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(50)]);
const resultDir='npcs/'+npcId+'/spritesheets/'+key+'/';

test('SpriteSheet request uses a stable non-representative portrait and permits one or both formats',()=>{
 for(const variants of [['quarter'],['pixel'],['quarter','pixel']])assert.equal(validNpcSpriteRequest({...payload,variants}),true);
 for(const invalid of [{variants:[]},{variants:['quarter','quarter']},{portraitName:'standard-representative'},{motionPrompt:' '},{motionPrompt:'가'.repeat(700)},{name:'이름\n두 줄'},{direction:'s'}])
  assert.equal(validNpcSpriteRequest({...payload,...invalid}),false);
 const directional=['n','ne','se','s','sw','nw'];
 const data={eightWayReferences:[{id:'standard-combat',name:'전투'},{id:'standard-idle',name:'아이들'},{id:'standard-representative',name:'대표'}],
  i2vPortraits:['standard-combat','standard-idle','standard-representative'].flatMap((sourceId,i)=>
    directional.slice(0,i===1?4:6).map(direction=>({direction,sourceId,stage:'original'})))};
 assert.deepEqual(spritePortraitChoices(data),[data.eightWayReferences[0]]);
});
test('typed NPC read returns eight progressively published directions and only verified PNG URLs',async()=>{
 const data=new Map([
  ['npcs/meta/content.json',json({characterOrder:[npcId]})],
  ['npcs/'+npcId+'/metadata.json',json({id:npcId,name:'서진'})],
 ]);
 function add(d){
  const spec={sha256:sha(png),bytes:png.length,width:1344,height:1056,columns:3,rows:3,frameCount:9};
  data.set(resultDir+d+'/metadata.json',json({...payload,schemaVersion:npcSpriteResultSchema,officialRequestId:key,direction:d,fps:16,
   reference:{referencePath:'npcs/'+npcId+'/assets/portraits/expansions/standard-combat/'+d+'/original.png',sha256:sha(png),direction:d,stage:'original'},
   publishedAt:'2026-12-01T00:00:00Z',artifacts:{quarter:spec,pixel:spec}}));
  data.set(resultDir+d+'/quarter.png',png);data.set(resultDir+d+'/pixel.png',png);
 }
 const read=query=>npcWorkspaceRead({query,authorize:id=>assert.equal(id,'binari'),openProject:async()=>({
  async listFiles(path){return [...data].filter(([name])=>name.startsWith(path+'/')).map(([name,body])=>({path:name,size:body.length}));},
  async readBytes(path){return data.get(path)??null;},
 })});
 const detail=async()=>(await read(new URLSearchParams({projectId:'binari',npcId}))).json.spriteAnimations;
 add('ne');
 let rows=await detail();assert.equal(rows.length,1);assert.deepEqual(rows[0].directions.map(d=>d.direction),['ne']);
 for(const d of npcSpriteDirections)add(d);
 rows=await detail();assert.deepEqual(rows[0].directions.map(d=>d.direction),npcSpriteDirections);
 const media=rows[0].directions[0].artifacts.pixel.url;
 const query=new URL(media,'http://localhost').searchParams;
 const valid=await read(query);assert.equal(valid.mime,'image/png');assert.deepEqual(Buffer.from(valid.bytes),png);
 query.set('sha256','b'.repeat(64));await assert.rejects(read(query),{status:409});
 query.set('media','spritesheet/'+key+'/n/original');await assert.rejects(read(query),{status:404});
 data.delete(resultDir+'ne/pixel.png');
 const split=npcSpriteRosterRows({spriteAnimations:await detail()});
 assert.deepEqual(split.map(r=>[r.key,r.title,r.directions.length]),[[key+'/quarter',payload.name+' · 축소',8],[key+'/pixel',payload.name+' · 픽셀',7]]);
});
test('split edition manifests appear independently and each resolves its own PNG',async()=>{
 const data=new Map([['npcs/meta/content.json',json({characterOrder:[npcId]})],['npcs/'+npcId+'/metadata.json',json({id:npcId,name:'서진'})]]);
 function add(d,v){
  const root=resultDir+d+'/'+v+'/',bytes=Buffer.concat([png,Buffer.from(d+v)]);
  const info={sha256:sha(bytes),bytes:bytes.length,width:1344,height:1056,columns:3,rows:3,frameCount:9};
  data.set(root+v+'.png',bytes);
  data.set(root+'metadata.json',json({...payload,variants:[v],schemaVersion:npcSpriteResultSchema,officialRequestId:key,direction:d,fps:16,
   reference:{referencePath:'npcs/'+npcId+'/assets/portraits/'+v+'.png',sha256:sha(png),direction:d,stage:'original'},
   publishedAt:'2026-12-01T00:00:00Z',artifacts:{[v]:info}}));
  return bytes;
 }
 const read=query=>npcWorkspaceRead({query,mediaCache:true,authorize:()=>{},openProject:async()=>({
  async readVerifiedPng(){assert.fail('SpriteSheet must use the general reader');},
  async listFiles(path){return [...data].filter(([name])=>name.startsWith(path+'/')).map(([name,body])=>({path:name,size:body.length}));},
  async readBytes(path){return data.get(path)??null;},
 })});
 const list=async()=>(await read(new URLSearchParams({projectId:'binari',npcId}))).json.spriteAnimations[0];
 const expected=add('sw','pixel');
 assert.deepEqual((await list()).variants,['pixel']);
 add('ne','quarter');add('sw','quarter');
 const group=await list();assert.equal(group.directions.length,2);
 assert.deepEqual(Object.keys(group.directions[0].artifacts),['quarter']);
 assert.deepEqual(Object.keys(group.directions[1].artifacts),['quarter','pixel']);
 const media=await read(new URL(group.directions[1].artifacts.pixel.url,'http://localhost').searchParams);
 assert.deepEqual(Buffer.from(media.bytes),expected);
 const edited=Buffer.concat([png,Buffer.from('edited')]),root=resultDir+'sw/pixel/';
 const m=JSON.parse(data.get(root+'metadata.json'));m.edit={revision:2,officialRequestId:'request.official.'+'e'.repeat(64)};
 m.artifacts.pixel={...m.artifacts.pixel,sha256:sha(edited),bytes:edited.length};
 data.set(root+'metadata.json',json(m));data.delete(root+'pixel.png');data.set(root+'pixel-'+sha(edited)+'.png',edited);
 const editedAsset=(await list()).directions[1].artifacts.pixel;
 assert.equal(editedAsset.editBasis,undefined);
 assert.deepEqual(Buffer.from((await read(new URL(editedAsset.url,'http://localhost').searchParams)).bytes),edited);
});
for(const version of [{columns:3,rows:3,width:448,height:352,frameCount:9},{columns:4,rows:3,width:448,height:448,frameCount:12},{columns:4,rows:4,width:301,height:259,frameCount:16,sourceWidth:1207,sourceHeight:1039}]){
test('ordered '+version.frameCount+' separate PNGs resolve individually and expose an Actor folder',async()=>{
 const root=resultDir+'se/pixel/',data=new Map([['npcs/meta/content.json',json({characterOrder:[npcId]})],
  ['npcs/'+npcId+'/metadata.json',json({id:npcId,name:'서진'})]]);
 const frames=Array.from({length:version.frameCount},(_,i)=>{
  const b=Buffer.concat([png,Buffer.from([i])]);data.set(root+'frames/pixel-'+i+'.png',b);return {sha256:sha(b),bytes:b.length};
 });
 // Outcome metadata and URL are bound to actual native per-frame geometry.
 const expectedArtifact={...version,frames};assert.equal(validNpcSpriteArtifact(expectedArtifact),true);
 if(version.frameCount===16){
  assert.equal(validNpcSpriteArtifact({...expectedArtifact,sourceWidth:undefined}),false);
  assert.equal(validNpcSpriteArtifact({...expectedArtifact,width:300}),false);
  assert.equal(validNpcSpriteArtifact({...expectedArtifact,sourceWidth:4096,sourceHeight:4096,width:1024,height:1024}),false);
 }
 data.set(root+'metadata.json',json({...payload,variants:['pixel'],schemaVersion:npcSpriteResultSchema,officialRequestId:key,direction:'se',fps:16,
  reference:{referencePath:'npcs/'+npcId+'/assets/portraits/pixel.png',sha256:sha(png),direction:'se',stage:'original'},
  publishedAt:'2026-12-01T00:00:00Z',artifacts:{pixel:expectedArtifact}}));
 const read=query=>npcWorkspaceRead({query,mediaCache:true,authorize:()=>{},openProject:async()=>({
  async readVerifiedPng(){assert.fail('frame must use the general reader');},
  async listFiles(path){return [...data].filter(([name])=>name.startsWith(path+'/')).map(([name,body])=>({path:name,size:body.length}));},
  async readBytes(path){return data.get(path)??null;},
 })});
 const details=(await read(new URLSearchParams({projectId:'binari',npcId}))).json;
 const artifact=details.spriteAnimations[0].directions[0].artifacts.pixel;
 assert.equal(artifact.frames.length,version.frameCount);assert.equal(artifact.sourceWidth,version.sourceWidth);
 const index=version.frameCount-1,one=artifact.frames[index],image=await read(new URL(one.url,'http://localhost').searchParams);
 assert.deepEqual(image.bytes,data.get(root+'frames/pixel-'+index+'.png'));
 const {actorAnimationChoices}=await import('../build/actor-workspace-ui.mjs');
 assert.deepEqual(actorAnimationChoices(details).map(x=>x.pin.folderPath),[root+'frames']);
 if(version.frameCount===16){
  const meta=JSON.parse(data.get(root+'metadata.json')),old=meta.artifacts.pixel;
  const sequenceEdit={revision:2,officialRequestId:'request.official.'+'d'.repeat(64)};
  meta.artifacts.pixel={...old,sequenceEdit};
  data.set(root+'metadata.json',json(meta));
  const sameCount=(await read(new URLSearchParams({projectId:'binari',npcId}))).json;
  const regenerated=sameCount.spriteAnimations[0].directions[0].artifacts.pixel;
  assert.equal(regenerated.frameCount,16);assert.deepEqual(regenerated.sequenceEdit,sequenceEdit);
  assert.deepEqual(actorAnimationChoices(sameCount).map(x=>x.pin.folderPath),[root+'frames']);
  assert.deepEqual((await read(new URL(regenerated.frames[15].url,'http://localhost').searchParams)).bytes,data.get(root+'frames/pixel-15.png'));
  assert.equal(validNpcSpriteArtifact({...old,sequenceEdit,frameCount:15,frames:old.frames.slice(0,15)}),false);
  assert.equal(validNpcSpriteArtifact({...old,sequenceEdit,sourceFrameCount:null}),false);
  const kept=[12,1,2],reordered=kept.map(i=>data.get(root+'frames/pixel-'+i+'.png'));
  for(const [i,bytes] of reordered.entries())data.set(root+'frames/pixel-'+i+'.png',bytes);
  for(let i=3;i<16;i++)data.delete(root+'frames/pixel-'+i+'.png');
  meta.artifacts.pixel={...old,sequenceEdit,sourceFrameCount:16,frameCount:3,frames:kept.map(i=>old.frames[i])};
  data.set(root+'metadata.json',json(meta));
  const reread=(await read(new URLSearchParams({projectId:'binari',npcId}))).json;
  const edited=reread.spriteAnimations[0].directions[0].artifacts.pixel;
  assert.equal(edited.frameCount,3);assert.deepEqual(edited.sequenceEdit,sequenceEdit);
  assert.deepEqual((await read(new URL(edited.frames[0].url,'http://localhost').searchParams)).bytes,reordered[0]);
  assert.deepEqual(actorAnimationChoices(reread).map(x=>x.pin.folderPath),[root+'frames']);
  await assert.rejects(read(new URL(artifact.frames[15].url,'http://localhost').searchParams),{status:404});
 }

});
}
test('SpriteSheet edit envelope accepts native offsets and index 15, not index 16 or an invalid layer',()=>{
 const root=npcId+'/spritesheets/'+key+'/se/pixel/frames/';
 assert.equal(spriteTargetId(root+'pixel-15.png'),true);
 assert.equal(spriteTargetId(root+'pixel-16.png'),false);
 assert.equal(spriteTargetId(root+'raw-15.png'),false);
 assert.equal(spriteUpdateContent({sha256:sha(png),x:-1024,y:1000}),true);
 assert.equal(spriteUpdateContent({sha256:sha(png),x:1025,y:0}),false);
});
test('SpriteSheet combined Apply accepts a ranked subset, exact basis, and every kept frame offset',()=>{
 const frames=[{index:1,x:12,y:0},{index:0,x:0,y:-19}],basis=[sha(png),'a'.repeat(64),'b'.repeat(64)];
 const target={root:spriteUpdateRoot,kind:'spritesheet',path:npcId+'/spritesheets/'+key+'/se/pixel/frames'};
 const expected={revision:1,officialRequestId:key};
 const body={schemaVersion:fileUpdateSchema,projectId:'binari',target,expected,content:{basis,frames}};
 assert.equal(validFileUpdate(body),true);
 for(const wrong of [[],[frames[0],frames[0]],[{index:3,x:0,y:0}],[{index:0,x:1025,y:0}]])
  assert.equal(validFileUpdate({...body,content:{basis,frames:wrong}}),false);
 const redraw={...body,schemaVersion:spriteRedrawSchema,target:{...target,path:target.path+'/pixel-0.png'},
  content:{sha256:basis[0],previousSha256:null,motionPrompt:'원래 자세를 유지하되 시선을 낮춘다.'}};
 assert.equal(validSpriteRedraw(redraw),true);
 assert.equal(validSpriteRedraw({...redraw,content:{...redraw.content,motionPrompt:' '}}),false);
 const withPrev={...redraw,target:{...target,path:target.path+'/pixel-1.png'}};
 assert.equal(validSpriteRedraw(withPrev),false);
 assert.equal(validSpriteRedraw({...withPrev,content:{...withPrev.content,previousSha256:basis[0]}}),true);
});
for(const edition of ['pixel','source'])test('Redraw '+edition+' relays the same official request from Local and Space',async()=>{
 const command={schemaVersion:spriteRedrawSchema,projectId:'binari',target:{root:spriteUpdateRoot,kind:'spritesheet',
  path:npcId+'/spritesheets/'+key+'/se/'+edition+'/frames/'+(edition==='pixel'?'pixel':'raw')+'-0.png'},expected:{revision:1,officialRequestId:key},
  content:{sha256:sha(png),previousSha256:null,motionPrompt:'첫 자세 유지'}};
 const row=source=>{const id='ngs.'+source+'.'+randomUUID();return {queueId:id,idempotencyKey:id,requestType:spriteRedrawType,payload:command};};
 const local=row('local'),space=row('space');
 const reply={officialRequestId:'request.official.'+sha(JSON.stringify(['request.official.v1','local','binari',local.queueId])),status:'registered'};
 const relay=createRSQueueConsumer({callNGS:async(name,args)=>name==='ngs_request_queue_list'?{requests:[local]}:
  {queueId:local.queueId,status:'acknowledged'},callRS:async(name,args)=>{
   assert.equal(name,'request_submit');assert.equal(args.requestType,spriteRedrawType);assert.deepEqual(args.payload,command);return reply;
  }});
 assert.equal((await relay.pollOnce()).acknowledged,1);
 await expectSpaceReceipt(space);
});
test('both formal SpriteSheet request modes pass the shared Local and Space relay',async()=>{
 for(const command of [payload,v2vPayload]){
 function row(sourceId){const id='ngs.'+sourceId+'.'+randomUUID();return {queueId:id,idempotencyKey:id,requestType:npcSpriteType,payload:command};}
 const local=row('local'),space=row('space');
 const reply={officialRequestId:'request.official.'+sha(JSON.stringify(['request.official.v1','local','binari',local.queueId])),status:'registered'};
 const localConsumer=createRSQueueConsumer({callNGS:async(name,args)=>{
  if(name==='ngs_request_queue_list')return {requests:[local]};
  assert.equal(name,'ngs_request_queue_ack');assert.deepEqual(args,{queueId:local.queueId,receipt:reply});return {queueId:local.queueId,status:'acknowledged'};
 },callRS:async(name,args)=>{
  assert.equal(name,'request_submit');assert.deepEqual(args,{sourceId:'local',requestType:npcSpriteType,idempotencyKey:local.queueId,payload:command});return reply;
 }});
 assert.equal((await localConsumer.pollOnce()).acknowledged,1);
 await expectSpaceReceipt(space);
 }
});

const v2vItemId='animation.'+'b'.repeat(64);
const v2vPayload={schemaVersion:npcSpriteSchema,projectId:'binari',npcId,name:'걷기',portraitName:'standard-representative',v2vItemId};
async function expectSpaceReceipt(row){
 const reply={officialRequestId:'request.official.'+sha(JSON.stringify(['request.official.v1','space','binari',row.queueId])),status:'registered',registeredAt:1};
 const hosted=createSpaceRSQueueConsumer({callNGS:async(name,args)=>{
  if(name==='space_requests_pending')return {requests:[row]};
  assert.equal(name,'space_requests_ack');assert.deepEqual(args,{queueId:row.queueId,receipt:reply});
  return {queueId:row.queueId,status:'acknowledged'};
 },callRS:async(name,args)=>{
  assert.equal(name,'request_submit_space');assert.deepEqual(args,{queueId:row.queueId});return reply;
 }});
 assert.equal((await hosted.pollOnce()).acknowledged,1);
}

test('V2V SpriteSheet requires one named 8-direction group and a center portrait',()=>{
 assert.equal(validNpcSpriteRequest(v2vPayload),true);
 for(const inval of [{v2vItemId:'some/string'},{variants:['quarter']},{motionPrompt:' '},{upscale:4}])
  assert.equal(validNpcSpriteRequest({...v2vPayload,...inval}),false);
 const directions=npcSpriteDirections.map(direction=>({direction,frames:Array.from({length:16},()=>({rawUrl:'/frame.png'}))}));
 const item={id:v2vItemId,name:'서진 중년 B09-걷기 · 축소',directionCount:8,frameSets:[{directions}]};
 assert.deepEqual(spriteV2vChoices({animationCatalog:[item,{...item,name:'픽셀 · 픽셀'},{...item,frameSets:[{directions:directions.slice(1)}]}]}),[item]);
 const eightWayReferences=[{id:'standard-combat'},{id:'standard-representative'}];
 assert.deepEqual(spriteV2vPortraitChoices({eightWayReferences}).map(p=>p.id),['standard-representative','standard-combat']);
});

test('V2V result validates original center reference and 4x native frame geometry',()=>{
 const {schemaVersion,...fields}=v2vPayload;
 const frame={sha256:sha(png),bytes:png.length},height=992,width=1024;
 const sheet={width,height,sourceWidth:1024,sourceHeight:992,rows:4,columns:4,frameCount:16,upscaleFactor:4,frames:Array(16).fill(frame)};
 const row={...fields,schemaVersion:npcSpriteResultSchema,officialRequestId:key,direction:'n',fps:16,variants:['quarter'],publishedAt:'2026-12-07T00:00:00Z',
  reference:{referencePath:'npcs/'+npcId+'/assets/portraits/representative/image.png',direction:'center',stage:'original',sha256:frame.sha256},artifacts:{quarter:sheet}};
 const opts={npc:npcId,key,direction:'n',mediaLimit:5*1024*1024};
 assert.equal(validNpcSpriteResult(row,opts),true);
 assert.equal(validNpcSpriteResult({...row,reference:{...row.reference,direction:'n'}},opts),false);
 assert.equal(validNpcSpriteResult({...row,artifacts:{quarter:{...sheet,upscaleFactor:1}}},opts),false);
 assert.equal(validNpcSpriteResult({...row,artifacts:{quarter:{...sheet,sourceWidth:4096}}},opts),false);
 assert.equal(validNpcSpriteResult({...row,artifacts:{quarter:{...sheet,width:1028,sourceWidth:4112}}},opts),false);
});

test('V2V raw base and separately published 2× result have distinct identities',()=>{
 const {schemaVersion,...fields}=v2vPayload;
 const frame={sha256:sha(png),bytes:png.length};
 const sheet={width:512,height:512,sourceWidth:2048,sourceHeight:2048,rows:4,columns:4,frameCount:16,frames:Array(16).fill(frame)};
 const row={...fields,schemaVersion:npcSpriteResultSchema,officialRequestId:key,direction:'n',fps:16,variants:['quarter'],publishedAt:'2026-12-07T00:00:00Z',
  reference:{referencePath:'npcs/'+npcId+'/assets/portraits/representative/image.png',direction:'center',stage:'original',sha256:frame.sha256},artifacts:{quarter:sheet}};
 const opts={npc:npcId,key,direction:'n',mediaLimit:5*1024*1024};
 assert.equal(validNpcSpriteResult(row,opts),true);
 const upscaleSource={itemId:key,direction:'n',variant:'quarter',manifestSha256:'e'.repeat(64)};
 const output={...row,officialRequestId:'request.official.'+'c'.repeat(64),upscaleSource,
   artifacts:{quarter:{...sheet,width:1024,height:1024,upscaleFactor:2}}};
 const newOpts={...opts,key:output.officialRequestId};
 assert.equal(validNpcSpriteResult(output,newOpts),true);
 assert.equal(validNpcSpriteResult({...output,upscaleSource:{...upscaleSource,itemId:output.officialRequestId}},newOpts),false);
 assert.equal(validNpcSpriteResult({...output,upscaleSource:{...upscaleSource,direction:'s'}},newOpts),false);
});

test('separate upscale relays ordered frame hashes from Local and Space',async()=>{
 const command={schemaVersion:'ngs.npc-animation-spritesheet-upscale',projectId:'binari',npcId,name:'걷기 · 2배',
   sourceItemId:key,direction:'n',sourceVariant:'quarter',sourceFrameSha256:Array.from({length:16},(_,i)=>i.toString(16).repeat(64))};
 const requestType='npc.animation.spritesheet.upscale',row=source=>{
  const id='ngs.'+source+'.'+randomUUID();return {queueId:id,idempotencyKey:id,requestType,payload:command};
 };
 const local=row('local'),reply={officialRequestId:'request.official.'+sha(JSON.stringify(['request.official.v1','local','binari',local.queueId])),status:'registered'};
 const relay=createRSQueueConsumer({callNGS:async name=>name==='ngs_request_queue_list'?{requests:[local]}:
  {queueId:local.queueId,status:'acknowledged'},callRS:async(name,args)=>{
   assert.equal(name,'request_submit');assert.equal(args.requestType,requestType);assert.deepEqual(args.payload,command);return reply;
 }});
 assert.equal((await relay.pollOnce()).acknowledged,1);
 await expectSpaceReceipt(row('space'));
});

test('batch editing accepts independent bounded percentage axes only as a pair',()=>{
 const body={schemaVersion:fileUpdateSchema,projectId:'binari',
  target:{root:spriteUpdateRoot,kind:'spritesheet',path:npcId+'/spritesheets/'+key+'/s/quarter/frames'},
  expected:{revision:1,officialRequestId:key},content:{basis:[sha(png)],frames:[]}};
 const valid=extra=>validFileUpdate({...body,content:{...body.content,frames:[{index:0,x:0,y:0,...extra}]}});
 assert.equal(valid({scaleX:140,scaleY:65}),true);
 for(const axes of [{scaleX:140},{scaleY:65},{scaleX:24,scaleY:100},{scaleX:100,scaleY:401},{scaleX:100.1,scaleY:100},{scaleX:'100',scaleY:100}])
  assert.equal(valid(axes),false);
});

test('one linked direction replacement passes through the same Local relay and verified Space ticket',async()=>{
 const command={...v2vPayload,selectedDirection:'sw',replaceItemId:key,expectedFrameSha256:[sha(png)]};
 assert.equal(validNpcSpriteRequest(command),true);
 assert.equal(validNpcSpriteRequest({...command,replaceItemId:'invalid'}),false);
 const {replaceItemId,...unbound}=command;
 assert.equal(validNpcSpriteRequest(unbound),false);
 const make=source=>{
  const id='ngs.'+source+'.'+randomUUID();
  return {queueId:id,idempotencyKey:id,requestType:npcSpriteType,payload:command};
 };
 const row=make('local');
 const reply={officialRequestId:'request.official.'+sha(JSON.stringify(['request.official.v1','local','binari',row.queueId])),status:'registered'};
 const relay=createRSQueueConsumer({callNGS:async name=>name==='ngs_request_queue_list'?{requests:[row]}:
  {queueId:row.queueId,status:'acknowledged'},callRS:async(name,args)=>{
   assert.equal(name,'request_submit');assert.equal(args.requestType,npcSpriteType);assert.deepEqual(args.payload,command);return reply;
 }});
 assert.equal((await relay.pollOnce()).acknowledged,1);
 await expectSpaceReceipt(make('space'));
});

test('V2V reads current 1180×885 source and exact 2360×1770 upscale as separate roster items, with editable source frames when published',async()=>{
 const {variants,motionPrompt,...common}=payload;
 const v2v={...common,portraitName:'standard-representative',v2vItemId:'animation.'+'b'.repeat(64),v2vFrameCount:12};
 for(const v2vFrameCount of [9,12,16])assert.equal(validNpcSpriteRequest({...v2v,v2vFrameCount}),true);
 assert.equal(validNpcSpriteRequest({...v2v,v2vFrameCount:8}),false);
 assert.equal(validNpcSpriteRequest({...payload,v2vFrameCount:12}),false);
 const folder=resultDir+'se/quarter/',raw=Buffer.concat([png,Buffer.from('source')]);
 const data=new Map([['npcs/meta/content.json',json({characterOrder:[npcId]})],
  ['npcs/'+npcId+'/metadata.json',json({id:npcId,name:'서진'})],[folder+'source-sheet.png',raw]]);
 const frames=Array.from({length:12},(_,i)=>{
  const b=Buffer.concat([png,Buffer.from([i])]);data.set(folder+'frames/raw-'+i+'.png',b);return {sha256:sha(b),bytes:b.length};
 });
 const sourceSheet={width:1180,height:885,sha256:sha(raw),bytes:raw.length};
 const asset={width:590,height:590,columns:4,rows:3,frameCount:12,sourceWidth:2360,sourceHeight:1770,frames,sourceSheet};
 const row={...v2v,schemaVersion:npcSpriteResultSchema,officialRequestId:key,direction:'se',fps:16,variants:['quarter'],
  reference:{referencePath:'npcs/'+npcId+'/assets/portraits/representative/portrait.png',sha256:sha(png),direction:'center',stage:'original'},
  publishedAt:'2026-12-01T00:00:00Z',artifacts:{quarter:asset}};
 assert.equal(validNpcSpriteResult(row,{npc:npcId,key,direction:'se'}),true);
 assert.equal(validNpcSpriteResult({...row,artifacts:{quarter:{...asset,sourceSheet:{...sourceSheet,width:2048}}}},{npc:npcId,key,direction:'se'}),false);
 data.set(folder+'metadata.json',json(row));
 const read=query=>npcWorkspaceRead({query,mediaCache:true,authorize:()=>{},openProject:async()=>({
  async readVerifiedPng(){assert.fail('sprite assets must use the general reader');},
  async listFiles(path){return [...data].filter(([name])=>name.startsWith(path+'/')).map(([name,body])=>({path:name,size:body.length}));},
  async readBytes(path){return data.get(path)??null;},
 })});
 const workspace=(await read(new URLSearchParams({projectId:'binari',npcId}))).json;
 const items=npcSpriteRosterRows(workspace),base=items.find(r=>r.variant==='source'),scaled=items.find(r=>r.variant==='quarter');
 assert.equal(items.length,2);assert.notEqual(base.key,scaled.key);
 assert.match(base.title,/원본 1180×885/);assert.match(scaled.title,/업스케일 2360×1770/);
 assert.equal(base.directions[0].sheet.frameCount,12);assert.equal(base.directions[0].sheet.frames,undefined);
 assert.equal(scaled.directions[0].sheet.autoUpscaled,true);assert.equal(scaled.directions[0].sheet.frames.length,12);
 assert.deepEqual((await read(new URL(base.directions[0].sheet.url,'http://localhost').searchParams)).bytes,raw);
 const {actorAnimationChoices}=await import('../build/actor-workspace-ui.mjs');
 assert.deepEqual(actorAnimationChoices(workspace).map(x=>x.pin.folderPath),[folder+'frames']);
 const baseFolder=resultDir+'se/source/';
 const baseFrames=Array.from({length:12},(_,i)=>{
  const b=Buffer.concat([png,Buffer.from([i,12])]);data.set(baseFolder+'frames/raw-'+i+'.png',b);return {sha256:sha(b),bytes:b.length};
 });
 const baseMeta={...row,variants:['source'],sourceRenderSha256:sha(raw),artifacts:{source:{
  width:295,height:295,columns:4,rows:3,frameCount:12,sourceWidth:1180,sourceHeight:885,frames:baseFrames,
 }}};
 assert.equal(validNpcSpriteResult(baseMeta,{npc:npcId,key,direction:'se'}),true);
 data.set(baseFolder+'metadata.json',json(baseMeta));
 const both=(await read(new URLSearchParams({projectId:'binari',npcId}))).json;
 const baseEdit=npcSpriteRosterRows(both).find(r=>r.variant==='source').directions[0].sheet;
 assert.equal(baseEdit.frames.length,12);
 assert.equal(baseEdit.width,295);
 assert.equal(scaled.directions[0].sheet.height,590);
 assert.deepEqual((await read(new URL(baseEdit.frames[0].url,'http://localhost').searchParams)).bytes,data.get(baseFolder+'frames/raw-0.png'));
 const choices=actorAnimationChoices(both);
 assert.deepEqual(choices.map(x=>x.pin.folderPath),[folder+'frames',baseFolder+'frames']);
 assert.match(choices[0].label,/2360×1770/);
 assert.match(choices[1].label,/1180×885/);
 for(const [choice,prefix] of [[choices[0],folder],[choices[1],baseFolder]]){
  assert.equal(choice.preview.urls.length,12);
  assert.deepEqual((await read(new URL(choice.preview.urls[1],'http://localhost').searchParams)).bytes,data.get(prefix+'frames/raw-1.png'));
 }
 const path=baseFolder.slice('npcs/'.length)+'frames';
 const target={root:spriteUpdateRoot,kind:'spritesheet',path};
 const expected={revision:1,officialRequestId:key};
 assert.equal(validFileUpdate({schemaVersion:fileUpdateSchema,projectId:'binari',target,expected,
  content:{basis:baseFrames.map(f=>f.sha256),frames:[{index:0,x:6,y:0,scaleX:125,scaleY:100}]}}),true);
 assert.equal(validSpriteRedraw({schemaVersion:spriteRedrawSchema,projectId:'binari',target:{...target,path:path+'/raw-1.png'},expected,
  content:{sha256:baseFrames[1].sha256,previousSha256:baseFrames[0].sha256,motionPrompt:'자세 유지'}}),true);


});

test('12-frame V2V reads square frames and preserves published rectangular frames',()=>{
 for(const sourceWidth of [1024,2048]){
  const width=sourceWidth/4,height=Math.floor(sourceWidth/3);
  const frame={bytes:png.length,sha256:sha(png)};
  const source={sourceWidth,sourceHeight:sourceWidth,columns:4,rows:3,frameCount:12,frames:Array(12).fill(frame)};
  assert.ok(validNpcSpriteArtifact({...source,width:height,height}));
  assert.ok(validNpcSpriteArtifact({...source,width,height}));
  assert.equal(validNpcSpriteArtifact({...source,width:height+1,height}),false);
 }
});

test('current atlases enforce exact square frame geometry for 9, 12 and 16 frames',()=>{
 for(const [columns,rows,edge] of [[3,3,341],[4,3,295],[4,4,256]]){
  for(const factor of [1,2]){
   const cell=edge*factor,frameCount=columns*rows,frame={bytes:png.length,sha256:sha(png)};
   const a={width:cell,height:cell,columns,rows,frameCount,sourceWidth:columns*cell,sourceHeight:rows*cell,frames:Array(frameCount).fill(frame)};
   assert.ok(validNpcSpriteArtifact(a));
   assert.equal(validNpcSpriteArtifact({...a,height:cell+1}),false);
   assert.equal(validNpcSpriteArtifact({...a,sourceWidth:a.sourceWidth+5}),false);
  }
 }
});
