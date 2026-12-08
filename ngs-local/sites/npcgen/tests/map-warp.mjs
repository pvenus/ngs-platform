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


test('Warp preview reaches the last room, starts over twice, then closes and cleans input',async t=>{
 const {mountMapWorkspace}=await import('../build/map-workspace-ui.mjs');
 const dom=fakeDom(t),{Element}=dom;
 let serial=0,time=0;const frames=new Map();
 const old=[globalThis.requestAnimationFrame,globalThis.cancelAnimationFrame];
 globalThis.requestAnimationFrame=fn=>{frames.set(++serial,fn);return serial;};
 globalThis.cancelAnimationFrame=id=>frames.delete(id);
 t.after(()=>{for(const [i,k] of ['requestAnimationFrame','cancelAnimationFrame'].entries()){
  if(old[i])globalThis[k]=old[i];else delete globalThis[k];
 }});
 const tick=()=>{const batch=[...frames.values()];frames.clear();for(const fn of batch)fn(time+=50);};
 const mapId='request.official.'+'a'.repeat(64);
 const twoRoom={...graph,regions:regions.slice(0,2),connections:[{...graph.connections[0],hit:{x:525,y:830,width:10,height:40}}],
  colliders:[{id:'left-wall',regionId:'r1',rect:{x:510,y:820,width:50,height:80},shape:'ellipse',rotation:45},
   {id:'right-wall',regionId:'r2',rect:{x:111,y:320,width:90,height:130}}]};
 const state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',mapId,revision:1,updatedAt:1,officialRequestId:mapId,graph:twoRoom};
 const backgrounds=twoRoom.regions.map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:1000,height:1000}));
 const lane=hex=>({sha256:hex.repeat(64),width:1000,height:1000});
 backgrounds[0].variants={original:{...lane('1')},pixel:lane('d'),spiritual:lane('e')};
 backgrounds[0].cinematic=lane('f');
 const signal=new AbortController(),detail=new Element('div'),items=new Element('div'),tools=new Element('div');
 await mountMapWorkspace({items,detail,tools,projectId:'binari',item:mapId,enabled:true,navigate:()=>'/map',signal:signal.signal,
  storage:{getItem(){return null;},setItem(){assert.fail('playback must not write a map draft');}},
  request:async path=>path.includes('background')?{backgrounds}:path.includes('item=')?{map:state}:{maps:[]},
  submit:async()=>assert.fail('playback must not submit')});
 const find=text=>detail.descendants().find(n=>n.textContent===text),canvas=()=>detail.descendants().find(n=>n.className==='map-canvas');
 const start=()=>{assert.equal(find('워프 플레이').disabled,false);find('워프 플레이').onclick();};
 const dispatch=(node,type,fields)=>{const e=new Event(type,{cancelable:true});Object.assign(e,fields);node.dispatchEvent(e);return e;};
 const reachLast=how=>{
  assert.ok(find('1 / 2 · 구역 1'));assert.equal(frames.size,0);
  const oldCanvas=canvas();assert.equal(dom.focused,oldCanvas);
  const overlays=box=>box.descendants().filter(n=>n.className?.includes('map-play-collider'));
  assert.equal(overlays(oldCanvas).length,1);
  assert.equal(overlays(oldCanvas)[0].style.transform,'rotate(45deg)');
  assert.equal(overlays(oldCanvas)[0].style.borderRadius,'50%');
  if(how==='keyboard')assert.ok(dispatch(oldCanvas,'keydown',{key:'ㅇ',code:'KeyD'}).defaultPrevented);
  else dispatch(oldCanvas,'pointerdown',{button:0,clientX:700,clientY:850});
  for(let i=0;i<5&&!find('2 / 2 · 구역 2');i++)tick();
  assert.ok(find('2 / 2 · 구역 2'));
  if(how==='keyboard')dispatch(oldCanvas,'keyup',{key:'ㅇ',code:'KeyD'});
  assert.equal(frames.size,0);
  assert.equal(canvas(),oldCanvas,'warp keeps the focused shared scene');
  assert.equal(overlays(canvas()).length,1);
  assert.equal(overlays(canvas())[0].style.transform,'rotate(0deg)');
  assert.equal(dom.focused,oldCanvas);
  const at=find('발 위치: 250, 240');assert.ok(at);
  dispatch(oldCanvas,'keydown',{key:'ArrowDown',code:'ArrowDown'});tick();tick();
  assert.notEqual(at.textContent,'발 위치: 250, 240','actor still moves in a dead-end room');
  dispatch(oldCanvas,'keyup',{key:'ArrowDown',code:'ArrowDown'});
 };
 start();
 const background=()=>canvas().querySelector('img');
 assert.match(background().src,new RegExp('d'.repeat(64)));
 find('서진 능력 · OFF').onclick();
 assert.match(background().src,new RegExp('e'.repeat(64)));
 find('서진 능력 · ON').onclick();
 assert.match(background().src,new RegExp('d'.repeat(64)));
 reachLast('keyboard');find('처음부터 다시').onclick();reachLast('pointer');
 find('플레이 닫기').onclick();assert.equal(frames.size,0);assert.equal(dom.focused,find('워프 플레이'));
 start();const liveCanvas=canvas();dispatch(liveCanvas,'keydown',{key:'d',code:'KeyD'});assert.equal(frames.size,1);
 const playView=detail.descendants().find(n=>n.className==='map-play-layout');
 playView.onkeydown({key:'Escape',preventDefault(){}});
 assert.equal(frames.size,0);assert.equal(dispatch(liveCanvas,'keydown',{key:'d',code:'KeyD'}).defaultPrevented,false);
 start();signal.abort();assert.equal(frames.size,0);
});

