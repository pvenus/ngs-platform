import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {crc32,deflateSync} from 'node:zlib';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createLocalProjectPageServer} from '../build/local-project-page-server.mjs';
import {canonicalPropPackage} from '../build/prop-package-contract.mjs';
import {propPayload,propTypes,validPropPayload} from '../build/prop-workspace-contract.mjs';
import {admitPropRequest,propWorkspaceRead} from '../build/prop-workspace.mjs';
import {fileDeleteType,propFolderDeletePayload} from '../build/prop-folder-delete-contract.mjs';
import {loopingPropPreview} from '../build/prop-workspace-ui.mjs';

const pin='1'.repeat(64),digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const propId='paper-candle',p='props/'+propId;
const png=(w,h,animated=false)=>{
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=6;
 const chunk=(name,data)=>{
  const payload=Buffer.concat([Buffer.from(name),data]),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);tail.writeUInt32BE(crc32(payload));
  return Buffer.concat([head,payload,tail]);
 };
 const raw=Buffer.alloc(h*(w*4+1));raw[4]=255;
 const list=[Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ihdr)];
 const fcTL=seq=>{
  const ctl=Buffer.alloc(26);ctl.writeUInt32BE(seq);ctl.writeUInt32BE(w,4);ctl.writeUInt32BE(h,8);
  ctl.writeUInt16BE(50,20);ctl.writeUInt16BE(1000,22);return chunk('fcTL',ctl);
 };
 if(animated)list.push(chunk('acTL',Buffer.from([0,0,0,2,0,0,0,1])),fcTL(0));
 list.push(chunk('IDAT',deflateSync(raw)));
 if(animated){
  raw[1]=255;
  list.push(fcTL(1),chunk('fdAT',Buffer.concat([Buffer.from([0,0,0,2]),deflateSync(raw)])));
 }
 list.push(chunk('IEND',Buffer.alloc(0)));return Buffer.concat(list);
};
const bytes=png(40,40);
const still=(size,body=bytes)=>({assetId:digest(body)+'.png',sha256:digest(body),bytes:body.length,
 width:size,height:size,mediaType:'image/png',frameDurationsMs:[]});
const clip=(size,fill)=>({...still(size,Buffer.alloc(100,fill)),mediaType:'image/apng',frameDurationsMs:[50,50]});
const media={detail:still(40),pixel:still(20,png(20,20))};
const release={schemaVersion:'ngs.prop-package.v1',projectId:'binari',propId,revision:1,title:'한지 촛불',
 officialRequestId:'request.official.'+pin,requestSha256:pin,designContextSha256:pin,parentSha256:null,media,
 interaction:{pixelOpen:{action:'open',x:0,y:0,width:20,height:20},detailTrigger:null},
 animations:[{id:'initial',title:'점화',officialRequestId:'request.official.'+pin,requestSha256:pin,media:{detail:clip(40,1),pixel:clip(20,2)}}]};
const manifest=Buffer.from(canonicalPropPackage(release));
const source={revision:1,sha256:digest(manifest)};
const pointer={schemaVersion:'ngs.prop-pointer.v1',projectId:'binari',propId,title:release.title,...source};
const fixture=new Map([
 [p+'/metadata.json',Buffer.from(JSON.stringify(pointer))],
 [p+'/releases/1/manifest.json',manifest],
 [p+'/assets/'+media.detail.assetId,bytes],
 [p+'/assets/'+pin+'.png',Buffer.from('not advertised')],
]);
const animation=propPayload('animation',{propId,source,motionId:'flicker-light',prompt:'불꽃만 한 번 짧게 흔들림'});
test('roster only reads published folder pointers; selected manifest lazily pins sibling assets',async()=>{
 const seen=[],query=value=>new URLSearchParams(value);
 const project={listChildren:async dir=>(assert.equal(dir,'props'),[{name:propId,kind:'directory'},{name:'pending',kind:'directory'}]),
  readBytes:async path=>(seen.push(path),fixture.get(path)??null)};
 const read=q=>propWorkspaceRead({query:query(q),openProject:async()=>project,authorize:(id,resource)=>{
  assert.equal(id,'binari');assert.equal(resource,'props');
 }});
 assert.deepEqual((await read('projectId=binari')).json.props,[{propId,title:pointer.title,...source}]);
 assert.equal(seen[0],'props/meta/content.json');
 assert.ok(seen.slice(1).every(path=>path.endsWith('/metadata.json')));
 seen.length=0;
 const body=(await read({projectId:'binari',propId})).json.prop;
 assert.deepEqual(body.source,source);assert.deepEqual(body.animations.map(a=>a.id),['initial']);
 assert.equal(seen.some(path=>path.includes('/assets/')),false);
 const preview=new URL(body.media.detail.url,'https://fixture.example');
 assert.deepEqual((await read(preview.searchParams)).bytes,bytes);
 preview.searchParams.set('asset',pin);
 await assert.rejects(read(preview.searchParams),{status:404});
 preview.searchParams.set('sha256',pin);
 await assert.rejects(read(preview.searchParams),{status:409});
 await assert.rejects(read('projectId=binari&propId=../npcs'),{status:400});
});
test('exact no-preset named request, current pin, double submission protection delegated to existing queue',async t=>{
 const dir=mkdtempSync(join(realpathSync(tmpdir()),'prop-ui-fixture-'));
 const root=join(dir,'projects');mkdirSync(root,{mode:0o700});t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const make=(key,bytes)=>{
  const name=join(root,'binari',key);mkdirSync(dirname(name),{recursive:true,mode:0o700});writeFileSync(name,bytes,{mode:0o600});
 };
 for(const [key,raw] of fixture)make(key,raw);
 const sent=[];
 let enabled=true,deleteEnabled=false;
 const server=createLocalProjectPageServer({root,requestQueue:{enqueue(cmd){sent.push(cmd);return {status:'queued',queueId:'fixture'};}},
  readPropActions:async()=>enabled?['animation']:[],readPropFolderDeleteReady:async()=>deleteEnabled});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const origin='http://127.0.0.1:'+server.address().port,api='/api/prop-workspace?projectId=binari';
 const call=(path,opts)=>fetch(origin+path,opts);
 assert.equal((await call(api)).status,401);
 const auth=await call('/__npcgen_session'),session=await auth.json(),cookie=auth.headers.get('set-cookie').split(';')[0];
 assert.deepEqual(session.propActions,['animation']);
 const read=await call(api+'&propId='+propId,{headers:{cookie}});assert.equal(read.status,200);
 const post=(payload,type=propTypes.animation,csrf=session.csrfToken)=>call('/api/requests',{method:'POST',headers:{
  cookie,origin,'Content-Type':'application/json','X-NPCGen-Csrf':csrf,'X-NPCGen-Frontend-Context':session.contextId,
 },body:JSON.stringify({requestType:type,idempotencyKey:'isolated-fixture',payload})});
 assert.equal(validPropPayload(propTypes.animation,animation),true);
 assert.equal((await post({...animation,preset:'wrong'})).status,400);
 assert.equal((await post({...animation,source:{...source,revision:2}})).status,409);
 assert.equal((await post({...animation,motionId:'initial'})).status,409);
 assert.equal((await post(propPayload('generate',{propId:'new-prop',intent:'fixture',designContextSha256:pin}),propTypes.generate)).status,404);
 assert.equal((await post(animation,propTypes.animation,'invalid')).status,403);
 assert.equal((await post(animation,'prop.update')).status,404);
 assert.equal((await post({...animation,schemaVersion:'ngs.prop-regenerate.v1'},'prop.regenerate')).status,404);
 assert.equal((await post(animation,'prop.image-generate')).status,404);
 assert.equal(sent.length,0);
 assert.equal((await post(animation)).status,202);
 assert.deepEqual(sent.map(r=>r.payload),[animation]);
 enabled=false;
 assert.equal((await post(animation)).status,404);
 assert.equal((await (await call('/__npcgen_session',{headers:{cookie}})).json()).propActions,undefined);
 assert.equal(sent.length,1);
 const deletion=propFolderDeletePayload({id:propId,expected:source});
 assert.equal((await post(deletion,fileDeleteType)).status,404);
 deleteEnabled=true;
 assert.equal((await (await call('/__npcgen_session',{headers:{cookie}})).json()).propFolderDeleteEnabled,true);
 const staleDelete={...deletion,expected:{...source,revision:2}};
 assert.equal((await post(staleDelete,fileDeleteType)).status,202);
 assert.equal((await post({...deletion,target:{...deletion.target,path:'../npcs'}},fileDeleteType)).status,400);
 assert.equal((await post(deletion,fileDeleteType,'invalid')).status,403);
 assert.equal((await post(deletion,fileDeleteType)).status,202);
 assert.deepEqual(sent.slice(1).map(c=>c.payload),[staleDelete,deletion]);
 assert.equal((await call(api+'&propId='+propId,{headers:{cookie}})).status,200);
});

