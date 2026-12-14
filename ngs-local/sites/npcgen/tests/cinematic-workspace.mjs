import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync,utimesSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createLocalProjectPageServer} from '../build/local-project-page-server.mjs';
import {cinematicType,cinematicPath,cinematicSchema,cinematicResultSchema,validCinematicPayload} from '../build/cinematic-contract.mjs';
import {cinematicVideoResponse,cinematicWorkspaceRead} from '../build/cinematic-workspace.mjs';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXZkAAAAASUVORK5CYII=','base64');
const mp4=Buffer.alloc(40);mp4.writeUInt32BE(24);mp4.write('ftypisom',4);
const sha=b=>createHash('sha256').update(b).digest('hex');
const base=cinematicPath+'?projectId=binari';
const sourceSha256=sha(png),id='request.official.'+'a'.repeat(64);
const payload={schemaVersion:cinematicSchema,projectId:'binari',sourceSha256,motionPrompt:'The jacket opens.'};
const result={schemaVersion:cinematicResultSchema,projectId:'binari',sourceSha256,officialRequestId:id,
 sha256:sha(mp4),bytes:mp4.length,mimeType:'video/mp4',width:512,height:352,fps:24,frameCount:45};
test('Local NGS authenticates and scopes ready cinematic intake plus verified replica playback',async t=>{
 const parent=mkdtempSync(join(realpathSync(tmpdir()),'ngs-cinematic-'));
 const root=join(parent,'projects');
 t.after(()=>rmSync(parent,{force:true,recursive:true}));
 for(const p of ['sources','results'])mkdirSync(join(root,'binari','cinematics',p),{mode:0o700,recursive:true});
 writeFileSync(join(root,'binari','project.json'),'{"name":"비나리"}',{mode:0o600});
 const lock=join(root,'binari','cinematics');
 writeFileSync(join(lock,'sources',sourceSha256+'.png'),png,{mode:0o600});
 writeFileSync(join(lock,'results',id+'.json'),JSON.stringify(result),{mode:0o600});
 let registered;
 let ready=false;
 const server=createLocalProjectPageServer({root,readCinematicReady:async()=>ready,
  requestQueue:{enqueue(cmd){registered=cmd;return {queueId:'ngs.local.a82bf7f5-c880-49e5-b490-3712b02eef72',status:'queued'};}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 assert.equal((await fetch(origin+base)).status,401);
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0];
 const {csrfToken,contextId,cinematicEnabled}=await boot.json();
 assert.equal(cinematicEnabled,undefined);
 const get=(p,extra={})=>fetch(origin+p,{headers:{cookie,...extra}});
 const submit=(p,extra={})=>fetch(origin+'/api/requests',{method:'POST',headers:{cookie,origin,'content-type':'application/json',
  'x-npcgen-csrf':csrfToken,'x-npcgen-frontend-context':contextId,...extra},
  body:JSON.stringify({requestType:cinematicType,idempotencyKey:'one-cinematic',payload:p})});
 assert.deepEqual(await (await get(base)).json(),{clips:[],sources:[sourceSha256],sequences:[]});
 assert.equal((await submit(payload)).status,404);
 ready=true;
 assert.equal((await (await get('/__npcgen_session')).json()).cinematicEnabled,true);
 assert.equal((await submit({...payload,sourceSha256:'f'.repeat(64)})).status,404);
 assert.equal((await submit({...payload,sourcePath:'/tmp/out.png'})).status,400);
 assert.equal((await submit(payload,{'x-npcgen-csrf':'wrong'})).status,403);
 assert.equal((await submit(payload)).status,202);
 assert.deepEqual(registered.payload,payload);
 assert.deepEqual(Buffer.from(await (await get(base+'&source='+sourceSha256)).arrayBuffer()),png);
 writeFileSync(join(lock,'results',id+'.mp4'),mp4,{mode:0o600});
 assert.deepEqual(await (await get(base)).json(),{clips:[id],sources:[sourceSha256],sequences:[]});
 assert.deepEqual(await (await get(base+'&clip='+id)).json(),{clip:result});
 assert.deepEqual(await (await get(base+'&grouped=1')).json(),{scenes:[{sourceSha256,title:null,sequences:[],clips:[id]}]});
 assert.equal((await get(base+'&grouped=1&clip='+id)).status,400);
 const video=await get(base+'&clip='+id+'&video=1',{range:'bytes=4-7'});
 assert.equal(video.status,206);
 assert.equal(video.headers.get('Content-Type'),'video/mp4');
 assert.equal(video.headers.get('Content-Range'),'bytes 4-7/40');
 assert.equal(await video.text(),'ftyp');
 writeFileSync(join(lock,'results',id+'.mp4'),Buffer.alloc(40,0),{mode:0o600});
 assert.equal((await get(base+'&clip='+id+'&video=1')).status,503);
 assert.equal((await get(base+'&source='+sourceSha256+'&source='+sourceSha256)).status,400);
});
test('rejects prompt injection syntax and limits bytes; range cannot join arbitrary ranges',()=>{
 assert.ok(validCinematicPayload(payload));
 assert.ok(!validCinematicPayload({...payload,motionPrompt:'embedding:foreign'}));
 assert.ok(!validCinematicPayload({...payload,motionPrompt:'가'.repeat(700)}));
 assert.equal(cinematicVideoResponse(mp4,'bytes=40-').status,416);
 assert.equal(cinematicVideoResponse(mp4,'bytes=0-1,4-5').status,200);
});

test('formal source, native animation, timeline update and selected archive stay separate',async t=>{
 const parent=mkdtempSync(join(realpathSync(tmpdir()),'ngs-cinematic-native-'));
 t.after(()=>rmSync(parent,{force:true,recursive:true}));
 const root=join(parent,'projects'),dir=join(root,'binari'),cine=join(dir,'cinematics');
 const out=join(cine,'sequences',id);
 mkdirSync(join(out,'frames'),{mode:0o700,recursive:true});
 mkdirSync(join(cine,'sources'),{mode:0o700,recursive:true});
 const json=(f,v)=>writeFileSync(f,JSON.stringify(v),{mode:0o600});
 json(join(dir,'project.json'),{name:'비나리'});
 // A separate scope fixture authenticates hashes and image dimensions; browser playback
 // is tested with actual PNGs from the Worker integration, not this header fixture.
 const frame=Buffer.from(png);frame.writeUInt32BE(128,16);frame.writeUInt32BE(128,20);
 const original=Buffer.from(png);original.writeUInt32BE(1536,16);original.writeUInt32BE(1024,20);
 const source=sha(original),version=sha(frame),sourcePublished={sourceSha256:source,title:'빈 문턱'};
 const playback={durationFrames:135,speedCurve:[{frame:0,rate:1/3}],cameraCurve:[{frame:0,zoom:1,x:.5,y:.5}]};
 const sequence={schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',officialRequestId:id,sourceSha256:source,width:128,height:128,masterFps:24,frameCount:45,
  frames:Array.from({length:45},(_,index)=>({index,bytes:frame.length,sha256:version})),playback};
 const registered=[];
 const yes=async()=>true;
 const server=createLocalProjectPageServer({root,readCinematicSequenceReady:yes,readCinematicPlaybackReady:yes,readCinematicSourceReady:yes,readCinematicRemoveReady:yes,
  requestQueue:{enqueue(c){registered.push(c);return {status:'queued'};}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0];
 const settings=await boot.json();
 for(const flag of ['cinematicSequenceEnabled','cinematicPlaybackEnabled','cinematicSourceEnabled','cinematicRemoveEnabled'])assert.equal(settings[flag],true);
 const get=query=>fetch(origin+base+query,{headers:{cookie}});
 const post=(requestType,payload)=>fetch(origin+'/api/requests',{method:'POST',headers:{cookie,origin,'content-type':'application/json',
  'x-npcgen-csrf':settings.csrfToken,'x-npcgen-frontend-context':settings.contextId},body:JSON.stringify({requestType,idempotencyKey:requestType,payload})});
 const sourceCmd={schemaVersion:'ngs.cinematic-source-generate.v1',projectId:'binari',title:'빈 문턱',prompt:'A closed wooden door, ink wash.'};
 const videoCmd={schemaVersion:'ngs.cinematic-sequence-generate.v1',projectId:'binari',sourceSha256:source,motionPrompt:'A pale light drifts.',playback};
 assert.equal((await post('cinematic.source.generate',sourceCmd)).status,202);
 assert.equal((await post('cinematic.sequence.generate',videoCmd)).status,404);
 assert.equal(registered.length,1); // no dependent animation requested by source.
 writeFileSync(join(cine,'sources',source+'.png'),original,{mode:0o600});
 json(join(cine,'sources',source+'.json'),{schemaVersion:'ngs.cinematic-source-result.v1',projectId:'binari',officialRequestId:id,title:sourceCmd.title,sha256:source,bytes:original.length,width:1536,height:1024});
 assert.deepEqual(await (await get('&source='+source+'&sourceInfo=1')).json(),sourcePublished);
 assert.equal((await post('cinematic.sequence.generate',videoCmd)).status,202);
 json(join(out,'manifest.json'),sequence);
 writeFileSync(join(out,'frames','0000.png'),frame,{mode:0o600});
 assert.deepEqual((await (await get('')).json()).sequences,[id]);
 const sibling='request.official.'+'b'.repeat(64),other='request.official.'+'c'.repeat(64),otherSource=sha(png);
 writeFileSync(join(cine,'sources',otherSource+'.png'),png,{mode:0o600});
 for(const [key,src] of [[sibling,source],[other,otherSource]]){
  const path=join(cine,'sequences',key);mkdirSync(path,{mode:0o700});json(join(path,'manifest.json'),{...sequence,officialRequestId:key,sourceSha256:src});
 }
 const old=new Date('2026-01-01T00:00:00Z'),fresh=new Date('2026-01-02T00:00:00Z');
 utimesSync(join(cine,'sources',source+'.png'),old,old);
 utimesSync(join(cine,'sources',otherSource+'.png'),fresh,fresh);
 utimesSync(join(out,'manifest.json'),old,old);
 utimesSync(join(cine,'sequences',sibling,'manifest.json'),fresh,fresh);
 const grouped=(await (await get('&grouped=1')).json()).scenes;
 assert.deepEqual(grouped.map(row=>row.sourceSha256),[otherSource,source]);
 assert.deepEqual(grouped.find(row=>row.sourceSha256===source),{...sourcePublished,sequences:[sibling,id],clips:[]});
 assert.deepEqual(grouped.find(row=>row.sourceSha256===otherSource),{sourceSha256:otherSource,title:null,sequences:[other],clips:[]});
 assert.deepEqual(Buffer.from(await (await get('&sequence='+id+'&frame=0')).arrayBuffer()),frame);
 const revised={...playback,cameraCurve:[{frame:0,zoom:1,x:.5,y:.5},{frame:100,zoom:1.2,x:.52,y:.48}]};
 const timeline={schemaVersion:'ngs.cinematic-playback-update.v1',projectId:'binari',sequenceId:id,expectedRevision:0,playback:revised};
 assert.equal((await post('cinematic.playback.update',timeline)).status,202);
 assert.equal((await (await get('&sequence='+id)).json()).revision,0);
 json(join(out,'timeline.json'),{schemaVersion:'ngs.cinematic-playback-state.v1',projectId:'binari',sequenceId:id,revision:1,playback:revised});
 assert.equal((await post('cinematic.playback.update',timeline)).status,409);
 const read=await (await get('&sequence='+id)).json();
 assert.deepEqual([read.revision,read.playback,read.sequence.frames[0].sha256],[1,revised,version]);
 const hide={schemaVersion:'ngs.cinematic-sequences-remove.v1',projectId:'binari',sequenceIds:[id]};
 assert.equal((await post('cinematic.sequences.remove',{...hide,sequenceIds:[id,id]})).status,400);
 assert.equal((await post('cinematic.sequences.remove',hide)).status,202);
 json(join(cine,'sequence-archive.json'),{schemaVersion:'ngs.cinematic-sequence-archive.v1',projectId:'binari',sequenceIds:[id]});
 assert.equal((await get('&sequence='+id+'&frame=0')).status,404);
 assert.deepEqual((await (await get('')).json()).sequences,[sibling,other]);
 assert.deepEqual((await (await get('&grouped=1')).json()).scenes.find(row=>row.sourceSha256===source).sequences,[sibling]);
 assert.ok((await get('&source='+source)).ok);
});

test('prop-style scene controls create a single original and add only versions of the selected source',async t=>{
 const {mountCinematicWorkspace}=await import('../build/cinematic-workspace-ui.mjs');
 const other='f'.repeat(64),sibling='request.official.'+'b'.repeat(64),otherId='request.official.'+'c'.repeat(64);
 const sceneList=[{sourceSha256,title:'빈 문턱',sequences:[id,sibling],clips:[],animationTitles:{[id]:'처마의 종'},animationFolders:{[id]:true,[sibling]:true}},{sourceSha256:other,title:'다른 장면',sequences:[otherId],clips:[]}];
 class Element{
  constructor(tag,doc){this.tag=tag;this.ownerDocument=doc;this.events={};this.attrs={};this.dataset={};this.children=[];this.style={};this.value='';
   this.classList={add:(...c)=>{this.className=[this.className,...c].filter(Boolean).join(' ');},remove:(...removed)=>{this.className=(this.className??'').split(' ').filter(x=>x&&!removed.includes(x)).join(' ');},contains:c=>(this.className??'').split(' ').includes(c),toggle(){}};
  }
  setAttribute(k,v){this.attrs[k]=v;}
  removeAttribute(k){delete this.attrs[k];}
  getAttribute(k){return this.attrs[k]??null;}
  get valueAsNumber(){return this.value===''?NaN:Number(this.value);}
  addEventListener(k,v){this.events[k]=v;}
  append(...els){for(const e of els){e.parentElement=this;this.children.push(e);}}
  replaceChildren(...els){this.children=[];this.append(...els);}
  prepend(el){el.parentElement=this;this.children.unshift(el);}
  contains(el){return this===el||this.children.some(e=>e.contains(el));}
  before(...els){const i=this.parentElement.children.indexOf(this);for(const e of els)e.parentElement=this.parentElement;this.parentElement.children.splice(i,0,...els);}
  get previousElementSibling(){const i=this.parentElement?.children.indexOf(this)??-1;return i>0?this.parentElement.children[i-1]:null;}
  after(...els){const i=this.parentElement.children.indexOf(this);for(const e of els)e.parentElement=this.parentElement;this.parentElement.children.splice(i+1,0,...els);}
  click(){if(!this.disabled)return this.events.click?.({preventDefault(){}});}
  focus(){}
  showModal(){this.open=true;}
  close(){if(!this.open)return;this.open=false;this.events.close?.();}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(e=>e!==this);}
 }
 const doc={createElement:tag=>new Element(tag,doc),createElementNS:(_,tag)=>new Element(tag,doc)};
 const prior=Object.getOwnPropertyDescriptor(globalThis,'document');
 Object.defineProperty(globalThis,'document',{value:doc,configurable:true});
 t.after(()=>{if(prior)Object.defineProperty(globalThis,'document',prior);else delete globalThis.document;});
 const walk=(el,keep)=>[...(keep(el)?[el]:[]),...el.children.flatMap(x=>walk(x,keep))];
 const submissions=[];
 async function mount(opts={}){
  const items=doc.createElement('ul'),detail=doc.createElement('article'),tools=doc.createElement('div');
  doc.createElement('section').append(items);
  await mountCinematicWorkspace({items,detail,tools,projectId:'binari',signal:new AbortController().signal,
   request:async path=>{assert.match(path,/grouped=2/);return {scenes:sceneList};},
   navigate:params=>'/?'+new URLSearchParams(params),sourceEnabled:true,enabled:true,playbackEnabled:true,removeEnabled:true,
   submit:async command=>{submissions.push(command);return Response.json({status:'queued',queueId:'ngs.local.a82bf7f5-c880-49e5-b490-3712b02eef72'},{status:202});},...opts});
  return {items,detail,tools};
 }
 const overview=await mount();
 assert.match(overview.items.parentElement.className,/npc-roster-list/);
 assert.equal(walk(overview.items,x=>x.tag==='strong')[0].textContent,'빈 문턱');
 assert.equal(walk(overview.detail,x=>x.tag==='form').length,0);
 walk(overview.tools,x=>x.attrs['aria-label']==='시네마틱 원본 생성')[0].click();
 const create=walk(overview.detail,x=>x.tag==='form')[0];
 walk(create,x=>x.tag==='input')[0].value='새 장면';
 walk(create,x=>x.tag==='textarea')[0].value='한 장의 풍경';
 await create.events.submit({preventDefault(){}});
 assert.equal(submissions.length,1);
 assert.equal(submissions[0].requestType,'cinematic.source.generate');
 assert.equal(submissions[0].payload.title,'새 장면');
 const toolbar=await mount({source:sourceSha256,panel:'animations',item:id,deleteItem:async()=>{}});
 assert.deepEqual(walk(toolbar.tools,x=>x.attrs['aria-label']).map(x=>x.attrs['aria-label']),
  ['시네마틱 원본 생성','목록 편집','목록 새로고침']);
 const [left,right]=toolbar.tools.children;
 assert.equal(left.className,'category-roster-delete');
 assert.equal(right.className,'category-roster-actions');
 const plus=right.children[0];assert.match(plus.className,/category-roster-create/);
 assert.equal(left.children[0].textContent,'선택 삭제');assert.equal(left.children[0].hidden,true);
 walk(right,x=>x.attrs['aria-label']==='목록 편집')[0].click();
 assert.equal(left.children[0].hidden,false);assert.equal(left.children[0].disabled,true);
 assert.equal(walk(toolbar.items.parentElement,x=>x.tag==='label'&&x.textContent==='장면 검색').length,0);
 const search=walk(toolbar.items.parentElement,x=>x.type==='search')[0];
 assert.equal(search.attrs['aria-label'],'장면 검색');
 const refresh=walk(toolbar.tools,x=>x.attrs['aria-label']==='목록 새로고침')[0];
 assert.equal(refresh.tag,'button');assert.equal(refresh.children[0].attrs['aria-hidden'],'true');
 assert.equal(refresh.attrs.href,undefined);
 await refresh.click();
 assert.equal(walk(toolbar.detail,x=>x.textContent==='처마의 종').length,2);
 const nestedRefresh=walk(toolbar.detail,x=>x.attrs['aria-label']==='목록 새로고침');
 assert.equal(nestedRefresh.length,1);
 assert.equal(nestedRefresh[0].tag,'button');assert.equal(nestedRefresh[0].attrs.href,undefined);
 const listSearch=walk(toolbar.detail,x=>x.attrs['aria-label']==='애니메이션 검색')[0];
 assert.match(listSearch.className,/category-roster-search/);
 assert.equal(listSearch.parentElement.children[1],listSearch);
 assert.equal(listSearch.parentElement.children[0].children[0].textContent,'애니메이션');
 const basic=await mount({source:sourceSha256,panel:'source'});
 assert.equal(walk(basic.detail,x=>x.tag==='img').length,1);
 assert.match(walk(basic.detail,x=>x.tag==='img')[0].src,new RegExp(sourceSha256));
 assert.equal(walk(basic.detail,x=>x.tag==='form').length,0);
 assert.equal(walk(basic.detail,x=>x.attrs.role==='tab').length,2);
 assert.equal(walk(basic.detail,x=>x.textContent==='원본 이미지').length,1);
 assert.equal(walk(basic.detail,x=>x.textContent==='애니메이션 보기'||x.textContent?.startsWith('이 장면에서는 게시된 원본')).length,0);
 const cropRequests=[];
 const cropView=async(width,height)=>mount({source:sourceSha256,panel:'source',cropEnabled:true,
  request:async path=>path.includes('sourceInfo=2')?{sourceSha256,width,height}:{scenes:sceneList},
  submit:async command=>{cropRequests.push(command);return Response.json({status:'queued',queueId:'ngs.local.a82bf7f5-c880-49e5-b490-3712b02eef72'},{status:202});}
 });
 const crop=await cropView(1536,512);
 const cropButton=walk(crop.detail,x=>x.textContent==='2:1 자르기')[0];
 const original=walk(crop.detail,x=>x.tag==='img')[0];
 assert.ok(original.parentElement.children.indexOf(cropButton.parentElement)<original.parentElement.children.indexOf(original));
 assert.match(cropButton.style.cssText,/background:#087f86/);
 cropButton.click();
 const cropForm=walk(crop.detail,x=>x.tag==='form')[0];
 assert.match(cropForm.parentElement.className,/cinematic-crop-dialog/);
 const viewport=walk(cropForm,x=>x.className==='cinematic-crop-viewport')[0];
 const preview=walk(viewport,x=>x.tag==='img')[0];
 assert.equal(preview.parentElement.style.width,'1536px');
 assert.equal(preview.width,1536);
 assert.equal(preview.height,512);
 assert.equal(walk(cropForm,x=>x.textContent==='상단 자르기').length,0);
 walk(cropForm,x=>x.textContent==='좌우 자르기')[0].click();
 const lines=walk(cropForm,x=>x.style.cssText?.includes('#ff3434'));
 assert.equal(lines.length,2);
 assert.match(lines[0].style.cssText,/border-left/);
 assert.equal(cropRequests.length,0);
 await cropForm.events.submit({preventDefault(){}});
 assert.equal(cropRequests[0].requestType,'cinematic.source.crop');
 assert.deepEqual(['left','top','right','bottom'].map(k=>cropRequests[0].payload[k]),[256,0,1280,512]);
 assert.equal(cropRequests[0].payload.label,undefined);
 const already=await cropView(1536,768);
 assert.equal(walk(already.detail,x=>x.textContent==='2:1 자르기').length,0);
 const deleted=[];
 const versions=await mount({source:sourceSha256,panel:'animations',deleteAnimation:async row=>{deleted.push(row);}});
 const checkboxRows=()=>walk(versions.detail,x=>x.type==='checkbox'&&x.className==='catalog-roster-checkbox');
 let boxes=checkboxRows();assert.equal(boxes.length,2);
 assert.ok(boxes.every(x=>x.hidden));assert.equal(walk(versions.detail,x=>x.textContent==='수정').length,0);
 assert.ok(walk(versions.detail,x=>x.textContent==='처마의 종').length);
 assert.equal(walk(versions.detail,x=>x.className==='cinematic-animation-split').length,1);
 assert.equal(walk(versions.detail,x=>x.tag==='img').length,0);
 const animationList=walk(versions.detail,x=>x.className==='prop-surface cinematic-animation-list')[0];
 const [heading,animationSearch]=animationList.children;
 assert.equal(heading.children[0].textContent,'애니메이션');
 assert.equal(animationSearch.attrs['aria-label'],'애니메이션 검색');
 const [leftActions,rightActions]=heading.children[1].children;
 const animationRows=()=>walk(animationList,x=>x.className==='cinematic-version');
 animationSearch.value='처마';animationSearch.events.input();
 assert.equal(animationRows().length,1);
 animationSearch.value='';animationSearch.events.input();
 assert.equal(animationRows().length,2);
 boxes=checkboxRows();
 const modify=walk(rightActions,x=>x.attrs['aria-label']==='목록 편집')[0];modify.click();
 assert.match(walk(rightActions,x=>x.attrs['aria-label']==='애니메이션 추가')[0].className,/category-roster-create/);
 assert.equal(leftActions.children[0].textContent,'선택 삭제');
 assert.ok(boxes.every(x=>!x.hidden));
 const remove=walk(versions.detail,x=>x.textContent==='선택 삭제')[0];assert.ok(remove.disabled);
 boxes[0].checked=true;boxes[0].events.change?.();assert.ok(!remove.disabled);remove.click();
 await walk(versions.detail,x=>x.textContent==='삭제 요청')[0].click();
 assert.deepEqual(deleted.map(x=>[x.id,x.expected.sceneFolder]),[[id,true]]);
 assert.ok(!walk(versions.detail,x=>x.href?.includes(otherId)).length);
 const add=walk(versions.detail,x=>x.attrs['aria-label']==='애니메이션 추가')[0];
 for(let n=0;n<2;n++){
  add.click();
  const form=walk(versions.detail,x=>x.tag==='form')[0];
  const [,fps,steps]=walk(form,x=>x.tag==='select'), frames=walk(form,x=>x.type==='range')[0];
  assert.deepEqual([fps.value,steps.value,frames.value],['16','4','81']);
  assert.deepEqual([frames.min,frames.max,frames.step],['17','81','4']);
  assert.deepEqual(fps.children.map(o=>o.value),['16','24']);
  assert.deepEqual(steps.children.map(o=>o.value),['4','8','12','16','20']);
  if(n===1){fps.value='24';fps.events.change();assert.equal(frames.value,'81');frames.value='21';frames.events.input();steps.value='8';}
  walk(form,x=>x.tag==='input')[0].value='문이 열린다 '+(n+1);
  walk(form,x=>x.tag==='textarea')[0].value='문이 조금 열린다';
  await form.events.submit({preventDefault(){}});
 }
 assert.equal(submissions.length,3);
 for(const c of submissions.slice(1)){
  assert.equal(c.requestType,'cinematic.sequence.generate');
  assert.equal(c.payload.sourceSha256,sourceSha256);
  assert.equal(c.payload.motionPrompt,'문이 조금 열린다');
  assert.match(c.payload.title,/문이 열린다/);
  assert.equal(c.payload.playback,undefined);
 }
 assert.deepEqual(submissions.slice(1).map(({payload:x})=>[x.frameCount,x.fps,x.steps]),[[81,16,4],[21,24,8]]);
 assert.notEqual(submissions[1].idempotencyKey,submissions[2].idempotencyKey);
 assert.ok(submissions.slice(1).every(c=>Number.isSafeInteger(c.payload.seed)&&c.payload.seed>=0&&c.payload.seed<2**48));
 assert.notEqual(submissions[1].payload.seed,submissions[2].payload.seed);
 const rawPlayback={durationFrames:45,speedCurve:[{frame:0,rate:1}],cameraCurve:[{frame:0,zoom:1,x:.5,y:.5}]};
 const picked=await mount({source:sourceSha256,panel:'animations',upscaleEnabled:true,
  request:async path=>{if(path.includes('grouped=2'))return {scenes:sceneList};
   const id=new URL(path,'http://local.test').searchParams.get('sequence');
   return {revision:0,playback:rawPlayback,sequence:{schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',
    officialRequestId:id,sourceSha256,title:'처마의 종',width:512,height:256,masterFps:24,frameCount:45,
    frames:Array.from({length:45},(_,index)=>({index,bytes:png.length,sha256:sourceSha256})),playback:rawPlayback}};
 }});
 assert.equal(walk(picked.detail,x=>x.attrs['aria-label']==='업스케일링 요청').length,0);
 const selectedLink=walk(picked.detail,x=>x.className?.split(' ').includes('cinematic-animation-select'))[0];
 assert.match(selectedLink.className,/(^| )request-item( |$)/);
 selectedLink.click();assert.equal(selectedLink.attrs['aria-current'],'page');
 await new Promise(resolve=>setImmediate(resolve));
 const upscale=walk(picked.detail,x=>x.attrs['aria-label']==='업스케일링 요청')[0];
 assert.ok(upscale);
 assert.equal(upscale.parentElement.parentElement.parentElement.className,'prop-surface cinematic-animation-preview');
 const realGeneration={motionPrompt:'우물 위에 바람이 분다.',seed:281474976710655,steps:12};
 const loaded=await mount({source:sourceSha256,panel:'animations',
  request:async path=>path.includes('grouped=2')?{scenes:sceneList}:{revision:0,playback:rawPlayback,generation:realGeneration,sequence:{
   schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',officialRequestId:otherId,sourceSha256:other,
   title:'우물의 바람',width:512,height:256,masterFps:24,frameCount:45,playback:rawPlayback,
   frames:Array.from({length:45},(_,index)=>({index,bytes:png.length,sha256:other}))}}});
 walk(loaded.detail,x=>x.attrs['aria-label']==='애니메이션 추가')[0].click();
 walk(loaded.detail,x=>x.className==='npc-i2v-load')[0].click();
 await walk(loaded.detail,x=>x.className==='npc-i2v-load-list')[0].children.find(li=>li.children[0]?.textContent.includes('다른 장면')).children[0].click();
 const restored=walk(loaded.detail,x=>x.tag==='form')[0];
 assert.equal(walk(restored,x=>x.tag==='select')[0].value,other);
 const seed=walk(restored,x=>x.type==='number')[0];
 assert.equal(seed.valueAsNumber,realGeneration.seed);seed.value='0';
 await restored.events.submit({preventDefault(){}});
 assert.deepEqual(submissions.at(-1).payload,{schemaVersion:'ngs.cinematic-sequence-generate.v4',projectId:'binari',sourceSha256:other,
  title:'우물의 바람',motionPrompt:realGeneration.motionPrompt,seed:0,fps:24,steps:12,frameCount:45});

});

test('object-store upload time is carried to the shared scene sort',async()=>{
 const {openObjectWorkspaceProject}=await import('../build/object-workspace-read-storage.mjs');
 const date=new Date('2026-11-25T03:04:05Z');
 const port=openObjectWorkspaceProject({head:async()=>({size:100,etag:'pin',uploaded:date,customMetadata:{sha256:sourceSha256}})},'binari');
 assert.deepEqual(await port.head('cinematics/sources/file.png'),{size:100,sha256:sourceSha256,modifiedAtMs:date.getTime()});
});

test('scene-folder writes resolve through the common Local, Space and Viewer projection',async()=>{
 const {cinematicWorkspaceRead}=await import('../build/cinematic-workspace.mjs');
 const {cinematicSceneDeletePayload}=await import('../build/prop-folder-delete-contract.mjs');
 const frame=Buffer.from(png);frame.writeUInt32BE(128,16);frame.writeUInt32BE(128,20);
 const source=Buffer.from(png);source.writeUInt32BE(1536,16);source.writeUInt32BE(768,20);
 const digest=sha(source),root='cinematics/scenes/'+digest,sequence=root+'/sequences/'+id;
 const playback={durationFrames:135,speedCurve:[{frame:0,rate:1/3}],cameraCurve:[{frame:0,zoom:1,x:.5,y:.5}]};
 const meta={schemaVersion:'ngs.cinematic-source-result.v1',projectId:'binari',officialRequestId:id,title:'새 장면',sha256:digest,bytes:source.length,width:1536,height:768};
 const m={schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',officialRequestId:id,sourceSha256:digest,title:'처마 너머',width:128,height:128,masterFps:24,frameCount:45,
  frames:Array.from({length:45},(_,index)=>({index,bytes:frame.length,sha256:sha(frame)})),playback};
 const json=x=>Buffer.from(JSON.stringify(x));
 const objects=new Map([[root+'/source.png',source],[root+'/source.json',json(meta)],[sequence+'/manifest.json',json(m)],
  [sequence+'/frames/0000.png',frame],['cinematics/scene-index/sequences/'+id+'.json',json({sourceSha256:digest})]]);
 const storage={head:async p=>objects.has(p)?{size:objects.get(p).length,sha256:sha(objects.get(p))}:null,
  readBytes:async p=>objects.get(p)??null,listChildren:async p=>{
   const rows=new Map();for(const key of objects.keys())if(key.startsWith(p+'/')){
    const [name,...rest]=key.slice(p.length+1).split('/');rows.set(name,{name,kind:rest.length?'directory':'file'});
   }return [...rows.values()];
  }};
 const read=query=>cinematicWorkspaceRead({query:new URLSearchParams({projectId:'binari',...query}),openProject:async()=>storage,authorize:async()=>true});
 assert.deepEqual((await read({source:digest,sourceInfo:'1'})).json,{sourceSha256:digest,title:'새 장면',sceneFolder:true});
 assert.deepEqual((await read({grouped:'1'})).json.scenes,[{sourceSha256:digest,title:'새 장면',sequences:[id],clips:[],sceneFolder:true}]);
 assert.deepEqual((await read({grouped:'2'})).json.scenes,[{sourceSha256:digest,title:'새 장면',sequences:[id],clips:[],sceneFolder:true,animationTitles:{[id]:'처마 너머'},animationFolders:{[id]:true}}]);
 assert.deepEqual((await read({sequence:id,frame:'0'})).bytes,frame);
 const generation={motionPrompt:'Lanterns tilt.',seed:0,steps:4};
 const pinned=(await read({sequence:id,pin:'1'})).json;
 assert.equal((await read({sequence:id})).json.generation,undefined);
 objects.set(sequence+'/generation.json',json({manifestSha256:pinned.sha256,generation}));
 assert.deepEqual((await read({sequence:id})).json.generation,generation);
 assert.deepEqual((await read({sequence:id,pin:'1'})).json,pinned);
 assert.deepEqual((await read({sequence:id,frame:'0'})).bytes,frame);
 objects.set(sequence+'/generation.json',json({manifestSha256:'b'.repeat(64),generation}));
 await assert.rejects(read({sequence:id}));
 assert.deepEqual((await read({sequence:id,frame:'0'})).bytes,frame);
 objects.delete(sequence+'/generation.json');
 assert.equal(cinematicSceneDeletePayload(digest).target.path,'scenes/'+digest);
 objects.set('cinematics/scene-index/sequences/'+id+'.json',json({sourceSha256:'b'.repeat(64)}));
 await assert.rejects(read({sequence:id}),{status:404});
});

test('cinematic source and its legacy imagery stay readable; background accepts legacy or native 16:9 QHD',async()=>{
 const {validCinematicSourceResult,validBackgroundResult}=await import('../build/cinematic-sequence-contract.mjs');
 const still={schemaVersion:'ngs.cinematic-source-result.v1',projectId:'binari',officialRequestId:id,title:'장면',sha256:'f'.repeat(64),bytes:60,width:1536,height:768};
 assert.ok(validCinematicSourceResult(still));
 assert.ok(validCinematicSourceResult({...still,height:1024}));
 assert.ok(!validBackgroundResult({...still,schemaVersion:'ngs.background-source-result.v1'}));
 assert.ok(validBackgroundResult({...still,schemaVersion:'ngs.background-source-result.v1',height:1024}));
 assert.ok(validBackgroundResult({...still,schemaVersion:'ngs.background-source-result.v1',width:2560,height:1440,bytes:12*1024*1024}));
 assert.ok(!validBackgroundResult({...still,schemaVersion:'ngs.background-source-result.v1',width:2559,height:1440}));
 assert.ok(!validBackgroundResult({...still,schemaVersion:'ngs.background-source-result.v1',height:1024,bytes:12*1024*1024}));
 assert.ok(!validCinematicSourceResult({...still,width:2560,height:1440,bytes:12*1024*1024}));
});

test('upscale submits an exact formal request and exposes separate 2× row in the original scene',async t=>{
 const parent=mkdtempSync(join(realpathSync(tmpdir()),'ngs-cine-upscale-'));
 t.after(()=>rmSync(parent,{force:true,recursive:true}));
 const root=join(parent,'projects'),dir=join(root,'binari'),cine=join(dir,'cinematics');
 const resultId='request.official.'+'b'.repeat(64);
 for(const folder of ['sources','sequences/'+id+'/frames','sequences/'+resultId+'/frames'])mkdirSync(join(cine,folder),{recursive:true,mode:0o700});
 writeFileSync(join(dir,'project.json'),'{"name":"비나리"}');
 writeFileSync(join(cine,'sources',sourceSha256+'.png'),png,{mode:0o600});
 const playback={durationFrames:135,speedCurve:[{frame:0,rate:1/3}],cameraCurve:[{frame:0,zoom:1,x:.5,y:.5}]};
 const frames=Array.from({length:45},(_,index)=>({index,sha256:sourceSha256,bytes:png.length}));
 const manifest={schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',officialRequestId:id,
  sourceSha256,width:512,height:352,masterFps:24,frameCount:45,frames,playback};
 writeFileSync(join(cine,'sequences',id,'manifest.json'),JSON.stringify(manifest),{mode:0o600});
 writeFileSync(join(cine,'sequences',id,'frames','0000.png'),png,{mode:0o600});
 const requests=[];let ready=false;
 const server=createLocalProjectPageServer({root,releaseCapabilities:{cinematicUpscaleEnabled:true},
  readCinematicUpscaleReady:async()=>ready,requestQueue:{
  enqueue(c){requests.push(c);return {status:'queued'};}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 assert.equal((await (await fetch(origin+'/__npcgen_session')).json()).cinematicUpscaleEnabled,false);
 ready=true;
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0],settings=await boot.json();
 assert.equal(settings.cinematicUpscaleEnabled,true);
 const type='cinematic.sequence.upscale';
 const wire={schemaVersion:'ngs.cinematic-sequence-upscale.v1',projectId:'binari',sequenceId:id,sourceSha256,expectedRevision:0,playback};
 const post=payload=>fetch(origin+'/api/requests',{method:'POST',headers:{cookie,origin,'content-type':'application/json',
  'x-npcgen-csrf':settings.csrfToken,'x-npcgen-frontend-context':settings.contextId},body:JSON.stringify({requestType:type,idempotencyKey:type,payload})});
 assert.equal((await post({...wire,sourcePath:'/tmp/source'})).status,400);
 assert.equal((await post(wire)).status,202);assert.deepEqual(requests,[{requestType:type,idempotencyKey:type,payload:wire}]);
 const derivative={...manifest,officialRequestId:resultId,width:1024,height:704,
  upscale:{model:'seedvr2-7b-fp16',scale:2,sourceWidth:512,sourceHeight:352,sourceSequenceId:id}};
 writeFileSync(join(cine,'sequences',resultId,'manifest.json'),JSON.stringify(derivative),{mode:0o600});
 writeFileSync(join(cine,'sequences',resultId,'frames','0000.png'),png,{mode:0o600});
 const get=q=>fetch(origin+base+q,{headers:{cookie}});
 const {scenes}=await (await get('&grouped=1')).json();
 assert.deepEqual(scenes[0].upscaledSequences,[resultId]);
 assert.deepEqual(new Set(scenes[0].sequences),new Set([id,resultId]));
 assert.deepEqual((await (await get('&sequence='+resultId)).json()).sequence,derivative);
});

test('crop direction only follows excess axis and produces exact half-open 2:1 pixels',async()=>{
 const {cinematicCropPresets,validCinematicCrop,cinematicCropSchema}=await import('../build/cinematic-sequence-contract.mjs');
 const presets=(w,h)=>cinematicCropPresets(w,h).map(({label,left,top,right,bottom})=>[label,left,top,right,bottom]);
 assert.deepEqual(presets(1536,768),[]);
 assert.deepEqual(presets(1536,1024),[['상단 자르기',0,256,1536,1024],['하단 자르기',0,0,1536,768],['상하 자르기',0,128,1536,896]]);
 assert.deepEqual(presets(1536,512),[['좌측 자르기',512,0,1536,512],['우측 자르기',0,0,1024,512],['좌우 자르기',256,0,1280,512]]);
 for(const [width,height] of [[1536,1024],[1536,512],[1537,1024],[1537,512]]){
  for(const {label,...box} of cinematicCropPresets(width,height)){
   const p={schemaVersion:cinematicCropSchema,projectId:'binari',title:'테스트',sourceSha256,...box};
   assert.equal(validCinematicCrop(p),true,label);
   assert.equal(validCinematicCrop({...p,label}),false);
   assert.equal(validCinematicCrop({...p,right:9999}),false);
  }
 }
});

test('native detail loops without controls; its inspector reuses original-size frames and supports seeking',async t=>{
 const {mountNativeCinematicPreview}=await import('../build/cinematic-player.mjs');
 let serial=0;const draws=[],scheduled=new Map();
 const originals=Object.fromEntries(['Image','requestAnimationFrame','cancelAnimationFrame'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const restore=()=>{for(const [k,v] of Object.entries(originals)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}};
 t.after(restore);
 Object.assign(globalThis,{Image:class{async decode(){}},
  requestAnimationFrame:fn=>{scheduled.set(++serial,fn);return serial;},
  cancelAnimationFrame:n=>scheduled.delete(n)});
 class Element{
  constructor(tag){this.tag=tag;this.ownerDocument=doc;this.children=[];this.events={};this.attrs={};}
  append(...nodes){this.children.push(...nodes);for(const node of nodes)node.parent=this;}
  replaceChildren(...nodes){this.children=[];this.append(...nodes);}
  setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(k,fn){this.events[k]=fn;}
  showModal(){this.open=true;}
  close(){if(this.open){this.open=false;this.events.close();}}
  focus(){}
  remove(){this.parent.children=this.parent.children.filter(x=>x!==this);}
  getContext(){return {drawImage:image=>draws.push([this,image.src])};}
 }
 const doc={createElement:t=>new Element(t),createElementNS:(_,t)=>new Element(t)};
 const step=ms=>{assert.equal(scheduled.size,1);const fn=scheduled.values().next().value;scheduled.clear();fn(ms);};
 const parent=new Element('div'),ac=new AbortController();
 const playback=await mountNativeCinematicPreview(parent,{manifest:{width:512,height:256,masterFps:24,frames:[{index:0},{index:1},{index:2}]},
  frameUrl:i=>'/frame/'+i,signal:ac.signal});
 assert.deepEqual(parent.children.map(x=>x.tag),['button']);
 const [trigger]=parent.children,preview=trigger.children[0];
 assert.equal(trigger.attrs['aria-haspopup'],'dialog');
 step(0);step(43);step(84);step(126);
 assert.deepEqual(draws.map(([c,src])=>[c===preview,src]),[0,1,2,0].map(i=>[true,'/frame/'+i]));
 playback.setPingPong(true);
 step(200);step(243);step(284);step(326);step(367);
 assert.deepEqual(draws.slice(-4).map(([,src])=>src),[1,2,1,0].map(i=>'/frame/'+i));
 playback.setPingPong(false);
 trigger.events.click();
 const [,dialog]=parent.children,[count,viewport,controls]=dialog.children,[toggle,progress]=controls.children;
 assert.deepEqual([viewport.children[0].width,viewport.children[0].height],[512,256]);
 assert.equal(count.textContent,'1 / 3');
 assert.equal(toggle.attrs['aria-label'],'일시 정지');assert.equal(toggle.children[0].tag,'svg');
 progress.value='3';progress.events.input();assert.equal(count.textContent,'3 / 3');
 assert.equal(toggle.attrs['aria-label'],'재생');assert.equal(scheduled.size,0);
 toggle.events.click();assert.equal(scheduled.size,1);
 dialog.close();assert.equal(parent.children.length,1);assert.equal(scheduled.size,1);
 ac.abort();assert.equal(scheduled.size,0);
});


test('canonical catalog resolves pinned sequence and grouped playback without legacy fallback', async()=>{
 const original=Buffer.from(png);original.writeUInt32BE(1536,16);original.writeUInt32BE(1024,20);
 const source=sha(original),legacySource='2'.repeat(64),bgSource='3'.repeat(64);
 const sceneId='request.official.'+'8'.repeat(64),backgroundId='request.official.'+'7'.repeat(64),retiredId='request.official.'+'6'.repeat(64);
 const frame=Buffer.from(png);frame.writeUInt32BE(128,16);frame.writeUInt32BE(128,20);
 const shape={schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',width:128,height:128,masterFps:24,frameCount:45,
  frames:Array.from({length:45},(_,index)=>({index,bytes:frame.length,sha256:sha(frame)})),
  playback:{durationFrames:135,speedCurve:[{frame:0,rate:1/3}],cameraCurve:[{frame:0,zoom:1,x:.5,y:.5}]}};
 const sequence={...shape,officialRequestId:sceneId,sourceSha256:source};
 const grouped={...shape,officialRequestId:backgroundId,sourceSha256:bgSource,
  group:{requestId:'request.official.'+'9'.repeat(64),variant:'cinematic',backgroundSha256:bgSource}};
 const catalog={schemaVersion:'ngs.cinematic-folder-catalog.v1',sequenceLocations:{
  [sceneId]:{kind:'scene',sourceSha256:source},[backgroundId]:{kind:'background',sourceSha256:bgSource},
  },resultLocations:{[id]:source},archiveSequenceIds:[retiredId]};
 const scene='scenes/'+source,normal=scene+'/sequences/'+sceneId,background='cinematics/background-archive/sequences/'+backgroundId;
 const filesystem=new Map();
 const json=(p,v)=>filesystem.set(p,Buffer.from(JSON.stringify(v)));
 json('cinematics/meta/content.json',catalog);
 json(normal+'/manifest.json',sequence);
 json(scene+'/source.json',{schemaVersion:'ngs.cinematic-source-result.v1',projectId:'binari',officialRequestId:retiredId,
  title:'Canonical scene',sha256:source,bytes:original.length,width:1536,height:1024});
 filesystem.set(scene+'/source.png',original);
 filesystem.set(normal+'/frames/0000.png',frame);
 json(background+'/manifest.json',grouped);
 filesystem.set(background+'/frames/0000.png',frame);
 json(scene+'/results/'+id+'.json',{...result,sourceSha256:source});
 filesystem.set(scene+'/results/'+id+'.mp4',mp4);
 const reads=[];
 const project={
  listChildren(path){assert.ok(['scenes','cinematics/scenes'].includes(path));return path==='scenes'?[{name:source,kind:'directory'}]:[];},
  async readBytes(path){reads.push(path);return filesystem.get(path)??null;},
  async head(path){return filesystem.get(path)?{size:filesystem.get(path).length}:null;},
 };
 const read=q=>cinematicWorkspaceRead({query:new URLSearchParams('projectId=binari&'+q),openProject:async()=>project,authorize:async()=>true});
 assert.deepEqual((await read('')).json,{sources:[source],clips:[id],sequences:[backgroundId,sceneId]});
 assert.deepEqual((await read('grouped=2')).json.scenes.map(x=>[x.sourceSha256,x.sequences,x.clips]),[[source,[sceneId],[id]]]);
 assert.deepEqual((await read('source='+source)).bytes,original);
 assert.equal((await read('sequence='+sceneId+'&pin=1')).json.sha256,sha(filesystem.get(normal+'/manifest.json')));
 assert.deepEqual((await read('sequence='+backgroundId+'&frame=0')).bytes,frame);
 assert.deepEqual((await read('clip='+id+'&video=1')).bytes,mp4);
 await assert.rejects(read('sequence='+retiredId),{status:404});
 await assert.rejects(read('source='+legacySource),{status:404});
 assert.ok(!reads.some(path=>path.startsWith('cinematics/scene-index/')||path.startsWith('cinematics/sources/')||path.startsWith('cinematics/sequences/')));
 json(background+'/manifest.json',{...grouped,sourceSha256:source});
 await assert.rejects(read('sequence='+backgroundId),{status:503});
 json('cinematics/meta/content.json',{...catalog,sequenceLocations:{...catalog.sequenceLocations,'../bad':{kind:'scene',sourceSha256:source}}});
 await assert.rejects(read('sequence='+sceneId),{status:503});
});

test('only compact grouped background frames publish QHD, and large QHD PNGs remain readable',async()=>{
 const {validCinematicSequenceResult}=await import('../build/cinematic-sequence-contract.mjs');
 const {backgroundLoopPlayback}=await import('../build/cinematic-timeline.mjs');
 const root='cinematics/background-archive/sequences/'+id;
 const frame=Buffer.alloc(5*1024*1024);png.copy(frame,0,0,24);frame.writeUInt32BE(2560,16);frame.writeUInt32BE(1440,20);
 const manifest={schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',officialRequestId:id,sourceSha256,
  width:2560,height:1440,masterFps:24,frameCount:8,playback:backgroundLoopPlayback(),
  frames:Array.from({length:8},(_,index)=>({index,sha256:sha(frame),bytes:frame.length})),
  group:{requestId:'request.official.'+'b'.repeat(64),variant:'cinematic',backgroundSha256:sourceSha256},
  upscale:{model:'seedvr2-7b-fp16',scale:2,sourceWidth:512,sourceHeight:288,finalGeometry:{method:'uniform-resize-v1',width:2560,height:1440}}};
 assert.ok(validCinematicSequenceResult(manifest));
 const pixel={...manifest,group:{...manifest.group,variant:'pixel'},upscale:{...manifest.upscale,pixelCorrection:{
  method:'reference-palette-v1',upscaledFramesSha256:'f'.repeat(64),downscale:2}}};
 assert.ok(validCinematicSequenceResult(pixel));
 assert.ok(!validCinematicSequenceResult({...manifest,width:2559}));
 assert.ok(!validCinematicSequenceResult({...manifest,playback:{...manifest.playback,durationFrames:264}}));
 assert.ok(!validCinematicSequenceResult({...manifest,upscale:{...manifest.upscale,sourceHeight:320}}));
 assert.ok(!validCinematicSequenceResult({...manifest,frames:manifest.frames.map((f,i)=>i?f:{...f,bytes:16*1024*1024+1})}));
 const {group,...ungrouped}=manifest;
 assert.ok(!validCinematicSequenceResult({...ungrouped,upscale:{...manifest.upscale,sourceSequenceId:group.requestId}}));
 const files=new Map([
  ['cinematics/meta/content.json',Buffer.from(JSON.stringify({schemaVersion:'ngs.cinematic-folder-catalog.v1',
   sequenceLocations:{[id]:{kind:'background',sourceSha256}},resultLocations:{},archiveSequenceIds:[]}))],
  [root+'/manifest.json',Buffer.from(JSON.stringify(manifest))],[root+'/frames/0000.png',frame],
 ]);
 const result=await cinematicWorkspaceRead({query:new URLSearchParams({projectId:'binari',sequence:id,frame:'0'}),
  authorize:()=>true,openProject:()=>({readBytes:async(path,max)=>{const bytes=files.get(path)??null;
   assert.ok(bytes===null||bytes.length<=max);return bytes;}})});
 assert.equal(result.bytes,frame);
});

test('Local NPC I2V MP4 streams verified byte ranges after project authorization',async t=>{
 const parent=mkdtempSync(join(realpathSync(tmpdir()),'ngs-i2v-http-')),root=join(parent,'projects');
 t.after(()=>rmSync(parent,{force:true,recursive:true}));
 const npc='character.fixture',npcs=join(root,'binari','npcs'),folder=join(npcs,npc,'i2v-animations',id);
 mkdirSync(folder,{recursive:true,mode:0o700});mkdirSync(join(npcs,'meta'),{mode:0o700});
 writeFileSync(join(root,'binari','project.json'),'{"name":"비나리"}',{mode:0o600});
 writeFileSync(join(npcs,'meta','content.json'),JSON.stringify({characterOrder:[npc]}),{mode:0o600});
 writeFileSync(join(npcs,npc,'metadata.json'),JSON.stringify({id:npc,name:'NPC'}),{mode:0o600});
 writeFileSync(join(folder,'metadata.json'),JSON.stringify({schemaVersion:'ngs.npc-animation-i2v-result.v1',projectId:'binari',
  officialRequestId:id,npcId:npc,name:'시안',motionPrompt:'Move once.',portrait:{sourceId:'named-combat',direction:'ne',sha256:sourceSha256},
  mimeType:'video/mp4',sha256:sha(mp4),bytes:mp4.length,publishedAt:'2026-12-01T06:00:00Z'}),{mode:0o600});
 writeFileSync(join(folder,'video.mp4'),mp4,{mode:0o600});
 const server=createLocalProjectPageServer({root});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const uri=origin+'/api/npc-workspace?'+new URLSearchParams({projectId:'binari',npcId:npc,media:'i2v-video/'+id,sha256:sha(mp4)});
 assert.equal((await fetch(uri,{headers:{range:'bytes=0-1'}})).status,401);
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0];await boot.arrayBuffer();
 const partial=await fetch(uri,{headers:{cookie,range:'bytes=0-1'}});
 assert.equal(partial.status,206);assert.equal(partial.headers.get('content-range'),'bytes 0-1/40');
 assert.deepEqual(Buffer.from(await partial.arrayBuffer()),mp4.subarray(0,2));
});

test('formal cinematic source intake pins the published background, NPC portrait, and story revision',async t=>{
 const parent=mkdtempSync(join(realpathSync(tmpdir()),'ngs-cinematic-pins-'));
 t.after(()=>rmSync(parent,{force:true,recursive:true}));
 const root=join(parent,'projects'),project=join(root,'binari'),npcId='npc.seojin',name='서진',beat='water';
 const backgroundSha256=sha(png),portraitSha256='b'.repeat(64);
 for(const dir of ['cinematics/background-archive','stories/'+id,'npcs/meta','npcs/'+npcId])
  mkdirSync(join(project,dir),{mode:0o700,recursive:true});
 const put=(file,value)=>writeFileSync(join(project,file),JSON.stringify(value),{mode:0o600});
 put('project.json',{name:'비나리'});
 put('npcs/meta/content.json',{characterOrder:[npcId]});
 put('npcs/'+npcId+'/metadata.json',{id:npcId,name,portraitSets:{representative:{portraitAssetId:portraitSha256+'.png'}}});
 put('stories/'+id+'/metadata.json',{schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId:id,officialRequestId:id,revision:1,
  title:'우물',intent:'물을 긷는다.',script:{roles:[],beats:[{id:beat,kind:'direction',roleId:null,text:'',direction:'물소리.'}]},
  bindings:{actors:[],cinematics:[],tts:[]}});
 const submitted=[];
 const server=createLocalProjectPageServer({root,readCinematicSourceReady:async()=>true,
  requestQueue:{enqueue(c){submitted.push(c);return {status:'queued'};}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0],settings=await boot.json();
 const headers={cookie,origin,'content-type':'application/json','x-npcgen-csrf':settings.csrfToken,'x-npcgen-frontend-context':settings.contextId};
 const payload={schemaVersion:'ngs.cinematic-source-generate.v1',projectId:'binari',title:'빈 우물',prompt:'Moonlit well.'};
 const reference={backgroundSha256:null,characters:[{npcId,portraitSha256}],story:{storyId:id,revision:1,beatIds:[beat]}};
 const post=references=>fetch(origin+'/api/requests',{method:'POST',headers,
  body:JSON.stringify({requestType:'cinematic.source.generate',idempotencyKey:'one-cinematic',payload:{...payload,references}})});
 const roster=await (await fetch(origin+'/api/npc-workspace?projectId=binari',{headers})).json();
 assert.equal(roster.npcs[0].representativePortraitSha256,portraitSha256);
 assert.equal((await post({...reference,characters:[...reference.characters,...reference.characters]})).status,400);
 assert.equal((await post({...reference,characters:[{npcId,portraitSha256:'c'.repeat(64)}]})).status,409);
 assert.equal((await post({...reference,story:{...reference.story,revision:2}})).status,409);
 assert.equal((await post({...reference,story:{...reference.story,beatIds:['not-present']}})).status,409);
 assert.equal((await post({...reference,backgroundSha256})).status,404);
 put('cinematics/background-archive/'+backgroundSha256+'.json',{schemaVersion:'ngs.background-source-result.v1',projectId:'binari',
  officialRequestId:id,title:'달빛굿',sha256:backgroundSha256,bytes:png.length,width:1536,height:1024});
 writeFileSync(join(project,'cinematics/background-archive',backgroundSha256+'.png'),png,{mode:0o600});
 const refs={...reference,backgroundSha256};
 assert.equal((await post(refs)).status,202);
 assert.deepEqual(submitted.map(x=>x.payload),[{...payload,references:refs}]);
});

test('recognizes new 81-frame 16fps scenes and leaves 45-frame and grouped clocks intact', async()=>{
 const {validCinematicSequenceResult,validCinematicSequencePayload,cinematicSequenceNamedSchema,nativeCinematicPlayback}=
  await import('../build/cinematic-sequence-contract.mjs');
 assert.equal(cinematicSequenceNamedSchema,'ngs.cinematic-sequence-generate.v4');
 const src='a'.repeat(64),oid='request.official.'+'b'.repeat(64);
 const payload={schemaVersion:cinematicSequenceNamedSchema,projectId:'binari',sourceSha256:src,motionPrompt:'The sleeve settles.',title:'A quiet scene'};
 assert.equal(validCinematicSequencePayload({...payload,frameCount:21,fps:24,steps:8}),true);
 assert.equal(validCinematicSequencePayload({...payload,frameCount:22,fps:24,steps:8}),false);
 assert.equal(validCinematicSequencePayload({...payload,schemaVersion:'ngs.cinematic-sequence-generate.v2'}),true);
 const make=(frameCount,masterFps)=>({schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',officialRequestId:oid,
  sourceSha256:src,width:512,height:256,masterFps,frameCount,
  frames:Array.from({length:frameCount},(_,index)=>({index,sha256:src,bytes:80})),playback:nativeCinematicPlayback(frameCount)});
 assert.equal(validCinematicSequenceResult(make(45,24)),true);
 assert.equal(validCinematicSequenceResult(make(81,16)),true);
 assert.equal(validCinematicSequenceResult(make(81,24)),true);
 assert.equal(validCinematicSequenceResult(make(21,24)),true);
 assert.equal(validCinematicSequenceResult(make(45,16)),true);
 assert.equal(validCinematicSequenceResult(make(22,16)),false);
 assert.equal(validCinematicSequenceResult({...make(81,16),group:{requestId:oid,variant:'cinematic',backgroundSha256:src}}),false);
});