test('a stale one-way session draft never overrides the currently published warp graph',async t=>{
 const {mountMapWorkspace}=await import('../build/map-workspace-ui.mjs');
 const {Element}=fakeDom(t),detail=new Element('div'),items=new Element('div'),tools=new Element('div');
 const mapId='request.official.'+'f'.repeat(64);
 const old={...graph,regions:regions.slice(0,2),connections:graph.connections.slice(0,1),startPoint:{x:501,y:850}};
 const fresh={...old,startPoint:{x:699,y:850},connections:[...old.connections,
  {id:'return-1',from:'r2',to:'r1',label:'복귀',hit:{x:500,y:800,width:100,height:40},spawn:{x:700,y:830}}]};
 const state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',mapId,revision:2,updatedAt:2,officialRequestId:mapId,graph:fresh};
 const backgrounds=old.regions.map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:1000,height:1000}));
 const storage={getItem:k=>k.includes(mapId)?JSON.stringify({base:1,graph:old}):null,
  setItem(){assert.fail('published play must not overwrite the draft');},removeItem(){assert.fail('must preserve draft');}};
 await mountMapWorkspace({items,detail,tools,projectId:'binari',item:mapId,enabled:true,navigate:()=>'/map',storage,
  request:async path=>path.includes('background')?{backgrounds}:path.includes('item=')?{map:state}:{maps:[]},
  submit:async()=>assert.fail('playback must not submit')});
 const find=text=>detail.descendants().find(n=>n.textContent===text);
 assert.ok(find('현재 버전이 바뀌었습니다. 세션 초안은 유지되지만 이전 버전으로 적용할 수 없습니다.'));
 find('워프 플레이').onclick();
 assert.ok(find('게시 버전 2로 플레이 중 · 이전 편집 초안은 그대로 남아 있어요.'));
 assert.ok(find('발 위치: 699, 850'));
 find('플레이 닫기').onclick();
 assert.ok(find('현재 버전이 바뀌었습니다. 세션 초안은 유지되지만 이전 버전으로 적용할 수 없습니다.'));
});