test('retired prop regeneration is rejected before reading a source',async()=>{
 const requestType='prop.regenerate',payload={schemaVersion:'ngs.prop-regenerate.v1',projectId:'binari',
  propId,source,intent:'테스트 기존 양식',designContextSha256:pin};
 assert.equal(validPropPayload(requestType,payload),false);
 await assert.rejects(admitPropRequest({openProject:()=>assert.fail('must not read original'),
  actions:['generate','regenerate','scale'],command:{requestType,payload}}),{status:404});
 assert.equal(validPropPayload(propTypes.animation,{...animation,prompt:'embedding: opaque'}),false);
});

test('only the inline APNG copy loops: checksum valid, original frame bytes and timing unchanged',async()=>{
 const input=png(40,40,true),before=Buffer.from(input);
 const preview=loopingPropPreview(input,2);
 assert.equal(preview.type,'image/apng');
 const output=Buffer.from(await preview.arrayBuffer()),at=33;
 assert.deepEqual(input,before);
 assert.deepEqual(output.subarray(0,at+12),input.subarray(0,at+12));
 assert.equal(input.readUInt32BE(at+12),1);
 assert.equal(output.readUInt32BE(at+12),0);
 assert.equal(output.readUInt32BE(at+16),crc32(output.subarray(at+4,at+16)));
 assert.deepEqual(output.subarray(at+20),input.subarray(at+20));
 for(const invalid of [input.subarray(0,at+19),png(40,40),Buffer.alloc(0)])
  assert.throws(()=>loopingPropPreview(invalid,2),/PROP_PREVIEW_INVALID/);
 assert.throws(()=>loopingPropPreview(input,3),/PROP_PREVIEW_INVALID/);
});

