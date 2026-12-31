import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRSQueueConsumer,createSpaceRSQueueConsumer,sameMacRSQueue,createRSPropReadiness} from '../build/rs-mcp.mjs';
import {createNgsHealthRelay} from '../build/rs-ops-ngs-health.mjs';
import {createSpaceMachineMcp} from '../build/space-machine-mcp.mjs';
import {loopbackJsonMCP} from '../build/folder-mcp-loopback.mjs';

const list='ngs_request_queue_list',ack='ngs_request_queue_ack',submit='request_submit';
const makeQueue=(title='Track')=>{
 const queueId='ngs.local.'+randomUUID();
 return {queueId,idempotencyKey:queueId,requestType:'audio.generate',payload:{
  schemaVersion:'ngs.audio-generate.v1',projectId:'binari',kind:'bgm',title,conceptId:'category.sound',brief:'Quiet track',text:'',durationSeconds:null,
 }};
};
const idFor=key=>'request.official.'+createHash('sha256').update(JSON.stringify(['request.official.v1','local','binari',key])).digest('hex');
const receipt=row=>({officialRequestId:idFor(row.idempotencyKey),status:'registered'});
test('MCP exposes only independently verified static generation and exact animation append',async t=>{
 const requests=[];
 let mode='still',append=false,invalidSource=false,candleProfile=false,validCandleGuard=true,duplicate=false,available=true;
 const tool={name:submit,inputSchema:{properties:{requestType:{enum:['prop.generate','prop.regenerate','prop.animation.generate']}},
  oneOf:['generate','regenerate'].map(action=>({properties:{requestType:{const:'prop.'+action},
   payload:{properties:{schemaVersion:{const:'ngs.prop-'+action+'.v1'},projectId:{const:'binari'},motion:{const:'still'}}}}}))}};
 const appendBranch={properties:{requestType:{const:'prop.animation.generate'},payload:{type:'object',additionalProperties:false,
  required:['schemaVersion','projectId','propId','source','motionId','prompt'],properties:{
  schemaVersion:{const:'ngs.prop-animation-generate.v1'},projectId:{const:'binari'},
  propId:{type:'string'},motionId:{type:'string'},prompt:{type:'string',maxLength:2000},
  source:{type:'object',additionalProperties:false,required:['revision','sha256'],
   properties:{revision:{type:'integer'},sha256:{type:'string'}}},
 }}}};
 const server=createServer(async (req,res)=>{
  let raw='';for await(const x of req)raw+=x;
  const {id,method}=JSON.parse(raw);requests.push(method);
  if(!available){res.writeHead(503);res.end();return;}
  if(method==='notifications/initialized'){res.writeHead(202);res.end();return;}
  const current=structuredClone(tool);current.inputSchema.oneOf[0].properties.payload.properties.motion={const:mode};
  if(append){
   const branch=structuredClone(appendBranch);
   if(invalidSource)delete branch.properties.payload.properties.source.properties.sha256;
   if(candleProfile){
    const p=branch.properties.payload;
    p.properties.renderProfile={const:'candle-chroma-headroom-v1'};
    p.if={required:['renderProfile']};
    p.then={properties:{propId:{const:validCandleGuard?'candle-brass-petal-unlit-clean':'any-prop'}}};
   }
   current.inputSchema.oneOf.push(branch);
  }
  const result=method==='initialize'?{protocolVersion:'2025-06-18',capabilities:{tools:{}}}:
   {tools:duplicate?[current,current]:[current]};
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({jsonrpc:'2.0',id,result}));
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const read=createRSPropReadiness({url:'http://127.0.0.1:'+server.address().port+'/mcp'});
 assert.deepEqual(await read(),['generate']);
 append=true;assert.deepEqual(await read(),['generate','animation']);
 candleProfile=true;assert.deepEqual(await read(),['generate','animation']);
 validCandleGuard=false;assert.deepEqual(await read(),['generate']);
 candleProfile=false;
 invalidSource=true;assert.deepEqual(await read(),['generate']);
 mode='subtle';assert.deepEqual(await read(),[]);
 duplicate=true;assert.deepEqual(await read(),[]);
 available=false;assert.deepEqual(await read(),[]);
 assert.deepEqual(requests,['initialize','notifications/initialized',...Array(8).fill('tools/list')]);
});
test('exact success is acknowledged, lost ACK resumes without another submit, unrelated request progresses',async()=>{
 const a=makeQueue('A'),b=makeQueue('B'),rows=new Map([[a.queueId,a],[b.queueId,b]]);
 let time=0,skipA=true;const attempted=[];
 const consumer=createRSQueueConsumer({now:()=>time,callRS:async(name,args)=>{
  assert.equal(name,submit);assert.equal(args.sourceId,'local');const row=rows.get(args.idempotencyKey);
  assert.deepEqual(args.payload,row.payload);attempted.push(args.idempotencyKey);return receipt(row);
 },callNGS:async(name,args)=>{
  if(name===list){assert.deepEqual(args,{limit:16});return {requests:[...rows.values()]};}
  assert.equal(name,ack);assert.deepEqual(args.receipt,receipt(rows.get(args.queueId)));
  if(skipA&&a.queueId===args.queueId){skipA=false;throw Error('ack lost');}
  rows.delete(args.queueId);return {queueId:args.queueId,status:'acknowledged'};
 }});
 assert.deepEqual(await consumer.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:0,deferred:1});
 time=5000;
 assert.deepEqual(await consumer.pollOnce(),{seen:1,acknowledged:1,unresolved:0,rejected:0,deferred:0});
 assert.deepEqual(attempted,[a.idempotencyKey,b.idempotencyKey]);assert.equal(rows.size,0);
});
test('definite rejection, advanced replay and foreign receipt never erase queued rows',async()=>{
 const a=makeQueue('A'),b=makeQueue('B'),c=makeQueue('C'),d=makeQueue('D');let known=0;
 const consumer=createRSQueueConsumer({callNGS:async(name,args)=>{
  if(name===list)return {requests:[a,b,c,d]};
  assert.equal(args.queueId,d.queueId);known++;return {queueId:d.queueId,status:'acknowledged'};
 },callRS:async(_name,args)=>{
  if(args.idempotencyKey===a.idempotencyKey)throw Object.assign(Error(),{rsCode:'OFFICIAL_REQUEST_IDEMPOTENCY_CONFLICT'});
  if(args.idempotencyKey===b.idempotencyKey)throw Object.assign(Error(),{rsCode:'NGS_AUDIO_GENERATE_PAYLOAD_INVALID'});
  return receipt(d); // Deliberate foreign receipt for C.
 }});
 assert.deepEqual(await consumer.pollOnce(),{seen:4,acknowledged:1,unresolved:1,rejected:1,deferred:1});
 assert.equal(known,1);
});
test('formal cinematic upscale keeps the exact source revision through the Local relay',async()=>{
 const payload={schemaVersion:'ngs.cinematic-sequence-upscale.v1',projectId:'binari',
  sequenceId:'request.official.'+'a'.repeat(64),sourceSha256:'b'.repeat(64),expectedRevision:3,
  playback:{durationFrames:45,speedCurve:[{frame:0,rate:1}],cameraCurve:[{frame:0,zoom:1,x:.5,y:.5}]}};
 const valid={...makeQueue(),requestType:'cinematic.sequence.upscale',payload};
 const bad={...makeQueue(),requestType:valid.requestType,payload:{...payload,expectedRevision:-1}};
 const pump=createRSQueueConsumer({callNGS:async(name,args)=>{
  if(name===list)return {requests:[valid,bad]};
  assert.equal(args.queueId,valid.queueId);return {queueId:valid.queueId,status:'acknowledged'};
 },callRS:async(name,args)=>{
  assert.equal(name,submit);assert.equal(args.requestType,valid.requestType);
  assert.equal(args.idempotencyKey,valid.queueId);assert.deepEqual(args.payload,payload);return receipt(valid);
 }});
 assert.deepEqual(await pump.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
});
test('retired standalone background cannot be relayed, while paired workflow remains supported',async()=>{
 const payload={schemaVersion:'ngs.background-pixel-workflow.v2',projectId:'binari',
  title:'굿 준비방',timeOfDay:'초저녁',season:'늦가을',mood:'고요함',color:'남청',location:'한옥',requirements:'빈 마루',additionalNotes:''};
 const valid={...makeQueue(),requestType:'background.pixel.workflow',payload};
 const retired={...makeQueue(),requestType:'background.source.generate',payload:{...payload,schemaVersion:'ngs.background-source-generate.v1'}};
 const pump=createRSQueueConsumer({callNGS:async(name,args)=>{
  if(name===list)return {requests:[valid,retired]};
  assert.equal(args.queueId,valid.queueId);return {queueId:valid.queueId,status:'acknowledged'};
 },callRS:async(name,args)=>{
  assert.equal(name,submit);assert.equal(args.requestType,valid.requestType);assert.deepEqual(args.payload,payload);return receipt(valid);
 }});
 assert.deepEqual(await pump.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
});
test('untrusted queue data fails closed before transport',async()=>{
 const a=makeQueue();
 for(const rows of [[a,a],[{...a,idempotencyKey:'chosen'}]]){
  const pump=createRSQueueConsumer({callNGS:async()=>({requests:rows}),callRS:async()=>assert.fail('must not submit')});
  await assert.rejects(pump.pollOnce(),/QUEUE_RESPONSE_INVALID/);
 }
});
async function listener(t,server){
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 return 'http://127.0.0.1:'+server.address().port+'/mcp';
}
async function mockQueue(t,rows){
 return listener(t,createServer(async(req,res)=>{
  const parts=[];for await(const c of req)parts.push(c);
  const msg=JSON.parse(Buffer.concat(parts));
  if(!Object.hasOwn(msg,'id')){res.writeHead(202).end();return;}
  function respond(result){
   res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:msg.id,result}));
  }
  if(msg.method==='initialize'){respond({protocolVersion:'2025-06-18',capabilities:{tools:{}}});return;}
  const {name,arguments:args}=msg.params;
  let dto;
  if(name===list)dto={requests:[...rows.values()]};
  else{
   assert.equal(name,ack);assert.deepEqual(args.receipt,receipt(rows.get(args.queueId)));
   rows.delete(args.queueId);dto={queueId:args.queueId,status:'acknowledged'};
  }
  respond({isError:false,structuredContent:dto});
 }));
}
test('real unmodified RS MCP plus rollback/restart keeps an already-planned ambiguous row without creating another',
 {skip:!process.env.NGS_LEGACY_RS_SOURCE},async t=>{
 const {createRequestService}=await import(pathToFileURL(join(process.env.NGS_LEGACY_RS_SOURCE,'request-service.mjs')).href);
 const p=mkdtempSync(join(realpathSync(tmpdir()),'ngs-rs-mcp-fixture-'));
 const rsUrl=await listener(t,createRequestService({directory:join(p,'inbox')}));
 t.after(()=>rmSync(p,{recursive:true,force:true}));
 const actual=loopbackJsonMCP(rsUrl);
 const a=makeQueue('Accepted before restart'),b=makeQueue('Independent good row');
 // Model a previous pass committing in RS while reply to the older process was lost.
 const prior=await actual(submit,{sourceId:'local',requestType:a.requestType,idempotencyKey:a.idempotencyKey,payload:a.payload});
 assert.deepEqual(prior,receipt(a));
 await actual('request_update_status',{officialRequestId:prior.officialRequestId,status:'planned'});
 const pending=new Map([[a.queueId,a],[b.queueId,b]]);
 const ngsUrl=await mockQueue(t,pending);
 const result=await sameMacRSQueue({ngsUrl,rsUrl}).pollOnce();
 assert.deepEqual(result,{seen:2,acknowledged:1,unresolved:1,rejected:0,deferred:0});
 assert.deepEqual([...pending.keys()],[a.queueId]);
 const rows=(await actual('request_list',{})).requests;
 assert.equal(rows.length,2);assert.equal(rows.find(row=>row.officialRequestId===prior.officialRequestId).status,'planned');
});