test('published map start tab shows the shared editor and connection editing keeps both endpoints',async t=>{
 const {mountMapWorkspace,mapDraftKey,centerMapPortal}=await import('../build/map-workspace-ui.mjs');
 const dom=fakeDom(t),{Element}=dom,detail=new Element('div'),items=new Element('div'),tools=new Element('div');
 const mapId='request.official.'+'c'.repeat(64),state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',
  mapId,revision:1,updatedAt:1,officialRequestId:mapId,graph};
 const backgrounds=regions.map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:1000,height:1000}));
 const draft=new Map();
 const store={getItem:k=>draft.get(k),setItem:(k,v)=>draft.set(k,v)};
 await mountMapWorkspace({items,detail,tools,projectId:'binari',item:mapId,enabled:true,navigate:()=>'/map',storage:store,
  request:async path=>path.startsWith('/api/map-start?')?{startMap:null}:path.includes('background')?{backgrounds}:path.includes('item=')?{map:state}:{maps:[]},
  submit:async()=>assert.fail('navigating must not make any submission')});
 const pick=cls=>detail.descendants().find(n=>n.className===cls);
 const endpoints=()=>pick('map-connection-pair').descendants().filter(n=>n.tag==='img');
 const parts=()=>pick('map-connection-pair').descendants();
 const pickers=()=>parts().filter(n=>n.className==='map-coordinate-picker');
 const drag=(node,x1,y1,x2,y2,mid)=>{
  const ev=(x,y)=>({button:0,pointerId:1,clientX:x,clientY:y,preventDefault(){}});
  node.onpointerdown(ev(x1,y1));node.onpointermove(ev(x2,y2));mid?.();node.onpointerup(ev(x2,y2));
 };
 const field=text=>detail.descendants().find(n=>n.tag==='label'&&n.textContent===text).children[0];
 const current=()=>JSON.parse(draft.get(mapDraftKey('binari',mapId))).graph;
 const tab=key=>detail.descendants().find(n=>n.id==='map-tab-'+key);
 assert.equal(tab('start').attrs['aria-selected'],'true');
 await Promise.resolve();
 const panel=pick('map-start-tab-content');
 assert.ok(panel.descendants().some(n=>n.textContent==='맵 추가'));
 assert.ok(!detail.descendants().some(n=>n.tag==='label'&&n.textContent==='워프 플레이를 시작할 구역'));
 assert.ok(!detail.descendants().some(n=>n.textContent==='시작 맵 적용'));
 assert.equal(pick('map-connection-pair'),undefined);
 assert.ok(!detail.descendants().some(n=>n.tag==='label'&&n.textContent==='맵 이름'));
 tab('links').onclick();
 assert.equal(tab('links').attrs['aria-selected'],'true');
 assert.equal(dom.focused,tab('links'));
 assert.ok(!detail.descendants().some(n=>n.attrs['aria-label']==='시작 맵'&&n.tag==='section'));
 assert.equal(current().startRegionId,graph.startRegionId);assert.deepEqual(endpoints().map(n=>n.alt),['구역 1','구역 2']);
 const select=field('편집할 이동 연결');select.value='order-2';select.onchange();
 assert.deepEqual(endpoints().map(n=>n.alt),['구역 2','구역 3']);
 assert.equal(pickers().length,0,'existing geometry must not be reset by clicking the background');
 const moving=label=>parts().find(n=>n.attrs['aria-label']?.startsWith(label));
 drag(moving('출입구 이동'),804,240,404,450,()=>assert.equal(current().connections[1].hit.x,800));
 drag(moving('도착점 이동'),251,240,520,700);
 assert.deepEqual(current().connections[1].hit,{x:400,y:430,width:8,height:40});
 assert.deepEqual(current().connections[1].spawn,{x:520,y:700});
 drag(moving('오른쪽 아래 모서리'),408,470,460,510);
 assert.deepEqual(current().connections[1].hit,{x:400,y:430,width:60,height:80});
 moving('왼쪽 위 모서리').onkeydown({key:'ArrowLeft',shiftKey:true,preventDefault(){}});
 assert.deepEqual(current().connections[1].hit,{x:390,y:430,width:70,height:80});
 const width=field('너비');width.valueAsNumber=55;width.onchange();
 assert.equal(current().connections[1].hit.width,55);
 assert.deepEqual(current().connections[0],graph.connections[0]);assert.equal(current().startRegionId,graph.startRegionId);
 const add=detail.descendants().find(n=>n.textContent==='이동 연결 추가');add.onclick();
 assert.equal(pickers().length,2);
 assert.match(pickers()[0].attrs['aria-label'],/출입구/);assert.match(pickers()[1].attrs['aria-label'],/도착점/);
 pickers()[0].onclick({detail:1,clientX:820,clientY:650});
 pickers()[0].onclick({detail:1,clientX:90,clientY:100});
 assert.equal(pickers().length,0);const edge=current().connections.at(-1);
 assert.deepEqual(edge.hit,{x:770,y:610,width:100,height:80});assert.deepEqual(edge.spawn,{x:90,y:100});
 tab('start').onclick();assert.equal(pick('map-start-tab-content'),panel,'switching tabs must preserve the same editor');
 assert.deepEqual(centerMapPortal({x:999,y:3}),{x:900,y:0,width:100,height:80});
});