test('shared Prop DOM keeps tabs, shares the media split, switches vision and stops playback, and verifies batch requests',async t=>{
 const {mountPropWorkspace}=await import('../build/prop-workspace-ui.mjs');
 class Element{
  constructor(tag){
   this.tag=tag;this.tagName=tag.toUpperCase();this.children=[];this.attributes={};this.events={};this.dataset={};this.scrollTop=0;
   this.styles={};this.style={setProperty:(key,value)=>{this.styles[key]=value;}};
   this.classList={add:(...names)=>{this.className=[this.className,...names].filter(Boolean).join(' ');},remove:(...removed)=>{this.className=(this.className??'').split(' ').filter(x=>x&&!removed.includes(x)).join(' ');},contains:name=>(this.className??'').split(' ').includes(name)};
  }
  prepend(...children){for(const c of children)c.parentElement=this;this.children.unshift(...children);}
  getContext(){return {drawImage(){},clearRect(){},getImageData(){},putImageData(){}};}
  append(...children){for(const child of children)child.parentElement=this;this.children.push(...children);}
  replaceChildren(...children){this.children=[];this.append(...children);}
  before(...nodes){const parent=this.parentElement;for(const n of nodes)n.parentElement=parent;parent.children.splice(parent.children.indexOf(this),0,...nodes);}
  after(...nodes){const parent=this.parentElement;for(const n of nodes)n.parentElement=parent;parent.children.splice(parent.children.indexOf(this)+1,0,...nodes);}
  getBoundingClientRect(){return {top:0,height:24};}
  setAttribute(key,value){this.attributes[key]=value;}
  getAttribute(key){return this.attributes[key]??null;}
  removeAttribute(key){delete this.attributes[key];}
  addEventListener(key,value){this.events[key]=value;}
  click(){if(!this.disabled)return this.events.click?.({});}
  focus(){this.focused=true;}
  remove(){this.parentElement.children=this.parentElement.children.filter(x=>x!==this);}
  showModal(){this.open=true;}
  close(){this.open=false;this.events.close?.({});}
 }
 const document={createElement:tag=>Object.assign(new Element(tag),{ownerDocument:document}),createElementNS:(_,tag)=>document.createElement(tag),body:new Element('body')};
 const own=Object.getOwnPropertyDescriptor(globalThis,'document'),stored=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage'),memory=new Map();
 Object.defineProperty(globalThis,'sessionStorage',{value:{getItem:key=>memory.get(key),setItem:(key,value)=>memory.set(key,value)},configurable:true});
 Object.defineProperty(globalThis,'document',{value:document,configurable:true});
 try{
  const body=await propWorkspaceRead({query:new URLSearchParams({projectId:'binari',propId}),authorize:()=>{},
   openProject:()=>({readBytes:async path=>fixture.get(path)??null})});
  const first=body.json.prop.animations[0],second={...first,id:'flame-flicker',title:'불꽃 떨림'};
  const walk=(el,keep)=>[...(keep(el)?[el]:[]),...el.children.flatMap(child=>walk(child,keep))];
  async function mount(props={},published=[first,second]){
   const pane=document.createElement('aside'),items=document.createElement('ul'),detail=document.createElement('article'),tools=document.createElement('span');
   const controller=new AbortController();pane.append(items);
   await mountPropWorkspace({items,detail,tools,item:propId,navigate:values=>'/?'+new URLSearchParams(
    {projectId:'binari',catalogArea:'props',...values}),submit:()=>assert.fail('visual navigation must not submit'),
    actions:['generate','regenerate'],signal:controller.signal,
    request:async path=>new URL(path,'https://fixture').searchParams.has('propId')
     ?{prop:{...body.json.prop,animations:published}}:{props:[pointer]},...props});
   return {items,detail,tools,pane,controller};
  }
  const basic=await mount();
  const row=basic.items.children[0].children[0];
  assert.match(row.className,/request-item npc-roster-entry/);
  assert.equal(row.attributes['aria-current'],'page');
  assert.deepEqual(row.children.map(x=>[x.tag,x.textContent]),[['strong',pointer.title],['span',propId]]);
  const add=walk(basic.tools,x=>x.attributes['aria-label']==='프랍 생성')[0];
  assert.match(add.className,/category-roster-create/);
  const listSearch=walk(basic.items.parentElement,x=>x.attributes['aria-label']==='프랍 검색')[0];
  assert.match(listSearch.className,/category-roster-search/);
  const refresh=walk(basic.tools,x=>x.attributes['aria-label']==='목록 새로고침')[0];
  assert.equal(refresh.tag,'button');assert.equal(refresh.attributes.href,undefined);
 await refresh.click();
 assert.equal(walk(basic.pane,x=>x.id==='prop-search')[0],listSearch);
  assert.deepEqual(walk(basic.detail,x=>x.attributes.role==='tab').map(x=>[x.textContent,x.attributes['aria-selected']]),
   [['원본','true'],['변형 이미지','false'],['축소 이미지','false'],['애니메이션','false']]);
  const portrait=walk(basic.detail,x=>x.tag==='img');
  assert.deepEqual(portrait.map(x=>x.src),[body.json.prop.media.detail.url]);
  const placement=await mount({propTab:'placement'});
  const stills=walk(placement.detail,x=>x.tag==='img');
  assert.equal(stills.length,2);
  const ratios=walk(placement.detail,x=>x.className==='prop-preview-pair')[0].styles;
  assert.deepEqual(ratios,{'--prop-detail-columns':stills[0].width+'fr','--prop-pixel-columns':stills[1].width+'fr'});
  assert.deepEqual(walk(placement.detail,x=>x.className==='prop-preview-dimensions').map(x=>x.textContent),
   stills.map(x=>x.width+' × '+x.height+' px'));
  assert.equal(walk(basic.detail,x=>x.attributes['aria-label']==='프랍 애니메이션 목록').length,0);
  assert.equal(walk(basic.detail,x=>x.textContent==='재생성 요청').length,0);
  const newMedia={detail:{...body.json.prop.media.detail,width:1536,height:1024},
   pixel:{...body.json.prop.media.pixel,width:307,height:205},
   spirit:{...body.json.prop.media.pixel,width:307,height:205,url:'/api/prop-workspace?asset=spirit'}};
  const search=walk(basic.pane,x=>x.id==='prop-search')[0];
  assert.equal(search.type,'search');
  search.value=pointer.title.normalize('NFD')+' '+propId.toUpperCase();
  search.events.input();
  assert.equal(basic.items.children[0].children[0].attributes['aria-current'],'page');
  search.value='없는프랍';
  search.events.input();
  assert.equal(basic.items.children[0].textContent,'검색 결과가 없습니다.');
  const restored=await mount();
  const restoredSearch=walk(restored.pane,x=>x.id==='prop-search')[0];
  assert.equal(restoredSearch.value,'없는프랍');
  restoredSearch.value='';
  restoredSearch.events.input();
  assert.equal(restored.items.children[0].children[0].attributes['aria-current'],'page');
  basic.controller.abort(); // Removed inputs cannot survive a workspace change.
  assert.equal(walk(basic.pane,x=>x.id==='prop-search').length,0);
  memory.clear();
  const vision=await mount({propTab:'placement',request:async path=>path.includes('propId=')?
   {prop:{...body.json.prop,media:newMedia}}:{props:[pointer]}});
  const visionImages=walk(vision.detail,n=>n.tag==='img');
  const switcher=walk(vision.detail,n=>n.textContent==='서진 능력 사용')[0];
  const originalPopup=walk(vision.detail,n=>n.attributes['aria-label']==='큰 원본 확대')[0];
  assert.deepEqual(visionImages.map(n=>n.src),[newMedia.detail.url,newMedia.pixel.url]);
  switcher.onclick();
  assert.deepEqual(visionImages.map(n=>n.src),[newMedia.detail.url,newMedia.spirit.url]);
  assert.equal(switcher.attributes['aria-pressed'],'true');
  originalPopup.onclick();
  assert.equal(walk(document.body,n=>n.tag==='img')[0].src,newMedia.detail.url);
  walk(document.body,n=>n.tag==='dialog')[0].close();
  switcher.onclick();
  assert.deepEqual(visionImages.map(n=>n.src),[newMedia.detail.url,newMedia.pixel.url]);
  const layerPin={bundleId:'background.layers.'+'b'.repeat(64),revision:3,officialRequestId:'request.official.'+'c'.repeat(64),sha256:'d'.repeat(64)};
  const submissions=[];
  const variantPin={propId,revision:pointer.revision,sha256:pointer.sha256};
  const variant={...pointer,propId:'cracked-bell',title:'깨진 등롱',sourceProp:variantPin};
  const linkedGrandchild={...pointer,propId:'nested-bell',title:'Nested prop image',
   sourceProp:{...variantPin,propId:'deleted-direct-reference'},familyProp:variantPin};
  const unrelated={...pointer,propId:'other-variant',title:'다른 원본의 결과',sourceProp:{...variantPin,propId:'other-base'}};
  const rosterRequests=[];
  const request=async path=>(rosterRequests.push(path),path.includes('/api/background-layers?')?{sets:[{id:layerPin.bundleId,title:'달빛굿 세트',revision:3,officialRequestId:layerPin.officialRequestId,assets:[{id:'original',role:'original',sha256:layerPin.sha256,bytes:240}]}]}:path.includes('view=design')?{designContextSha256:pin}:path.includes('propId=cracked-bell')?
   {prop:{...body.json.prop,propId:variant.propId,sourceProp:variantPin,media:{detail:{...body.json.prop.media.detail,url:'/api/prop-workspace?asset=cracked'}}}}:
   path.includes('propId=')?{prop:body.json.prop}:{props:[pointer,variant,unrelated]});
  const submit=async request=>{submissions.push(request);return new Response(JSON.stringify({status:'queued',queueId:'ngs.local.11111111-1111-4111-8111-111111111111'}),{status:202});};
  const modalFixture=await mount({request,submit});
  assert.equal(walk(modalFixture.detail,x=>x.classList.contains('prop-detail-heading')).length,0);
  assert.equal(walk(modalFixture.detail,x=>['프랍 포트레이트','큰 원본','변형 이미지 목록'].includes(x.textContent)).length,0);
  assert.match(walk(modalFixture.detail,x=>x.id==='prop-tab-variants')[0].href,/propTab=variants/);
  const enlargeOriginal=walk(modalFixture.detail,x=>x.attributes['aria-label']==='원본 이미지 확대')[0];
  enlargeOriginal.onclick();
  const originalDialog=walk(document.body,x=>x.tag==='dialog')[0];
  assert.equal(walk(originalDialog,x=>x.tag==='h3')[0].textContent,body.json.prop.title);
  originalDialog.close();
  assert.equal(walk(modalFixture.detail,x=>x.attributes['aria-label']==='변형 이미지 생성').length,0);
  const variants=await mount({propTab:'variants',request,submit});
  const list=walk(variants.detail,x=>x.attributes['aria-label']==='프랍 변형 이미지 목록')[0];
  assert.ok(list);assert.equal(list.children.length,1);
  const variantPreview=walk(variants.detail,x=>x.classList.contains('cinematic-animation-preview'))[0];
  assert.equal(walk(variantPreview,x=>x.tag==='h4').length,0);
  assert.equal(walk(variants.detail,x=>x.tag==='a'&&String(x.textContent??'').startsWith('기준 원본:')).length,0);
  assert.equal(walk(list,x=>x.textContent==='깨진 등롱').length,1);
  assert.equal(walk(list,x=>x.textContent==='다른 원본의 결과').length,0);
  assert.equal(walk(variants.detail,x=>x.tag==='img')[0].src,'/api/prop-workspace?asset=cracked');
  assert.equal(walk(variantPreview,x=>x.tag==='a').length,0);
  assert.equal(walk(variantPreview,x=>x.attributes['aria-label']==='원본 이미지 확대').length,1);
  const variantRowLink=walk(list,x=>x.tag==='a')[0];
  const variantQuery=new URL(variantRowLink.href,'https://fixture').searchParams;
  assert.equal(variantQuery.get('item'),propId);
  assert.equal(variantQuery.get('propVariant'),variant.propId);
  assert.equal(variantQuery.get('propTab'),'variants');
  const canonicalHistory=[];
  const windowHistory=Object.getOwnPropertyDescriptor(globalThis,'history');
  Object.defineProperty(globalThis,'history',{configurable:true,value:{replaceState:(_s,_t,href)=>canonicalHistory.push(href)}});
  try{
   const legacy=await mount({item:variant.propId,request,submit});
   assert.equal(walk(legacy.detail,x=>x.id==='prop-tab-variants')[0].attributes['aria-selected'],'true');
   assert.equal(walk(legacy.detail,x=>x.tag==='img')[0].src,'/api/prop-workspace?asset=cracked');
   assert.equal(new URL(canonicalHistory.at(-1),'https://fixture').searchParams.get('item'),propId);
   const rootSearch=walk(legacy.pane,x=>x.id==='prop-search')[0];
   rootSearch.value=variant.title;rootSearch.events.input();
   assert.equal(walk(legacy.items,x=>x.tag==='a').length,0);
   rootSearch.value='';rootSearch.events.input();
   legacy.controller.abort();
  }finally{if(windowHistory)Object.defineProperty(globalThis,'history',windowHistory);else delete globalThis.history;}

  const variantAdd=walk(variants.detail,x=>x.attributes['aria-label']==='변형 이미지 생성')[0];
  variantAdd.click();
  let modal=document.body.children[0];
  assert.equal(walk(modal,x=>x.tag==='select').length,2);
  const [refPicker,extraPicker]=walk(modal,x=>x.tag==='select');
  assert.deepEqual(extraPicker.children.map(x=>x.value),['',propId,unrelated.propId]);
  assert.equal(extraPicker.value,'');
  assert.equal(refPicker.value,variant.propId);
  assert.deepEqual(refPicker.children.map(x=>x.value),[propId,variant.propId]);
  assert.equal(rosterRequests.filter(x=>x.includes('/api/background-layers?')).length,0);
  walk(modal,x=>x.tag==='input')[0].value='new-bell-prop';
  walk(modal,x=>x.tag==='textarea')[0].value='몸체는 그대로, 방울 하나만 추가';
  await modal.children[0].events.submit({preventDefault(){}});
  assert.deepEqual(submissions[0].payload.reference,{propId:variant.propId,revision:variant.revision,sha256:variant.sha256});
  assert.equal(submissions[0].payload.propId,'new-bell-prop');
  assert.equal(submissions[0].payload.presentationProfile,'original');
  assert.equal(Object.hasOwn(submissions[0].payload,'scalePercents'),false);
  walk(modalFixture.tools,x=>x.attributes['aria-label']==='프랍 생성')[0].click();
  modal=document.body.children[0];
  assert.equal(walk(modal,x=>x.tag==='select').length,1);
  walk(modal,x=>x.tag==='input')[0].value='unreferenced-prop';
  walk(modal,x=>x.tag==='textarea')[0].value='새 등롱';
  await modal.children[0].events.submit({preventDefault(){}});
  assert.equal(Object.hasOwn(submissions[1].payload,'reference'),false);
  walk(modalFixture.tools,x=>x.attributes['aria-label']==='\ud504\ub78d \uc0dd\uc131')[0].click();
  modal=document.body.children[0];
  await new Promise(resolve=>setImmediate(resolve));
  const [backgroundPicker]=walk(modal,x=>x.tag==='select');
  backgroundPicker.value=layerPin.bundleId;
  assert.ok(backgroundPicker.children.some(x=>x.value===backgroundPicker.value));
  walk(modal,x=>x.tag==='input')[0].value='matched-lid';
  walk(modal,x=>x.tag==='textarea')[0].value='장소의 톤을 따르는 맞춤 뚜껑';
  await modal.children[0].events.submit({preventDefault(){}});
  assert.deepEqual(submissions[2].payload.reference,{backgroundLayer:layerPin});

  variantAdd.click();
  modal=document.body.children[0];
  const [originalPicker,secondaryPicker]=walk(modal,x=>x.tag==='select');
  originalPicker.value=propId;originalPicker.events.change();
  assert.deepEqual(secondaryPicker.children.map(x=>x.value),['',variant.propId,unrelated.propId]);
  secondaryPicker.value=unrelated.propId;
  walk(modal,x=>x.tag==='input')[0].value='combined-prop';
  walk(modal,x=>x.tag==='textarea')[0].value='부적만 항아리에 붙인다';
  await modal.children[0].events.submit({preventDefault(){}});
  assert.deepEqual(submissions[3].payload.reference,{prop:{propId,revision:pointer.revision,sha256:pointer.sha256},
   additionalProp:{propId:unrelated.propId,revision:unrelated.revision,sha256:unrelated.sha256}});
  assert.equal(submissions[3].payload.intent,'부적만 항아리에 붙인다');

  const family=await mount({propTab:'variants',request:async path=>path.includes('propId=nested-bell')?
    {prop:{...body.json.prop,...linkedGrandchild,media:{detail:body.json.prop.media.detail}}}:
    path.includes('propId=')?{prop:body.json.prop}:{props:[pointer,linkedGrandchild,unrelated]}});
  assert.equal(walk(family.detail,x=>x.textContent==='Nested prop image').length,1);
  walk(family.detail,x=>x.attributes['aria-label']===variantAdd.attributes['aria-label'])[0].click();
  const nestedDialog=document.body.children[0], [nestedPicker]=walk(nestedDialog,x=>x.tag==='select');
  assert.deepEqual(nestedPicker.children.map(x=>x.value),[propId,linkedGrandchild.propId]);
  assert.equal(nestedPicker.value,linkedGrandchild.propId);
  family.controller.abort();

  assert.equal(walk(modalFixture.detail,x=>x.textContent==='재생성 요청').length,0);
  const scaleRequests=[];let publishedScales=[20];
  const scaleFixture=await mount({propTab:'placement',request:async path=>path.includes('view=design')?{designContextSha256:pin}:
   path.includes('propId=')?{prop:{...body.json.prop,scaleVariants:publishedScales.map(scalePercent=>({scalePercent,pixel:newMedia.pixel,spirit:newMedia.spirit}))}}:{props:[pointer]},
   actions:['generate','scale'],
   submit:async request=>{scaleRequests.push(request);return new Response(JSON.stringify({status:'queued',queueId:'ngs.local.11111111-1111-4111-8111-111111111111'}),{status:202});}});
  walk(scaleFixture.tools,x=>x.attributes['aria-label']==='프랍 생성')[0].click();
  modal=document.body.children[0];
  let scales=walk(modal,el=>el.type==='checkbox');
  assert.equal(scales.length,0);
  walk(modal,x=>x.tag==='input'&&x.type!=='checkbox')[0].value='scaled-fixture';
  walk(modal,x=>x.tag==='textarea')[0].value='크기 테스트';
  await modal.children[0].events.submit({preventDefault(){}});
  assert.equal(scaleRequests[0].requestType,'prop.generate');assert.equal(Object.hasOwn(scaleRequests[0].payload,'scalePercents'),false);
  const scaleList=walk(scaleFixture.detail,x=>x.attributes['aria-label']==='프랍 축소 이미지 목록')[0];
  assert.ok(scaleList);assert.ok(walk(scaleList,x=>x.textContent==='20%').length);
  const repair=walk(scaleFixture.detail,x=>x.attributes['aria-label']==='배율 추가 생성 요청')[0];
  assert.ok(!repair.disabled);repair.click();
  modal=document.body.children[0];scales=walk(modal,el=>el.type==='checkbox');
  const sections=walk(modal,x=>x.tag==='fieldset');
  assert.deepEqual(sections.map(x=>[x.children[0].textContent,walk(x,e=>e.type==='checkbox').map(e=>Number(e.value))]),[
   ['새로 추가할 배율',[100,90,80,70,60,50,40,30,10,5]],['기존 이미지 교체',[20]],
  ]);
  assert.equal(walk(modal,x=>String(x.textContent??'').includes('선택한 배율만 추가합니다.')).length,0);
  assert.ok(!scales.find(x=>x.value==='20').disabled);
  scales.find(x=>x.value==='20').checked=true;
  scales.find(x=>x.value==='5').checked=true;
  scales.find(x=>x.value==='90').checked=true;
  await modal.children[0].events.submit({preventDefault(){}});
  assert.equal(scaleRequests[1].requestType,'prop.scale.generate');
  assert.deepEqual(scaleRequests[1].payload,propPayload('scale',{propId,source,scalePercents:[90,20,5]}));
  // Even with every scale already published, the replacement panel is usable.
  publishedScales=[100,90,80,70,60,50,40,30,20,10,5];
  const allFixture=await mount({propTab:'placement',request:async path=>path.includes('propId=')?{prop:{...body.json.prop,
   scaleVariants:publishedScales.map(scalePercent=>({scalePercent,pixel:newMedia.pixel,spirit:newMedia.spirit}))}}:{props:[pointer]},
   actions:['scale']});
  const allRepair=walk(allFixture.detail,x=>x.attributes['aria-label']==='배율 추가 생성 요청')[0];
  const allScales=walk(allFixture.detail,x=>x.attributes['aria-label']==='프랍 축소 이미지 목록')[0];
  const large=walk(allScales,x=>x.tag==='a'&&walk(x,y=>y.textContent==='100%').length)[0];
  large.events.click({button:0,preventDefault(){}});
  assert.ok(walk(allFixture.detail,x=>x.textContent==='100% 축소 이미지').length);
  assert.ok(!allRepair.disabled);allRepair.click();
  const allGroups=walk(document.body.children[0],x=>x.tag==='fieldset');
  assert.equal(walk(allGroups[0],x=>x.type==='checkbox').length,0);
  assert.equal(walk(allGroups[1],x=>x.type==='checkbox'&&!x.disabled).length,11);
  document.body.children[0].close();
  const previewController=new AbortController(),fetches=[],frames=[];
  globalThis.createImageBitmap=async()=>{const out={closed:false,close(){this.closed=true;}};frames.push(out);return out;};
  globalThis.requestAnimationFrame=()=>1;
  globalThis.cancelAnimationFrame=()=>{};
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
   fetches.push({url,opts});return new Response(png(url===second.media.pixel.url?20:40,url===second.media.pixel.url?20:40,true));
  });
  const animated=await mount({propTab:'animation',propAnimation:second.id,signal:previewController.signal});
  const menu=walk(animated.detail,x=>x.attributes['aria-label']==='프랍 애니메이션 목록')[0];
  assert.equal(menu.children.length,2);
  assert.equal(walk(menu.children[0],n=>n.tag==='a')[0].attributes['aria-current'],undefined);
  const selectedLink=walk(menu.children[1],n=>n.tag==='a')[0];
  assert.equal(selectedLink.attributes['aria-current'],'page');
  assert.match(selectedLink.href,/propTab=animation&propAnimation=flame-flicker/);
  assert.equal(walk(menu,x=>x.tag==='canvas'||x.tag==='img').length,0);
  assert.equal(walk(animated.detail,x=>x.textContent==='재생성 요청'||x.textContent==='애니메이션 생성 요청').length,0);
  const wait=()=>new Promise(resolve=>setImmediate(resolve));
  await wait();
  assert.equal(walk(animated.detail,x=>x.tag==='canvas').length,1);
  assert.equal(fetches[0].url,second.media.pixel.url);
  assert.equal(fetches[0].opts.credentials,'same-origin');
  const sight=walk(animated.detail,x=>x.textContent==='영안 켜기')[0];
  await sight.click();
  assert.equal(sight.textContent,'영안 끄기');
  assert.equal(sight.attributes['aria-pressed'],'true');
  assert.equal(fetches[1].url,second.media.detail.url);
  assert.ok(fetches[0].opts.signal.aborted);
  const pause=walk(animated.detail,x=>x.textContent==='일시 정지')[0];pause.click();assert.equal(pause.textContent,'재생');
  await sight.click();assert.equal(fetches[2].url,second.media.pixel.url);
  assert.equal(walk(animated.detail,x=>x.type==='search'&&x.attributes['aria-label']==='애니메이션 검색').length,1);
  previewController.abort();assert.ok(fetches[2].opts.signal.aborted);assert.ok(frames.every(x=>x.closed));

  const controller=new AbortController();
  let allow=false,releasePending;
  const calls=[];
  const removable=await mount({propTab:'animation',signal:controller.signal,async removeAnimations(payload,options){
   calls.push({payload,options});
   if(!allow)return {accepted:false};
   return await new Promise(resolve=>{releasePending=resolve;});
  }},[first,second,{...first,id:'not-a-clip',media:{...first.media,pixel:{mediaType:'image/apng',url:'https://wrong.invalid/out'}}}]);
  const get=(tag,text)=>walk(removable.detail,x=>x.tag===tag&&x.textContent===text)[0];
  const select=get('button','전체 선택'),remove=get('button','선택 삭제 요청'),confirm=get('button','삭제 요청'),cancel=get('button','취소');
  const boxes=walk(removable.detail,x=>x.type==='checkbox');
  assert.deepEqual(boxes.map(x=>x.attributes['aria-label']),['점화 선택','불꽃 떨림 선택']);
  assert.equal(remove.disabled,true);assert.equal(remove.hidden,true);
  assert.ok(boxes.every(x=>x.hidden));
  const adjust=walk(removable.detail,x=>x.attributes['aria-label']==='목록 편집')[0];
  adjust.click();assert.ok(boxes.every(x=>!x.hidden));
  select.click();assert.equal(select.textContent,'전체 선택 해제');
  assert.deepEqual(boxes.map(x=>x.checked),[true,true]);
  select.click();assert.deepEqual(boxes.map(x=>x.checked),[false,false]);
  boxes[1].checked=true;boxes[1].events.change();
  remove.click();assert.equal(walk(removable.detail,x=>x.tag==='dialog')[0].open,true);
  cancel.click();assert.equal(calls.length,0);
  remove.click();await confirm.click();
  assert.deepEqual(calls[0].payload,{propId,source,animationIds:[second.id]});
  assert.equal(calls[0].options.signal.aborted,false);
  assert.equal(boxes[1].checked,true);
  assert.match(walk(removable.detail,x=>x.className==='meta prop-request-status')[0].textContent,/확인하지 못했습니다/);
  allow=true;select.click();remove.click();const queued=confirm.click();await confirm.click();
  assert.equal(calls.length,2);assert.deepEqual(calls[1].payload.animationIds,[first.id,second.id]);
  for(const check of boxes)assert.equal(check.disabled,true);
  releasePending({accepted:true});await queued;
  const visible=walk(removable.detail,x=>x.tag==='ul'&&x.attributes['aria-label']==='프랍 애니메이션 목록')[0];
  assert.equal(visible.children.length,2);
  assert.deepEqual(boxes.map(x=>x.checked),[false,false]);assert.ok(boxes.every(x=>x.hidden));
  assert.equal(walk(removable.detail,x=>x.textContent==='삭제 요청됨'&&x.hidden===false).length,2);
  assert.match(walk(removable.detail,x=>x.className==='meta prop-request-status')[0].textContent,/파일 동기화 후/);
  controller.abort();assert.equal(calls[0].options.signal.aborted,true);
  const allowed=await mount({propTab:'animation',actions:['generate','regenerate','animation']});
  assert.equal(walk(allowed.detail,x=>x.textContent==='애니메이션 생성 요청').length,1);
  assert.equal(walk(allowed.detail,x=>x.tag==='img').length,0);await wait();allowed.controller.abort();
  const empty=await mount({propTab:'animation',propAnimation:'not-published'},[]);
  assert.equal(walk(empty.detail,x=>x.textContent==='게시된 애니메이션이 없습니다.').length,1);
  assert.equal(walk(empty.detail,x=>x.tag==='img').length,0);
 }finally{
  delete globalThis.createImageBitmap;delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame;
  if(own)Object.defineProperty(globalThis,'document',own);
  else delete globalThis.document;
  if(stored)Object.defineProperty(globalThis,'sessionStorage',stored);
  else delete globalThis.sessionStorage;
 }
});

