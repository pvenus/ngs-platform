import test from 'node:test';
import assert from 'node:assert/strict';
import {createMapWarp,orderedMapChain,entryFraction} from '../build/map-warp.mjs';

const regions=Array.from({length:5},(_,i)=>({id:'r'+(i+1),name:'구역 '+(i+1),description:'테스트 구역',backgroundId:'background.'+String(i+1).repeat(64),imageSha256:String(i+1).repeat(64)}));
const chain=orderedMapChain(regions);
const graph={title:'굿터',regions,startRegionId:'r1',connections:chain.map((e,i)=>({...e,
 hit:{x:800,y:220,width:8,height:40},spawn:{x:250+i,y:240}}))};
test('ordered map placement builds only the explicit edges with no assumed coordinates',()=>{
 assert.deepEqual(chain.map(({from,to})=>[from,to]),[['r1','r2'],['r2','r3'],['r3','r4'],['r4','r5']]);
 assert.ok(chain.every(e=>e.hit===null&&e.spawn===null));
 assert.throws(()=>createMapWarp({...graph,connections:chain}),/MAP_WARP_GRAPH_INVALID/);
});
test('movement crosses each narrow portal in sequence and lands on each saved coordinate',()=>{
 const p=createMapWarp(graph,{start:{x:500,y:240}});
 for(let i=0;i<4;i++){
  const state=p.move(950,240);
  assert.deepEqual(state,{regionId:'r'+(i+2),position:{x:250+i,y:240},warp:{id:'order-'+(i+1),from:'r'+(i+1),to:'r'+(i+2)}});
 }
 assert.equal(p.move(950,240).warp,null);
 assert.equal(p.snapshot().regionId,'r5');
});
test('an overlapping destination portal only re-arms after leaving, never during a warp',()=>{
 const modified=structuredClone(graph);
 modified.connections[0].spawn={x:805,y:240};
 const p=createMapWarp(modified,{start:{x:500,y:240}});
 assert.equal(p.move(960,240).regionId,'r2');
 assert.equal(p.move(806,240).warp,null);
 assert.equal(p.move(700,240).warp,null);
 assert.equal(p.move(950,240).regionId,'r3');
});
test('the default warp initialization uses a published start footpoint when present',()=>{
 assert.deepEqual(createMapWarp({...graph,startPoint:{x:700,y:420}}).snapshot(),{regionId:'r1',position:{x:700,y:420}});
});
test('a normal move outside the portal does not warp',()=>{
 const p=createMapWarp(graph,{start:{x:500,y:300}});
 assert.equal(p.move(960,300).warp,null);
 assert.equal(entryFraction({x:500,y:240},{x:800,y:240},graph.connections[0].hit),1);
});