test('colliders draw, move, resize and delete by region and only Apply queues the exact edited map',async t=>{
 const {mountMapWorkspace,mapDraftKey}=await import('../build/map-workspace-ui.mjs');
 const {validMapRequest}=await import('../build/map-contract.mjs');
 const {Element}=fakeDom(t),detail=new Element('div'),items=new Element('div'),tools=new Element('div');
 const mapId='request.official.'+'d'.repeat(64),state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',
  mapId,revision:1,updatedAt:1,officialRequestId:mapId,graph};
 const backgrounds=regions.map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:1000,height:1000}));
 const saved=new Map(),requests=[];
 saved.set(mapDraftKey('binari',mapId),JSON.stringify({base:1,graph:{...graph,startRegionId:'r3'},baseline:graph}));
 await mountMapWorkspace({items,detail,tools,projectId:'binari',item:mapId,enabled:true,navigate:()=>'/map',
  storage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},
  request:async path=>path.includes('background')?{backgrounds}:path.includes('item=')?{map:state}:{maps:[]},
  submit:async packet=>{requests.push(packet);return Response.json({status:'queued',queueId:'ngs.local.15d60410-3f24-480d-9072-cd51f3d2a006'},{status:202});}});
 const currentTab=key=>detail.descendants().find(n=>n.id==='map-tab-'+key);
 currentTab('links').onclick();
 const edgeName=detail.descendants().find(n=>n.tag==='label'&&n.textContent==='이동 이름').children[0];
 edgeName.value='게시하지 않을 연결 초안';edgeName.oninput();
 currentTab('colliders').onclick();
 const card=()=>detail.descendants().find(n=>n.attrs['aria-label']==='충돌 영역'&&n.tag==='section');
 const find=text=>card().descendants().find(n=>n.textContent===text);
 const field=label=>card().descendants().find(n=>n.tag==='label'&&n.textContent===label).children[0];
 const gesture=(node,x1,y1,x2,y2,mid)=>{
  const e=(x,y)=>({button:0,pointerId:8,clientX:x,clientY:y,preventDefault(){}});
  node.onpointerdown(e(x1,y1));node.onpointermove(e(x2,y2));mid?.();node.onpointerup(e(x2,y2));
 };
 const local=()=>JSON.parse(saved.get(mapDraftKey('binari',mapId))??'null')?.graph;
 const startDraw=()=>{find('새 충돌 영역 그리기').onclick();return card().descendants().find(n=>n.className==='map-collider-draw');};
 const initialRoom=field('충돌을 편집할 구역');initialRoom.value='r1';initialRoom.onchange();
 assert.deepEqual(card().descendants().filter(n=>n.tag==='img').map(n=>n.alt),['구역 1']);
 gesture(startDraw(),800,600,650,350,()=>assert.equal(local().colliders,undefined));
 const first=local().colliders[0];assert.equal(first.regionId,'r1');assert.equal(first.shape,'rect');assert.deepEqual(first.rect,{x:650,y:350,width:150,height:250});
 const control=label=>card().descendants().find(n=>n.attrs['aria-label']?.startsWith(label));
 gesture(control('충돌 영역 이동'),650,350,670,370);
 assert.deepEqual(local().colliders[0].rect,{x:670,y:370,width:150,height:250});
 gesture(control('오른쪽 아래 모서리'),820,620,880,700);
 assert.deepEqual(local().colliders[0].rect,{x:670,y:370,width:210,height:330});
 const room=field('충돌을 편집할 구역');room.value='r2';room.onchange();
 assert.equal(control('충돌 영역 이동'),undefined);
 assert.deepEqual(card().descendants().filter(n=>n.tag==='img').map(n=>n.alt),['구역 2']);
 const shape=field('새 영역 모양');shape.value='ellipse';shape.onchange();
 find('좌표로 충돌 영역 추가').onclick();
 assert.equal(local().colliders[1].shape,'ellipse');
 assert.equal(card().descendants().find(n=>n.className?.includes('map-collider-marker')).style.borderRadius,'50%');
 const width=field('너비');width.valueAsNumber=140;width.onchange();
 const height=field('높이');height.valueAsNumber=70;height.onchange();
 const angle=field('회전 (°)');angle.valueAsNumber=45;angle.onchange();
 const rotated=local().colliders[1];
 assert.deepEqual([rotated.rect.width,rotated.rect.height,rotated.rotation],[140,70,45]);
 assert.equal(card().descendants().find(n=>n.className?.includes('map-collider-marker')).style.transform,'rotate(45deg)');
 find('선택한 충돌 영역 삭제').onclick();
 assert.deepEqual(local().colliders.map(c=>c.id),[first.id]);assert.equal(requests.length,0);
 gesture(startDraw(),400,400,600,500);
 assert.equal(local().colliders[1].shape,'ellipse');
 const turn=field('회전 (°)');turn.valueAsNumber=90;turn.onchange();
 await detail.descendants().find(n=>n.textContent==='충돌 영역 적용').onclick();
 assert.equal(requests.length,1);const {payload,requestType}=requests[0];
 assert.equal(requestType,'file.update');assert.ok((await import('../build/file-update-envelope.mjs')).validFileUpdate(payload));
 assert.equal(payload.expected.revision,1);assert.deepEqual(payload.content.colliders,local().colliders);
 assert.deepEqual(payload.content.connections,graph.connections);
 assert.equal(payload.content.startRegionId,graph.startRegionId);
 assert.equal(local().startRegionId,'r3');assert.equal(local().connections[0].label,'게시하지 않을 연결 초안');
 const {chooseMapDraft,projectMapTab}=await import('../build/map-workspace-ui.mjs');
 const packed=JSON.parse(saved.get(mapDraftKey('binari',mapId)));
 const next={...state,revision:2,officialRequestId:packed.submission.id,graph:payload.content};
 const rebased=chooseMapDraft(packed,next);
 assert.equal(rebased.conflict,false);assert.equal(rebased.done,true);
 assert.deepEqual(rebased.graph.colliders,payload.content.colliders);
 assert.equal(rebased.graph.startRegionId,'r3');
 assert.equal(rebased.graph.connections[0].label,'게시하지 않을 연결 초안');
 assert.equal(projectMapTab(next.graph,rebased.graph,'links').startRegionId,'r1');
 assert.equal(projectMapTab(next.graph,rebased.graph,'start').connections[0].label,graph.connections[0].label);
 assert.equal(chooseMapDraft(packed,{...next,officialRequestId:'request.official.'+'8'.repeat(64),graph:{...graph,startRegionId:'r5'}}).conflict,true);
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