test('existing-prop animation capability does not authorize animated create',async()=>{
 const actions=['generate','animation'];
 for(const k of ['generate']){
  const payload=propPayload(k,{propId,intent:'정적 소품 수정',designContextSha256:pin,motion:'subtle'});
  await assert.rejects(admitPropRequest({openProject:()=>assert.fail('no source read for unavailable motion'),
   actions,command:{requestType:propTypes[k],payload}}),{status:404});
 }
});

test('published reference pin is optional, distinct and exact on CREATE only',async ()=>{
 const openProject=()=>({readBytes:async path=>fixture.get(path)??null});
 const ref={propId,revision:pointer.revision,sha256:pointer.sha256};
 const basics={propId:'variant-lantern',intent:'몸체 유지, 방울만 추가',designContextSha256:pin};
 const run=payload=>admitPropRequest({openProject,command:{requestType:propTypes.generate,payload},actions:['generate'],authorize:()=>{}});
 const valid=propPayload('generate',{...basics,reference:ref});
 assert.equal(validPropPayload(propTypes.generate,valid),true);
 assert.equal(validPropPayload(propTypes.generate,{...valid,propId}),false);
 assert.equal(validPropPayload(propTypes.generate,{...valid,reference:{...ref,path:'/tmp/ref.png'}}),false);
 await assert.rejects(run({...valid,reference:{...ref,sha256:'a'.repeat(64)}}),/PROP_WORKSPACE_REFERENCE_STALE/);
 await assert.rejects(run({...valid,reference:{...ref,propId:'unpublished-prop'}}),/PROP_WORKSPACE_REFERENCE_STALE/);
 const combined={...valid,presentationProfile:'original',reference:{prop:ref,additionalProp:{...ref,propId:'unpublished-prop'}}};
 assert.ok(validPropPayload(propTypes.generate,combined));
 assert.equal(validPropPayload(propTypes.generate,{...combined,reference:{prop:ref,additionalProp:ref}}),false);
 await assert.rejects(run(combined),/PROP_WORKSPACE_REFERENCE_STALE/);
 // Reaching the ordinary design pin check proves admission accepted the published reference.
 await assert.rejects(run(valid),/PROP_DESIGN_REPLICA_UNAVAILABLE/);
});