test('full first page of unresolved work does not block the next independent page',async()=>{
 const first=Array.from({length:16},()=>makeQueue()),last=makeQueue('later');
 const acks=[];
 const consumer=createRSQueueConsumer({callNGS:async(name,args)=>{
  if(name===list){
   if(args.cursor){assert.equal(args.cursor,'q1.16');return {requests:[last]};}
   return {requests:first,nextCursor:'q1.16'};
  }
  acks.push(args.queueId);return {queueId:args.queueId,status:'acknowledged'};
 },callRS:async(_name,args)=>{
  if(args.idempotencyKey===last.idempotencyKey)return receipt(last);
  throw Object.assign(Error(),{rsCode:'OFFICIAL_REQUEST_IDEMPOTENCY_CONFLICT'});
 }});
 assert.equal((await consumer.pollOnce()).unresolved,16);
 assert.equal((await consumer.pollOnce()).acknowledged,1);
 assert.deepEqual(acks,[last.queueId]);
});
test('malformed own payload is rejected without blocking the next row',async()=>{
 const bad=makeQueue(),good=makeQueue(),acks=[];
 bad.payload.projectId='foreign';
 const consumer=createRSQueueConsumer({callNGS:async(name,args)=>{
  if(name===list)return {requests:[bad,good]};
  acks.push(args.queueId);return {queueId:args.queueId,status:'acknowledged'};
 },callRS:async(_name,args)=>{assert.equal(args.idempotencyKey,good.queueId);return receipt(good);}});
 const res=await consumer.pollOnce();assert.equal(res.rejected,1);assert.deepEqual(acks,[good.queueId]);
});

test('real durable queue + unchanged RS: 16 unresolved accepted IDs do not starve row 17',
 {skip:!process.env.NGS_LEGACY_RS_SOURCE||!process.env.NGS_REQUEST_QUEUE_SOURCE},async t=>{
 const load=(root,name)=>import(pathToFileURL(join(root,name)).href);
 const {createRequestService}=await load(process.env.NGS_LEGACY_RS_SOURCE,'request-service.mjs');
 const {openLocalRequestQueue}=await load(process.env.NGS_REQUEST_QUEUE_SOURCE,'local-request-queue.mjs');
 const {createLocalRequestQueueMcp}=await load(process.env.NGS_REQUEST_QUEUE_SOURCE,'local-request-queue-mcp.mjs');
 const p=mkdtempSync(join(realpathSync(tmpdir()),'rs-mcp-paired-'));
 const queue=openLocalRequestQueue(join(p,'queue.sqlite'),{now:()=>1});
 const rsUrl=await listener(t,createRequestService({directory:join(p,'official')}));
 const ngsUrl=await listener(t,createLocalRequestQueueMcp(queue));
 t.after(()=>{queue.close();rmSync(p,{recursive:true,force:true});});
 const actual=loopbackJsonMCP(rsUrl);
 const created=[];
 for(let i=0;i<17;i++){
  const r=makeQueue('Track '+i);
  const enqueued=queue.enqueue({idempotencyKey:r.idempotencyKey,requestType:r.requestType,payload:r.payload});
  created.push(enqueued.queueId);
  if(i<16){
   const result=await actual(submit,{sourceId:'local',requestType:r.requestType,idempotencyKey:enqueued.queueId,payload:r.payload});
   await actual('request_update_status',{officialRequestId:result.officialRequestId,status:'planned'});
  }
 }
 const pump=sameMacRSQueue({ngsUrl,rsUrl});
 assert.deepEqual(await pump.pollOnce(),{seen:16,acknowledged:0,unresolved:16,rejected:0,deferred:0});
 assert.deepEqual(await pump.pollOnce(),{seen:1,acknowledged:1,unresolved:0,rejected:0,deferred:0});
 assert.equal(queue.read(created[0]).status,'queued');
 assert.deepEqual(queue.read(created[16]),{queueId:created[16],status:'registered',
  receipt:{officialRequestId:idFor(created[16]),status:'registered'}});
 const results=await actual('request_list',{});
 assert.equal(results.requests.length,17);
});