test('several portal edits survive blur, rebase over newly published reverse links and submit once',async t=>{
 const {mountMapWorkspace,chooseMapDraft}=await import('../build/map-workspace-ui.mjs');
 const {Element}=fakeDom(t),detail=new Element('div'),items=new Element('div'),tools=new Element('div');
 const mapId='request.official.'+'c'.repeat(64),publishId='request.official.'+'d'.repeat(64);
 const reverse={id:'return-1',from:'r2',to:'r1',label:'돌아오기',hit:{x:20,y:80,width:50,height:50},spawn:{x:55,y:85}};
 const state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',mapId,revision:2,updatedAt:2,officialRequestId:publishId,
  graph:{...graph,connections:[...graph.connections,reverse]}};
 const local=structuredClone(graph);local.connections[0].hit.x=760;
 const stale={base:1,baseline:graph,graph:local,tab:'links'};
 assert.equal(chooseMapDraft(stale,state).conflict,false);
 const disputed=structuredClone(state);disputed.graph.connections[0].hit.x=740;
 assert.equal(chooseMapDraft(stale,disputed).conflict,true);
 const store=new Map([['ngs-map-draft:v1:binari:'+mapId,JSON.stringify(stale)]]),calls=[];
 const backgrounds=graph.regions.map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:1000,height:1000}));
 await mountMapWorkspace({items,detail,tools,projectId:'binari',item:mapId,enabled:true,navigate:()=>'/map',
  storage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
  request:async path=>path.includes('background')?{backgrounds}:path.includes('item=')?{map:state}:{maps:[]},
  submit:async cmd=>{calls.push(cmd);return Response.json({status:'queued',queueId:'ngs.local.15d60410-3f24-480d-9072-cd51f3d2a005'},{status:202});}});
 const find=text=>detail.descendants().find(n=>n.textContent===text);
 const select=find('편집할 이동 연결').children[0];select.value='order-2';select.onchange();
 const input=detail.descendants().find(n=>n.tag==='label'&&n.textContent==='X').children[0];
 const apply=find('이동 연결 적용');
 input.valueAsNumber=765;input.oninput();input.onchange();
 assert.equal(find('이동 연결 적용'),apply,'blur does not replace the button about to be clicked');
 assert.equal(apply.disabled,false);assert.equal(calls.length,0);
 await apply.onclick();
 assert.equal(calls.length,1);assert.equal(calls[0].requestType,'file.update');
 assert.equal(calls[0].payload.expected.revision,2);
 assert.deepEqual(calls[0].payload.content.connections.map(e=>[e.id,e.hit.x]),[
  ['order-1',760],['order-2',765],['order-3',800],['order-4',800],['return-1',20],
 ]);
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


for(const visibility of ['cinematic','pixel'])test('map decoration tab reveals '+visibility+' placements, moves them, and uses one formal map save',async t=>{
 const {mountMapWorkspace,mapDraftKey}=await import('../build/map-workspace-ui.mjs');
 const {Element}=fakeDom(t),detail=new Element('div'),items=new Element('div'),tools=new Element('div'),memory=new Map(),posts=[];
 const mapId='request.official.'+'d'.repeat(64),state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',
  mapId,revision:1,updatedAt:1,officialRequestId:mapId,graph:{...graph}};
 const backgrounds=regions.map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:1000,height:1000}));
 const pin={propId:'lantern-art',revision:1,sha256:'a'.repeat(64)},row={...pin,title:'등불'};
 const art={propId:pin.propId,source:{revision:pin.revision,sha256:pin.sha256},media:{
  detail:{mediaType:'image/png',url:'/api/prop-workspace?detail',width:1000,height:500},
  pixel:{mediaType:'image/png',url:'/api/prop-workspace?pixel',width:200,height:100},
  spirit:{mediaType:'image/png',url:'/api/prop-workspace?spirit',width:200,height:100}}};
 await mountMapWorkspace({items,detail,tools,projectId:'binari',item:mapId,enabled:true,navigate:()=>'/map',
  storage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)},
  request:async url=>url.includes('background')?{backgrounds}:url.includes('propId=')?{prop:art}:url.includes('prop-workspace')?{props:[row]}:
  url.includes('item=')?{map:state}:{maps:[]},
  submit:async p=>{posts.push(p);return Response.json({status:'queued',queueId:'ngs.local.99fb3aa4-b8c6-4d64-91ae-70908d6ee614'},{status:202});}});
 const parts=()=>detail.descendants(),find=text=>parts().find(x=>x.textContent===text);
 const field=name=>parts().find(x=>x.tag==='label'&&x.textContent===name).children[0];
 const settle=()=>new Promise(r=>setImmediate(r));
 parts().find(e=>e.id==='map-tab-decorations').onclick();await settle();
 const prop=field('사용할 프랍');prop.value=pin.propId;prop.onchange();
 const on=visibility==='cinematic',modeLabel=flag=>'서진 능력 · '+(flag?'ON':'OFF');
 if(!on){find(modeLabel(false)).onclick();await settle();}
 field('표시 모드').value=visibility;await settle();
 const sample=()=>parts().find(n=>n.attrs['aria-label']==='추가할 프랍 미리보기');
 assert.equal(sample().children.find(n=>n.tag==='img').src,'/api/prop-workspace?detail');
 assert.equal(posts.length,0);
 assert.equal(JSON.parse(memory.get(mapDraftKey('binari',mapId))??'null')?.graph.decorations?.length??0,0);
 find('프랍 추가').onclick();await settle();
 assert.equal(sample().hidden,true);
 const current=()=>JSON.parse(memory.get(mapDraftKey('binari',mapId))).graph;
 const sprite=()=>parts().find(n=>n.tag==='img'&&n.className?.split(' ').includes('map-decor-sprite')&&!n.hidden);
 assert.equal(current().decorations.length,1);
 assert.deepEqual(current().decorations[0].prop,pin);assert.equal(current().decorations[0].visibility,visibility);
 assert.equal(sprite()?.src,'/api/prop-workspace?'+(on?'spirit':'pixel'));
 find(modeLabel(on)).onclick();await settle();
 assert.equal(sprite(),undefined);
 assert.ok(parts().some(n=>n.textContent?.includes('현재 미리보기에서 숨겨져요')));
 const next=on?'pixel':'cinematic';
 find(modeLabel(!on)).onclick();await settle();
 const currentEdit=parts().filter(x=>x.tag==='label'&&x.textContent==='표시 모드').at(-1).children[0];
 currentEdit.value=next;await currentEdit.onchange();await settle();
 assert.equal(current().decorations[0].visibility,next);
 assert.equal(sprite()?.src,'/api/prop-workspace?'+(on?'pixel':'spirit'));
 const mark=parts().find(n=>n.attrs['aria-label']==='배치 1 · 등불 위치');
 mark.onkeydown({key:'ArrowRight',shiftKey:true,preventDefault(){}});await settle();
 assert.equal(current().decorations[0].anchor.x,510);
 assert.equal(posts.length,0);await find('꾸미기 적용').onclick();assert.equal(posts.length,1);
 assert.equal(posts[0].requestType,'file.update');assert.deepEqual(posts[0].payload.content,current());
});