test('new presentation accepts only the fixed profile and serves three pinned image lanes',async()=>{
 const profile=propPayload('generate',{propId,intent:'테스트 프랍',designContextSha256:pin,motion:'still',presentationProfile:'spirit-v1'});
 assert.ok(validPropPayload(propTypes.generate,profile));
 assert.ok(validPropPayload(propTypes.generate,{...profile,presentationProfile:'spirit-v2'}));
 assert.ok(!validPropPayload(propTypes.generate,{...profile,presentationProfile:'legacy-custom'}));
 assert.ok(!validPropPayload(propTypes.animation,{...animation,presentationProfile:'spirit-v1'}));
 const large=png(80,80),small=png(16,16),smooth=Buffer.from(small);
 const m={detail:still(80,large),pixel:still(16,small),spirit:still(16,smooth)};
 const result={...release,media:m,animations:[],interaction:{pixelOpen:null,detailTrigger:null}};
 const manifest=Buffer.from(canonicalPropPackage(result)),source={revision:1,sha256:digest(manifest)};
 const items=new Map([[p+'/metadata.json',Buffer.from(JSON.stringify({...pointer,...source}))],
  [p+'/releases/1/manifest.json',manifest],[p+'/assets/'+m.spirit.assetId,smooth]]);
 const read=q=>propWorkspaceRead({query:new URLSearchParams(q),openProject:()=>({readBytes:async key=>items.get(key)??null}),authorize:()=>{}});
 const {prop}= (await read({projectId:'binari',propId})).json;
 assert.equal(prop.media.detail.width,80);
 assert.equal(prop.media.pixel.width,16);
 assert.equal(prop.media.spirit.width,16);
 assert.deepEqual((await read(new URL(prop.media.spirit.url,'http://example.invalid').searchParams)).bytes,smooth);
 assert.throws(()=>canonicalPropPackage({...result,media:{...m,spirit:{...m.spirit,width:17}}}),/PROP_PACKAGE_SPIRIT_SCALE/);
});

