import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {workspaceReleaseCapabilities} from '../build/workspace-release-capabilities.mjs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
const exec=promisify(execFile),chrome=process.env.CHROME_BIN;
function available(){try{accessSync(chrome);return true;}catch{return false;}}
test('one-story canvas, in-place expanded content, formal chapter request and published refresh',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'flow-chrome-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css"><link rel="stylesheet" href="/content-flow-page.css"><main class="content-flow-standalone"><section id="content-flow-view"></section></main><p id="result">working</p><script type="module">
 import {mountContentFlow} from '/content-flow-ui.mjs';
 import {sha256Hex} from '/browser-sha256.mjs';
 const id=x=>'request.official.'+x.repeat(64),a=id('a'),b=id('b'),c=id('c'),d=id('d'),e=id('e'),f=id('f'),g=id('1');
 const script={roles:[{id:'character',label:'명선',description:'선대'},{id:'seojin',label:'서진',description:'주인공'},{id:'daughter',label:'서진의 딸',description:'가족'}],beats:[{id:'opening',kind:'direction',roleId:null,text:'',direction:'태항아리'}]};
 const doc=(storyId,title,extra={})=>({schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId,title,officialRequestId:storyId,revision:1,intent:'문서를 생성',script,bindings:{actors:[],cinematics:[],tts:[]},...extra});
 const pin=(x)=>({id:x,officialRequestId:x,revision:1});
 const castPin=x=>({...pin(x),kind:'character-overview'});
 const makeBackground=(x,title,series)=>{const ids=['original','far','middle','near'];return {
  id:'background.layers.'+x.repeat(64),officialRequestId:id(x),title,revision:1,
  layers:ids.slice(1).map(role=>({id:role,role})),
  assets:ids.map((role,i)=>({id:role,role,sha256:series[i].repeat(64)}))};};
 const yard=makeBackground('1','굿마당','1234'),hall=makeBackground('2','아이의 집','5678'),otherLayer=makeBackground('3','다른 배경','9abc');
 const yardVariant={...makeBackground('4','장례 저녁','def0'),depthGroup:'regenerate-three',reference:{bundleId:yard.id,officialRequestId:yard.officialRequestId,sha256:yard.assets[0].sha256}};
 const unrelatedVariant={...makeBackground('5','다른 파생본','1122'),depthGroup:'regenerate-three',reference:{bundleId:otherLayer.id,officialRequestId:otherLayer.officialRequestId,sha256:otherLayer.assets[0].sha256}};
 const {script:oldScript,bindings:oldBindings,...modernStory}=doc(a,'초반 이야기');
 const stories=[{...modernStory,markdown:'# 태항아리 이야기',references:[castPin(c),{...pin(g),kind:'character-plan'},castPin(d),castPin(f)],
  backgroundReferences:[yard.id,hall.id],propDocumentReferences:[id('8')]},doc(b,'후반 이야기')];
 const character=(x,name)=>doc(x,name,{character:{kind:'overview',category:null,base:null,sourceNpcId:null,...(x===c?{imageNpcIds:['npc.stage1','npc.stage2']}: {})}});
 const characters=[character(c,'명선'),character(d,'서진'),character(e,'서진')];
 const plans=[doc(g,'명선의 말투',{character:{kind:'plan',category:null,base:pin(c),sourceNpcId:null}})];
 const sent=[],queueId='ngs.local.00000000-0000-4000-8000-000000000000';
 const resultId='request.official.'+await sha256Hex(new TextEncoder().encode(JSON.stringify(['request.official.v1','local','binari',queueId])));
 let created,showResult=false;
 const request=async path=>{
  const u=new URL(path,location.href);
  if(u.pathname==='/api/prop-workspace'){
   const props=[{propId:'ritual-jar',title:'온전한 태항아리'},{propId:'broken-jar',title:'깨진 태항아리'},
    {propId:'jar-chip',title:'태항아리 이 빠진 변형',sourceProp:{propId:'ritual-jar'}},
    {propId:'jar-crack',title:'태항아리 금 간 변형',sourceProp:{propId:'ritual-jar'}},
    {propId:'other-variation',title:'다른 원본 변형',sourceProp:{propId:'other-source'}}];
   const prop=props.find(row=>row.propId===u.searchParams.get('propId'));
   return prop?{prop:{...prop,
    ...(prop.propId==='ritual-jar'?{renderOriginal:{mediaType:'image/png',url:'/api/prop-workspace?raw=ritual-jar',width:1254,height:1254}}:{}),
    media:{detail:{mediaType:'image/png',url:'/api/prop-workspace?detail='+prop.propId,width:1024,height:1024},
     pixel:{mediaType:'image/png',url:'/api/prop-workspace?pixel='+prop.propId}}}}:{props};
  }
  if(u.pathname==='/api/story-workspace'){
   if(u.searchParams.get('view')==='prop-documents')return {rows:[{...modernStory,storyId:id('8'),officialRequestId:id('8'),title:'태항아리 문서',markdown:'# 태항아리 개요',propDocument:{imagePropIds:['ritual-jar','broken-jar','jar-chip']}}]};
   if(u.searchParams.get('view')==='characters')return {characters,plans};
   if(u.searchParams.get('view')==='directions')return {directions:[]};
   return {stories,variants:showResult&&created?[created]:[]};
  }
  if(u.pathname==='/api/background-layers')return {sets:[yard,hall,otherLayer,yardVariant,unrelatedVariant]};
  if(u.pathname==='/api/npc-workspace'){
   const npcs=['npc.stage1','npc.stage2'].map((id,i)=>({id,name:'명선 '+(i+1)+'단계',representativePortraitSha256:'a'.repeat(64)}));
   const npc=npcs.find(n=>n.id===u.searchParams.get('npcId'));
   if(!npc)return {npcs};
   const portrait=(posePreset,referenceType='portrait',direction='center',extras={})=>({posePreset,referenceType,direction,...extras,
    url:'/api/npc-workspace?'+new URLSearchParams({projectId:'binari',npcId:npc.id,
     media:'portrait/'+posePreset+'/'+referenceType+(direction==='center'?'':'/'+direction),sha256:'a'.repeat(64)})});
   const directions=['n','ne','se','s','sw','nw'];
   return {npc,portraits:[portrait('representative'),portrait('idle'),portrait('idle','pixel'),
    ...directions.map(direction=>portrait('idle','portrait',direction,{expansion:true})),
    ...directions.map(direction=>portrait('six-only','portrait',direction,{expansion:true})),
    portrait('named-design-candidate','portrait','center',{portraitName:'후보 원본'}),
    portrait('only-pixel','pixel'),portrait('expanded-center','portrait','center',{expansion:true})]};
  }
  return {items:[],results:[]};
 };
 function check(ok,label){if(!ok)throw Error(label);}
 const select=(s,v)=>{s.value=v;s.dispatchEvent(new Event('change',{bubbles:true}));};
 const btn=(s,root=document)=>[...root.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===s||b.textContent===s);
 const edgeOf=frame=>frame.querySelector(':scope > [data-flow-frame-perimeter]');
 const framePointer=(frame,type,x,y,id=19)=>edgeOf(frame).dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'mouse',button:0,bubbles:true,clientX:x,clientY:y}));
 const edgeClick=(frame,dx=0,dy=0)=>{const r=frame.getBoundingClientRect(),x=r.left+2,y=r.top+r.height/2;
  framePointer(frame,'pointerdown',x,y);framePointer(frame,'pointerup',x+dx,y+dy);};
 const keyFrame=(frame,key)=>frame.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
 const until=async fn=>{for(let i=0;i<60&&!fn();i++)await new Promise(r=>setTimeout(r,15));return fn();};
 const view=document.querySelector('#content-flow-view'),flag=document.querySelector('#result'),ctrl=new AbortController();
 try{
  await mountContentFlow({detail:view,projectId:'binari',request,item:a,signal:ctrl.signal,
   navigate:p=>'/?'+new URLSearchParams({catalogArea:'content-flow',...p}),session:{storyEnabled:true},pollMs:50,
   submit:async cmd=>{sent.push(cmd);created=doc(resultId,cmd.payload.title,{design:cmd.payload.design});
    return Response.json({status:'queued',queueId},{status:202});}});
  check(view.querySelector('[data-prop-document-target] h3')?.textContent==='태항아리 문서','prop document frame');

  check(view.querySelectorAll('[data-prop-document-reference]').length===1&&view.querySelectorAll('[data-prop-image-reference]').length===2,'distinct prop wires');
  const propFrame=view.querySelector('[data-prop-document-target]');
  check(!propFrame.querySelector('[role=tablist],[role=tab],.flow-story-card-list'),
   'prop image links must not duplicate connected frames in a document tab or list');
  check(!propFrame.querySelector('.concept-markdown,.flow-story-subframe'),'prop overview must not appear on the default canvas');
  const propInspector=view.querySelector('.flow-inspector');
  edgeClick(propFrame);
  check(propInspector.querySelector('.concept-markdown h4')?.textContent==='태항아리 개요','prop overview must be shown only in the inspector');
  check(!propInspector.querySelector('[role=tab],.flow-story-card-list'),'no nested prop tabs or image list in the inspector');
  btn('상세 닫기',propInspector).click();
  check(!propFrame.textContent.includes('태항아리 개요'),'closing inspector must not restore overview to canvas');
  check(await until(()=>view.querySelector('[data-prop-image-target="broken-jar"] img')?.src.endsWith('detail=broken-jar')),'broken image frame must use exact original');
  const jarFrame=view.querySelector('[data-prop-image-target="ritual-jar"]');
  const jarOriginal=jarFrame.querySelector('.flow-prop-original img');
  check(jarOriginal?.src.endsWith('raw=ritual-jar')&&jarFrame.querySelectorAll('img').length===1,'only the original should show in the prop frame');
  check(jarFrame.querySelectorAll('[role=tab]').length===1&&btn('변형 이미지',jarFrame),'prop image frame should have one variants tab');
  const variantRows=[...jarFrame.querySelectorAll('[role=tabpanel] li button.flow-selectable-row')];
  check(variantRows.length===3&&!jarFrame.querySelector('[role=tabpanel] a')&&!view.querySelector('[data-prop-image-target="jar-chip"]'),
   'only owned variants should show as row buttons, not links or standalone frames');
  check(!view.querySelector('[data-prop-image-target="broken-jar"]').textContent.includes('1024 × 1024 후처리본'),'historical prop has no fabricated normalized variant');
  const flowUrl=location.href;
  variantRows[0].click();
  check(propInspector.querySelector('img')?.src.endsWith('detail=ritual-jar')&&propInspector.textContent.includes('삭제할 수 없음'),'protected normalized output must open, not the original');
  variantRows[1].click();
  check(await until(()=>propInspector.querySelector('img')?.src.endsWith('detail=jar-chip')),'variant was not rendered in the inspector');
  variantRows[2].click();
  check(await until(()=>propInspector.querySelector('img')?.src.endsWith('detail=jar-crack')),'second variant did not replace the first in the inspector');
  check(propInspector.querySelectorAll('img').length===1&&jarFrame.querySelector('img')===jarOriginal&&location.href===flowUrl,'variant selection replaced the original or left the flow');
  btn('상세 닫기',propInspector).click();
  check(document.activeElement===variantRows[2]&&variantRows[2].getAttribute('aria-pressed')==='false','closing should restore row focus');
  check(view.querySelector('.flow-center h3').textContent==='초반 이야기','wrong starting story');
  check(view.querySelector('[data-relationship="참조·원본"]').textContent.includes('명선'),'exact character link absent');
  const tabs=[...view.querySelectorAll('.flow-story-frame [role=tab]')];
  check(tabs.map(x=>x.getAttribute('aria-label')).join('/')==='챕터/대사/연출','story tabs missing');
  const only=kind=>view.querySelectorAll('.flow-story-frame [role=tabpanel]').length===1&&view.querySelector('.flow-story-frame [role=tabpanel]').dataset.storyContent===kind;
  check(only('chapter')&&btn('챕터 추가',view.querySelector('[role=tabpanel]')),'chapter tab did not contain its own action');
  tabs[1].click();
  check(only('dialogue')&&btn('대사 추가').disabled&&!btn('챕터 추가'),'dialogue tab did not hide the other lists or enforce prerequisite');
  tabs[2].click();
  check(only('direction')&&btn('연출 이미지 추가').disabled&&!btn('대사 추가'),'direction tab did not isolate its request');
  tabs[0].click();
  const peers=[...view.querySelectorAll('.flow-story-frame-board > .flow-peer-frame')];
  check(peers.map(x=>x.querySelector(':scope > header h3').textContent).join('/')==='초반 이야기/명선/서진','story and individual characters must be sibling frames');
  check(!view.querySelector('.flow-story-frame .flow-character-frame'),'character frame must stay outside the story');
  const [firstPlan,secondPlan]=peers.slice(1).map(frame=>frame.querySelector('.flow-character-plan-group'));
  check(peers[1].querySelector('[role=tab][aria-selected=true]').textContent==='기획 1'&&peers[2].querySelector('[role=tab][aria-selected=true]').textContent==='기획 0','character plans must have their own tabs');
  check(firstPlan.textContent.includes('명선의 말투')&&firstPlan.textContent.includes('이 스토리에 참조됨')&&!secondPlan.textContent.includes('명선의 말투'),'plan belongs under the exact character only');
  check(btn('캐릭터 기획 추가',firstPlan)&&btn('캐릭터 기획 추가',secondPlan),'formal plan add not scoped to character plan tabs');
  const planRow=firstPlan.querySelector('button.flow-selectable-row');
  check(planRow&&!planRow.querySelector('button,a,svg')&&planRow.querySelector('.flow-card-title')?.tagName==='SPAN'&&
   planRow.getBoundingClientRect().width===firstPlan.querySelector('.flow-story-card-list').getBoundingClientRect().width,'plan list row must be a single full-width button');
  planRow.querySelector('.flow-card-meta').click();
  check(planRow.getAttribute('aria-pressed')==='true'&&view.querySelector('.flow-inspector h3').textContent==='명선의 말투','clicking the plan metadata must open the same right detail');
  btn('상세 닫기',view.querySelector('.flow-inspector')).click();
  check(document.activeElement===planRow&&planRow.getAttribute('aria-pressed')==='false','closing the inspector must restore focus to the full row');

  const rank=el=>[el.getBoundingClientRect().width,getComputedStyle(el).borderRadius,getComputedStyle(el).borderTopWidth,getComputedStyle(el.querySelector('header h3')).fontSize].join('/');
  check(peers.every(x=>rank(x)===rank(peers[0])),'peer frame hierarchy or width differs');
  check(await until(()=>view.querySelector('.flow-story-reference-wire [data-character-reference]')?.hasAttribute('d')),'external character reference wire missing');
  const wires=[...view.querySelectorAll('.flow-story-reference-wire [data-character-reference]')];
  check(wires.length===2&&new Set(wires.map(p=>p.getAttribute('d'))).size===2,'expected two distinct character paths only');
  const near=(x,y)=>Math.abs(x-y)<1;
  for(const [i,[x,caption]] of [[c,'명선'],[d,'서진']].entries()){
   const key='character:'+x;
   const source=peers[0];
   const target=[...view.querySelectorAll('[data-character-target]')].find(n=>n.dataset.characterTarget===key);
   const path=wires.find(n=>n.dataset.characterReference===key);
   check(target?.querySelector('header h3')?.textContent===caption&&path,'character id mismatched');
   const a=source.getBoundingClientRect(),b=target.getBoundingClientRect(),matrix=path.getScreenCTM();
   const start=path.getPointAtLength(0).matrixTransform(matrix),end=path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix);
   const stacked=matchMedia('(max-width:690px)').matches;
   check((stacked?(near(start.x,a.left+a.width*(i+1)/3)&&near(start.y,a.bottom)&&near(end.x,b.left+b.width/2)&&near(end.y,b.top)):
    (near(start.x,a.right)&&near(start.y,a.top+a.height*(i+1)/3)&&near(end.x,b.left)&&near(end.y,b.top+b.height/2))),'wire endpoints missed their individual cards');
  }
  const imageFrames=[...view.querySelectorAll('.flow-character-image-frame')];
  check(imageFrames.map(x=>x.dataset.characterImage).join(',')==='npc.stage1,npc.stage2','image frames not independently rendered');
  check(view.querySelectorAll('[data-character-image-reference]').length===2,'one wire per linked image missing');
  check(await until(()=>imageFrames.every(frame=>frame.querySelector('.flow-portrait-list button'))),'portrait text list missing');
  check(imageFrames.every(frame=>frame.querySelectorAll('img').length===1&&frame.querySelector('.flow-character-representative').nextElementSibling.classList.contains('flow-story-content')),'one fixed image must be above the list');
  const portraitInspector=view.querySelector('.flow-inspector'),portraitURL=location.href;
  const imageFrame=imageFrames[1];
  check(edgeOf(imageFrame)&&!imageFrame.querySelector('header a,header button'),'character frame must not have a header action');
  imageFrame.focus({preventScroll:true});keyFrame(imageFrame,'Enter');
  check(portraitInspector.querySelector('img')?.src===imageFrames[1].querySelector('img').src&&
   location.href===portraitURL&&!portraitInspector.querySelector('a'),'header must show the exact representative in place');
  btn('상세 닫기',portraitInspector).click();
  check(document.activeElement===imageFrame,'closing representative detail should restore focus');
  const portraitRows=[...imageFrame.querySelectorAll('.flow-portrait-list button')];
  check(portraitRows.map(row=>row.textContent).join(',')==='대표,아이들,후보 원본','only poses with an independent center original may appear in the flow list');
  for(const [title,pose] of [['대표','representative'],['아이들','idle'],['후보 원본','named-design-candidate']]){
   btn(title,imageFrame).click();
   const images=[...portraitInspector.querySelectorAll('img')];
   const media=images[0]&&new URL(images[0].src).searchParams;
   check(portraitInspector.querySelector('h3').textContent===title&&images.length===1&&
    media.get('npcId')==='npc.stage2'&&media.get('media')==='portrait/'+pose+'/portrait'&&
    !portraitInspector.querySelector('.npc-portrait-compass,.npc-portrait-reference,.cinematic-animation-list,header a')&&location.href===portraitURL,
    'the selected representative, standard or named portrait shows only its exact center original');
   btn('상세 닫기',portraitInspector).click();
  }
  const backgrounds=[...view.querySelectorAll('.flow-background-frame')],paths=[...view.querySelectorAll('[data-background-reference]')];
  check(backgrounds.map(n=>n.dataset.backgroundTarget).join(',')===[yard,hall].map(n=>'layer:'+n.id).join(',')&&paths.length===2,'only directly linked backgrounds must get individual frames and wires');
  check(backgrounds.every(n=>n.querySelectorAll('[role=tab]').length===1&&n.querySelector('[role=tab]').textContent==='3단 레이어'&&
   n.querySelector('.flow-background-original').nextElementSibling.classList.contains('flow-story-content')),'original must be above one 3-layer tab');
  check(backgrounds[0].querySelector('.flow-background-original img').src.includes(yard.assets[0].sha256)&&
   backgrounds[1].querySelector('.flow-background-original img').src.includes(hall.assets[0].sha256),'background original image used an incorrect hash');
  const layerList=backgrounds[0].querySelectorAll('[data-background-version]');
  check(layerList.length===2&&layerList[1].textContent.includes('장례 저녁')&&!backgrounds[0].textContent.includes('다른 파생본'),'one list row per exact three-layer set, with no unrelated variants');
  keyFrame(backgrounds[0],'Home');
  const beforePath=paths[0].getAttribute('d'),beforeOther=paths[1].getAttribute('d');
  keyFrame(backgrounds[0],'ArrowRight');
  check(paths[0].getAttribute('d')!==beforePath&&paths[1].getAttribute('d')===beforeOther,'background frame must move independently with its wire');
  keyFrame(backgrounds[0],'Home');
  layerList[1].click();
  const checks=[...portraitInspector.querySelectorAll('.background-layer-comparison-toggles input[type=checkbox]')];
  check(portraitInspector.querySelector('h3').textContent==='장례 저녁'&&portraitInspector.querySelector('canvas[aria-label="3단 레이어 합성본"]')&&
   checks.length===3&&checks.every(x=>x.checked)&&!view.querySelector('dialog[open]'),'set selection must show the shared composite with all three planes enabled');
  checks[1].click();
  check(!checks[1].checked&&checks[0].checked&&checks[2].checked,'layer checkbox must only toggle its own plane');
  layerList[0].click();
  check([...portraitInspector.querySelectorAll('.background-layer-comparison-toggles input')].every(x=>x.checked)&&
   portraitInspector.querySelector('h3').textContent==='굿마당','switching sets must show the selected one with all three enabled again');
  btn('상세 닫기',portraitInspector).click();

  check(!view.querySelector('.flow-story-cast-group')&&!peers[0].textContent.includes('서진의 딸'),'unreferenced story names must not appear as frames');
  const family=s=>getComputedStyle(view.querySelector(s)).getPropertyValue('--flow-family').trim();
  const fill=s=>getComputedStyle(view.querySelector(s)).backgroundColor;
  check(family('.flow-story-frame')!==family('.flow-character-frame'),'frames share the same color family');
  check(family('.flow-story-frame')===family('.flow-story-subframe')&&family('.flow-character-frame')===family('.flow-character-frame .flow-character-plan-group'),'descendants lost the frame color family');
  check(fill('.flow-story-frame')!==fill('.flow-story-subframe')&&fill('.flow-character-frame')!==fill('.flow-character-frame .flow-character-plan-group'),'same fill masks the hierarchy');
  const canvas=view.querySelector('.flow-board'),footer=view.querySelector('footer.flow-actions'),world=canvas.firstElementChild;
  check(footer.contains(btn('스토리 추가'))&&footer.contains(btn('캐릭터 개요 추가'))&&!footer.contains(btn('챕터 추가'))&&canvas.nextElementSibling===footer&&footer.getBoundingClientRect().top>=canvas.getBoundingClientRect().bottom,'formal add controls are not below the canvas');
  const point=(type,x,y,id=3,kind='mouse',button=kind==='mouse'?1:0,target=canvas)=>target.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:kind,button,bubbles:true,clientX:x,clientY:y}));
  for(const button of [0,2]){
   point('pointerdown',20,20,3,'mouse',button);point('pointermove',74,66,3,'mouse',button);point('pointerup',74,66,3,'mouse',button);
   check(new DOMMatrix(getComputedStyle(world).transform).e===0,'left or right mouse button moved the whole board');
  }
  point('pointerdown',20,20);point('pointermove',560,-200,3,'mouse',1,document.body);point('pointerup',560,-200,3,'mouse',1,document.body);
  let camera=new DOMMatrix(getComputedStyle(world).transform);
  check(camera.e===540&&camera.f===-220,'middle-button drag did not move on both axes past the viewport');
  canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:-160,clientX:280,clientY:130,cancelable:true}));
  camera=new DOMMatrix(getComputedStyle(world).transform);
  check(camera.a>1,'wheel did not zoom');
  btn('캔버스 위치와 확대 초기화').click();
  camera=new DOMMatrix(getComputedStyle(world).transform);
  check(camera.a===1&&camera.e===0&&camera.f===0,'camera reset did not restore pan and scale');
  point('pointerdown',40,40,5,'touch');point('pointerdown',100,40,6,'touch');
  point('pointermove',145,40,6,'touch');point('pointerup',145,40,6,'touch');point('pointerup',40,40,5,'touch');
  check(new DOMMatrix(getComputedStyle(world).transform).a>1,'pinch did not zoom');
  btn('캔버스 위치와 확대 초기화').click();
  check([...view.querySelectorAll('.flow-peer-frame > header')].every(h=>!h.querySelector('button,a')),'outer frames must not have heading action icons');
  const rects=peers.map(frame=>frame.getBoundingClientRect()),oldWires=wires.map(x=>x.getAttribute('d')),stillCamera=world.style.transform;
  const peerRect=rects[1],frameRoot=peers[1];
  const primary=(type,x,y,target=frameRoot)=>point(type,x,y,39,'mouse',0,target);
  const edgeX=peerRect.left+10,edgeY=peerRect.top+peerRect.height/2;
  primary('pointerdown',edgeX,edgeY);primary('pointerup',edgeX,edgeY);
  check(!!view.querySelector('.flow-inspector #flow-expanded-title'),'geometry missed outer-frame padding');
  btn('상세 닫기',view.querySelector('.flow-inspector')).click();
  primary('pointerdown',peerRect.left+peerRect.width/2,peerRect.top+peerRect.height/2);
  primary('pointermove',peerRect.left+peerRect.width/2+36,peerRect.top+peerRect.height/2+24);
  primary('pointerup',peerRect.left+peerRect.width/2+36,peerRect.top+peerRect.height/2+24);
  check(near(frameRoot.getBoundingClientRect().left,peerRect.left)&&world.style.transform===stillCamera,'left drag from inside a frame must not move it or the board');
  const pull=(...args)=>framePointer(peers[1],...args);
  pull('pointerdown',40,50);
  // Real input can leave the thin strip; the new target must not swallow the gesture.
  const inside=peers[1].querySelector('h3');
  for(const type of ['pointermove','pointerup'])inside.dispatchEvent(new PointerEvent(type,
   {pointerId:19,pointerType:'mouse',button:0,bubbles:true,clientX:115,clientY:174}));
  const moved=peers[1].getBoundingClientRect();
  check(near(moved.left,rects[1].left+75)&&near(moved.top,rects[1].top+124),'individual character frame could not be moved');
  check(near(peers[0].getBoundingClientRect().left,rects[0].left)&&near(peers[2].getBoundingClientRect().top,rects[2].top)
   &&world.style.transform===stillCamera,'frame drag also moved the canvas or siblings');
  check(wires[0].getAttribute('d')!==oldWires[0]&&wires[1].getAttribute('d')===oldWires[1],'only the moved character wire should follow');
  check(view.querySelector('.flow-inspector h3').textContent==='상세 보기','drag must not open detail');
  keyFrame(peers[1],'Home');
  keyFrame(peers[0],'ArrowDown');
  check(near(peers[0].getBoundingClientRect().top,rects[0].top+16)&&near(peers[1].getBoundingClientRect().top,rects[1].top),'keyboard move must affect only its story frame');
  keyFrame(peers[0],'Home');
  const originalFrame=view.querySelector('.flow-story-frame'),originalPath=location.href;
  const workspace=view.querySelector('.flow-workspace'),inspector=view.querySelector('.flow-inspector'),divider=view.querySelector('.flow-divider');
  if(!matchMedia('(max-width:760px)').matches){
   check(inspector.getBoundingClientRect().left>=canvas.getBoundingClientRect().right,'detail is not to the right of the canvas');
   check(workspace.getBoundingClientRect().width>innerWidth*.90,'workspace does not fill the browser width');
   check(workspace.getBoundingClientRect().height>innerHeight*.70,'workspace does not fill the browser height');
   const w=canvas.getBoundingClientRect().width,rect=workspace.getBoundingClientRect(),change=rect.left+rect.width*.45;
   divider.dispatchEvent(new PointerEvent('pointerdown',{button:0,pointerId:8,clientX:rect.left+w}));
   divider.dispatchEvent(new PointerEvent('pointermove',{button:0,pointerId:8,clientX:change}));
   divider.dispatchEvent(new PointerEvent('pointerup',{button:0,pointerId:8,clientX:change}));
   check(canvas.getBoundingClientRect().width<w&&divider.getAttribute('aria-valuenow')==='45','divider did not resize both panes');
   divider.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
  }
  const beforeDetail=world.style.transform,characterPosition=peers[1].style.transform;
  edgeClick(peers[1],3,1);
  check(inspector.querySelector('h3').textContent==='명선'&&inspector.textContent.includes('태항아리'),'character published content missing from inspector');
  check(!view.querySelector('dialog[open]')&&peers[1].style.transform===characterPosition,'sub-threshold jitter must select without moving');
  check(view.querySelector('.flow-story-frame')===originalFrame&&location.href===originalPath&&world.style.transform===beforeDetail,'detail changed the canvas camera or navigated away');
  const nested=inspector.querySelector('.flow-expanded-related-item');
  check(nested,'inline related content missing');
  nested.open=true;
  check(await until(()=>nested.querySelector('.flow-expanded-related-copy'))&&!view.querySelector('dialog[open]'),'related content opened a deeper screen');
  btn('상세 닫기',inspector).click();
  check(inspector.querySelector('h3').textContent==='상세 보기'&&view.querySelector('.flow-story-frame')===originalFrame,'closing detail did not return to the same canvas');
  const r=originalFrame.getBoundingClientRect(),edge=edgeOf(originalFrame),head=originalFrame.querySelector('header h3');
  for(const [x,y] of [[r.left+2,r.top+70],[r.right-2,r.top+70],[r.left+60,r.top+2]]){
   const target=document.elementFromPoint(x,y);
   check(target?.closest('[data-flow-frame]')===originalFrame,'frame edge missed the actual frame hit target');
   point('pointerdown',x,y,40,'mouse',0,target);point('pointerup',x,y,40,'mouse',0,target);
   check(inspector.querySelector('#flow-expanded-title')?.textContent==='초반 이야기','actual outer sides should open the frame');
   btn('상세 닫기',inspector).click();
  }
  const h=head.getBoundingClientRect();
  check(document.elementFromPoint(h.left+2,h.top+2)!==edge,'perimeter must not intercept nested content');
  keyFrame(originalFrame,' ');
  check(inspector.textContent.includes('태항아리 이야기'),'story original not visible in the inspector');
  btn('상세 닫기',inspector).click();
  select(view.querySelector('.flow-select'),b);
  check(!view.querySelector('[data-relationship="참조·원본"]')&&!view.querySelector('.flow-story-reference-wire'),'other story inherited character wires');
  check(view.querySelectorAll('.flow-character-frame').length===0,'unlinked story must show zero character frames even when the source names some');
  select(view.querySelector('.flow-select'),a);
  btn('챕터 추가').click();
  check(await until(()=>document.querySelector('dialog.story-editor[open]')),'formal editor not opened');
  const dlg=document.querySelector('dialog.story-editor[open]');
  dlg.querySelector('input').value='아이의 집';
  dlg.querySelector('textarea').value='출산 자리부터 첫 울음까지';
  btn('생성 요청 보내기',dlg).click();
  check(await until(()=>sent.length===1&&view.textContent.includes('게시 반영 대기')),'queue acknowledgement missing');
  check(sent[0].requestType==='story.derive'&&sent[0].payload.design.story.id===a,'wrong formal story pin');
  check(await until(()=>!document.querySelector('dialog.flow-intake[open]')),'intake did not return to the flow after acceptance');
  showResult=true;
  check(await until(()=>view.querySelector('[data-relationship="하위 콘텐츠"]').textContent.includes('아이의 집')),'published chapter missing');
  check(!view.textContent.includes('게시 반영 대기'),'matching published receipt still pending');
  const chapterRow=view.querySelector('.flow-story-frame .flow-story-card-list .flow-selectable-row');
  check(chapterRow?.tagName==='BUTTON'&&!chapterRow.querySelector('button,a,svg'),'chapter must use a single full-row control');
  chapterRow.querySelector('.flow-tag').click();
  check(inspector.querySelector('h3').textContent==='아이의 집'&&chapterRow.getAttribute('aria-pressed')==='true','chapter metadata area must open right detail');

  check(new URL(location.href).searchParams.get('catalogArea')==='content-flow','flow route changed');
  flag.textContent='PASS';
 }catch(e){flag.textContent='FAIL '+e.message;}finally{ctrl.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.end(html);return;}
  if(path==='/api/npc-workspace'||path==='/api/background-layers'||path==='/api/prop-workspace'){res.setHeader('content-type','image/png');return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b1uoAAAAASUVORK5CYII=','base64'));}
  if(!/^\/[a-z0-9.-]+\.(?:mjs|css)$/u.test(path)){res.writeHead(404).end();return;}
  const file=new URL('../build'+path,import.meta.url);
  res.setHeader('content-type',path.endsWith('.css')?'text/css':'text/javascript');
  const stream=createReadStream(file);stream.on('error',()=>res.end(''));stream.pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(resolve=>server.close(resolve)));
 for(const size of ['1920,1050','1280,900','500,815']){
 const {stdout}=await exec(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,
  '--window-size='+size,'--dump-dom','--virtual-time-budget=10000','http://127.0.0.1:'+server.address().port+'/?catalogArea=content-flow'],{timeout:25000,maxBuffer:2*1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/u,size+' '+stdout.match(/<p id="result">[^<]*<\/p>/u)?.[0]);
 }
});