test('decoration roster and map share selection, including hidden props, and deletion only updates the draft before Apply',async t=>{
 const {mountMapWorkspace,mapDraftKey}=await import('../build/map-workspace-ui.mjs');
 const {Element}=fakeDom(t),detail=new Element('div'),items=new Element('div'),tools=new Element('div'),memory=new Map(),posts=[];
 const mapId='request.official.'+'e'.repeat(64),pin={propId:'shared-prop',revision:1,sha256:'a'.repeat(64)},row={...pin,title:'등불'};
 const decorations=[
  {id:'d-pixel',regionId:'r1',prop:pin,anchor:{x:450,y:650},scale:100,visibility:'pixel'},
  {id:'d-cinema',regionId:'r1',prop:pin,anchor:{x:550,y:650},scale:120,visibility:'cinematic'},
  {id:'d-other',regionId:'r2',prop:pin,anchor:{x:550,y:650},scale:100,visibility:'both'},
 ];
 const state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',mapId,revision:1,updatedAt:1,officialRequestId:mapId,graph:{...graph,decorations:[decorations[0],decorations[2],decorations[1]]}};
 const backgrounds=regions.map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:1000,height:1000}));
 const art={propId:pin.propId,source:{revision:pin.revision,sha256:pin.sha256},media:{
  pixel:{mediaType:'image/png',url:'/api/prop-workspace?pixel',width:200,height:100},
  spirit:{mediaType:'image/png',url:'/api/prop-workspace?spirit',width:200,height:100}}};
 await mountMapWorkspace({items,detail,tools,projectId:'binari',item:mapId,enabled:true,navigate:()=>'/map',
  storage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)},
  request:async url=>url.includes('background')?{backgrounds}:url.includes('propId=')?{prop:art}:url.includes('prop-workspace')?{props:[row]}:
  url.includes('item=')?{map:state}:{maps:[]},
  submit:async p=>{posts.push(p);return Response.json({status:'queued',queueId:'ngs.local.99fb3aa4-b8c6-4d64-91ae-70908d6ee614'},{status:202});}});
 const parts=()=>detail.descendants(),find=text=>parts().find(x=>x.textContent===text);
 const byAria=text=>parts().find(x=>x.attrs['aria-label']===text);
 const sprites=()=>parts().filter(n=>n.className?.includes('map-decoration-selectable')&&!n.hidden);
 const settle=()=>new Promise(r=>setImmediate(r));
 parts().find(e=>e.id==='map-tab-decorations').onclick();await settle();
 assert.equal(byAria('꾸미기 서진 능력 미리보기').parent.className,'map-decoration-view');
 assert.equal(byAria('꾸미기 서진 능력 미리보기').attrs['aria-pressed'],'false');
 const layout=parts().find(n=>n.className==='map-decoration-editor');
 assert.equal(layout.children[0].attrs['aria-label'],'배치한 프랍');
 assert.equal(layout.children[1].className,'map-preview map-decoration-map');
 assert.ok(find('배치한 프랍 (2)'));assert.ok(find('능력 ON · 시네마틱만 · Z 0 · 현재 숨김'));
 assert.equal(find('선택한 프랍 배치 삭제').disabled,true);
 assert.equal(find('선택한 프랍 복제').disabled,true);
 byAria('배치 2 · 등불').onclick();await settle();
 assert.equal(byAria('배치 2 · 등불 위치').attrs['aria-pressed'],'true');
 assert.equal(byAria('배치 2 · 등불').attrs['aria-pressed'],'true');
 sprites()[0].onclick();await settle();
 assert.equal(byAria('배치 1 · 등불').attrs['aria-pressed'],'true');
 byAria('배치 2 · 등불').onclick();await settle();
 byAria('꾸미기 서진 능력 미리보기').onclick();await settle();
 assert.equal(sprites()[0].src,'/api/prop-workspace?spirit');
 assert.equal(byAria('배치 2 · 등불').attrs['aria-pressed'],'true');
 const draft=()=>JSON.parse(memory.get(mapDraftKey('binari',mapId))).graph.decorations;
 const scale=parts().find(n=>n.tag==='label'&&n.textContent==='크기 (%)').children[0];
 const rotation=byAria('꾸미기 프랍 회전');
 assert.deepEqual(parts().filter(n=>n.tag==='input'&&n.type==='number'),[scale,rotation,byAria('꾸미기 프랍 Z Order')]);
 assert.equal(rotation.value,0);
 assert.equal(rotation.min,'-180');assert.equal(rotation.max,'180');
 for(const invalid of [-181,181]){rotation.valueAsNumber=invalid;rotation.onchange();assert.equal(rotation.value,0);}
 assert.equal(scale.parent.parent.className,'map-decoration-size');
 scale.valueAsNumber=185;scale.onchange();await settle();
 assert.equal(draft().find(r=>r.id==="d-cinema").scale,185);
 const setRotation=async angle=>{
  const rotate=byAria('꾸미기 프랍 회전');rotate.valueAsNumber=angle;rotate.onchange();await settle();
 };
 await setRotation(-180);assert.equal(draft().find(r=>r.id==="d-cinema").rotation,180);
 await setRotation(180);assert.equal(draft().find(r=>r.id==="d-cinema").rotation,180);
 await setRotation(-75);assert.equal(draft().find(r=>r.id==="d-cinema").rotation,285);
 assert.equal(byAria('꾸미기 프랍 회전').value,-75);
 assert.equal(sprites()[0].style.transformOrigin,'50% 100%');
 assert.match(sprites()[0].style.transform,/rotate\(285deg\)/);
 const flip=async (label,checked)=>{const el=byAria(label);el.checked=checked;el.onchange();await settle();};
 await flip('좌우 반전',true);
 assert.equal(draft().find(r=>r.id==="d-cinema").flipX,true);assert.match(sprites()[0].style.transform,/scale\(-1,1\)/);
 await flip('상하 반전',true);
 assert.equal(draft().find(r=>r.id==="d-cinema").flipY,true);assert.match(sprites()[0].style.transform,/translateY\(-100%\) scale\(-1,-1\)/);
 await flip('좌우 반전',false);
 assert.equal(draft().find(r=>r.id==="d-cinema").flipX,undefined);assert.match(sprites()[0].style.transform,/scale\(1,-1\)/);
 await flip('좌우 반전',true);
 find('선택한 프랍 복제').onclick();await settle();
 const copy=draft().at(-1);
 assert.ok(!decorations.some(r=>r.id===copy.id));
 assert.deepEqual(copy,{...decorations[1],id:copy.id,scale:185,rotation:285,flipX:true,flipY:true,anchor:{x:590,y:690}});
 assert.equal(byAria('배치 3 · 등불').attrs['aria-pressed'],'true');
 assert.equal(sprites().length,2);
 byAria('꾸미기 서진 능력 미리보기').onclick();await settle();
 assert.equal(byAria('배치 3 · 등불').attrs['aria-pressed'],'true');
 find('선택한 프랍 배치 삭제').onclick();await settle();
 assert.equal(byAria('배치 3 · 등불'),undefined);
 assert.deepEqual(state.graph.decorations,[decorations[0],decorations[2],decorations[1]]);
 const second={...decorations[1],scale:185,rotation:285,flipX:true,flipY:true};
 assert.deepEqual(draft(),[decorations[0],decorations[2],second]);
 byAria('배치 2 · 등불').onclick();await settle();
 const z=byAria('꾸미기 프랍 Z Order');
 assert.equal(z.value,0);
 z.valueAsNumber=1001;z.onchange();assert.equal(z.value,0);
 z.valueAsNumber=17;z.onchange();await settle();
 byAria('꾸미기 서진 능력 미리보기').onclick();await settle();
 assert.equal(sprites()[0].style.zIndex,'3052');
 const expected=[decorations[0],decorations[2],{...second,zOrder:17}];
 assert.deepEqual(draft(),expected);
 assert.equal(posts.length,0);await find('꾸미기 적용').onclick();
 assert.equal(posts.length,1);assert.equal(posts[0].requestType,'file.update');
 assert.deepEqual(posts[0].payload.content.decorations,expected);
});