test('formal initial scale list and pinned append use distinct exact payload contracts',()=>{
 const initial=propPayload('generate',{propId:'paper-new',intent:'프랍 생성',designContextSha256:pin,
  presentationProfile:'spirit-v2',scalePercents:[100,50,20,5]});
 const append=propPayload('scale',{propId,source,scalePercents:[90,10,5]});
 assert.equal(validPropPayload(propTypes.generate,initial),true);
 assert.equal(validPropPayload(propTypes.scale,append),true);
 for(const values of [[],[10,10],[95],[0],[4],[101],['50'],[5.5]]){
  assert.equal(validPropPayload(propTypes.generate,{...initial,scalePercents:values}),false);
  assert.equal(validPropPayload(propTypes.scale,{...append,scalePercents:values}),false);
 }
 assert.equal(validPropPayload(propTypes.scale,{...append,intent:'추가'}),false);
 assert.equal(validPropPayload(propTypes.scale,{...append,source:{...source,revision:0}}),false);
 assert.equal(validPropPayload(propTypes.generate,{...initial,presentationProfile:'spirit-v1'}),false);
});

test('new scale assets are visible, exact previous revision and asset stay readable, backing source is not selectable',async()=>{
 const second=png(2,2), patch=png(40,40);
 patch[patch.length-1]^=1; // isolated proof pin; backing source never requested through the viewer route
 const scaled={scalePercent:5,pixel:still(2,second),spirit:still(2,second)};
 const next={...release,revision:2,parentSha256:source.sha256,officialRequestId:'request.official.'+'2'.repeat(64),
  scaleVariants:[scaled],scaleSourcePixel:still(40,patch)};
 const data=Buffer.from(canonicalPropPackage(next)), nextPin={revision:2,sha256:digest(data)};
 const store=new Map(fixture);store.set(p+'/metadata.json',Buffer.from(JSON.stringify({...pointer,...nextPin})));
 store.set(p+'/releases/2/manifest.json',data);
 store.set(p+'/assets/'+scaled.pixel.assetId,second);
 const options={authorize:()=>{},openProject:()=>({readBytes:async key=>store.get(key)??null})};
 const get=q=>propWorkspaceRead({...options,query:new URLSearchParams({projectId:'binari',propId,...q})});
 const dto=(await get()).json.prop;
 assert.deepEqual(dto.source,nextPin);
 assert.equal(dto.scaleSourcePixel,undefined);
 assert.deepEqual(dto.scaleVariants.map(x=>[x.scalePercent,x.pixel.width,x.spirit.height]),[[5,2,2]]);
 assert.deepEqual((await get({...nextPin,asset:scaled.pixel.sha256})).bytes,second);
 assert.deepEqual((await get(source)).json.prop.source,source);
 assert.deepEqual((await get({...source,asset:media.detail.sha256})).bytes,bytes);
 await assert.rejects(get({...source,sha256:'a'.repeat(64)}),{status:409});
 await assert.rejects(get({...nextPin,asset:next.scaleSourcePixel.sha256}),{status:404});
 const cmd={requestType:propTypes.scale,payload:propPayload('scale',{propId,source:nextPin,scalePercents:[5]})};
 await admitPropRequest({...options,actions:['scale'],command:cmd});
 store.delete(p+'/assets/'+scaled.pixel.assetId);
 await assert.rejects(get({...nextPin,asset:scaled.pixel.sha256}),{status:503});
 await admitPropRequest({...options,actions:['scale'],command:cmd});
 cmd.payload.scalePercents=[10,50];
 await admitPropRequest({...options,authorize:(id,scope)=>{assert.equal(scope,'props');},actions:['scale'],command:cmd});
});