test('non-progressing or false continuation is rejected rather than looping forever',async()=>{
 const first=Array.from({length:16},()=>makeQueue()),cursor='q1.16';
 let requests=0;
 const consumer=createRSQueueConsumer({callNGS:async()=>{requests++;return {requests:first,nextCursor:cursor};},
  callRS:async()=>{throw Object.assign(Error(),{rsCode:'OFFICIAL_REQUEST_IDEMPOTENCY_CONFLICT'});}});
 assert.equal((await consumer.pollOnce()).unresolved,16);
 await assert.rejects(consumer.pollOnce(),/QUEUE_RESPONSE_INVALID/);assert.equal(requests,2);
});

test('empty authenticated Local and Space lists relay version observations; bad payload does not',async t=>{
 const sha='a'.repeat(40),calls=[];
 const observeNgs=(...args)=>calls.push(args);
 const ngsUrl=await listener(t,createServer(async(req,res)=>{
  const parts=[];for await(const c of req)parts.push(c);
  const msg=JSON.parse(Buffer.concat(parts));
  if(!Object.hasOwn(msg,'id')){res.writeHead(202).end();return;}
  const result=msg.method==='initialize'?{protocolVersion:'2025-06-18',capabilities:{tools:{}}}:
   {isError:false,structuredContent:{requests:[]}};
  res.writeHead(200,{'Content-Type':'application/json','X-NGS-Commit-Sha':sha});
  res.end(JSON.stringify({jsonrpc:'2.0',id:msg.id,result}));
 }));
 // An empty queue never contacts RS (port 1 intentionally unusable).
 const local=sameMacRSQueue({ngsUrl,rsUrl:'http://127.0.0.1:1/mcp',observeNgs});
 assert.equal((await local.pollOnce()).seen,0);
 let state='legacy';
 const space= createSpaceMachineMcp({token:'c'.repeat(64),platformToken:'test'.repeat(8),send:async(_url,wire)=>{
  const {id,params}=JSON.parse(wire.body);
  assert.equal(params.name,'space_requests_pending');
  return new Response(JSON.stringify({jsonrpc:'2.0',id,result:{isError:false,
   structuredContent:state==='bad'?{invalid:true}:{requests:[]}}}),
   {headers:{'Content-Type':'application/json',...(state==='legacy'?{}:{'X-NGS-Commit-Sha':sha})}});
 }});
 const pump=createSpaceRSQueueConsumer({callNGS:space,callRS:()=>assert.fail('empty queue touched RS'),observeNgs});
 assert.equal((await pump.pollOnce()).seen,0);
 state='new';assert.equal((await pump.pollOnce()).seen,0);
 state='bad';await assert.rejects(pump.pollOnce(),/RESPONSE_INVALID/);
 assert.deepEqual(calls,[['local',sha],['space',null],['space',sha]]);
});

test('RS observer sends common OPS heartbeats for each source, coalesces stable replies, and tolerates OPS failure',async()=>{
 const hits=[]; let time=0,status=200;
 const relay=createNgsHealthRelay({now:()=>time,send:async(url,opts)=>{
  assert.equal(url,'http://127.0.0.1:8090/api/service-heartbeat');
  hits.push(JSON.parse(opts.body));return new Response(null,{status});
 }});
 const sha='a'.repeat(40),newSha='b'.repeat(40);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 relay('local',sha);relay('local',sha);relay('space','bad');relay('other',sha);await flush();
 relay('local',sha);relay('local',newSha);await flush();
 status=503; time=60_000;relay('space',undefined);await flush();
 relay('space',sha);assert.equal(hits.length,4);
 status=200; time+=5000;relay('space',sha);await flush();
 assert.deepEqual(hits,[{serverName:'ngs-local',commitSha:sha},{serverName:'ngs-space'},
  {serverName:'ngs-local',commitSha:newSha},{serverName:'ngs-space'},{serverName:'ngs-space',commitSha:sha}]);
});

test('a slow or unavailable health receiver never delays handing off queue contents',async()=>{
 const a=makeQueue();let release;
 const busy=new Promise(resolve=>{release=resolve;});
 try{
  const pump=createRSQueueConsumer({observeNgs:()=>busy,callNGS:async name=>name===list?{requests:[a]}:
   {queueId:a.queueId,status:'acknowledged'},callRS:async()=>receipt(a)});
  assert.equal((await pump.pollOnce()).acknowledged,1);
 }finally{release();}
});

test('exact map creation and update use the payload for Local and trusted ticket for Space',async()=>{
 const regions=['entry','yard'].map((id,i)=>({id,name:id,description:'Go through the passage',
  backgroundId:'background.'+String(i).repeat(64),imageSha256:String(i+2).repeat(64)}));
 const edge={id:'entry-to-yard',from:'entry',to:'yard',label:'Enter',hit:null,spawn:null};
 const graph={title:'Map smoke',startRegionId:'entry',regions,connections:[edge]};
 const generate={...makeQueue(),requestType:'map.generate',payload:{schemaVersion:'ngs.map-generate.v1',projectId:'binari',graph,intent:'Keep the route'}};
 const update={...makeQueue(),requestType:'map.update',payload:{schemaVersion:'ngs.map-update.v1',projectId:'binari',
  mapId:idFor(generate.queueId),expectedRevision:1,graph:{...graph,colliders:[{id:'wall',regionId:'entry',rect:{x:90,y:30,width:20,height:30}}],connections:[{...edge,hit:{x:10,y:20,width:80,height:90},spawn:{x:20,y:40}}]}}};
 const invalid=[{...makeQueue(),requestType:generate.requestType,payload:{...generate.payload,intent:''}},
  {...makeQueue(),requestType:update.requestType,payload:{...update.payload,expectedRevision:0}}];
 const accepted=new Map([generate,update].map(row=>[row.queueId,row]));
 const calls=[];
 const local=createRSQueueConsumer({callNGS:async(name,args)=>{
  if(name===list)return {requests:[generate,update,...invalid]};
  assert.equal(name,ack);assert.deepEqual(args.receipt,receipt(accepted.get(args.queueId)));
  return {queueId:args.queueId,status:'acknowledged'};
 },callRS:async(name,args)=>{
  const row=accepted.get(args.idempotencyKey);assert.ok(row);
  assert.equal(name,submit);assert.deepEqual(args,{sourceId:'local',requestType:row.requestType,idempotencyKey:row.queueId,payload:row.payload});
  calls.push(row.requestType);return receipt(row);
 }});
 assert.deepEqual(await local.pollOnce(),{seen:4,acknowledged:2,unresolved:0,rejected:2,deferred:0});
 assert.deepEqual(calls,['map.generate','map.update']);
 const toSpace=row=>{const queueId=row.queueId.replace('ngs.local.','ngs.space.');return {...row,queueId,idempotencyKey:queueId};};
 const tickets=[generate,update].map(toSpace);
 const proof=id=>'request.official.'+createHash('sha256').update(JSON.stringify(['request.official.v1','space','binari',id])).digest('hex');
 const space=createSpaceRSQueueConsumer({callNGS:async (name,args)=>{
  if(name==='space_requests_pending')return {requests:[...tickets,...invalid.map(toSpace)]};
  assert.equal(name,'space_requests_ack');assert.deepEqual(args.receipt,{officialRequestId:proof(args.queueId),status:'registered',registeredAt:1});
  return {queueId:args.queueId,status:'acknowledged'};
 },callRS:async(name,args)=>{
  assert.equal(name,'request_submit_space');assert.deepEqual(Object.keys(args),['queueId']);
  assert.ok(tickets.some(row=>row.queueId===args.queueId));
  return {officialRequestId:proof(args.queueId),status:'registered',registeredAt:1};
 }});
 assert.deepEqual(await space.pollOnce(),{seen:4,acknowledged:2,unresolved:0,rejected:2,deferred:0});
});

