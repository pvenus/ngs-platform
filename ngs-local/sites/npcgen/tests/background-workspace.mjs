import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,realpathSync,rmSync,renameSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createLocalProjectPageServer} from '../build/local-project-page-server.mjs';
import {fileDeleteType,backgroundFolderDeletePayload,validBackgroundFolderDelete} from '../build/prop-folder-delete-contract.mjs';
import {backgroundPath,backgroundVisionType,backgroundVisionSchema,backgroundResultSchema,backgroundFields} from '../build/cinematic-sequence-contract.mjs';

test('Local workspace retires standalone requests but preserves reads and the paired workflow',async t=>{
 const parent=mkdtempSync(join(realpathSync(tmpdir()),'ngs-bg-'));t.after(()=>rmSync(parent,{force:true,recursive:true}));
 const root=join(parent,'projects');mkdirSync(root,{mode:0o700});
 const project=join(root,'binari'),folder=join(project,'cinematics','backgrounds');
 mkdirSync(project,{mode:0o700});writeFileSync(join(project,'project.json'),'{"name":"비나리"}',{mode:0o600});
 const jobs=[];let deleteReady=false,pixelReady=false;const server=createLocalProjectPageServer({root,readBackgroundVisionReady:async()=>pixelReady,readBackgroundDeleteReady:async()=>deleteReady,
  requestQueue:{enqueue(cmd){jobs.push(cmd);return {status:'queued'};}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port,base=backgroundPath+'?projectId=binari';
 assert.equal((await fetch(origin+base)).status,401);
 assert.equal((await fetch(origin+'/catalog-roster-edit.mjs')).status,200);
 assert.equal((await fetch(origin+'/background-playback.mjs')).status,200);
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0],settings=await boot.json();
 assert.equal(settings.backgroundSourceEnabled,undefined);
 const get=path=>fetch(origin+path,{headers:{cookie}});
 const post=(p,type='background.source.generate')=>fetch(origin+'/api/requests',{method:'POST',headers:{cookie,origin,'content-type':'application/json',
  'x-npcgen-csrf':settings.csrfToken,'x-npcgen-frontend-context':settings.contextId},
  body:JSON.stringify({requestType:type,idempotencyKey:'fixture-background',payload:p})});
 const payload={schemaVersion:'ngs.background-source-generate.v1',projectId:'binari',title:'테스트 원본',timeOfDay:'해질녘',season:'늦가을',
  mood:'적막',color:'먹색',location:'한옥 마당',requirements:'마루와 문턱을 구분',additionalNotes:''};
 for(const [k] of backgroundFields.filter(([k])=>k!=='additionalNotes'))assert.equal((await post({...payload,[k]:''})).status,400,k);
 assert.equal((await post(payload)).status,400);assert.deepEqual(jobs,[]);
 assert.deepEqual(await (await get(base)).json(),{backgrounds:[]});
 mkdirSync(folder,{recursive:true,mode:0o700});
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXZkAAAAASUVORK5CYII=','base64');
 const sha256=createHash('sha256').update(png).digest('hex');
 const row={schemaVersion:backgroundResultSchema,projectId:'binari',officialRequestId:'request.official.'+'a'.repeat(64),
  title:payload.title,sha256,bytes:png.length,width:1536,height:1024};
 writeFileSync(join(folder,sha256+'.json'),JSON.stringify(row),{mode:0o600});
 assert.deepEqual(await (await get(base)).json(),{backgrounds:[]});
 writeFileSync(join(folder,sha256+'.png'),png,{mode:0o600});
 const list=await (await get(base)).json();assert.deepEqual(list.backgrounds.map(x=>x.title),[row.title]);
 assert.deepEqual(Buffer.from(await (await get(base+'&image='+sha256)).arrayBuffer()),png);
 const deletion=backgroundFolderDeletePayload({id:sha256,expected:{sourceRequestId:row.officialRequestId}});
 assert.equal((await post(deletion,fileDeleteType)).status,404);
 deleteReady=true;
 assert.equal((await (await get('/__npcgen_session')).json()).backgroundDeleteEnabled,true);
 assert.deepEqual(deletion.target,{root:'canonical-files/binari/cinematics/backgrounds',path:sha256,kind:'directory'});
 assert.ok(validBackgroundFolderDelete(deletion));
 assert.equal((await post({...deletion,target:{...deletion.target,path:'../a.png'}},fileDeleteType)).status,400);
 assert.equal((await post({...deletion,target:{...deletion.target,path:sha256+'.png',kind:'file'}},fileDeleteType)).status,400);
 assert.equal((await post(deletion,fileDeleteType)).status,202);
 assert.deepEqual(jobs.map(x=>x.payload),[deletion]);
 const chain={...payload,schemaVersion:backgroundVisionSchema,spiritualRequirements:'원본 구도를 유지한 마른 먹선'};
 assert.equal((await post({...chain,schemaVersion:'ngs.background-pixel-workflow.v2'},'background.pixel.workflow')).status,400);
 assert.equal((await post(chain,backgroundVisionType)).status,404);
 pixelReady=true;
 assert.equal((await (await get('/__npcgen_session')).json()).backgroundVisionEnabled,true);
 assert.equal((await post({...chain,resize:384},backgroundVisionType)).status,400);
 assert.equal((await post(chain,backgroundVisionType)).status,202);
 assert.deepEqual(jobs.at(-1).payload,chain);

 assert.equal((await get(base+'&image='+sha256)).status,200);

});

test('background create dialog marks each required field and submits optional notes without demanding them',{skip:!process.env.CHROME_BIN},async t=>{
 const {createServer}=await import('node:http');const {createReadStream}=await import('node:fs');
 const {execFile}=await import('node:child_process');const {promisify}=await import('node:util');
 const profile=mkdtempSync(join(realpathSync(tmpdir()),'ngs-bg-browser-'));t.after(()=>rmSync(profile,{force:true,recursive:true}));
 const html=`<!doctype html><meta charset="utf-8"><div id="tools"></div><ul id="items"></ul><article id="detail"></article>
 <p id="result">RUN</p><script type="module">
 import {mountBackgroundWorkspace} from '/cinematic-workspace-ui.mjs';
 const id=x=>document.getElementById(x),assert=(v,m)=>{if(!v)throw Error(m);};
 try{
 let received,max=0,syncPending=false;
 const saved=[];
 const backgrounds=[1,2,3].map(n=>({title:'장면 '+n,officialRequestId:'request.official.'+String(n).repeat(64),sha256:String(n).repeat(64),width:1536,height:1024}));
 await mountBackgroundWorkspace({items:id('items'),detail:id('detail'),tools:id('tools'),projectId:'binari',
  signal:new AbortController().signal,request:async()=>({backgrounds:[...backgrounds],syncPending}),navigate:()=>'',visionEnabled:true,
  deleteItem:async row=>{saved.push(row.title);},submit:async req=>{
   received=req;max++;return Response.json({status:'queued',queueId:'ngs.local.a82bf7f5-c880-49e5-b490-3712b02eef72'},{status:202});}});
 const search=id('background-search');
 assert(search?.matches('input.npc-search[type=search]'),'shared search missing');
 assert(search.nextElementSibling?.getAttribute('aria-label')==='목록 페이지'&&search.nextElementSibling.nextElementSibling?.classList.contains('catalog-roster-edit-status'),'search and shared pagination not above the roster');
 assert(search.getAttribute('aria-label')==='배경 검색'&&!document.querySelector('label[for=background-search]'),'search accessible label or duplicate visible label');
 document.querySelector('[aria-label="배경 생성 요청"]').click();
 const form=document.querySelector('dialog form'),button=form.querySelector('button[type=submit]');
 assert(button.disabled,'required gate missing');
 const required={title:'이름',timeOfDay:'저녁',season:'가을',mood:'고요',color:'먹색',location:'안채',requirements:'문턱 보여주기',spiritualRequirements:'붉은 안개'};
 for(const [k,v] of Object.entries(required)){
  const input=form.elements.namedItem(k);assert(input.required,k+' not marked');
  input.value=v;input.dispatchEvent(new Event('input',{bubbles:true}));
 }
 assert(!button.disabled&&!form.elements.namedItem('additionalNotes').required,'optional field blocked');
 form.requestSubmit();
 await new Promise(r=>setTimeout(r,20));
 assert(max===1&&received.requestType==='background.vision.workflow'&&received.payload.additionalNotes===''&&received.payload.location==='안채'&&received.payload.requirements==='문턱 보여주기'&&received.payload.spiritualRequirements==='붉은 안개','wrong request');
 const modify=document.querySelector('[aria-label="목록 편집"]'),checks=[...id('items').querySelectorAll('input[type=checkbox]')];
 assert(modify.textContent===''&&modify.querySelector('svg')&&checks.every(x=>x.hidden),'icon or hidden state wrong');
 modify.click();
 assert(checks.every(x=>!x.hidden)&&modify.getAttribute('aria-pressed')==='true','edit mode not opened');
 checks[0].click();checks[2].click();
 id('tools').querySelector('.prop-animation-delete').click();
 const confirm=document.querySelector('dialog[open] .prop-animation-delete');
 assert(saved.length===0&&confirm,'no confirmation boundary');
 confirm.click();await new Promise(r=>setTimeout(r,20));
 assert(JSON.stringify(saved)===JSON.stringify(['장면 1','장면 3']),'did not submit separately for selected rows');
 assert(id('items').querySelectorAll('li').length===3,'optimistically erased rows');
 const link=id('items').querySelector('a');link.click();
 await new Promise(r=>setTimeout(r,15));
 assert(id('background-search')===search&&link.getAttribute('aria-current')==='page'&&id('detail').querySelector('h3').textContent==='장면 1','selection unexpectedly reloaded');
 backgrounds.push(...Array.from({length:27},(_,i)=>({title:'새 배경 '+i,sha256:(i+20).toString(16).padStart(64,'0'),width:1536,height:1024})));
 id('tools').querySelector('[aria-label="목록 새로고침"]').click();
 await new Promise(r=>setTimeout(r,15));
 assert(id('background-search')===search&&id('items').querySelectorAll('li').length===25,'refresh did not use pager');
 search.nextElementSibling.querySelector('[data-page=next]').click();
 assert(id('items').querySelectorAll('li').length===5,'second page count wrong');
 syncPending=true;
 const detailHeading=id('detail').querySelector('h3');
 id('tools').querySelector('[aria-label="목록 새로고침"]').click();
 await new Promise(r=>setTimeout(r,15));
 assert(id('detail').querySelector('h3')===detailHeading&&id('detail').textContent.includes('마지막으로 확인한 목록'),'sync dropped current detail');
 syncPending=false;backgrounds.pop();
 await new Promise(r=>setTimeout(r,3050));
 assert(!id('detail').textContent.includes('마지막으로 확인한 목록')&&id('background-search')===search,'list did not recover automatically');

 id('result').textContent='PASS';
 }catch(e){id('result').textContent=e.message;}
 </script>`;
 const http=createServer((req,res)=>{
  if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(req.url)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+req.url,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(r=>http.listen(0,'127.0.0.1',r));t.after(()=>http.close());
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--disable-gpu','--disable-background-networking',
  '--no-first-run','--user-data-dir='+profile,'--virtual-time-budget=5000','--dump-dom','http://127.0.0.1:'+http.address().port+'/'],
  {timeout:25000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});

test('one gallery item owns both published stills, never the draft, and accepts only a single reference on new Local requests',async t=>{
 const {backgroundAnimationType:type,priorBackgroundAnimationSchema:schema}=await import('../build/cinematic-sequence-contract.mjs');
 const parent=mkdtempSync(join(realpathSync(tmpdir()),'ngs-bg-animation-'));t.after(()=>rmSync(parent,{force:true,recursive:true}));
 const root=join(parent,'projects'),project=join(root,'binari'),folder=join(project,'cinematics','backgrounds');
 mkdirSync(folder,{mode:0o700,recursive:true});writeFileSync(join(project,'project.json'),'{"name":"비나리"}',{mode:0o600});
 const jobs=[],server=createLocalProjectPageServer({root,readBackgroundAnimationReady:async()=>true,
  requestQueue:{enqueue(cmd){jobs.push(cmd);return {status:'queued'};}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port,base=backgroundPath+'?projectId=binari';
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0],settings=await boot.json();
 assert.equal(settings.backgroundAnimationEnabled,true);
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),oid='request.official.'+'e'.repeat(64);
 const derived=key=>'request.official.'+sha(JSON.stringify([oid,key]));
 const pub=(suffix,id)=>{
  const png=Buffer.alloc(80,suffix),h=sha(png);
  writeFileSync(join(folder,h+'.json'),JSON.stringify({schemaVersion:backgroundResultSchema,projectId:'binari',officialRequestId:id,
   title:'안뜰 · '+suffix,sha256:h,bytes:png.length,width:1536,height:1024}),{mode:0o600});
  writeFileSync(join(folder,h+'.png'),png,{mode:0o600});return h;
 };
 const cinematic=pub('시네마틱 원본',derived('background_cinematic_source'));
 const draft=pub('픽셀 생성본',derived('background_pixel_generate'));
 const pixel=pub('픽셀 보정',oid);
 const {backgrounds}=await (await fetch(origin+base,{headers:{cookie}})).json();
 assert.deepEqual(backgrounds.map(x=>[x.displayTitle,x.cinematic.sha256,x.pixel.sha256]),[['안뜰',cinematic,pixel]]);
 const playback={durationFrames:264,speedCurve:[{frame:0,rate:1/3}],cameraCurve:[{frame:0,x:.5,y:.5,zoom:1}]};
 const payload={schemaVersion:schema,projectId:'binari',backgroundSha256:pixel,motionPrompt:'Continuous seamless ambient loop, static camera. Lantern flame keeps flickering.',references:{cinematic,pixel},playback};
 const post=p=>fetch(origin+'/api/requests',{method:'POST',headers:{cookie,origin,'content-type':'application/json',
  'x-npcgen-csrf':settings.csrfToken,'x-npcgen-frontend-context':settings.contextId},
  body:JSON.stringify({requestType:type,idempotencyKey:'fixture-background-animation',payload:p})});
 assert.equal((await post({...payload,references:{cinematic:draft}})).status,404);
 assert.equal((await post({...payload,motionPrompt:'A leaf stops.'})).status,400);
 assert.equal((await post({...payload,playback:{...playback,durationFrames:135}})).status,400);
 assert.equal((await post(payload)).status,400);
 const single={...payload,references:{pixel}};
 assert.equal((await post(single)).status,202);
 assert.deepEqual(jobs.map(x=>x.payload),[single]);
 const group='request.official.'+'8'.repeat(64);
 const seq='request.official.'+sha(JSON.stringify([group,'background_animation_cinematic']));
 const seqDir=join(project,'cinematics','sequences',seq);
 mkdirSync(seqDir,{recursive:true,mode:0o700});
 writeFileSync(join(seqDir,'manifest.json'),JSON.stringify({schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',
  officialRequestId:seq,sourceSha256:cinematic,group:{requestId:group,variant:'cinematic',backgroundSha256:pixel},
  frameCount:45,frames:Array.from({length:45},(_,index)=>({index,sha256:'f'.repeat(64),bytes:80})),
  masterFps:24,width:1024,height:704,upscale:{model:'seedvr2-7b-fp16',scale:2,sourceWidth:512,sourceHeight:352},playback}),{mode:0o600});
 assert.deepEqual((await (await fetch(origin+base+'&groups='+pixel,{headers:{cookie}})).json()).groups.map(x=>[x.requestId,x.variants]),
  [[group,{cinematic:{id:seq,sourceSha256:cinematic}}]]);
 const meta=join(project,'cinematics','meta'),native=join(folder,'sequences');
 mkdirSync(meta,{mode:0o700});mkdirSync(native,{mode:0o700});
 renameSync(seqDir,join(native,seq));
 writeFileSync(join(meta,'content.json'),JSON.stringify({schemaVersion:'ngs.cinematic-folder-catalog.v1',
  sequenceLocations:{[seq]:{kind:'background',sourceSha256:cinematic}},resultLocations:{},archiveSequenceIds:[]}),{mode:0o600});
 assert.deepEqual((await (await fetch(origin+base+'&groups='+pixel,{headers:{cookie}})).json()).groups.map(x=>[x.requestId,x.variants]),
  [[group,{cinematic:{id:seq,sourceSha256:cinematic}}]]);
 const sourceIndex=join(folder,'meta','content.json'),sourceIds=[cinematic,draft,pixel],entries={};
 const orphan=pub('이전 경로',oid);
 mkdirSync(join(folder,'meta'),{mode:0o700});
 for(const id of sourceIds){
  const target=join(folder,id);mkdirSync(target,{mode:0o700});
  for(const extension of ['json','png'])renameSync(join(folder,id+'.'+extension),join(target,'source.'+extension));
  entries[id]={sha256:sha(readFileSync(join(target,'source.json')))};
 }
 writeFileSync(sourceIndex,JSON.stringify({schemaVersion:'ngs.background-folder-catalog.v1',itemIds:sourceIds,entries}),{mode:0o600});
 assert.deepEqual((await (await fetch(origin+base,{headers:{cookie}})).json()).backgrounds
  .map(x=>[x.displayTitle,x.cinematic.sha256,x.pixel.sha256]),[['안뜰',cinematic,pixel]]);
 assert.equal((await fetch(origin+base+'&image='+orphan,{headers:{cookie}})).status,404);
 const image=await fetch(origin+base+'&image='+pixel,{headers:{cookie}});
 assert.equal(image.status,200);assert.equal(sha(Buffer.from(await image.arrayBuffer())),pixel);
 assert.equal((await post(single)).status,202);
 assert.deepEqual((await (await fetch(origin+base+'&groups='+pixel,{headers:{cookie}})).json()).groups.map(x=>[x.requestId,x.variants]),
  [[group,{cinematic:{id:seq,sourceSha256:cinematic}}]]);
 const pointer=join(folder,pixel,'source.json');writeFileSync(pointer,Buffer.concat([readFileSync(pointer),Buffer.from(' ')]));
 assert.equal((await fetch(origin+base,{headers:{cookie}})).status,503);
});

test('background preview lists gameplay variants as independently playable rows in Chromium',{skip:!process.env.CHROME_BIN},async t=>{
 const {createServer}=await import('node:http');const {createReadStream}=await import('node:fs');
 const {execFile}=await import('node:child_process');const {promisify}=await import('node:util');
 const profile=mkdtempSync(join(realpathSync(tmpdir()),'ngs-bg-pair-browser-'));t.after(()=>rmSync(profile,{force:true,recursive:true}));
 const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXZkAAAAASUVORK5CYII=','base64');
 const html=`<!doctype html><meta charset="utf-8"><div id="tools"></div><ul id="items"></ul><article id="detail"></article>
 <p id="result">RUN</p><script type="module">
 import {mountBackgroundWorkspace} from '/cinematic-workspace-ui.mjs';
 const assert=(v,m)=>{if(!v)throw Error(m);};
 const pixel={sha256:'b'.repeat(64),width:1536,height:1024,title:'안뜰 · 픽셀 보정'};
 const original={...pixel,sha256:'a'.repeat(64),title:'안뜰 · 시네마틱 원본'};
 const spiritual={...pixel,sha256:'9'.repeat(64),title:'안뜰 · 영적 시야'};
 const pr='request.official.'+'c'.repeat(64),co='request.official.'+'d'.repeat(64),px='request.official.'+'e'.repeat(64);
 const refs={spiritual:{id:co,sourceSha256:spiritual.sha256},pixel:{id:px,sourceSha256:pixel.sha256}};
 const soloGroup='request.official.'+'1'.repeat(64),soloSequence='request.official.'+'2'.repeat(64);
 const soloPixel={id:soloSequence,sourceSha256:pixel.sha256};
 const spiritOnlyGroup='request.official.'+'3'.repeat(64),spiritOnlySequence='request.official.'+'4'.repeat(64);
 const soloSpirit={id:spiritOnlySequence,sourceSha256:spiritual.sha256};
 const playback={durationFrames:264,speedCurve:[{frame:0,rate:1/3}],cameraCurve:[{frame:0,x:.5,y:.5,zoom:1}]};
 const concept={schemaVersion:'ngs.background-source-result.v1',projectId:'binari',officialRequestId:'request.official.'+'3'.repeat(64),title:'독립 구도안',sha256:'7'.repeat(64),width:2560,height:1440};
 const normal={...concept,sha256:'5'.repeat(64),title:'새 안뜰 · 비영안'};
 const adjustedSpirit={...normal,sha256:'6'.repeat(64),title:'새 안뜰 · 영안'};
 const backgrounds=[{...pixel,displayTitle:'안뜰',variants:{spiritual,pixel}},concept,
  {...normal,displayTitle:'새 안뜰',variants:{normal,spiritual:adjustedSpirit}}];
 const sent=[],loadedSequences=[];let groupLoads=0;
 // One decoded fixture pixel suffices for testing the player DOM and its frame URL contract.
 const sample=document.createElement('img');
 sample.src='data:image/png;base64,${image.toString('base64')}';
 await sample.decode();
 Object.defineProperty(sample,'src',{set(value){
  const query=new URL(value,location.origin).searchParams;
  assert(query.has('sequence')&&query.has('frame'),'not a frame endpoint');
 }});
 sample.decode=()=>Promise.resolve();
 globalThis.Image=function(){return sample;};
 const untilReady=(host,selector)=>new Promise(resolve=>{
  const observer=new MutationObserver(check);
  function check(){const match=host.querySelector(selector);if(match){observer.disconnect();resolve(match);}}
  observer.observe(host,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});check();
 });
 const call=async url=>{
  const params=new URL(url,location.origin).searchParams;
  if(params.has('groups')){groupLoads++;return {groups:[{requestId:pr,title:'안개',variants:refs},{requestId:soloGroup,title:'픽셀만',variants:{pixel:soloPixel}},
    {requestId:spiritOnlyGroup,title:'영적만',variants:{spiritual:soloSpirit}}]};}
  if(params.has('sequence')){
   const id=params.get('sequence'),variant=id===co||id===spiritOnlySequence?'spiritual':'pixel';
   loadedSequences.push(id);
   const groupId=id===soloSequence?soloGroup:id===spiritOnlySequence?spiritOnlyGroup:pr;
   return {playback,revision:0,sequence:{schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',officialRequestId:id,
    sourceSha256:refs[variant].sourceSha256,group:{requestId:groupId,variant,backgroundSha256:pixel.sha256},width:1024,height:576,
    upscale:{model:'seedvr2-7b-fp16',scale:2,sourceWidth:512,sourceHeight:288},
    masterFps:24,frameCount:45,frames:Array.from({length:45},(_,index)=>({index,sha256:'f'.repeat(64),bytes:90})),playback}};
  }
  return {backgrounds};
 };
 let abort=new AbortController(),routed;
 const mount=(panel,item=pixel.sha256)=>mountBackgroundWorkspace({items:document.querySelector('#items'),detail:document.querySelector('#detail'),
  tools:document.querySelector('#tools'),projectId:'binari',item,panel,visionEnabled:true,animationEnabled:true,animationUpscaleEnabled:true,
  signal:abort.signal,request:call,navigate:options=>{routed=options;return '?'+new URLSearchParams(options);},submit:async req=>{
   sent.push(req);return Response.json({status:'queued',queueId:'ngs.local.a82bf7f5-c880-49e5-b490-3712b02eef72'},{status:202});
  }});
 try{
  const realRaf=globalThis.requestAnimationFrame,realCancel=globalThis.cancelAnimationFrame;
  let pending,nextId=0;
  globalThis.requestAnimationFrame=fn=>(pending=fn,++nextId);
  globalThis.cancelAnimationFrame=()=>{pending=undefined;};
  const frame=time=>{const callback=pending;pending=undefined;callback?.(time);};
  await mount('play'); // Old bookmarks open the merged source tab.
  const active=document.querySelector('#background-tab-source'),play=document.querySelector('[data-flag="seojin.spiritSight"]');
  assert(routed.item===pixel.sha256&&active?.getAttribute('aria-selected')==='true','legacy play URL did not open source');
  assert(document.querySelectorAll('#detail [role=tab]').length===2&&!document.querySelector('#background-tab-play'),'separate play tab still present');
  const stage=document.querySelector('.background-playable-stage');
  const spirit=stage.querySelector('[data-layer=spirit]'),normal=stage.querySelector('[data-layer=normal]');
  assert(groupLoads===0&&!document.querySelector('#detail canvas')&&pending===undefined,'source loads animation or runs an idle clock');
  const enlarged=async(label,source)=>{
   const trigger=document.querySelector('[aria-label="'+label+' 확대"]');
   trigger.click();
   const popup=document.querySelector('dialog.background-media-dialog[open]');
   assert(new URL(popup?.querySelector('img')?.src).searchParams.get('image')===source.sha256,'wrong still in popup');
   popup.querySelector('button').click();await new Promise(r=>setTimeout(r,25));
  };
  assert(spirit.style.opacity==='0'&&normal.style.opacity==='1','pixel still is not the default');
  await enlarged('일반 픽셀 이미지',pixel);
  play.click();frame(0);frame(160);
  const incoming=Number(spirit.style.opacity);
  assert(play.getAttribute('aria-pressed')==='true'&&incoming>0&&incoming<1,'cannot blend toward spirit mode');
  play.click();frame(210);frame(260);
  assert(Number(spirit.style.opacity)>0&&Number(spirit.style.opacity)<incoming,'cannot reverse an in-progress blend');
  frame(800);assert(spirit.style.opacity==='0'&&pending===undefined,'did not settle on pixel still');
  play.click();frame(900);frame(1500);
  assert(spirit.style.opacity==='1'&&pending===undefined,'did not settle on spiritual still');
  await enlarged('영적 시야 이미지',spiritual);
  assert(![...stage.querySelectorAll('img')].some(img=>img.src.includes(original.sha256)),'play view exposed raw art');
  document.querySelector('[aria-label="배경 생성 요청"]').click();
  const sourceForm=document.querySelector('dialog[open] form'),source=sourceForm.querySelector('select');
  assert([...source.options].some(option=>option.value===pixel.sha256),'visible scene pin missing from existing scene picker');
  source.value=pixel.sha256;
  for(const [key,value] of Object.entries({title:'변경된 안뜰',timeOfDay:'저녁',season:'가을',mood:'고요함',color:'붉은색',
   location:'오래된 마당',requirements:'마당에 비가 내리는 구성',spiritualRequirements:'문틈에 소용돌이'}))sourceForm.elements[key].value=value;
  sourceForm.dispatchEvent(new Event('input',{bubbles:true}));
  sourceForm.requestSubmit();await new Promise(r=>setTimeout(r,25));
  assert(sent.length===1&&sent[0].requestType==='background.pixel.workflow'&&
   sent[0].payload.schemaVersion==='ngs.background-pixel-workflow.v2'&&sent[0].payload.sourceSceneSha256===pixel.sha256&&sent[0].payload.spiritualRequirements==='문틈에 소용돌이',
   'selected existing scene must send exactly the visible scene SHA');
  abort.abort();abort=new AbortController();
  globalThis.requestAnimationFrame=realRaf;globalThis.cancelAnimationFrame=realCancel;
  await mount('animations');
  assert(![...document.querySelectorAll('button')].some(b=>b.textContent.endsWith('애니메이션 추가')),
   'historical pixel playback must not offer pixel-animation generation');
  const split=document.querySelector('[data-catalog-media="background-animations"]');
  const list=split.querySelector('.cinematic-animation-list'),right=split.querySelector('.cinematic-animation-preview');
  const search=list.querySelector('input[type="search"]');
  assert(split.children[0]===list&&split.children[1]===right&&search.nextElementSibling.matches('.concept-roster-pager')&&
   list.querySelector('ul a[aria-current="page"]'),'animation list not using common split/search/pager');
  const host=document.querySelector('.background-animation-player');
  const subTitles=()=>[...list.querySelectorAll('a.cinematic-animation-select')].map(link=>link.textContent.trim());
  const selectAnimation=async(title,id)=>{
   const entry=[...list.querySelectorAll('a.cinematic-animation-select')].find(link=>link.textContent.trim()===title);
   assert(entry,'missing animation row '+title);
   if(entry.getAttribute('aria-current')!=='page')entry.click();
   const range=await untilReady(host,'input[type=range]:enabled');
   assert(entry.getAttribute('aria-current')==='page'&&host.querySelectorAll('canvas').length===1&&
    host.querySelectorAll('input[type=range]').length===1&&!host.querySelector('[data-flag="seojin.spiritSight"]')&&
    loadedSequences.at(-1)===id,'preview should render only the selected animation '+title);
   return range;
  };
  assert(JSON.stringify(subTitles())===JSON.stringify(['안개 · 일반 픽셀','안개 · 영적 시야','픽셀만 · 일반 픽셀','영적만 · 영적 시야']),
   'request containing both results should be two rows alongside standalone rows');
  const range=await selectAnimation('안개 · 일반 픽셀',px);
  assert(loadedSequences.length===1,'the unselected result must not load');
  range.value=48;range.dispatchEvent(new Event('input',{bubbles:true}));
  assert(host.textContent.includes('2.00초'),'selected player could not seek');

  for(const [title,label,sequenceId,source] of [
   ['안개 · 일반 픽셀','일반 픽셀 이미지',px,pixel],['안개 · 영적 시야','영적 시야 이미지',co,spiritual],
  ]){
   await selectAnimation(title,sequenceId);
   assert(split.querySelectorAll('button[aria-label$="업스케일링 요청"]').length===1,'unselected upscale control was rendered');
   const count=sent.length;
   document.querySelector('[aria-label="'+label+' 업스케일링 요청"]').click();
   document.querySelector('dialog[open] form').requestSubmit();await new Promise(r=>setTimeout(r,25));
   assert(sent.length===count+1&&sent.at(-1)?.requestType==='background.animation.upscale'&&sent.at(-1).payload.schemaVersion==='ngs.background-animation-upscale.v1'&&
    sent.at(-1).payload.sequenceId===sequenceId&&sent.at(-1).payload.sourceSha256===source.sha256&&sent.at(-1).payload.expectedRevision===0&&
    JSON.stringify(sent.at(-1).payload.playback)===JSON.stringify(playback),'upscale request did not preserve exact selected track');

   [...document.querySelectorAll('#detail button')].find(b=>b.textContent===label+' 확대').click();
   const popup=document.querySelector('dialog.background-media-dialog[open]');
   assert(popup?.querySelector('h3')?.textContent===label+' 애니메이션','wrong individual popup');
   const frames=await untilReady(popup,'[aria-label="PNG 원본 프레임"]:enabled');
   assert(popup.querySelectorAll('canvas').length===1&&frames&&!frames.disabled&&frames.max==='45'&&popup.querySelector('canvas').width===1024&&popup.textContent.includes('2× 업스케일'),'not one upscaled frame player');
   frames.value='4';frames.dispatchEvent(new Event('input',{bubbles:true}));
   assert(popup.textContent.includes('PNG 원본 프레임 4 / 45'),'native scrub did not seek');
   [...popup.querySelectorAll('button')].find(b=>b.textContent==='다음 프레임').click();
   assert(popup.textContent.includes('PNG 원본 프레임 5 / 45'),'native stepping failed');
   popup.querySelector('button').click();await new Promise(r=>setTimeout(r,25));
  }
  await selectAnimation('픽셀만 · 일반 픽셀',soloSequence);
  await selectAnimation('영적만 · 영적 시야',spiritOnlySequence);
  search.value='일반 픽셀';search.dispatchEvent(new Event('input',{bubbles:true}));
  assert(JSON.stringify(subTitles())===JSON.stringify(['안개 · 일반 픽셀','픽셀만 · 일반 픽셀']),
   'animation search should match the type shown in each title');
  abort.abort();abort=new AbortController();
  await mount('source',concept.sha256);
  const primary=document.querySelector('#background-tab-panel img');
  assert(new URL(primary.src).searchParams.get('image')===concept.sha256,'standalone source is not displayed');
  await primary.decode();
  assert(primary.naturalWidth>0&&!document.querySelector('[data-flag="seojin.spiritSight"]'),'standalone source must decode without a gameplay toggle');
  await enlarged('구도안 원본',concept);
  abort.abort();abort=new AbortController();
  await mount('animations',concept.sha256);
  assert(!document.querySelector('[aria-label="배경 애니메이션 추가"]'),'standalone source must not enable gameplay animation creation');
  abort.abort();abort=new AbortController();
  await mount('animations',normal.sha256);
  const create=document.querySelector('[aria-label="배경 애니메이션 추가"]');
  assert(create,'existing background animation button must remain');
  for(const [variant,still,motion] of [['normal',normal,'등불이 천천히 흔들린다'],['spiritual',adjustedSpirit,'검은 안개가 가늘게 흐른다']]){
   create.click();
   const form=document.querySelector('dialog[open] form'),text=form.querySelector('textarea'),send=form.querySelector('[type=submit]');
   const select=form.elements.namedItem('imageVariant');
   assert(select&&send.disabled,'one explicit source and a motion prompt are required');
   select.value=variant;select.dispatchEvent(new Event('change',{bubbles:true}));
   text.value=motion;text.dispatchEvent(new Event('input',{bubbles:true}));
   assert(!send.disabled,'one prompt enables its request');
   form.requestSubmit();await new Promise(r=>setTimeout(r,25));
   const {requestType,payload}=sent.at(-1);
   assert(requestType==='background.animation.workflow'&&payload.schemaVersion==='ngs.background-animation-workflow.v4'&&
    JSON.stringify(payload.references)===JSON.stringify({[variant]:still.sha256})&&payload.backgroundSha256===normal.sha256&&
    payload.motionPrompt.endsWith(motion)&&payload.playback.durationFrames===17,'must send exactly the chosen role and its own short-loop prompt');
  }
  document.querySelector('#result').textContent='PASS';
 }catch(e){document.querySelector('#result').textContent=e.message;}
 </script>`;
 const http=createServer((req,res)=>{
  if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(req.url.startsWith('/api/')){res.setHeader('Content-Type','image/png');res.end(image);return;}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(req.url)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+req.url,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(r=>http.listen(0,'127.0.0.1',r));t.after(()=>http.close());
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--disable-gpu','--disable-background-networking',
  '--no-first-run','--user-data-dir='+profile,'--virtual-time-budget=7200','--dump-dom','http://127.0.0.1:'+http.address().port+'/'],
  {timeout:25000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});

test('workspace imports exact QHD source bytes without using the legacy 8 MiB cap',async()=>{
 const {backgroundWorkspaceRead}=await import('../build/background-workspace.mjs');
 const {backgroundResultSchema}=await import('../build/cinematic-sequence-contract.mjs');
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 const png=Buffer.alloc(9*1024*1024);
 png.write('89504e470d0a1a0a','hex');png.write('IHDR',12);png.writeUInt32BE(2560,16);png.writeUInt32BE(1440,20);
 const root='cinematics/backgrounds',files=new Map();
 const add=(bytes,dimensions)=>{
  const id=sha(bytes),body=Buffer.from(JSON.stringify({schemaVersion:backgroundResultSchema,projectId:'binari',
   officialRequestId:'request.official.'+'c'.repeat(64),title:'16:9 배경',sha256:id,bytes:bytes.length,width:dimensions[0],height:dimensions[1]}));
  files.set(root+'/'+id+'/source.png',bytes);files.set(root+'/'+id+'/source.json',body);
  return [id,{sha256:sha(body)}];
 };
 const good=add(png,[2560,1440]),badPng=Buffer.from(png);
 badPng.writeUInt32BE(1280,16);
 const bad=add(badPng,[2560,1440]);
 files.set(root+'/meta/content.json',Buffer.from(JSON.stringify({schemaVersion:'ngs.background-folder-catalog.v1',
  itemIds:[good[0],bad[0]],entries:Object.fromEntries([good,bad])})));
 const read=image=>backgroundWorkspaceRead({query:new URLSearchParams({projectId:'binari',image}),authorize:()=>true,
  openProject:()=>({readBytes:async(path,max)=>{const bytes=files.get(path)??null;
    assert.ok(bytes===null||bytes.length<=max);return bytes;},
   head:async path=>({size:files.get(path).length})})});
 assert.equal((await read(good[0])).bytes,png);
 await assert.rejects(read(bad[0]),{status:503});
});

test('modern sources publish one paired item and cannot serve or animate original or draft',async t=>{
 const {backgroundAnimationSchema,backgroundAnimationType,backgroundVariantSchema,backgroundLoopPrompt,backgroundVisionType,backgroundVisionSchema}=
  await import('../build/cinematic-sequence-contract.mjs');
 const temp=mkdtempSync(join(realpathSync(tmpdir()),'ngs-bg-variants-'));t.after(()=>rmSync(temp,{recursive:true,force:true}));
 const root=join(temp,'projects'),project=join(root,'binari'),folder=join(project,'cinematics','backgrounds');
 mkdirSync(folder,{recursive:true,mode:0o700});writeFileSync(join(project,'project.json'),'{"name":"비나리"}',{mode:0o600});
 const hash=value=>createHash('sha256').update(value).digest('hex');
 const oid='request.official.'+'e'.repeat(64);
 const publish=(variant,key,sourceSha256,parentRequestId=oid)=>{
  const bytes=Buffer.alloc(80,variant+parentRequestId.slice(-1)),sha256=hash(bytes);
  const officialRequestId=key?'request.official.'+hash(JSON.stringify([parentRequestId,key])):parentRequestId;
  const value={schemaVersion:backgroundVariantSchema,projectId:'binari',officialRequestId,title:'안뜰',sha256,bytes:bytes.length,
   width:1536,height:1024,variant,parentRequestId,sourceSha256};
  writeFileSync(join(folder,sha256+'.json'),JSON.stringify(value),{mode:0o600});
  writeFileSync(join(folder,sha256+'.png'),bytes,{mode:0o600});return sha256;
 };
 const original=publish('original','background_original',null);
 const spiritual=publish('spiritual','background_spiritual',original);
 const draft=publish('pixel-draft','background_pixel_generate',original);
 const pixel=publish('pixel',null,draft);
 const foreign=publish('spiritual','background_spiritual',original,'request.official.'+'f'.repeat(64));
 const incomplete=publish('original','background_original',null,'request.official.'+'1'.repeat(64));
 const jobs=[],server=createLocalProjectPageServer({root,readBackgroundAnimationReady:async()=>true,readBackgroundVisionReady:async()=>true,
  requestQueue:{enqueue(cmd){jobs.push(cmd);return {status:'queued'};}}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const origin='http://127.0.0.1:'+server.address().port,api=origin+backgroundPath+'?projectId=binari';
 const session=await fetch(origin+'/__npcgen_session'),{csrfToken,contextId}=await session.json(),cookie=session.headers.get('set-cookie').split(';')[0];
 const headers={cookie,origin,'content-type':'application/json','x-npcgen-csrf':csrfToken,'x-npcgen-frontend-context':contextId};
 const data=await (await fetch(api,{headers})).json();
 assert.equal(data.backgrounds.length,1);
 assert.deepEqual(Object.fromEntries(Object.entries(data.backgrounds[0].variants).map(([k,v])=>[k,v.sha256])),{pixel,spiritual});
 assert.ok(!JSON.stringify(data).includes(original)&&!JSON.stringify(data).includes(draft));
 for(const [id,status] of [[original,404],[draft,404],[pixel,200],[spiritual,200]])
  assert.equal((await fetch(api+'&image='+id,{headers})).status,status);
 const refs={pixel,spiritual};
 const post=(references,backgroundSha256=pixel)=>fetch(origin+'/api/requests',{method:'POST',headers,
  body:JSON.stringify({requestType:backgroundAnimationType,idempotencyKey:'test-modern-bg',payload:{projectId:'binari',
  schemaVersion:backgroundAnimationSchema,backgroundSha256,references,motionPrompt:backgroundLoopPrompt('Leaves move gently.'),
  playback:{durationFrames:264,speedCurve:[{frame:0,rate:1/3}],cameraCurve:[{frame:0,x:.5,y:.5,zoom:1}]}}})});
 assert.equal((await post({spiritual:original})).status,404);
 assert.equal((await post({spiritual:foreign})).status,404);
 assert.equal((await post({pixel:pixel},draft)).status,404);
 assert.equal((await post(refs)).status,400);
 assert.equal((await post({spiritual})).status,202);
 assert.deepEqual(jobs.map(x=>x.payload.references),[{spiritual}]);

 const refPost=sourceSceneSha256=>fetch(origin+'/api/requests',{method:'POST',headers,
  body:JSON.stringify({requestType:backgroundVisionType,idempotencyKey:'test-modern-scene-ref-'+sourceSceneSha256,payload:{
   projectId:'binari',schemaVersion:backgroundVisionSchema,sourceSceneSha256,title:'다른 시간의 안뜰',
   timeOfDay:'저녁',season:'가을',mood:'고요',color:'먹색',location:'안뜰',requirements:'같은 장소',spiritualRequirements:'원본 구도 유지',additionalNotes:''}})});
 assert.equal((await refPost(draft)).status,404);
 assert.equal((await refPost(incomplete)).status,404);
 assert.equal((await refPost(original)).status,202);
 assert.equal(jobs.at(-1).payload.sourceSceneSha256,original);
 assert.equal((await fetch(api+'&image='+original,{headers})).status,404);
});

test('catalog creation time sorts visible backgrounds even when replica time is zero or newer', async()=>{
 const {projectBackgrounds}=await import('../build/background-workspace.mjs');
 const oid=c=>'request.official.'+c.repeat(64), hash=c=>c.repeat(64);
 const v=(id,variant,sha,title,t,fs=0)=>({schemaVersion:'ngs.background-source-result.v2',parentRequestId:oid(id),officialRequestId:oid(sha),
  variant,sha256:hash(sha),title,width:2560,height:1440,publishedAtMs:t,modifiedAtMs:fs});
 const a=[v('a','original','1','새 뒤뜰 · 원본',2000),v('a','spiritual','2','새 뒤뜰 · 영적 시야',2100),v('a','pixel','3','새 뒤뜰 · 픽셀 보정',2200)];
 const b=[v('b','original','4','이전 마당 · 원본',1000),v('b','spiritual','5','이전 마당 · 영적 시야',3000),v('b','pixel','6','이전 마당 · 픽셀 보정',4000,9000)];
 const rows=await projectBackgrounds([...b,...a]);
 assert.deepEqual(rows.map(r=>[r.displayTitle,r.publishedAtMs]),[['새 뒤뜰',2000],['이전 마당',1000]]);
});