test('perspective handles and numeric inputs edit both anchors directly and apply all regions once',async t=>{
 const {mountMapWorkspace,mapDraftKey}=await import('../build/map-workspace-ui.mjs');
 const {validFileUpdate}=await import('../build/file-update-envelope.mjs');
 const {Element}=fakeDom(t),detail=new Element('div'),items=new Element('div'),tools=new Element('div');
 const mapId='request.official.'+'a'.repeat(64);
 const setup={near:{point:{x:520,y:850},actorHeight:350,viewWidth:870},far:{point:{x:485,y:500},actorHeight:95,viewWidth:540}};
 const withProfiles={...graph,regions:regions.map((r,i)=>i<2?{...r,perspective:structuredClone(setup)}:r)};
 const state={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',mapId,revision:1,updatedAt:1,officialRequestId:mapId,graph:withProfiles};
 const backgrounds=regions.map(r=>({backgroundId:r.backgroundId,sha256:r.imageSha256,title:r.name,width:1500,height:1000}));
 const saved=new Map(),requests=[];
 await mountMapWorkspace({items,detail,tools,projectId:'binari',item:mapId,enabled:true,navigate:()=>'/map',
  storage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},
  request:async url=>url.includes('background')?{backgrounds}:url.includes('item=')?{map:state}:{maps:[]},
  submit:async packet=>{requests.push(packet);return Response.json({status:'queued',queueId:'ngs.local.15d60410-3f24-480d-9072-cd51f3d2a006'},{status:202});}});
 const locate=aria=>detail.descendants().find(n=>n.attrs['aria-label']===aria);
 const read=()=>JSON.parse(saved.get(mapDraftKey('binari',mapId))).graph;
 const event=(x,y)=>({button:0,pointerId:8,clientX:x,clientY:y,preventDefault(){}});
 const drag=(marker,x,y,a,b)=>{marker.onpointerdown(event(x,y));marker.onpointermove(event(a,b));marker.onpointerup(event(a,b));};
 const input=(field,n)=>{const f=locate(field);f.valueAsNumber=n;f.value=String(n);f.onchange();};
 detail.descendants().find(n=>n.id==='map-tab-perspective').onclick();
 const near=locate('가까운 점 이동'),far=locate('먼 점 이동');
 assert.equal(near.tag,'button');assert.equal(far.tag,'button');
 const [nearAvatar,farAvatar]=detail.descendants().filter(n=>n.className==='map-depth-avatar');
 assert.equal(nearAvatar.style.height,'35%');assert.equal(farAvatar.style.height,'9.5%');
 assert.equal(nearAvatar.attrs['aria-hidden'],'true');
 assert.equal(nearAvatar.children[0].tag,'svg');
 const height=locate('가까운 점 캐릭터 높이 (% / 이미지 높이)');
 const draftBeforeHeight=[...saved];
 height.valueAsNumber=41.2;height.oninput();
 assert.equal(nearAvatar.style.height,'41.2%');assert.equal(farAvatar.style.height,'9.5%');
 assert.deepEqual([...saved],draftBeforeHeight);
 height.valueAsNumber=800;height.onchange();assert.equal(nearAvatar.style.height,'35%');
 height.valueAsNumber=41.2;height.onchange();
 assert.equal(read().regions[0].perspective.near.actorHeight,412);
 assert.equal(detail.descendants().filter(n=>n.tag==='select').length,1);
 drag(near,520,850,500,890);assert.equal(locate('가까운 점 X').value,'500');assert.equal(locate('가까운 점 Y').value,'890');
 assert.equal(nearAvatar.style.top,'89%');assert.equal(nearAvatar.style.left,'50%');
 input('먼 점 X',500);assert.equal(far.style.left,'50%');assert.equal(farAvatar.style.left,'50%');
 drag(far,500,500,501,520);assert.deepEqual(read().regions[0].perspective.far.point,{x:501,y:520});
 input('먼 점 X',500);input('먼 점 Y',1001);assert.equal(locate('먼 점 Y').value,'520');
 input('먼 점 Y',890);assert.equal(locate('먼 점 Y').value,'520');
 far.onpointerdown(event(500,520));far.onpointermove(event(440,470));far.onpointercancel(event(440,470));
 assert.equal(far.style.left,'50%');assert.equal(locate('먼 점 Y').value,'520');
 const room=detail.descendants().find(n=>n.tag==='select');room.value='r2';room.onchange();
 input('가까운 점 Y',905);
 assert.equal(requests.length,0);assert.equal(locate('가까운 점 이동').style.top,'90.5%');
 await detail.descendants().find(n=>n.textContent==='원근 적용').onclick();
 assert.equal(requests.length,1);const {payload,requestType}=requests[0];
 assert.equal(requestType,'file.update');assert.ok(validFileUpdate(payload));
 assert.deepEqual(payload.content.regions[0].perspective,{...setup,near:{...setup.near,actorHeight:412,point:{x:500,y:890}},far:{...setup.far,point:{x:500,y:520}}});
 assert.deepEqual(payload.content.regions[1].perspective.near.point,{x:520,y:905});
 assert.deepEqual(payload.content.connections,graph.connections);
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
