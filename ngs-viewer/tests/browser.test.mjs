// Browser protocol fixture: no credentials, network, or production queue.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

for(const committed of [false,true])test('approved Space popup relays requests and refreshes previously mounted sessions (cached '+committed+')',async()=>{
 const code=(await readFile(new URL('../public/browser.mjs',import.meta.url),'utf8'))
  .replaceAll("await import('/local-project-page.js')","boot()");
 const local='http://127.0.0.1:5281',space='https://fixture.binari.chatgpt.site';
 const events=new Map(),buttons=new Map(),status={textContent:''},store=new Map(),sent=[],localWrites=[],sessionChanges=[];
 let failSession=false;
 const queuePayload={requestType:'fixture.create',idempotencyKey:'viewer-test:1',payload:{projectId:'binari'}};
 const bridge={
  closed:false,
  postMessage(msg,target){
   assert.equal(target,space);sent.push(msg);
   const deliver=(status,value)=>{
    const response={type:'ngs-viewer.response.v1',nonce:msg.nonce,id:msg.id,status,
     headers:{'content-type':'application/json'},body:new TextEncoder().encode(JSON.stringify(value)).buffer};
    // Ignore spoofed origins and a forged reply from another WindowProxy.
    events.get('message')({origin:'https://evil.example',data:{...response,status:500},source:bridge});
    events.get('message')({origin:space,data:{...response,status:500},source:{}});
    events.get('message')({origin:space,data:response,source:bridge});
   };
   if(msg.path==='/api/viewer/manifest')return deliver(200,{projectId:'binari',files:[],resources:['project']});
   if(msg.path==='/__npcgen_session')return failSession?deliver(503,{error:'UPSTREAM_TEMPORARILY_UNAVAILABLE'}):deliver(200,{requestWritable:true,ttsVoiceEnabled:true});
   assert.equal(msg.path,'/api/requests');assert.equal(msg.method,'POST');
   assert.deepEqual(JSON.parse(msg.body),queuePayload);
   assert.equal(msg.headers['x-npcgen-csrf'],'0'.repeat(64));
   deliver(202,{status:'pending'});
  }
 };
 let polled=0;
 const projectStatus={textContent:'프로젝트를 불러오고 있습니다.'};
 const window={
  fetch:async(path,params)=>{
   if(path==='/__viewer/config')return Response.json({backend:'browser',committed,spaceOrigin:space,guardKey:'f'.repeat(64)});
   if(path==='/__viewer/local-session')return Response.json({requestWritable:false});
   localWrites.push(path);assert.equal(params.headers['x-ngs-viewer-key'],'f'.repeat(64));
   if(path==='/__viewer/sync/start')return Response.json({id:'abc'},{status:202});
   if(path==='/__viewer/sync/poll')return Response.json(++polled===1?{state:'running',committed:true,jobs:[{id:'j1',path:'/api/viewer/manifest'}]}:{state:'completed',result:{files:0,changed:0,removed:0}});
   if(path==='/__viewer/sync/reply?id=abc&job=j1'){assert.equal(bootStarted,true);return Response.json({ok:true});}
   assert.equal(path,'/__viewer/sync/detach');return Response.json({ok:true});
  },
  addEventListener:(name,fn)=>events.set(name,fn),
  dispatchEvent(event){assert.equal(event.type,'ngs-session-changed');sessionChanges.push(window.fetch('/__npcgen_session').then(r=>r.json()));},
  open(url){assert.match(url,/\/viewer\/bridge#[a-f0-9]{64}\.5281$/);return bridge;},
 };
 let bootStarted=false;
 let started;
 let done;
 const booted=new Promise(resolve=>{started=resolve;});
 const syncFinished=new Promise(resolve=>{done=resolve;});
 Object.defineProperty(status,'textContent',{set(value){this.value=value;if(value.includes('파일 0개'))done();},get(){return this.value;}});
 await runInNewContext('(async()=>{'+code+'})()',{
  ArrayBuffer,performance,crypto,URL,URLSearchParams,Response,Error,Event,location:{origin:local},window,
  setTimeout:(cb,ms)=>ms===1000||ms===5000||ms>=20_000?0:setTimeout(cb,ms),clearTimeout,
  Request:class extends Request{constructor(input,init){super(new URL(input,local),init);}},
  sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
  document:{querySelector:selector=>selector==='#viewer-state'?status:selector==='#status'?projectStatus:
   {addEventListener:(name,fn)=>buttons.set(selector+name,fn)}},boot:()=>{bootStarted=true;started();},
 });
 if(!committed)assert.match(projectStatus.textContent,/아직 열 수 있는 프로젝트가 없어요/);
 if(committed){await booted;assert.deepEqual(await (await window.fetch('/__npcgen_session')).json(),{requestWritable:false});}
 buttons.get('#viewer-linkclick')();
 const nonce=store.get('ngs-viewer.bridge-nonce.v1');
 events.get('message')({origin:'https://evil.example',source:bridge,data:{type:'ngs-viewer.ready.v1',nonce}});
 assert.equal(sent.length,0);
 events.get('message')({origin:space,source:bridge,data:{type:'ngs-viewer.ready.v1',nonce}});
 events.get('message')({origin:space,source:bridge,data:{type:'ngs-viewer.ready.v1',nonce}});
 if(committed)assert.deepEqual(await Promise.all(sessionChanges),[{requestWritable:true,ttsVoiceEnabled:true}]);
 else assert.deepEqual(sessionChanges,[]);
 await booted;await syncFinished;
 failSession=true;
 assert.deepEqual(await (await window.fetch('/__npcgen_session')).json(),{requestWritable:false});
 failSession=false;
 assert.deepEqual(await (await window.fetch('/__npcgen_session')).json(),{requestWritable:true,ttsVoiceEnabled:true});
 assert.match(status.textContent,/로컬 R2\/D1 파일 0개/);
 const result=await window.fetch('/api/requests',{method:'POST',
  headers:{'Content-Type':'application/json','X-NPCGen-Csrf':'0'.repeat(64),'X-NPCGen-Frontend-Context':'space.'+'0'.repeat(64)},
  body:JSON.stringify(queuePayload)});
 assert.equal(result.status,202);
 assert.deepEqual(await result.json(),{status:'pending'});
 assert.equal(sent.filter(msg=>msg.path==='/api/requests').length,1);
 assert.deepEqual(localWrites,['/__viewer/sync/detach','/__viewer/sync/start','/__viewer/sync/poll','/__viewer/sync/reply?id=abc&job=j1','/__viewer/sync/poll']);
});