function fakeDom(t){
 class Element extends EventTarget{
  constructor(tag){super();this.tag=tag;if(tag==='input')this.value='';this.children=[];this.attrs={};this.style={};this.dataset={};
   const tokens=()=>new Set((this.className??'').split(/\s+/u).filter(Boolean));
   this.classList={add:(...names)=>{this.className=[...new Set([...tokens(),...names])].join(' ');},
    remove:(...names)=>{this.className=[...tokens()].filter(x=>!names.includes(x)).join(' ');},
    contains:name=>tokens().has(name),toggle:(name,force=!tokens().has(name))=>{this.classList[force?'add':'remove'](name);return force;}};
  }
  get ownerDocument(){return globalThis.document;}
  get parentElement(){return this.parent??null;}
  get previousElementSibling(){return this.parent?.children[this.parent.children.indexOf(this)-1]??null;}
  after(...nodes){if(this.parent){for(const n of nodes)n.parent=this.parent;this.parent.children.splice(this.parent.children.indexOf(this)+1,0,...nodes);}}
  before(...nodes){if(this.parent){for(const n of nodes)n.parent=this.parent;this.parent.children.splice(this.parent.children.indexOf(this),0,...nodes);}}
  append(...children){for(const child of children){child.remove();child.parent=this;this.children.push(child);}}
  replaceChildren(...children){for(const x of this.children)x.parent=null;this.children=[];this.append(...children);}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;}}
  setAttribute(k,v){this.attrs[k]=v;}
  getAttribute(k){return this.attrs[k];}
  hasAttribute(k){return Object.hasOwn(this.attrs,k);}
  removeAttribute(k){delete this.attrs[k];}
  get parentNode(){return this.parent;}
  contains(n){return n===this||this.descendants().includes(n);}
  querySelectorAll(){return this.descendants().filter(n=>n.attrs['aria-label']);}
  setPointerCapture(){}
  showModal(){this.open=true;}
  close(){if(this.open){this.open=false;this.dispatchEvent(new Event('close'));}}
  descendants(){return this.children.flatMap(x=>[x,...x.descendants()]);}
  querySelector(selector='input'){return this.descendants().find(x=>x.tag===selector.split(':')[0]&&!x.disabled);}
  focus(){focused=this;}
  getBoundingClientRect(){return {left:0,top:0,width:1000,height:1000};}
 }
 let focused;const body=new Element('body'),original=globalThis.document;
 Object.defineProperty(globalThis,'document',{configurable:true,value:{body,createElement:tag=>new Element(tag),createElementNS:(_ns,tag)=>new Element(tag),get activeElement(){return focused;}}});
 t.after(()=>{if(original===undefined)delete globalThis.document;else globalThis.document=original;});
 return {Element,body,get focused(){return focused;}};
}

test('New Map uses one modal, retains a closed draft, and never submits from opening or closing',async t=>{
 const {mountMapWorkspace,mapDraftKey}=await import('../build/map-workspace-ui.mjs');
 const dom=fakeDom(t),{Element,body}=dom;
 let requests=0;
 const items=new Element('div'),detail=new Element('div'),tools=new Element('div'),draft=new Map(),signal=new AbortController();
 const data={getItem:k=>draft.get(k),setItem:(k,v)=>draft.set(k,v)};
 await mountMapWorkspace({items,detail,tools,projectId:'binari',enabled:true,navigate:()=>'/map',signal:signal.signal,storage:data,
  request:async url=>url.includes('background')?{backgrounds:[]}:{maps:[]},submit:async()=>{requests++;}});
 const root=[...detail.children],opener=tools.descendants().find(n=>n.attrs['aria-label']==='새 맵');
 assert.equal(opener.attrs['aria-label'],'새 맵');
 assert.equal(body.children.length,0);
 opener.onclick();opener.onclick();
 assert.equal(body.children.length,1);let modal=body.children[0];
 assert.equal(modal.open,true);assert.equal(modal.children[0].textContent,'새 맵 생성 요청');
 const name=modal.querySelector();assert.equal(dom.focused,name);name.value='세션 초안';name.oninput();
 assert.equal(JSON.parse(draft.get(mapDraftKey('binari'))).graph.title,'세션 초안');
 modal.descendants().find(x=>x.tag==='button'&&x.textContent==='닫기').onclick();
 assert.equal(body.children.length,0);assert.equal(dom.focused,opener);
 assert.deepEqual(detail.children,root);
 opener.onclick();modal=body.children[0];
 assert.equal(modal.querySelector().value,'세션 초안');
 assert.equal(modal.dispatchEvent(new Event('cancel',{cancelable:true})),true);
 modal.close();opener.onclick();signal.abort();
 assert.equal(body.children.length,0);assert.equal(requests,0);
});