test('scaled-only head and historical pinned original expose different immutable asset sets',async()=>{
 const scaledBytes=png(8,8),scaled=still(8,scaledBytes);
 const v2={...release,schemaVersion:'ngs.prop-package.v2',revision:2,parentSha256:source.sha256,
  officialRequestId:'request.official.'+'2'.repeat(64),media:{detail:media.detail},animations:[],
  interaction:{pixelOpen:null,detailTrigger:null},defaultScalePercent:20,scaleVariants:[{scalePercent:20,pixel:scaled,spirit:scaled}]};
 const data=Buffer.from(canonicalPropPackage(v2)),head={revision:2,sha256:digest(data)};
 const store=new Map(fixture);
 store.set(p+'/metadata.json',Buffer.from(JSON.stringify({...pointer,...head})));
 store.set(p+'/releases/2/manifest.json',data);store.set(p+'/assets/'+scaled.assetId,scaledBytes);
 const oldPixel=png(20,20);store.set(p+'/assets/'+media.pixel.assetId,oldPixel);
 const setup={authorize:()=>{},openProject:()=>({readBytes:async key=>store.get(key)??null})};
 const get=q=>propWorkspaceRead({...setup,query:new URLSearchParams({projectId:'binari',propId,...q})});
 const result=(await get()).json.prop;
 assert.deepEqual(Object.keys(result.media),['detail']);
 assert.equal(result.defaultScalePercent,20);
 assert.equal((await get(source)).json.prop.media.pixel.width,media.pixel.width);
 assert.deepEqual((await get({...head,asset:scaled.sha256})).bytes,scaledBytes);
 assert.deepEqual((await get({...source,asset:media.pixel.sha256})).bytes,oldPixel);
 await assert.rejects(get({...head,asset:media.pixel.sha256}),{status:404});
 const cmd={requestType:propTypes.compact,payload:propPayload('compact',{propId,source:head})};
 assert.equal(validPropPayload(propTypes.compact,cmd.payload),true);
 assert.equal(validPropPayload(propTypes.compact,{...cmd.payload,scalePercents:[20]}),false);
 await admitPropRequest({...setup,actions:['compact'],command:cmd});
 await assert.rejects(admitPropRequest({...setup,actions:['compact'],command:{...cmd,payload:{...cmd.payload,source}}}),{status:409});
});