test('dashboard opens content flow in the shared shell with the active channel session', {skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'dashboard-chrome-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const page=await readFile(new URL('../build/local-project-page.html',import.meta.url),'utf8');
 const id='request.official.'+'a'.repeat(64);
 const base={state:'authenticated',storyEnabled:true,csrfToken:'a'.repeat(64),contextId:'local',backend:'local'};
 const hosted={backend:'space',state:'authenticated',readOnly:false,queueEnabled:true,workspaceReady:true,requestWritable:true,csrfToken:'b'.repeat(64),contextId:'space.'+'c'.repeat(64),...workspaceReleaseCapabilities};
 const readonly={backend:'space',state:'authenticated',readOnly:false,queueEnabled:true,workspaceReady:true,requestWritable:false,csrfToken:'0'.repeat(64),contextId:'space.'+'0'.repeat(64)};
 const html=page.replace('</body>',`<p id="dashboard-check">START</p><script type="module">
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const until=async fn=>{for(let i=0;i<100;i++){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,30));}};
 try{
  const rail=document.querySelector('#project-category-groups');
  const dashboard=await until(()=>rail.querySelector('button[aria-label="대시보드"]'));
  check(dashboard&&rail.firstElementChild===dashboard,'dashboard not first');
  dashboard.click();
  const link=document.querySelector('nav[aria-label="대시보드 메뉴"] a');
  check(link?.textContent==='콘텐츠 흐름','content flow link missing');
  const marker=window;
  marker.dashboardWindow=true;
  link.click();
  const board=await until(()=>document.querySelector('.flow-board'));
  check(board&&marker.dashboardWindow&&location.pathname==='/','flow did not open in the same shell');
  check(new URL(location.href).searchParams.get('catalogArea')==='content-flow','wrong flow route');
  check(document.querySelector('.catalog-list').hidden,'extra roster must be hidden');
  check(board.getBoundingClientRect().height>50,'canvas has no available height');
  check(await until(()=>document.querySelector('.flow-select option[value="${id}"]')),'published story missing');
  const writable=location.search.includes('fixture=')||window.dashboardWritable;
  check(Boolean(document.querySelector('.flow-actions button'))===Boolean(writable),'request buttons mismatched');
  document.querySelector('#dashboard-check').textContent='PASS';
 }catch(error){document.querySelector('#dashboard-check').textContent='FAIL '+error.message;}
 </script></body>`);
 const server=createServer((req,res)=>{
  const u=new URL(req.url,'http://127.0.0.1');
  if(u.pathname==='/'){
   res.setHeader('content-type','text/html; charset=utf-8');
   const fixture=u.searchParams.get('fixture');
   return res.end(html.replace('<body>','<body><script>window.dashboardWritable='+String(fixture!=='viewer-offline')+'</script>'));
  }
  if(u.pathname==='/__npcgen_session'||u.pathname.startsWith('/api/')){
   res.setHeader('content-type','application/json');
   const fixture=new URL(req.headers.referer??'http://127.0.0.1').searchParams.get('fixture')
     ??req.headers.cookie?.match(/fixture=([\w-]+)/)?.[1];
   if(u.pathname==='/__npcgen_session'){
    if(fixture)res.setHeader('set-cookie','fixture='+fixture+'; Path=/');
    return res.end(JSON.stringify(fixture==='viewer-offline'?readonly:fixture==='space'?hosted:base));
   }
   if(u.pathname==='/api/story-workspace'&&!u.searchParams.has('view'))
    return res.end(JSON.stringify({stories:[{storyId:id,officialRequestId:id,revision:1,title:'대시보드 검증 이야기',markdown:'# 기존 원본'}],variants:[]}));
   return res.end('{}');
  }
  if(!/^\/[a-z0-9.-]+\.(?:js|mjs|css)$/u.test(u.pathname)){res.writeHead(404).end();return;}
  res.setHeader('content-type',u.pathname.endsWith('.css')?'text/css':'text/javascript');
  const stream=createReadStream(new URL('../build'+u.pathname,import.meta.url));
  stream.on('error',()=>res.end(''));stream.pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(resolve=>server.close(resolve)));
 for(const fixture of ['local','space','viewer-offline']){
  const {stdout}=await exec(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,
   '--window-size=1440,900','--dump-dom','--virtual-time-budget=10000','http://127.0.0.1:'+server.address().port+'/?projectId=binari&fixture='+fixture],{timeout:25000,maxBuffer:2*1024*1024});
  assert.match(stdout,/<p id="dashboard-check">PASS<\/p>/u,fixture+' '+stdout.match(/<p id="dashboard-check">[^<]*<\/p>/u)?.[0]);
 }
});