test('new map form requires explicit start and collision policy and sends grouped notes',async t=>{
 const {mountMapWorkspace}=await import('../build/map-workspace-ui.mjs');
 const {validMapRequest}=await import('../build/map-contract.mjs');
 const {Element,body}=fakeDom(t),items=new Element('ul'),detail=new Element('div'),tools=new Element('div');
 const backgrounds=regions.slice(0,2).map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:1000,height:1000}));
 const posts=[],saved=new Map(),signal=new AbortController();
 t.after(()=>signal.abort());
 await mountMapWorkspace({items,detail,tools,projectId:'binari',enabled:true,navigate:()=>'/map',signal:signal.signal,storage:{
  getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},
  request:async path=>path.includes('background')?{backgrounds}:{maps:[]},
  submit:async packet=>{posts.push(packet);return Response.json({status:'queued',queueId:'ngs.local.15d60410-3f24-480d-9072-cd51f3d2a006'},{status:202});}});
 tools.descendants().find(n=>n.attrs['aria-label']==='새 맵').onclick();
 const find=label=>body.descendants().find(n=>n.textContent===label);
 const field=label=>find(label).children[0];
 const change=(label,value,event='onchange')=>{const input=field(label);input.value=value;input[event]();};
 const send=()=>find('요청 보내기').onclick();
 change('맵 이름','새 굿터','oninput');
 for(const b of backgrounds){change('완성된 배경',b.backgroundId);find('선택 배경으로 구역 추가').onclick();}
 find('배치 순서대로 단방향 연결').onclick();
 change('맵 그룹 제작 의도 (필수)','선택한 배경과 동선 유지','oninput');
 await send();assert.equal(posts.length,0);
 change('시작 구역 (필수)',field('시작 구역 (필수)').children[1].value);
 await send();assert.equal(posts.length,0);
 change('충돌 방식 (필수)','suggest');
 change('시작 맵 요청 사항 (선택)','문턱 안쪽','oninput');
 change('포털 요청 사항 (선택)','통로의 가운데','oninput');
 change('충돌 영역 요청 사항 (선택)','돌담만','oninput');
 await send();
 assert.equal(posts.length,1);
 const {payload,requestType}=posts[0];
 assert.equal(requestType,'map.generate');assert.equal(payload.schemaVersion,'ngs.map-generate.v3');
 assert.deepEqual(payload.decorationDesign,{mode:'none',notes:'',candidates:[]});
 assert.equal(payload.graph.startRegionId,payload.graph.regions[0].id);
 assert.deepEqual(payload.design,{startNotes:'문턱 안쪽',portalNotes:'통로의 가운데',collisionNotes:'돌담만',collisionMode:'suggest'});
 assert.ok(validMapRequest(payload,requestType));
 assert.ok(!validMapRequest({...payload,graph:{...payload.graph,startPoint:{x:300,y:400}}},requestType));
});

test('a direction condition checks the current combined bowl state, without locking the return portal or latching',async()=>{
 const {makeWellPuzzle}=await import('../build/well-puzzle-demo.mjs');
 const {permitsAssemblyPortal}=await import('../build/assembly-contract.mjs');
 const puzzle=makeWellPuzzle(),item='water-bowl';
 const pair={...graph,regions:regions.slice(0,2),connections:[
  graph.connections[0],{id:'return-1',from:'r2',to:'r1',label:'return',hit:{x:310,y:220,width:20,height:40},spawn:{x:500,y:240}}]};
 const conditions=[{portalId:'order-1',propRole:'bowl',requiredState:'carried-empty'}];
 const actor=createMapWarp(pair,{start:{x:500,y:240},canTraverse:e=>permitsAssemblyPortal(conditions,e.id,()=>puzzle.get(item).state)});
 assert.equal(actor.move(900,240).regionId,'r1');
 actor.move(500,240);
 assert.equal(puzzle.dispatch({type:'pickup',target:item}).ok,true);
 assert.equal(actor.move(900,240).regionId,'r2');
 assert.equal(puzzle.dispatch({type:'meter-success',target:'well-lid'}).ok,true);
 assert.equal(puzzle.dispatch({type:'drop',target:'back-well',item}).ok,true);
 assert.equal(actor.move(350,240).regionId,'r1');
 assert.equal(actor.move(900,240).regionId,'r1');
 actor.move(500,240);
 assert.equal(puzzle.dispatch({type:'drop',target:'altar-socket',item}).ok,true);
 assert.equal(actor.move(900,240).regionId,'r1');
});