test('Local relay hands over the exact saved perspective graph in a formal file update',async()=>{
 const oid='request.official.'+'e'.repeat(64);
 const perspective={near:{point:{x:486,y:645},actorHeight:376,viewWidth:872},far:{point:{x:308,y:366},actorHeight:87,viewWidth:543}};
 const region={id:'yard',name:'Yard',description:'Gate to house',backgroundId:'background.'+'a'.repeat(64),imageSha256:'b'.repeat(64),perspective};
 const row={...makeQueue(),requestType:'file.update',payload:{
  schemaVersion:'ngs.file-update.v1',projectId:'binari',
  target:{root:'canonical-files/binari/maps',path:oid,kind:'metadata'},
  expected:{revision:1,officialRequestId:oid},content:{title:'Yard',startRegionId:'yard',regions:[region],connections:[]},
 }};
 const reject={...row,...Object.fromEntries(['queueId','idempotencyKey'].map(k=>[k,'ngs.local.'+'133adb87-6749-4e12-9499-be08e5a8ac22']))};
 let forwarded=0;
 const consumer=createRSQueueConsumer({callNGS:async(name,args)=>name===list?{requests:[row,reject]}:
  {queueId:args.queueId,status:'acknowledged'},callRS:async(name,args)=>{
  assert.equal(name,submit);assert.deepEqual(args.payload,row.payload);
  forwarded++;if(args.idempotencyKey===reject.queueId)throw Object.assign(Error(),{rsCode:'NGS_FILE_UPDATE_PAYLOAD_INVALID'});
  return receipt(row);
 }});
 assert.deepEqual(await consumer.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
 assert.equal(forwarded,2);
});

test('Local relay forwards a placement save with prop rotation and rejects malformed geometry',async()=>{
 const {backgroundPlacementRoot,backgroundPlacementIds}=await import('../build/background-layer-placement-contract.mjs');
 const bundle='background.layers.'+'a'.repeat(64);
 const row={...makeQueue(),requestType:'file.update',payload:{
  schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:backgroundPlacementRoot,path:bundle,kind:'metadata'},
  expected:{revision:9,officialRequestId:'request.official.'+'e'.repeat(64)},
  content:{canvas:{width:2560,height:1440},
   assets:backgroundPlacementIds.map((id,i)=>({id,sourceBundleId:bundle,sha256:String(i+1).repeat(64),x:0,y:0,scale:100,visible:true})),
   actorPerspective:{start:{height:0,scale:100},end:{height:700,scale:50}},hillZones:{left:[{x:0,y:0,width:10,height:10}],right:[]}},
 }};
 row.payload.content.assets[3].heightBand={start:7,end:33,left:2,right:51,angle:-22};
 const invalid={...structuredClone(row),queueId:makeQueue().queueId};
 invalid.idempotencyKey=invalid.queueId;
 invalid.payload.content.actorPerspective.end.height=0;
 const badAngle={...structuredClone(row),queueId:makeQueue().queueId};
 badAngle.idempotencyKey=badAngle.queueId;badAngle.payload.content.assets[3].heightBand.angle=181;
 const submits=[];
 const consumer=createRSQueueConsumer({callNGS:async(name,args)=>name===list?{requests:[invalid,badAngle,row]}:
  {queueId:args.queueId,status:'acknowledged'},callRS:async(name,args)=>{
  assert.equal(name,submit);submits.push(args.payload);return receipt(row);
 }});
 assert.deepEqual(await consumer.pollOnce(),{seen:3,acknowledged:1,unresolved:0,rejected:2,deferred:0});
 assert.deepEqual(submits,[row.payload]);
});

test('Local relay forwards and acknowledges first start-map save without changing its original queue ID',async()=>{
 const {mapStartRoot,mapStartTarget}=await import('../build/map-start-contract.mjs');
 const lid='background.layers.'+'a'.repeat(64);
 const row={...makeQueue(),requestType:'file.update',payload:{
  schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:mapStartRoot,path:mapStartTarget,kind:'metadata'},
  expected:{revision:0,officialRequestId:null},
  content:{layers:[{bundleId:lid,placementRevision:3,placementOfficialRequestId:'request.official.'+'b'.repeat(64)}],
   start:{bundleId:lid,x:466,y:700}},
 }};
 const invalid={...structuredClone(row),queueId:makeQueue().queueId};
 invalid.idempotencyKey=invalid.queueId;
 invalid.payload.content.start.bundleId='background.layers.'+'b'.repeat(64);
 const transmitted=[],acked=[];
 const consumer=createRSQueueConsumer({callNGS:async(name,args)=>{
  if(name===list)return {requests:[invalid,row]};
  assert.equal(name,ack);acked.push(args);return {queueId:args.queueId,status:'acknowledged'};
 },callRS:async(name,args)=>{
  assert.equal(name,submit);transmitted.push(args);return receipt(row);
 }});
 assert.deepEqual(await consumer.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
 assert.deepEqual(transmitted,[{sourceId:'local',requestType:row.requestType,idempotencyKey:row.idempotencyKey,payload:row.payload}]);
 assert.deepEqual(acked,[{queueId:row.queueId,receipt:receipt(row)}]);
});