test('indexed prop roster verifies exact pointer bytes without reading orphan folders',async()=>{
 const files=new Map(fixture),key='props/meta/content.json',pointerKey=p+'/metadata.json',raw=files.get(pointerKey),seen=[];
 const writeIndex=(sha256=digest(raw))=>files.set(key,Buffer.from(JSON.stringify({
  schemaVersion:'ngs.prop-folder-catalog.v1',itemIds:[propId],entries:{[propId]:{sha256}}
 })));
 files.set('props/orphan/metadata.json',raw);
 writeIndex();
 const project={listChildren:async()=>assert.fail('canonical roster must not scan'),readBytes:async path=>(seen.push(path),files.get(path)??null)};
 const read=q=>propWorkspaceRead({query:new URLSearchParams(q),openProject:async()=>project,authorize:()=>true});
 assert.deepEqual((await read('projectId=binari')).json.props,[{propId,title:pointer.title,...source}]);
 assert.deepEqual(seen,[key,pointerKey]);
 const pinned=await read({projectId:'binari',propId,revision:'1',sha256:source.sha256});
 assert.deepEqual(pinned.json.prop.source,source);
 files.set(pointerKey,Buffer.concat([raw,Buffer.from(' ')]));
 assert.deepEqual((await read('projectId=binari')).json,{props:[],pendingPropIds:[propId]});
 files.delete(pointerKey);
 assert.deepEqual((await read('projectId=binari')).json,{props:[],pendingPropIds:[propId]});
 files.set(pointerKey,raw);
 assert.equal((await read('projectId=binari')).json.props.length,1);
 files.set(key,Buffer.from(JSON.stringify({schemaVersion:'ngs.prop-folder-catalog.v1',itemIds:['../orphan'],entries:{'../orphan':{sha256:digest(raw)}}})));
 await assert.rejects(read('projectId=binari'),{status:503});
});

test('prop design preflight pins the canonical Filex layout and never masks a broken canonical layout',async()=>{
 const prop='category.add.26710502f5713d99018b77a29384d5da',master='expression';
 const canonicalPath='concept/meta/content.json',legacyPath='concept/metadata.json';
 const markdown=Buffer.from('# 프랍 디자인 설계\n\n## 형태와 식별\n형태\n## 재료와 색\n색\n## 상태 사이의 일관성\n상태\n## 납품과 검수\n검수\n');
 const json=value=>Buffer.from(JSON.stringify(value));
 const parts=[['visualStyle','ngs.character-style-contract.v1'],['visualProhibitions','ngs.character-style-constraints.v1']];
 const masterMarkdown=Buffer.from([
  '<!-- ngs/category:'+JSON.stringify({id:master,title:'표현 기준',fieldIds:parts.map(([id])=>id)})+' -->',
  ...parts.map(([id,schemaVersion])=>'<!-- ngs/field:'+JSON.stringify({id})+' -->\n```text\n'+JSON.stringify({schemaVersion})+'\n```'),
 ].join('\n')+'\n');
 const index=json({sectionIds:[master,prop],document:{hierarchy:{groups:[{id:'group.art-design',categoryIds:[master,prop]}]}},
  _markdownSections:{[prop]:{mode:'authored',title:'프랍 디자인 설계',sha256:digest(markdown)},
   [master]:{mode:'structured',title:'표현 기준',sha256:digest(masterMarkdown)}}});
 const canonical=new Map([[canonicalPath,index],['concept/'+prop+'/content.md',markdown],['concept/'+master+'/content.md',masterMarkdown]]);
 const legacy=new Map([[legacyPath,index],['concept/sections/'+prop+'/content.md',markdown],['concept/sections/'+master+'/content.md',masterMarkdown]]);
 const openProject=(files,extra={})=>()=>({readBytes:async path=>files.get(path)??null,
  head:async path=>files.has(path)?{sha256:digest(files.get(path))}:null,...extra});
 const read=async(open)=> (await propWorkspaceRead({query:new URLSearchParams({projectId:'binari',view:'design'}),openProject:open,authorize:()=>{}})).json;
 const masterParts=parts.map(([id,schemaVersion])=>{const text=JSON.stringify({schemaVersion});return {id,sha256:digest(text),text};});
 const expected={designContextSha256:digest(json([['master-design',master,digest(json(masterParts))],['prop-design',prop,digest(markdown)]]))};
 assert.deepEqual(await read(openProject(canonical)),expected);
 assert.deepEqual(await read(openProject(legacy)),expected);

 const split=new Map(canonical);
 const {_markdownSections,...roster}=JSON.parse(index);
 split.set(canonicalPath,json({...roster,_sectionStorage:'item-metadata',_sectionOrderAuthoritative:true}));
 const sidecar=id=>json({..._markdownSections[id],id,revision:123,savedAt:'fixture',lastRequestId:null});
 for(const id of [prop,master])split.set('concept/'+id+'/metadata.json',sidecar(id));
 assert.deepEqual(await read(openProject(split)),expected);
 split.delete('concept/'+prop+'/metadata.json');
 await assert.rejects(read(openProject(split)),{status:503,message:'PROP_DESIGN_REPLICA_UNAVAILABLE'});


 const both=new Map([...legacy,...canonical]);
 const canonicalHeads=[];
 assert.deepEqual(await read(openProject(both,{
  head:async path=>{canonicalHeads.push(path);return {sha256:digest(both.get(path))};},
 })),expected);
 assert.deepEqual(canonicalHeads,['concept/'+prop+'/content.md','concept/'+master+'/content.md',canonicalPath]);
 both.delete('concept/'+prop+'/content.md');
 await assert.rejects(read(openProject(both)),{status:503,message:'PROP_DESIGN_REPLICA_UNAVAILABLE'});
 both.set(canonicalPath,Buffer.from('{broken'));
 await assert.rejects(read(openProject(both)),{status:503,message:'PROP_DESIGN_REPLICA_UNAVAILABLE'});

 let discovery=0;
 await assert.rejects(read(openProject(legacy,{readBytes:async path=>path===canonicalPath?
   (++discovery===1?null:index):legacy.get(path)??null})),
   {status:503,message:'PROP_DESIGN_REPLICA_UNAVAILABLE'});
});