test('background loop tab previews the bound PNGs and submits only one scoped map edit',async t=>{
 const {mountMapWorkspace}=await import('../build/map-workspace-ui.mjs');
 const {Element}=fakeDom(t),detail=new Element('div'),items=new Element('div'),tools=new Element('div');
 const mapId='request.official.'+'a'.repeat(64),pixel='request.official.'+'b'.repeat(64),ancestor='request.official.'+'c'.repeat(64);
 const sha=regions[0].imageSha256,backgroundPlayback={framePercent:100,pixel,spiritual:null};
 const state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',mapId,revision:1,updatedAt:1,officialRequestId:mapId,
  graph:{...graph,regions:[{...regions[0],backgroundPlayback},...regions.slice(1)]}};
 const backgrounds=regions.map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:2560,height:1440}));
 backgrounds[0].variants={pixel:{sha256:sha,width:2560,height:1440}};
 const manifest={schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',officialRequestId:pixel,sourceSha256:sha,
  width:2560,height:1440,masterFps:16,frameCount:17,frames:Array.from({length:17},(_,index)=>({index,sha256:sha,bytes:69})),
  playback:{durationFrames:17,speedCurve:[{frame:0,rate:1}],cameraCurve:[{frame:0,zoom:1,x:.5,y:.5}]},
  group:{requestId:ancestor,variant:'pixel',backgroundSha256:sha},
  upscale:{model:'seedvr2-7b-fp16',scale:2,sourceWidth:512,sourceHeight:288,finalGeometry:{method:'uniform-resize-v1',width:2560,height:1440},
   pixelCorrection:{method:'reference-palette-v1',downscale:2,upscaledFramesSha256:sha}}};
 let serial=0;const frames=new Map(),signal=new AbortController();
 document.defaultView={requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial;},cancelAnimationFrame:id=>frames.delete(id)};
 Object.defineProperty(Element.prototype,'isConnected',{get(){return this.parent!==null&&this.parent!==undefined;}});
 Element.prototype.insertBefore=function(node,target){node.parent=this;this.children.splice(this.children.indexOf(target),0,node);};
 Element.prototype.checkValidity=function(){return this.valueAsNumber>=1&&this.valueAsNumber<=100;};
 const sent=[],order=[];
 await mountMapWorkspace({items,detail,tools,projectId:'binari',item:mapId,enabled:true,signal:signal.signal,navigate:()=>'/map',
  storage:{getItem:()=>null,setItem(){}},
  request:async path=>{
   if(path.includes('groups='))return {groups:[{requestId:ancestor,variants:{pixel:{id:pixel,sourceSha256:sha}}}]};
   if(path.includes('sequence=')){order.push(path);return {sequence:manifest};}
   if(path.includes('background'))return {backgrounds};
   return path.includes('item=')?{map:state}:{maps:[]};
  },submit:async packet=>{sent.push(packet);return Response.json({status:'queued',queueId:'ngs.local.15d60410-3f24-480d-9072-cd51f3d2a006'},{status:202});}});
 const by=t=>detail.descendants().find(n=>n.textContent===t),img=()=>detail.descendants().find(n=>n.className==='map-canvas')?.querySelector('img');
 detail.descendants().find(n=>n.id==='map-tab-background').onclick();
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(img().src,/frame=0$/);
 const tick=time=>{const fns=[...frames.values()];frames.clear();for(const fn of fns)fn(time);};
 tick(0);tick(200);assert.match(img().src,/frame=3$/);
 const ratio=detail.descendants().find(n=>n.attrs['aria-label']==='사용 프레임 (%)');
 ratio.valueAsNumber=30;ratio.onchange();
 assert.equal(sent.length,0);
 await new Promise(resolve=>setImmediate(resolve));
 tick(1000);tick(1050);assert.match(img().src,/frame=0$/);
 tick(1200);assert.match(img().src,/frame=3$/);
 await by('배경 적용').onclick();
 assert.equal(sent.length,1);assert.equal(sent[0].requestType,'file.update');
 assert.deepEqual(sent[0].payload.content.regions[0].backgroundPlayback,{...backgroundPlayback,framePercent:30});
 assert.deepEqual(sent[0].payload.content.connections,graph.connections);
 assert(order.length>=1);
 signal.abort();assert.equal(frames.size,0);
});