test('Local relay accepts one typed point-portal save and rejects an invalid radius',async()=>{
 const {mapStartRoot,mapPortalTarget}=await import('../build/map-start-contract.mjs');
 const from='background.layers.'+'a'.repeat(64),to='background.layers.'+'b'.repeat(64);
 const row={...makeQueue(),requestType:'file.update',payload:{schemaVersion:'ngs.file-update.v1',projectId:'binari',
  target:{root:mapStartRoot,path:mapPortalTarget,kind:'metadata'},expected:{revision:0,officialRequestId:null},
  content:{startMap:{revision:4,officialRequestId:'request.official.'+'a'.repeat(64)},
   portals:[{id:'portal-test',from,to,point:{x:940,y:710},arrival:{x:50,y:720},range:70}]}}};
 const invalid={...structuredClone(row),queueId:makeQueue().queueId};
 invalid.idempotencyKey=invalid.queueId;invalid.payload.content.portals[0].range=0;
 const submits=[];
 const consumer=createRSQueueConsumer({callNGS:async(name,args)=>name===list?{requests:[invalid,row]}:
  {queueId:args.queueId,status:'acknowledged'},callRS:async(name,args)=>{assert.equal(name,submit);submits.push(args.payload);return receipt(row);}});
 assert.deepEqual(await consumer.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
 assert.deepEqual(submits,[row.payload]);
});

test('Space relay forwards both background workflows as verified tickets',async()=>{
 const {backgroundPixelType,backgroundPixelSchema,backgroundAnimationType,priorBackgroundAnimationSchema,backgroundLoopPrompt}=
  await import('../build/cinematic-sequence-contract.mjs');
 const {backgroundLoopPlayback}=await import('../build/cinematic-timeline.mjs');
 const p='a'.repeat(64),projectId='binari';
 const payloads=[
  [backgroundPixelType,{schemaVersion:backgroundPixelSchema,projectId,title:'뜰',timeOfDay:'밤',season:'가을',
   mood:'스산함',color:'먹색',location:'대문',requirements:'마당 확보',additionalNotes:''}],
  [backgroundAnimationType,{schemaVersion:priorBackgroundAnimationSchema,projectId,backgroundSha256:p,references:{pixel:p,cinematic:'b'.repeat(64)},
   motionPrompt:backgroundLoopPrompt('바람'),playback:backgroundLoopPlayback()}]
 ];
 const rows=payloads.map(([requestType,payload])=>{
  const queueId=makeQueue().queueId.replace('ngs.local.','ngs.space.');
  return {queueId,idempotencyKey:queueId,requestType,payload};
 });
 const proof=id=>'request.official.'+createHash('sha256').update(JSON.stringify(['request.official.v1','space','binari',id])).digest('hex');
 const pump=createSpaceRSQueueConsumer({callNGS:async(name,args)=>{
  if(name==='space_requests_pending')return {requests:rows};
  assert.equal(name,'space_requests_ack');
  return {queueId:args.queueId,status:'acknowledged'};
 },callRS:async(name,args)=>{
  assert.equal(name,'request_submit_space');assert.deepEqual(Object.keys(args),['queueId']);
  return {officialRequestId:proof(args.queueId),status:'registered',registeredAt:1};
 }});
 assert.deepEqual(await pump.pollOnce(),{seen:2,acknowledged:2,unresolved:0,rejected:0,deferred:0});
});

test('UI generation is validated and relayed but retired PNG registration is rejected',async()=>{
 const payload={schemaVersion:'ngs.ui-asset-import.v1',projectId:'binari',kind:'logo',title:'Title logo',sha256:'b'.repeat(64)};
 const valid={...makeQueue(),requestType:'ui.asset.import',payload};
 const bad={...makeQueue(),requestType:valid.requestType,payload:{...payload,sha256:'invalid'}};
 const generate={...makeQueue(),requestType:'ui.asset.generate',payload:{
   schemaVersion:'ngs.ui-asset-generate.v1',projectId:'binari',kind:'button',title:'Enter',prompt:'Transparent title button'}};
 const approved=new Map([[generate.queueId,generate]]);
 const consumer=createRSQueueConsumer({callNGS:async (name,args)=>{
  if(name===list)return {requests:[valid,bad,generate]};
  assert.ok(approved.has(args.queueId));return {queueId:args.queueId,status:'acknowledged'};
 },callRS:async (name,args)=>{
  assert.equal(name,submit);const row=approved.get(args.idempotencyKey);
  assert.deepEqual(args.payload,row.payload);assert.equal(args.requestType,row.requestType);
  return receipt(row);
 }});
 assert.deepEqual(await consumer.pollOnce(),{seen:3,acknowledged:1,unresolved:0,rejected:2,deferred:0});
});

test('Local relay submits the exact Motion folder deletion and never resubmits after an ACK',async()=>{
 const row=makeQueue();row.requestType='file.delete';
 row.payload={schemaVersion:'ngs.file-delete.v1',projectId:'binari',
  target:{root:'canonical-files/binari/motion-presets',path:'walk-2d',kind:'directory'},
  expected:{presetSha256:'a'.repeat(64)}};
 let pending=true,submitted=0;
 const consumer=createRSQueueConsumer({
  callRS:async(name,args)=>{
   assert.equal(name,submit);assert.deepEqual(args,{sourceId:'local',idempotencyKey:row.idempotencyKey,requestType:row.requestType,payload:row.payload});
   submitted++;return receipt(row);
  },
  callNGS:async(name,args)=>{
   if(name===list)return {requests:pending?[row]:[]};
   assert.equal(name,ack);assert.deepEqual(args,{queueId:row.queueId,receipt:receipt(row)});
   pending=false;return {queueId:row.queueId,status:'acknowledged'};
  },
 });
 assert.equal((await consumer.pollOnce()).acknowledged,1);
 assert.equal((await consumer.pollOnce()).seen,0);
 assert.equal(submitted,1);
});

test('common folder delete route delegates target-family admission to Request Service',async()=>{
 const row=makeQueue();row.requestType='file.delete';
 row.payload={schemaVersion:'ngs.file-delete.v1',projectId:'binari',
  target:{root:'canonical-files/binari/future-resource-kind',path:'fixture',kind:'directory'},
  expected:{sourceSha256:'a'.repeat(64)}};
 let forwarded=0;
 const consumer=createRSQueueConsumer({
  callNGS:async name=>{assert.equal(name,list);return {requests:[row]};},
  callRS:async(name,args)=>{
   assert.equal(name,submit);assert.deepEqual(args.payload,row.payload);forwarded++;
   throw Object.assign(Error('NGS_FILE_DELETE_PAYLOAD_INVALID'),{rsCode:'NGS_FILE_DELETE_PAYLOAD_INVALID'});
  },
 });
 const result=await consumer.pollOnce();
 assert.equal(forwarded,1);assert.equal(result.rejected,1);assert.equal(result.acknowledged,0);
});

test('NPC animation scale jobs are never forwarded as new requests',async()=>{
 const row={...makeQueue(),requestType:'npc.animation.downscale',payload:{schemaVersion:'ngs.npc-animation-scale.v1'}};
 const local=createRSQueueConsumer({callNGS:async name=>{assert.equal(name,list);return {requests:[row]};},
   callRS:async()=>assert.fail('Local relay must not dispatch retired scale type')});
 assert.deepEqual(await local.pollOnce(),{seen:1,acknowledged:0,unresolved:0,rejected:1,deferred:0});
 const queueId=row.queueId.replace('ngs.local.','ngs.space.');
 const space=createSpaceRSQueueConsumer({callNGS:async name=>{
  assert.equal(name,'space_requests_pending');return {requests:[{...row,queueId,idempotencyKey:queueId}]};
 },callRS:async()=>assert.fail('Space relay must not dispatch Local scale type')});
 assert.deepEqual(await space.pollOnce(),{seen:1,acknowledged:0,unresolved:0,rejected:1,deferred:0});
});

test('formal cinematic still relay passes exact catalog pins while rejecting arbitrary reference shape',async()=>{
 const requestType='cinematic.source.generate',payload={schemaVersion:'ngs.cinematic-source-generate.v1',projectId:'binari',title:'우물',
  prompt:'Moonlight on the courtyard.',references:{backgroundSha256:'b'.repeat(64),
   characters:[{npcId:'npc.seojin',portraitSha256:'c'.repeat(64)}],
   story:{storyId:'request.official.'+'a'.repeat(64),revision:1,beatIds:['act-1']}}};
 const valid={...makeQueue(),requestType,payload},bad={...makeQueue(),requestType,
  payload:{...payload,references:{...payload.references,characters:[{npcId:'../another-project',portraitSha256:'c'.repeat(64)}]}}};
 const pump=createRSQueueConsumer({callNGS:async(name,args)=>{
  if(name===list)return {requests:[valid,bad]};
  assert.equal(args.queueId,valid.queueId);return {queueId:args.queueId,status:'acknowledged'};
 },callRS:async(name,args)=>{assert.equal(name,submit);assert.equal(args.requestType,requestType);assert.deepEqual(args.payload,payload);return receipt(valid);}});
 assert.deepEqual(await pump.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
});

test('story direction relay keeps ordered image pins and rejects mixed legacy references',async()=>{
 const hash=c=>c.repeat(64),requestType='cinematic.source.generate';
 const images=[
  {kind:'background-composite',bundleId:'background.layers.'+hash('a'),revision:1,officialRequestId:'request.official.'+hash('b'),sha256:hash('c')},
  {kind:'prop',propId:'jar-cracked',revision:2,sha256:hash('d'),assetSha256:hash('e')},
  {kind:'portrait',npcId:'npc.seojin',posePreset:'representative',sha256:hash('f')},
 ];
 const references={backgroundSha256:null,characters:[],story:{storyId:'request.official.'+hash('a'),revision:1,beatIds:['chapter-source']},images};
 const payload={schemaVersion:'ngs.cinematic-source-generate.v1',projectId:'binari',title:'연출',
  prompt:'[이미지 1] 앞에 [이미지 2]. [이미지 3]은 왼쪽.',references};
 const good={...makeQueue(),requestType,payload};
 const bad={...makeQueue(),requestType,payload:{...payload,references:{...references,backgroundSha256:hash('a')}}};
 const sent=[];
 const relay=createRSQueueConsumer({callNGS:async(name,args)=>name===list?{requests:[good,bad]}:{queueId:args.queueId,status:'acknowledged'},
  callRS:async(name,args)=>{assert.equal(name,submit);sent.push(args.payload);return receipt(good);}});
 assert.deepEqual(await relay.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
 assert.deepEqual(sent,[payload]);
});
test('Local relay forwards exact layer create/update but rejects spoofed worker children',async()=>{
 const scene={schemaVersion:'ngs.background-layer-workflow.v1',projectId:'binari',title:'폐가 진입',scene:'화풍',
  layers:[{id:'far',role:'far',direction:'원경'},{id:'middle',role:'middle',direction:'중경'},{id:'near',role:'near',direction:'근경'}]};
 const entry=(requestType,payload)=>({...makeQueue(),requestType,payload});
 const create=entry('background.layer.workflow',{...scene,layers:[scene.layers[0],{...scene.layers[1],id:'whole-ground'},{...scene.layers[2],id:'whole-props'}]}),
  update=entry('background.layer.update',{...scene,schemaVersion:'ngs.background-layer-update.v1',targetId:'background.layers.'+'b'.repeat(64),expectedRevision:1}),
  bad=entry('background.layer.image',scene),wrong=entry('background.layer.update',scene);
 const byKey=new Map([create,update].map(x=>[x.idempotencyKey,x]));
 const posted=[];
 const consumer=createRSQueueConsumer({
  callRS:async(name,args)=>{
   assert.equal(name,submit);assert.equal(args.sourceId,'local');const row=byKey.get(args.idempotencyKey);
   assert.equal(row.requestType,args.requestType);assert.deepEqual(row.payload,args.payload);posted.push(row);
   return receipt(row);
  },
  callNGS:async(name,args)=>name===list?{requests:[create,update,bad,wrong]}:{queueId:args.queueId,status:'acknowledged'},
 });
 assert.deepEqual(await consumer.pollOnce(),{seen:4,acknowledged:2,unresolved:0,rejected:2,deferred:0});
 assert.deepEqual(posted,[create,update]);
});

test('local RS relays one fixed-canvas split-six workflow and rejects a ratio override',async()=>{
 const {backgroundLayerCreateType,backgroundLayerCreateSchema,splitSixGroup,splitSixLayers}=await import('../build/background-layer-request-contract.mjs');
 const payload={schemaVersion:backgroundLayerCreateSchema,projectId:'binari',title:'6장 후속',scene:'가림 뒤 채움',
  depthGroup:splitSixGroup,reference:{bundleId:'background.layers.'+'a'.repeat(64),officialRequestId:'request.official.'+'b'.repeat(64),sha256:'c'.repeat(64)},
  layers:splitSixLayers.map(({id,role})=>({id,role,direction:'서로 떨어지는 새 이미지'}))};
 const row={...makeQueue(),requestType:backgroundLayerCreateType,payload};
 const bad={...makeQueue(),requestType:backgroundLayerCreateType,payload:{...payload,aspectRatio:'3:1'}};
 const forwarded=[];
 const relay=createRSQueueConsumer({
  callNGS:async(name,args)=>name===list?{requests:[row,bad]}:{queueId:args.queueId,status:'acknowledged'},
  callRS:async(name,args)=>{assert.equal(name,submit);forwarded.push(args);return receipt(row);}
 });
 assert.deepEqual(await relay.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
 assert.deepEqual(forwarded.map(x=>x.payload),[payload]);
});


test('Local relay forwards the seven-plate detail request with separate ordered middle steps',async()=>{
 const {backgroundLayerCreateType,backgroundLayerCreateSchema,detailDepthGroup,splitSpec}=await import('../build/background-layer-request-contract.mjs');
 const layers=splitSpec(detailDepthGroup).map(({id,role})=>({id,role,direction:'각 레이어를 따로 생성'}));
 const payload={schemaVersion:backgroundLayerCreateSchema,projectId:'binari',title:'중경 3단 분리',scene:'기존 구도',
  depthGroup:detailDepthGroup,reference:{bundleId:'background.layers.'+'a'.repeat(64),officialRequestId:'request.official.'+'b'.repeat(64),sha256:'c'.repeat(64)},layers};
 const row={...makeQueue(),requestType:backgroundLayerCreateType,payload};
 const wrong={...makeQueue(),requestType:backgroundLayerCreateType,payload:{...payload,layers:layers.filter(x=>x.id!=='middle-background')}};
 const forwarded=[];
 const relay=createRSQueueConsumer({
  callNGS:async(name,args)=>name===list?{requests:[row,wrong]}:{queueId:args.queueId,status:'acknowledged'},
  callRS:async(name,args)=>{assert.equal(name,submit);forwarded.push(args);return receipt(row);}
 });
 assert.deepEqual(await relay.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
 assert.deepEqual(forwarded.map(x=>x.payload),[payload]);
});

test('Local relay forwards the fresh whole-ground request and rejects legacy staged creation',async()=>{
 const {backgroundLayerCreateType,backgroundLayerCreateSchema,groundPropSlots}=await import('../build/background-layer-request-contract.mjs');
 const payload={schemaVersion:backgroundLayerCreateSchema,projectId:'binari',title:'새 원본',scene:'산문',
  layers:groundPropSlots.map(({id,role})=>({id,role,direction:'같은 구도에서 다시 그린다'}))};
 const row={...makeQueue(),requestType:backgroundLayerCreateType,payload};
 const bad={...makeQueue(),requestType:backgroundLayerCreateType,payload:{...payload,layers:[payload.layers[0],{...payload.layers[2],id:'near'},{...payload.layers[1],id:'middle'}]}};
 const forwarded=[];
 const relay=createRSQueueConsumer({
  callNGS:async(name,args)=>name===list?{requests:[row,bad]}:{queueId:args.queueId,status:'acknowledged'},
  callRS:async(name,args)=>{assert.equal(name,submit);forwarded.push(args);return receipt(row);}
 });
 assert.deepEqual(await relay.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
 assert.deepEqual(forwarded.map(x=>x.payload),[payload]);
});

test('Local relay forwards the original-bound ground/prop request without changing its content',async()=>{
 const {backgroundLayerCreateType,backgroundLayerCreateSchema,groundPropSlots}=await import('../build/background-layer-request-contract.mjs');
 const layers=groundPropSlots.map(({id,role})=>({id,role,direction:'원본 분위기 유지'}));
 const sceneReference={bundleId:'background.layers.'+'a'.repeat(64),officialRequestId:'request.official.'+'b'.repeat(64),sha256:'c'.repeat(64),viewpoint:'입구 바깥에서 새 구도'};
 const payload={schemaVersion:backgroundLayerCreateSchema,projectId:'binari',title:'폐가 입구',scene:'어두운 밤',sceneReference,layers};
 const row={...makeQueue(),requestType:backgroundLayerCreateType,payload};
 const {sceneReference:_unused,...unpinned}=payload;
 const fresh={...makeQueue(),requestType:backgroundLayerCreateType,payload:unpinned};
 const bad={...makeQueue(),requestType:backgroundLayerCreateType,payload:{...payload,sceneReference:{...sceneReference,viewpoint:''}}};
 const forwarded=[];
 const relay=createRSQueueConsumer({
  callNGS:async(name,args)=>name===list?{requests:[row,fresh,bad]}:{queueId:args.queueId,status:'acknowledged'},
  callRS:async(name,args)=>{assert.equal(name,submit);forwarded.push(args);return receipt(args.payload.sceneReference?row:fresh);}
 });
 assert.deepEqual(await relay.pollOnce(),{seen:3,acknowledged:2,unresolved:0,rejected:1,deferred:0});
 assert.deepEqual(forwarded.map(x=>x.payload),[payload,unpinned]);
});

test('Local relay preserves the pinned prop sheet request and rejects an added ground task',async()=>{
 const {detailPropSheetGroup,backgroundLayerCreateType,backgroundLayerCreateSchema}=await import('../build/background-layer-request-contract.mjs');
 const reference={bundleId:'background.layers.'+'a'.repeat(64),officialRequestId:'request.official.'+'b'.repeat(64),sha256:'c'.repeat(64)};
 const layers=[{id:'sky',role:'far',direction:'하늘'}, {id:'distant-scenery',role:'middle',direction:'나머지 원경'}, {id:'prop-sheet',role:'near',direction:'채도 유지'}];
 const payload={schemaVersion:backgroundLayerCreateSchema,projectId:'binari',title:'프랍 시트',scene:'위치별 통프랍',depthGroup:detailPropSheetGroup,reference,layers};
 const entry={...makeQueue(),requestType:backgroundLayerCreateType,payload};
 const invalid={...makeQueue(),requestType:backgroundLayerCreateType,payload:{...payload,layers:[...layers,{id:'whole-ground',role:'middle',direction:'땅'}]}};
 const sent=[];
 const relay=createRSQueueConsumer({
  callNGS:async(name,args)=>name===list?{requests:[entry,invalid]}:{queueId:args.queueId,status:'acknowledged'},
  callRS:async(name,args)=>{assert.equal(name,submit);sent.push(args.payload);return receipt(entry);}
 });
 assert.deepEqual(await relay.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
 assert.deepEqual(sent,[payload]);
});

test('Space forwards pinned I2V, portrait, effect and assembly-prop deletes without a Local-only gate',async()=>{
 const official='request.official.'+'a'.repeat(64), sha256='b'.repeat(64);
 const rows=[
  ['npcs/animation-items','character.fixture/'+official,{officialRequestId:official,sha256}],
  ['npcs/portrait-groups','character.fixture/standard-idle',{sourceSha256:sha256}],
  ['effect',official,{sha256}],
  ['cinematics/assembly-props','prop.assembly.'+'b'.repeat(64),{revision:1,officialRequestId:official}],
 ].map(([root,path,expected])=>{
  const queueId='ngs.space.'+randomUUID();
  return {queueId,idempotencyKey:queueId,requestType:'file.delete',payload:{schemaVersion:'ngs.file-delete.v1',projectId:'binari',
   target:{root:'canonical-files/binari/'+root,path,kind:'directory'},expected}};
 });
 const proof=id=>'request.official.'+createHash('sha256').update(JSON.stringify(['request.official.v1','space','binari',id])).digest('hex');
 const forwarded=[];
 const relay=createSpaceRSQueueConsumer({callNGS:async(name,args)=>{
   if(name==='space_requests_pending')return {requests:rows};
   assert.equal(name,'space_requests_ack');
   return {queueId:args.queueId,status:'acknowledged'};
  },callRS:async(name,args)=>{
   assert.equal(name,'request_submit_space');assert.ok(rows.some(row=>row.queueId===args.queueId));
   forwarded.push(args.queueId);
   return {officialRequestId:proof(args.queueId),status:'registered',registeredAt:1};
 }});
 assert.equal((await relay.pollOnce()).acknowledged,rows.length);
 assert.deepEqual(forwarded,rows.map(row=>row.queueId));
});

test('Character Design uses the exact shared typed contract on the relay',async()=>{
 const first=makeQueue(),bad=makeQueue();
 const payload={schemaVersion:'ngs.character-design',projectId:'binari',action:'generate',
  title:'명선',intent:'선대 무당의 인물을 정의한다.',source:null,sourceNpcId:null};
 const good={...first,requestType:'character.design',payload};
 const broken={...bad,requestType:'character.design',payload:{...payload,action:'plan'}};
 const writes=[];
 const consumer=createRSQueueConsumer({callNGS:async(name,args)=>{
  if(name===list)return {requests:[good,broken]};
  writes.push(args.queueId);return {queueId:args.queueId,status:'acknowledged'};
 },callRS:async(name,args)=>{
  assert.equal(args.requestType,'character.design');assert.deepEqual(args.payload,payload);return receipt(good);
 }});
 const result=await consumer.pollOnce();
 assert.equal(result.acknowledged,1);
 assert.equal(result.rejected,1);
 assert.deepEqual(writes,[good.queueId]);
});

test('Story reference-only relay rejects duplicated source fields',async()=>{
 const first=makeQueue(),bad=makeQueue();
 const official='request.official.'+'7'.repeat(64);
 const payload={schemaVersion:'ngs.story-update.v1',projectId:'binari',storyId:official,
  expectedRevision:1,expectedOfficialRequestId:official,characterReferences:[{kind:'character-overview',id:'request.official.'+'8'.repeat(64)}]};
 const good={...first,requestType:'story.update',payload};
 const broken={...bad,requestType:'story.update',payload:{...payload,characterReferences:[{...payload.characterReferences[0],revision:1,officialRequestId:official}]}};
 const consumer=createRSQueueConsumer({callNGS:async(name,args)=>name===list?{requests:[good,broken]}:{queueId:args.queueId,status:'acknowledged'},
  callRS:async(_,args)=>{assert.equal(args.requestType,'story.update');assert.deepEqual(args.payload,payload);return receipt(good);}});
 const result=await consumer.pollOnce();
 assert.equal(result.acknowledged,1);
 assert.equal(result.rejected,1);
});


test('relay forwards queued prop document image links and story document links intact, but rejects invalid pins',async()=>{
 const official='request.official.'+'a'.repeat(64),storyId='request.official.'+'b'.repeat(64);
 const doc={schemaVersion:'ngs.prop-document',projectId:'binari',action:'link-images',title:'태항아리',
  intent:'태항아리 개요',source:{id:official,officialRequestId:official,revision:1},imagePropIds:['ritual-jar']};
 const story={schemaVersion:'ngs.story-update.v1',projectId:'binari',storyId,expectedRevision:2,
  expectedOfficialRequestId:storyId,propDocumentReferences:[official]};
 const rows=[
  {...makeQueue(),requestType:'prop.document',payload:doc},
  {...makeQueue(),requestType:'story.update',payload:story},
  {...makeQueue(),requestType:'prop.document',payload:{...doc,imagePropIds:['../outside']}},
 ];
 const writes=[];
 const relay=createRSQueueConsumer({
  callNGS:async(name,args)=>name===list?{requests:rows}:(writes.push(args.queueId),{queueId:args.queueId,status:'acknowledged'}),
  callRS:async(name,args)=>{
   assert.equal(name,'request_submit');
   const row=rows.find(r=>r.idempotencyKey===args.idempotencyKey);
   assert.ok(row&&row!==rows[2]);
   assert.equal(args.requestType,row.requestType);
   assert.deepEqual(args.payload,row.payload);
   return receipt(row);
  }
 });
 const result=await relay.pollOnce();
 assert.equal(result.acknowledged,2);
 assert.equal(result.rejected,1);
 assert.deepEqual(writes,rows.slice(0,2).map(x=>x.queueId));
});

test('relay forwards a typed scene graph and rejects an unsupported arrow trigger',async()=>{
 const id='state-4765e24e-be60-400e-b5de-0cacc89f7342',left='state-11111111-1111-4111-8111-111111111111',right='state-22222222-2222-4222-8222-222222222222';
 const row={...makeQueue(),requestType:'file.update',payload:{schemaVersion:'ngs.file-update.v1',projectId:'binari',
  target:{root:'canonical-files/binari/assemblies',path:'new',kind:'scene-graph'},
  expected:{revision:0,officialRequestId:null},
  content:{title:'씬 조립',initialMainStateId:id,mainStates:[{id,title:'시작',x:20,y:20,entryStateId:left,exitStateId:right,subStates:[{id:left,title:'장터',x:0,y:0},{id:right,title:'구매 완료',x:5,y:0}],subTransitions:[{from:left,to:right,trigger:{type:'puzzle-signal',puzzleId:'market',signal:'purchase-complete'}}]}],mainTransitions:[],storyId:'request.official.'+'a'.repeat(64),dialogueBindings:[],actorBindings:[],mapBindings:[],
   references:[{stateId:id,kind:'warp',id:'missing.portal'}]}}};
 const bad=structuredClone(row);bad.queueId=bad.idempotencyKey='ngs.local.133adb87-6749-4e12-9499-be08e5a8ac22';
 bad.payload.content.mainStates[0].subTransitions[0].trigger={type:'unsupported'};
 const consumer=createRSQueueConsumer({
  callNGS:async(name,args)=>name===list?{requests:[row,bad]}:{queueId:args.queueId,status:'acknowledged'},
  callRS:async(name,args)=>{assert.equal(name,submit);assert.deepEqual(args.payload,row.payload);return receipt(row);},
 });
 assert.deepEqual(await consumer.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
});

test('relay forwards independent puzzle scene reactions and rejects any host leaks',async()=>{
 const key=i=>'state-00000000-0000-4000-8000-'+String(i).padStart(12,'0');
 const [id,entry,returned,continuation,first,last]=[1,2,3,4,5,6].map(key);
 const node=(id,title)=>({id,title,x:0,y:0});
 const row={...makeQueue(),requestType:'file.update',payload:{schemaVersion:'ngs.file-update.v1',projectId:'binari',
  target:{root:'canonical-files/binari/assemblies',path:'new',kind:'scene-graph'},expected:{revision:0,officialRequestId:null},
  content:{title:'독립 퍼즐 씬',initialMainStateId:id,storyId:'request.official.'+'a'.repeat(64),references:[],dialogueBindings:[],actorBindings:[],mapBindings:[],
   mainStates:[{...node(id,'호스트'),entryStateId:entry,exitStateId:continuation,subStates:[node(entry,'시작'),node(returned,'복귀'),node(continuation,'다음')],
    subTransitions:[{from:returned,to:continuation}]}],mainTransitions:[],
   playback:{schemaVersion:'ngs.scene-playback.v1',propRecipes:[],audioCues:[],actions:[{type:'memory',stateId:entry,
    params:{id:'market',puzzleSceneId:'scene-market',triggerProp:'swaddle',returnStateId:returned,continuationStateId:continuation}}]},
   puzzleScenes:[{id:'scene-market',title:'장터',entryStateId:first,completionStateId:last,states:[node(first,'입장'),node(last,'완료')],
    transitions:[{from:first,to:last,trigger:{type:'puzzle-signal',puzzleId:'market',signal:'purchase-complete'}}],dialogueBindings:[],
    puzzle:{type:'market',params:{graphControl:true,coins:6,props:[],stateBridge:{}}}}]}}};
 const scope=row.payload.content.puzzleScenes[0], source=row.payload.content.storyId;
 scope.reactions=[{id:'inspect-swaddle',title:'안감 확인 반응',stateId:first,trigger:{type:'prop-button-state',propId:'swaddle',buttonIndex:1,state:'pressed'},
  dialogue:{presentation:'portrait',lines:[{dialogueId:source,revision:1,officialRequestId:source,lineId:'line-1'}]}}];
 scope.puzzle.params.props=[{id:'swaddle',inspection:{buttons:[
  {id:'buy-button',label:'사기',index:1,initialState:'idle',action:{type:'set-button-state',stateId:'pressed'}}]}}];
 scope.puzzle.params.stateBridge={unlock:{propId:'swaddle',buttonIndex:1,buttonState:'pressed'}};
 const bad=structuredClone(row);bad.queueId=bad.idempotencyKey='ngs.local.133adb87-6749-4e12-9499-be08e5a8ac22';
 bad.payload.content.mainStates[0].subTransitions.push({from:entry,to:first});
 const outside=structuredClone(row);outside.queueId=outside.idempotencyKey='ngs.local.133adb87-6749-4e12-9499-be08e5a8ac33';
 outside.payload.content.puzzleScenes[0].reactions[0].stateId=returned;
 const unindexed=structuredClone(row);unindexed.queueId=unindexed.idempotencyKey='ngs.local.133adb87-6749-4e12-9499-be08e5a8ac44';
 delete unindexed.payload.content.puzzleScenes[0].puzzle.params.props[0].inspection.buttons[0].index;
 const consumer=createRSQueueConsumer({
  callNGS:async(name,args)=>name===list?{requests:[row,bad,outside,unindexed]}:{queueId:args.queueId,status:'acknowledged'},
  callRS:async(name,args)=>{assert.equal(name,submit);assert.deepEqual(args.payload,row.payload);return receipt(row);},
 });
 assert.deepEqual(await consumer.pollOnce(),{seen:4,acknowledged:1,unresolved:0,rejected:3,deferred:0});
});

test('local RS relay registers a variant with a pinned prop image and acknowledges the original ticket',async()=>{
 const a={...makeQueue(),requestType:'npc.design.generate',payload:{
  schemaVersion:'ngs.npc-design-generate',projectId:'binari',kind:'variant',npcId:'npc.design-test',
  intent:'손에 속싸개를 들게 하고 나머지 외형은 유지',
  source:{id:'cutout-'+'d'.repeat(64),sha256:'a'.repeat(64)},
  propReference:{propId:'market-swaddle-wrap-04',revision:1,sha256:'b'.repeat(64),imageSha256:'c'.repeat(64)}
 }};
 const b={...makeQueue(),requestType:a.requestType,payload:{...a.payload,propReference:{...a.payload.propReference,imageSha256:'invalid'}}};
 let registered=0,acked=0;
 const relay=createRSQueueConsumer({callNGS:async(name,params)=>{
  if(name===list)return {requests:[b,a]};
  assert.equal(name,ack);assert.equal(params.queueId,a.queueId);assert.deepEqual(params.receipt,receipt(a));
  acked++;return {queueId:a.queueId,status:'acknowledged'};
 },callRS:async(name,params)=>{
  assert.equal(name,submit);assert.equal(params.idempotencyKey,a.idempotencyKey);
  assert.deepEqual(params.payload,a.payload);registered++;return receipt(a);
 }});
 assert.deepEqual(await relay.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
 assert.equal(registered,1);assert.equal(acked,1);
});

test('independent state Actor frame references reach the official request service through the relay',async()=>{
 const source=makeQueue(),bad=makeQueue(), from='state-4765e24e-be60-400e-b5de-0cacc89f7342';
 const fid='actor-frame-'+'a'.repeat(32), resource='request.official.'+'b'.repeat(64);
 const payload={schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:'canonical-files/binari/assemblies',path:'new',kind:'scene-graph'},
  expected:{revision:0,officialRequestId:null},content:{title:'Actor frames',initialMainStateId:from,
   mainStates:[{id:from,title:'Start',x:0,y:0,entryStateId:null,exitStateId:null,subStates:[],subTransitions:[],playerActorFrameId:fid}],
   mainTransitions:[],references:[],storyId:resource,dialogueBindings:[],actorBindings:[],mapBindings:[],defaultPlayerActorFrameId:fid,
   playerActorFrames:[{id:fid,title:'Start frame',actorId:resource}]}};
 const good={...source,requestType:'file.update',payload};
 const rejected={...bad,requestType:'file.update',payload:{...payload,content:{...payload.content,playerActorFrames:[]}}};
 const acks=[];
 const relay=createRSQueueConsumer({
  callNGS:async(name,args)=>{if(name===list)return {requests:[good,rejected]};acks.push(args.queueId);return {queueId:args.queueId,status:'acknowledged'};},
  callRS:async(name,args)=>{assert.equal(name,submit);assert.deepEqual(args.payload,payload);return receipt(good);}
 });
 assert.deepEqual(await relay.pollOnce(),{seen:2,acknowledged:1,unresolved:0,rejected:1,deferred:0});
 assert.deepEqual(acks,[good.queueId]);
});

test('card project relay uses official receipt project binding and rejects non-card family',async()=>{
 const row=makeQueue();row.requestType='card.original.generate';row.payload={projectId:'card-company',schemaVersion:'ngs.card-authoring.v1',kind:'card',title:'Fixture',brief:'Art',conceptId:'concept.'+randomUUID(),count:1};
 row.payload.conceptPin={id:row.payload.conceptId,revision:1,sha256:'f'.repeat(64)};
 const invalid={...makeQueue(),payload:{...makeQueue().payload,projectId:'card-company'}};
 let acked=0,submitted=0;
 const good='request.official.'+createHash('sha256').update(JSON.stringify(['request.official.v1','local','card-company',row.queueId])).digest('hex');
 const consumer=createRSQueueConsumer({callNGS:async(name,args)=>name===list?{requests:[row,invalid]}:(assert.deepEqual(args,{queueId:row.queueId,receipt:{officialRequestId:good,status:'registered'}}),acked++,{queueId:row.queueId,status:'acknowledged'}),callRS:async(name,args)=>{submitted++;assert.equal(args.payload.projectId,'card-company');return {officialRequestId:good,status:'registered'}}});
 const result=await consumer.pollOnce();assert.equal(result.acknowledged,1);assert.equal(result.rejected,1);assert.equal(acked,1);assert.equal(submitted,1);
 const wrong=createRSQueueConsumer({callNGS:async(name)=>{assert.equal(name,list);return {requests:[row]}},callRS:async()=>({officialRequestId:idFor(row.queueId),status:'registered'})});
 assert.equal((await wrong.pollOnce()).acknowledged,0);
});