test('published background replacement is preview-first and keeps portal, actor depth, colliders and props intact',async t=>{
 const {mountMapWorkspace}=await import('../build/map-workspace-ui.mjs');
 const {Element}=fakeDom(t),detail=new Element('div'),items=new Element('div'),tools=new Element('div');
 const mapId='request.official.'+'7'.repeat(64);
 const perspective={near:{point:{x:486,y:645},actorHeight:376,viewWidth:872},far:{point:{x:308,y:366},actorHeight:87,viewWidth:543}};
 const backgroundPlayback={framePercent:100,pixel:'request.official.'+'6'.repeat(64),spiritual:null};
 const prior={...graph,startPoint:{x:120,y:840},regions:[{...regions[0],perspective,backgroundPlayback},...regions.slice(1)],
  colliders:[{id:'c-wall',regionId:regions[0].id,rect:{x:12,y:20,width:25,height:26},shape:'rect',rotation:0}],
  decorations:[{id:'well',regionId:regions[0].id,prop:{propId:'stone-well',revision:1,sha256:'c'.repeat(64)},anchor:{x:600,y:650},scale:100,visibility:'both'}]};
 const state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',mapId,revision:7,updatedAt:1,officialRequestId:mapId,graph:prior};
 const backgrounds=regions.map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:2560,height:1440}));
 const bg={backgroundId:'background.'+'d'.repeat(64),sha256:'a'.repeat(64),title:'새 뒤뜰',width:2560,height:1440};backgrounds.push(bg);
 const sent=[],signal=new AbortController();
 await mountMapWorkspace({items,detail,tools,projectId:'binari',item:mapId,enabled:true,signal:signal.signal,navigate:()=>'/map',
  storage:{getItem:()=>null,setItem(){}},
  request:async path=>path.includes('groups=')?{groups:[]}:path.includes('background')?{backgrounds}:path.includes('item=')?{map:state}:{maps:[]},
  submit:async packet=>{sent.push(packet);return Response.json({status:'queued',queueId:'ngs.local.15d60410-3f24-480d-9072-cd51f3d2a006'},{status:202});}});
 const by=t=>detail.descendants().find(n=>n.textContent===t),change=()=>by('게시된 배경 교체').children[0];
 detail.descendants().find(n=>n.id==='map-tab-background').onclick();
 const sel=change();sel.value=bg.backgroundId;sel.onchange();
 assert.equal(sent.length,0);
 const art=detail.descendants().find(n=>n.tag==='img'&&n.src?.includes('image='+bg.sha256));
 assert.ok(art,'draft preview should display the newly picked exact hash');
 by('게시된 배경으로 되돌리기').onclick();
 assert.equal(change().value,regions[0].backgroundId);
 change().value=bg.backgroundId;change().onchange();
 await by('배경 적용').onclick();
 assert.equal(sent.length,1);
 const {requestType,payload}=sent[0], changed={...regions[0],perspective,backgroundId:bg.backgroundId,imageSha256:bg.sha256};
 assert.equal(requestType,'file.update');
 assert.deepEqual(payload.expected,{revision:7,officialRequestId:mapId});
 assert.deepEqual(payload.content,{...prior,regions:[changed,...regions.slice(1)]});
 signal.abort();
});
