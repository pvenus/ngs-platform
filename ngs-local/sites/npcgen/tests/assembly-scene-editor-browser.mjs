import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream,existsSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
const chrome=process.env.CHROME_BIN;
test('new scene graph adds authored states, directed arrow, and keeps a missing reference when saving',{skip:!chrome||!existsSync(chrome)},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'assembly-chrome-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><aside><ul id="items"></ul></aside><div id="tools"></div><main id="detail"></main><p id="result">working</p><script type="module">
 import {mountAssemblySceneEditor} from '/assembly-scene-editor.mjs';
 import {sha256Hex} from '/browser-sha256.mjs';
 import {backgroundPlacementIds} from '/background-layer-placement-contract.mjs';
 const find=(text,root=document)=>[...root.querySelectorAll('button')].find(x=>x.textContent===text);
 const expect=(v,m)=>{if(!v)throw Error(m);};
 let phase='initial';
 const wait=async fn=>{for(let i=0;i<30;i++){if(fn())return;await new Promise(r=>setTimeout(r,100));}throw Error('timeout '+phase+' '+(document.querySelector('dialog[open]')?.textContent?.slice(0,180)??''));};
 let sent,stored,seedRitual=false,seedBridge=false,seedPuzzleScene=false,seedIndependent=false,seedPhaseReactions=false,sceneProof;
 const queueId='ngs.space.00000000-0000-4000-8000-000000000000';
 const sha=await sha256Hex(new TextEncoder().encode(JSON.stringify(['request.official.v1','space','binari',queueId])));
 const oid='request.official.'+sha,id='assembly.scene.'+sha;
 stored={id,revision:1,officialRequestId:oid,content:{title:'기존 조립',initialMainStateId:null,mainStates:[],mainTransitions:[],references:[],mapBindings:[],playback:{schemaVersion:'ngs.scene-playback.v1',propRecipes:[],audioCues:[],
   actions:[{type:'memory',stateId:'test-memory-entry',params:{id:'memory-stage-test',props:[{id:'prop-cloth-a',puzzles:[]},{id:'prop-cloth-b',puzzles:[]}]}}]}}};
 const docId='request.official.'+'9'.repeat(64),storyId='request.official.'+'8'.repeat(64);
 const secondDocId='request.official.'+'a'.repeat(64);
 const charId='request.official.'+'7'.repeat(64),npcId='myeongseon-test',portraitSha='a'.repeat(64);
 const playerId='request.official.'+'0'.repeat(64);
 const memoryActorId='request.official.'+'7'.repeat(64);
 const player={schemaVersion:'ngs.actor-metadata.v1',projectId:'binari',actorId:playerId,officialRequestId:playerId,
  revision:1,settings:{name:'명선 플레이',npcId,tts:null,motions:[]},intent:'플레이 테스트',characterNotes:'플레이 테스트'};
 const propDocumentId='request.official.'+'6'.repeat(64);
 const propBase='jar-base',propVariants=['jar-variant-01','jar-variant-02','jar-variant-03'];
 const slotAssets=[propVariants[0],propVariants[1],propBase,propVariants[2]];
 const propVariantPin=(id)=>({propId:id,revision:1,sha256:'a'.repeat(64),
   imageSha256:String(propVariants.indexOf(id)+1).repeat(64)});
 const directionA='request.official.'+'5'.repeat(64),directionB='request.official.'+'4'.repeat(64);
 const directionSha='c'.repeat(64);
 const audioPin='request.official.'+'3'.repeat(64);
 const character={storyId:charId,title:'명선 캐릭터',imageNpcIds:[npcId]};
 const mapRow={backgroundId:'background.layers.'+'2'.repeat(64),bundleId:'background.layers.'+'1'.repeat(64),
    backgroundTitle:'굿 마당',title:'마당 상세 배치',sourceSha256:'e'.repeat(64),placementRevision:3,placementOfficialRequestId:oid};
 const mapVariant={...mapRow,bundleId:'background.layers.'+'3'.repeat(64),title:'같은 배경 다른 배치',placementRevision:4};
 const rearMap={...mapVariant,backgroundId:'background.layers.'+'4'.repeat(64),bundleId:'background.layers.'+'5'.repeat(64),backgroundTitle:'폐가 뒷마당'};
 const portalPosition={point:{x:260,y:470},arrival:{x:650,y:830},range:80};
 const portalRows=[{...portalPosition,id:'path-out',from:mapRow.bundleId,to:rearMap.bundleId},{...portalPosition,id:'path-back',from:rearMap.bundleId,to:mapRow.bundleId},
   {id:'scripted',from:mapVariant.bundleId,to:rearMap.bundleId,sceneOnly:true}];
 const previewAssets=backgroundPlacementIds.map((id,index)=>({id,sha256:String(index+1).repeat(64),width:30,height:40,bytes:57}));
 const set={id:mapRow.bundleId,revision:1,officialRequestId:docId,depthGroup:'detail-prop-sheet',assets:previewAssets.slice(0,2),placementAssets:previewAssets.slice(2)};
 const placement={schemaVersion:'ngs.background-layer-placement.v1',projectId:'binari',bundleId:set.id,revision:mapRow.placementRevision,officialRequestId:oid,updatedAt:2,
   source:{bundleId:set.id,revision:set.revision,officialRequestId:set.officialRequestId,sha256:mapRow.sourceSha256},
   content:{canvas:{width:2560,height:1440},assets:previewAssets.map(({id,sha256})=>({id,sha256,sourceBundleId:set.id,x:0,y:0,scale:100,visible:true}))}};
 const snap=(row)=>{
  const binding={bundleId:row.bundleId,placementRevision:row.placementRevision,placementOfficialRequestId:row.placementOfficialRequestId};
  const layer={...set,id:row.bundleId};
  return {binding,title:row.title,set:layer,placement:{...placement,bundleId:row.bundleId,revision:row.placementRevision,
    source:{...placement.source,bundleId:row.bundleId},content:{...placement.content,assets:placement.content.assets.map(a=>({...a,sourceBundleId:row.bundleId}))}}};
 };
 const snapshots=Object.fromEntries([mapRow,rearMap].map(row=>[row.bundleId,snap(row)]));
 const startMap={revision:1,officialRequestId:oid,content:{layers:Object.values(snapshots).map(x=>x.binding),start:{bundleId:mapRow.bundleId,x:500,y:900}},snapshots};
 const image=document.createElement('canvas');image.width=30;image.height=40;
 const paint=image.getContext('2d');paint.fillStyle='#36c489';paint.fillRect(0,0,30,40);
 const png=await new Promise(resolve=>image.toBlob(resolve));
 const fetchNative=globalThis.fetch;
 let imageReads=0;
 globalThis.fetch=(url,options)=>{
  if(new URL(url,location.href).searchParams.has('assetSha256')){imageReads++;return Promise.resolve(new Response(png));}
  return fetchNative(url,options);
 };
 const source={storyId:docId,revision:1,officialRequestId:docId,title:'프롤로그 대사'+(' 길게 작성한 대사 원본 제목').repeat(8),
   design:{kind:'dialogue',story:{id:storyId}},markdown:Array.from({length:10},(_,i)=>'- **명선** [감정: 차분함]: 대사 원본 '+(i+1)).join(String.fromCharCode(10))};

 try {
  await mountAssemblySceneEditor({items:document.querySelector('#items'),tools:document.querySelector('#tools'),detail:document.querySelector('#detail'),
    projectId:'binari',item:id,navigate:({item})=>item?'/?item='+item:'/',signal:new AbortController().signal,
    request:async path=>{
     const url=new URL(path,location.href);
     if(url.pathname==='/api/story-workspace'){
      const view=url.searchParams.get('view');
      if(view==='scene-story-roster')return {stories:[{storyId,title:'프롤로그'}]};
      if(view==='directions'){
       expect(url.searchParams.get('item')===storyId,'Cinematic directions escaped the story scope');
       return {directions:[{storyOwnerId:storyId,officialRequestId:directionA,title:'첫 컷',sha256:directionSha},
         {storyOwnerId:storyId,officialRequestId:directionB,title:'두 번째 컷',sha256:directionSha},
         {storyOwnerId:oid,officialRequestId:oid,title:'다른 스토리 컷',sha256:directionSha}]};
      }
      expect(view==='scene-dialogue-sources'&&url.searchParams.get('item')===storyId,'Incorrect or unscoped dialogue source query');
      return {stories:[{storyId,title:'프롤로그'}],characters:[character],propDocuments:[{storyId:propDocumentId,title:'온이 태항아리',imagePropIds:[propBase]}],variants:[source,{...source,storyId:secondDocId,officialRequestId:secondDocId,title:'장터 상호작용 대사'},{...source,storyId:oid,title:'범위 밖 대사',design:{kind:'dialogue',story:{id:oid}}}]};
     }
     if(url.pathname==='/api/map-start')return url.searchParams.has('portals')?{mapPortals:{revision:1,officialRequestId:oid,content:{portals:portalRows}}}:{startMap};
     if(url.pathname==='/api/background-layers'){
      const bundle=url.searchParams.get('placementBundleId');
      if(bundle===mapRow.bundleId)return {set,placement};
      if(bundle===rearMap.bundleId)return {set:snapshots[bundle].set,placement:snapshots[bundle].placement};
      if(bundle===mapVariant.bundleId)return {set:{...set,id:bundle},placement:{...placement,bundleId:bundle,revision:999}};
      expect(url.searchParams.get('mapStoryId')===storyId,'Map lookup escaped the linked story');
      return {storyId,backgrounds:[{id:mapRow.backgroundId,title:mapRow.backgroundTitle},{id:rearMap.backgroundId,title:rearMap.backgroundTitle},{id:'background.layers.'+'f'.repeat(64),title:'상세 배치 없음'}],maps:[mapRow,mapVariant,rearMap]};
     }
     if(url.pathname==='/api/npc-workspace'){
      expect(url.searchParams.get('npcId')===npcId,'Read an NPC not referenced by the selected character');
      return {npc:{id:npcId,name:'명선 NPC'},design:{original:{name:'디자인 원본',url:'/api/npc-workspace?npcId='+npcId+'&media=design%2Foriginal&sha256='+portraitSha},variants:[{name:'디자인 변형',url:'/api/npc-workspace?npcId='+npcId+'&media=design%2Fvariant%2Fvariant-'+portraitSha+'&sha256='+portraitSha}]},portraits:[
       {referenceType:'portrait',direction:'center',label:'차분함',url:'/api/npc-workspace?npcId='+npcId+'&media=named-portrait%2Fcalm&sha256='+portraitSha},
       {referenceType:'portrait',direction:'ne',label:'6방향',url:'/api/npc-workspace?npcId='+npcId+'&media=portrait-production%2Fcalm%2Fne%2Foriginal&sha256='+portraitSha},
       {referenceType:'pixel',direction:'center',label:'픽셀 변환',url:'/api/npc-workspace?npcId='+npcId+'&media=portrait%2Fidle%2Fpixel&sha256='+portraitSha}]};
     }
     if(url.pathname==='/api/actor-workspace')return {actors:[player,{...player,actorId:memoryActorId,officialRequestId:memoryActorId,settings:{...player.settings,name:'기억 플레이 액터'}},{actorId:oid,settings:{name:'미게시 액터'}}]};
     if(url.pathname==='/api/prop-workspace'){
      const selected=url.searchParams.get('propId');
      if(selected){
       const p=propVariantPin(selected);
       return {prop:{propId:selected,title:selected,source:{revision:p.revision,sha256:p.sha256},media:{detail:{mediaType:'image/png',url:'/api/prop-workspace?'+new URLSearchParams({
        projectId:'binari',propId:selected,revision:String(p.revision),sha256:p.sha256,asset:p.imageSha256})}}}};
      }
      return {props:[{propId:propBase,revision:1,sha256:'a'.repeat(64)},
        ...propVariants.map(propId=>({...propVariantPin(propId),sourceProp:{propId:propBase}})),
        {propId:'foreign-variant',revision:1,sha256:'a'.repeat(64),sourceProp:{propId:'foreign-base'}}]};
     }
     if(url.pathname==='/api/audio-workspace'){
      const kind=url.searchParams.get('kind');
      return {results:[{id:audioPin,title:kind?'울음':'자장가',durationSeconds:8,sha256:directionSha,
       url:'/api/audio-workspace?'+new URLSearchParams(kind?{projectId:'binari',kind,id:audioPin,sha256:directionSha}:{projectId:'binari',id:audioPin,sha256:directionSha})}]};
     }
     if(url.searchParams.has('item')){expect(url.searchParams.get('item')===id,'Wrong published ID');return {assembly:stored};}
     return {assemblies:stored?[{id,title:stored.content.title}]:[]};
    },
    submit:async ({payload})=>{
      sent=payload;stored={id,revision:1,officialRequestId:oid,content:payload.content};
      if(seedRitual){
       seedRitual=false;stored.content=structuredClone(payload.content);
       const prop=stored.content.mapObjects.props[0];delete prop.endSceneOn;prop.behavior='puzzle';
       const recipe=stored.content.playback.propRecipes.find(x=>x.propId===prop.id);
       recipe.type='ritual';delete recipe.params.inspectionPuzzles;
       recipe.params.stateMachine={transitions:['hold-f','confirm','soul-erasure-completed'].map(type=>({trigger:{type}}))};
      }
      if(seedBridge){
       seedBridge=false;stored.content=structuredClone(payload.content);
       const memory=stored.content.playback.actions.find(a=>a.type==='memory').params;
       const [left,right]=memory.props;
       left.id='prop-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';right.id='prop-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
       for(const button of memory.inspection.buttons)for(const event of button.dimEvents??[]){
        event.targetPropId=right.id;event.when.propId=left.id;
       }
       const placed=stored.content.mapObjects.props[0];
       for(const [x,name] of [[left,'천 A'],[right,'천 B']]){
        const copy={...placed,id:x.id,behavior:'puzzle',title:name};delete copy.endSceneOn;
        stored.content.mapObjects.props.push(copy);
       }
       memory.entryStateId='market-entry';memory.returnStateId='market-return';
       memory.completionStateId='market-done';
       memory.scenes=[{id:'market-entry',next:'market-purchase',requiredPropStates:[
        {propId:left.id,state:'checked'},{propId:right.id,state:'checked'}]},
        {id:'market-purchase',next:'market-done',required:['blue-offer']},{id:'market-done'}];
       left.puzzles=[{id:'blue-offer',type:'offer',salePrice:5,onOfferPropState:'discount-offered',onPurchasePropState:'purchased',onRejectPropState:'not-enough'}];
       right.puzzles=[{id:'cloth-rub',type:'rub',onRejectPropState:'check-more'}];
       memory.reactions=[{id:'preview-buy',scene:'market-entry',propId:left.id,propState:'not-enough',dialogueStateId:'preview-buy'},
        {id:'preview-compare',scene:'market-entry',propId:right.id,propState:'check-more',dialogueStateId:'preview-compare'},
        {id:'offer-dialogue',scene:'market-purchase',propId:left.id,propState:'discount-offered',dialogueStateId:'offer-dialogue'},
        {id:'purchase-notice',scene:'market-purchase',propId:left.id,propState:'purchased',notice:'구매'}];
      }
      if(seedPuzzleScene){
       seedPuzzleScene=false;stored.content=structuredClone(payload.content);
       const action=stored.content.playback.actions.find(a=>a.type==='memory'),p=action.params;
       const host=stored.content.mainStates[0],sub=host.subStates;
       const create=(title,x,y)=>{const id='state-'+crypto.randomUUID();sub.push({id,title,x,y});return id;};
       const entry=create('장터 진입',320,360),reaction=create('장터 반응',610,450),ready=create('구매 가능',640,630),
        completion=create('장터 완료',460,800),exit=create('장터 밖 복귀',0,900),
        secondReaction=create('비교용 천 확인 안내',610,550),checked=create('천의 안감 확인 완료',600,700);
       const origin=sub[0].id,[primary,alternate]=p.stateBridge.previewRoles;
       const cloth=p.props.find(q=>q.id===primary.propId),rub=cloth.puzzles.find(q=>q.type==='rub');
       const condition=p.stateBridge.requires.find(q=>q.propId===cloth.id).state;
       rub.nextPuzzle='proof-checked';cloth.puzzles.push({id:'proof-checked',type:'browse',onEnterPropState:condition});
       sceneProof={entry,reaction,ready,completion,exit,origin,secondReaction,checked,
        primaryProp:primary.propId,alternateProp:alternate.propId,condition};
       action.stateId=origin;Object.assign(p,{entryStateId:entry,returnStateId:exit,completionStateId:completion,graphControl:true});
       delete p.stateBridge.unlock.nextStateId;delete p.reactions;delete p.scenes;
       host.subTransitions.push({from:origin,to:entry},{from:completion,to:exit},
        {from:entry,to:ready,trigger:{type:'puzzle-signal',puzzleId:p.id,signal:'purchase-open'}},
        {from:entry,to:reaction,trigger:{type:'prop-button',slotId:primary.reactionId}},
        {from:entry,to:secondReaction,trigger:{type:'prop-button',slotId:alternate.reactionId}},
        {from:entry,to:checked,trigger:{type:'prop-state',propId:cloth.id,state:condition}},
        {from:reaction,to:entry,trigger:{type:'dialogue-complete'}},
        {from:ready,to:completion,trigger:{type:'puzzle-signal',puzzleId:p.id,signal:'purchase-complete'}},
        {from:reaction,to:exit});
       stored.content.dialogueBindings.push({id:'dialogue-'+reaction,stateId:reaction,trigger:'onEnter',presentation:'portrait',
        lines:[{dialogueId:docId,officialRequestId:docId,revision:1,lineId:'line-1'}]});
      }
      if(seedIndependent){
       seedIndependent=false;stored.content=structuredClone(payload.content);
       const content=stored.content,host=content.mainStates[0],record=content.playback.actions.find(a=>a.type==='memory');
       const {id,entryStateId,completionStateId,returnStateId,continuationStateId,triggerProp,gatedPortals,...params}=record.params;
       const ids=new Set([sceneProof.entry,sceneProof.reaction,sceneProof.secondReaction,sceneProof.checked,sceneProof.ready,sceneProof.completion]);
       sceneProof.scopeId='puzzle-scene-proof';
       content.puzzleScenes=[{id:sceneProof.scopeId,title:'독립 장터 씬',entryStateId,completionStateId,
        states:host.subStates.filter(q=>ids.has(q.id)),transitions:host.subTransitions.filter(e=>ids.has(e.from)&&ids.has(e.to)),
        dialogueBindings:content.dialogueBindings.filter(d=>ids.has(d.stateId)),puzzle:{type:'market',params:{coins:5,...params}}}];
       sceneProof.actorFrameId='actor-frame-'+'c'.repeat(32);
       content.playerActorFrames.push({id:sceneProof.actorFrameId,title:'장터 플레이 액터',actorId:playerId});
       content.puzzleScenes[0].states.find(q=>q.id===entryStateId).playerActorFrameId=sceneProof.actorFrameId;
       host.subStates=host.subStates.filter(q=>!ids.has(q.id));
       host.subTransitions=host.subTransitions.filter(e=>!ids.has(e.from)&&!ids.has(e.to));
       host.subTransitions.push({from:returnStateId,to:host.subStates[1].id});
       content.dialogueBindings=content.dialogueBindings.filter(d=>!ids.has(d.stateId));
       record.params={id,puzzleSceneId:sceneProof.scopeId,triggerProp:params.props[0].id,returnStateId,continuationStateId:host.subStates[1].id};
      }
      if(seedPhaseReactions){
       seedPhaseReactions=false;stored.content=structuredClone(payload.content);
       const scoped=stored.content.puzzleScenes[0],p=scoped.puzzle.params;
       const {entry,reaction,ready,completion,primaryProp,condition}=sceneProof;
       const phases=new Set([entry,ready,reaction,completion]);const id=stored.content.playback.actions.find(a=>a.type==='memory').params.id;
       scoped.states=scoped.states.filter(q=>phases.has(q.id));
       scoped.transitions=[{from:entry,to:ready,trigger:{type:'puzzle-signal',puzzleId:id,signal:'purchase-open'}},
        {from:ready,to:reaction,trigger:{type:'puzzle-signal',puzzleId:id,signal:'purchase-requested'}},
        {from:reaction,to:completion,trigger:{type:'puzzle-signal',puzzleId:id,signal:'purchase-complete'}}];
       scoped.dialogueBindings=scoped.dialogueBindings.filter(d=>d.stateId===reaction);
       p.noticeStates=[{id:reaction,notice:'샀어요',noticeSeconds:1.25}];
       delete p.stateBridge.previewRoles;
       const dialogue={presentation:'portrait',lines:scoped.dialogueBindings[0].lines};
       scoped.reactions=[{id:'checked-proof',title:'안감 확인 반응',stateId:entry,trigger:{type:'prop-state',propId:primaryProp,state:condition},dialogue},
        {id:'dangling-proof',title:'끊긴 프랍 반응',stateId:entry,trigger:{type:'prop-state',propId:'prop-missing',state:condition},dialogue}];
      }
      return Response.json({queueId,status:'queued'},{status:202});
    },
  });
  expect(find('메인 상태 추가').disabled&&find('저장').disabled,'Scene creation is enabled before linking a story');
  const storySelect=document.querySelector('select[aria-label="연결 스토리"]');
  await wait(()=>[...storySelect.options].some(x=>x.value===storyId));
  storySelect.value=storyId;storySelect.dispatchEvent(new Event('change',{bubbles:true}));
  find('메인 상태 추가').click();
  const first=document.querySelector('.scene-editor-card').dataset.stateId;
  find('메인 상태 추가').click();
  const second=document.querySelectorAll('.scene-editor-card')[1].dataset.stateId;
  document.querySelector('[data-state-id="'+first+'"]').click();
  const inspector=document.querySelector('.scene-editor-inspector');
  inspector.querySelector('select').value=second;find('화살표 연결',inspector).click();
  const edge=document.querySelector('path[data-from]');
  expect(edge.dataset.from===first&&edge.dataset.to===second&&!!edge.getAttribute('marker-end'),'No directed arrow');
  find('서브 상태 추가',inspector).click();
  const sub1=document.querySelector('.scene-editor-sub-card').dataset.stateId;
  document.querySelector('[data-state-id="'+first+'"]').click();
  find('서브 상태 추가',inspector).click();
  const sub2=document.querySelectorAll('.scene-editor-sub-card')[1].dataset.stateId;
  expect(document.querySelector('[data-main-state-id="'+first+'"]').querySelectorAll('.scene-editor-sub-card').length===2,'Substates are not inside the main frame');
  find('서브 종료로 지정',inspector).click();
  document.querySelector('[data-state-id="'+sub1+'"]').click();
  let next=inspector.querySelector('select');
  expect([...next.options].map(x=>x.value).join(',')===','+sub2,'The transition picker mixes hierarchy levels');
  next.value=sub2;find('화살표 연결',inspector).click();
  const signalSelect=inspector.querySelector('[data-scene-trigger-from="'+sub1+'"] select');
  signalSelect.value='dialogue-complete';signalSelect.dispatchEvent(new Event('change',{bubbles:true}));
  expect(document.querySelector('path[data-from="'+sub1+'"][data-trigger="dialogue-complete"][data-broken="true"]')&&
   inspector.querySelector('[data-scene-trigger-diagnostics]').textContent.includes('출발 상태에 연결된 대사가 없어요.'),
   'Missing dialogue should remain editable and show the broken arrow');
  const board=document.querySelector('.scene-editor-canvas'),world=document.querySelector('.scene-editor-world');
  const bounds=board.getBoundingClientRect();
  board.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,clientX:bounds.left+100,clientY:bounds.top+90,cancelable:true,bubbles:true}));
  expect(find('128%')&&world.style.transform.includes('scale(1.284'),'Wheel zoom is not anchored and scaled');
  const zoomTransform=world.style.transform;
  board.dispatchEvent(new PointerEvent('pointerdown',{pointerId:42,button:1,clientX:100,clientY:100,bubbles:true}));
  window.dispatchEvent(new PointerEvent('pointermove',{pointerId:42,clientX:154,clientY:121,bubbles:true}));
  window.dispatchEvent(new PointerEvent('pointerup',{pointerId:42,button:1,bubbles:true}));
  expect(zoomTransform!==world.style.transform,'Middle button outside board does not pan');
  find('128%').click();
  expect(world.style.transform==='translate(0px, 0px) scale(1)','Reset does not restore camera');
  const frame=()=>document.querySelector('[data-main-state-id="'+first+'"]');
  const child=()=>document.querySelector('[data-state-id="'+sub1+'"]');
  const pointer=(target,type,x,y)=>target.dispatchEvent(new PointerEvent(type,{pointerId:71,button:0,clientX:x,clientY:y,bubbles:true}));
  const drag=(target,dx,dy)=>{
   pointer(target,'pointerdown',100,100);pointer(window,'pointermove',100+dx,100+dy);pointer(window,'pointerup',100+dx,100+dy);
  };
  expect(frame().querySelector('.scene-editor-frame-title').textContent==='메인 상태 1','Main frame title missing');
  await wait(()=>getComputedStyle(frame()).position==='absolute');
  const left=el=>Number.parseFloat(el.style.left);
  const initialFrameLeft=left(frame()),initialChildLeft=left(child()),initialChildScreen=child().getBoundingClientRect().left;
  const initialArrow=document.querySelector('path[data-from="'+first+'"]').getAttribute('d');
  drag(frame(),80,15);
  expect(left(frame())===initialFrameLeft+80&&left(child())===initialChildLeft,'Blank part does not move entire frame');
  expect(Math.abs(child().getBoundingClientRect().left-initialChildScreen-80)<1,'Substate did not visibly travel with the frame');
  expect(document.querySelector('path[data-from="'+first+'"]').getAttribute('d')!==initialArrow,'Main arrow did not follow the frame');
  drag(frame().querySelector('.scene-editor-frame-title'),32,10);
  expect(left(frame())===initialFrameLeft+112&&left(child())===initialChildLeft,'Header does not move entire frame');
  drag(child(),25,5);
  expect(left(frame())===initialFrameLeft+112&&left(child())===initialChildLeft+25,'Subcard drag incorrectly moves its main frame');
  const divider=document.querySelector('.scene-editor-divider');
  divider.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));
  expect(divider.getAttribute('aria-valuenow')==='60','Inspector width cannot be resized');
  [...inspector.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='scene')).value='prop';
  inspector.querySelectorAll('input')[1].value='missing.prop';
  find('참조 연결',inspector).click();
  await wait(()=>inspector.textContent.includes('참조 없음'));
  await wait(()=>inspector.textContent.includes('프롤로그 대사'));
  expect(!inspector.textContent.includes('범위 밖 대사'),'Another story leaked into the dialogue picker');
  const toggle=(label,value)=>{
   const field=[...inspector.querySelectorAll('label')].find(x=>x.firstChild.textContent===label);
   const select=field.querySelector('select');select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
  };
  toggle('대사 원본',docId);
  toggle('시작 줄','line-2');toggle('끝 줄','line-1');
  expect(find('대사 구간 연결',inspector).disabled,'Reverse range can be saved');
  toggle('시작 줄','line-1');toggle('끝 줄','line-3');find('대사 구간 연결',inspector).click();
  toggle('대사 표시 방식','billboard');
  const picker=[...inspector.querySelectorAll('select')].find(x=>[...x.options].some(o=>o.value===docId));
  await wait(()=>getComputedStyle(picker).boxSizing==='border-box');
  expect(picker.getBoundingClientRect().right<=inspector.getBoundingClientRect().right,'Dialogue select extends outside inspector');
  const groupId='dialogue-'+sub1;
  const group=document.querySelector('[data-dialogue-group-id="'+groupId+'"]');
  expect(group.querySelectorAll('.scene-dialogue-tile').length===3&&group.querySelectorAll('.scene-dialogue-line-arrow').length===2,'Range must include the middle line and use its own arrows');
  const wire=document.querySelector('[data-dialogue-to="'+groupId+'"]');
  expect(wire.dataset.dialogueFrom===sub1&&wire.getAttribute('marker-end'),'State must point at group rather than line');
  expect(!document.querySelector('.scene-dialogue-source')&&!inspector.querySelector('[aria-label="2번째 대사 위로"]'),'Old source column or reorder control is still displayed');
  const actor=()=>document.querySelector('[data-dialogue-speaker="명선"]');
  expect(actor()&&actor().querySelector('[data-portrait-emotion="차분함"]'),'Missing actor or emotion frame derived from the lines');
  expect(actor().parentElement===world&&!actor().closest('.scene-dialogue-area'),'Actor must be a sibling canvas frame');
  expect(document.querySelectorAll('[data-actor-from="'+groupId+'"][data-actor-to="명선"]').length===1,'Dialogue range must use one arrow per actor');
  const char=actor().querySelector('select');char.value=charId;char.dispatchEvent(new Event('change',{bubbles:true}));
  find('참조 이미지 열기',actor()).click();
  const emotion=()=>actor().querySelector('[data-portrait-emotion="차분함"]');
  await wait(()=>emotion().querySelector('select'));
  const portraitPick=emotion().querySelector('select');
  expect(portraitPick.options.length===2&&!/픽셀|디자인|6방향/.test(portraitPick.textContent),'Only the linked character portrait tab images can be selected');
  portraitPick.selectedIndex=1;portraitPick.dispatchEvent(new Event('change',{bubbles:true}));
  expect(emotion().querySelector('img').getAttribute('src').includes(portraitSha),'Portrait selection did not show its pinned image');

  find('배치 맵 목록 열기',inspector).click();
  await wait(()=>inspector.textContent.includes('마당 상세 배치'));
  const mapSelect=[...inspector.querySelectorAll('label')].find(x=>x.firstChild.textContent==='맵 배치 버전').querySelector('select');
  mapSelect.selectedIndex=1;mapSelect.dispatchEvent(new Event('change',{bubbles:true}));
  expect(document.querySelector('[data-map-placement]')?.dataset.mapPlacement===mapRow.bundleId,'No separate map frame');
  expect(document.querySelector('[data-map-from]')?.dataset.mapFrom===sub1,'No scene-to-map arrow');
  expect(![...document.querySelectorAll('[data-map-placement] button')].some(b=>b.textContent.includes('서브 상태')),'Do not repeat scene state buttons inside map placement frames');
  document.querySelector('[data-state-id="'+sub2+'"]').click();
  toggle('대사 원본',secondDocId);
  toggle('시작 줄','line-4');toggle('끝 줄','line-5');find('대사 구간 연결',inspector).click();
  const other=[...inspector.querySelectorAll('label')].find(x=>x.firstChild.textContent==='맵 배치 버전').querySelector('select');
  other.selectedIndex=2;other.dispatchEvent(new Event('change',{bubbles:true}));
  await wait(()=>document.querySelector('.scene-map-preview canvas'));
  await wait(()=>document.body.textContent.includes('저장된 배치 미리보기를 열 수 없어요.'));
  const preview=document.querySelector('.scene-map-preview canvas');
  expect(preview.width===480&&preview.height===270&&preview.getContext('2d').getImageData(1,1,1,1).data[3]===255,'Preview must render the saved layer pixels at thumbnail resolution');
  expect(imageReads===6&&document.querySelectorAll('.scene-map-preview canvas').length===1,'Missing or stale pins must not render or fetch replacement imagery');
  const background=document.querySelector('[data-background-frame]'),dialogue=document.querySelector('.scene-dialogue-area');
  const secondDialogue=document.querySelector('[data-dialogue-document="'+secondDocId+'"]');
  expect(dialogue.dataset.dialogueDocument===docId&&secondDialogue?.querySelector('h3').textContent==='장터 상호작용 대사','Each source dialogue document needs its own titled frame');
  expect(secondDialogue.querySelectorAll('.scene-dialogue-tile').length===2&&secondDialogue.querySelector('[data-dialogue-group-id="dialogue-'+sub2+'"]'),'Second state range should stay in its own source document');
  expect(secondDialogue.offsetTop>=dialogue.offsetTop+dialogue.offsetHeight,'Dialogue document frames overlap by default');
  expect(document.querySelectorAll('[data-background-frame]').length===1&&background.querySelectorAll('[data-map-placement]').length===2,'Two placements for one background must share one frame');
  expect(dialogue.offsetTop>background.offsetTop&&dialogue.offsetLeft===background.offsetLeft&&actor().offsetLeft<dialogue.offsetLeft&&actor().offsetTop>background.offsetTop,'Resource frames do not occupy the expected quadrants');
  function dragResource(frame,dx,dy){
   const grip=frame.querySelector('h3'),x=frame.offsetLeft,y=frame.offsetTop;
   pointer(grip,'pointerdown',100,100);pointer(grip,'pointermove',100+dx,100+dy);pointer(grip,'pointerup',100+dx,100+dy);
   expect(frame.offsetLeft===x+dx&&frame.offsetTop===y+dy,'Resource frame did not move independently');
   return frame.style.left;
  }
  const beforeMap=document.querySelector('[data-map-from="'+sub1+'"]').getAttribute('d');
  const mapLeft=dragResource(background,-1400,20);
  expect(parseFloat(mapLeft)<0,'Resource frame was blocked at the canvas origin');
  const beforeActor=document.querySelector('[data-actor-from="'+groupId+'"]').getAttribute('d');
  const secondDocLeft=secondDialogue.style.left;
  const dialogueLeft=dragResource(dialogue,12600,20);
  expect(parseFloat(dialogueLeft)>12000,'Resource frame was blocked by the old positive cap');
  expect(secondDialogue.style.left===secondDocLeft,'Moving one dialogue document should not move the other horizontally');
  expect(beforeMap!==document.querySelector('[data-map-from="'+sub1+'"]').getAttribute('d'),'Map arrow did not follow frame');
  expect(beforeActor!==document.querySelector('[data-actor-from="'+groupId+'"]').getAttribute('d'),'Actor arrow did not follow dialogue frame');
  const beforeSpeakerDrag=document.querySelector('[data-actor-from="'+groupId+'"]').getAttribute('d');
  dragResource(actor(),36,14);
  expect(beforeSpeakerDrag!==document.querySelector('[data-actor-from="'+groupId+'"]').getAttribute('d'),'Dialogue actor arrow did not follow the speaker frame');
  document.querySelector('[data-state-id="'+second+'"]').click();
  toggle('대사 원본',docId);
  toggle('시작 줄','line-6');toggle('끝 줄','line-7');find('대사 구간 연결',inspector).click();
  expect(document.querySelector('[data-dialogue-document="'+docId+'"]').querySelectorAll('[data-dialogue-group-id]').length===2&&document.querySelectorAll('[data-dialogue-document]').length===2,'The same dialogue document must reuse its frame across scene states');
  const rearSelect=[...inspector.querySelectorAll('label')].find(x=>x.firstChild.textContent==='맵 배치 버전').querySelector('select');
  rearSelect.selectedIndex=3;rearSelect.dispatchEvent(new Event('change',{bubbles:true}));
  const addWarp=id=>{
   [...inspector.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='warp')).value='warp';
   inspector.querySelector('input[placeholder="원본 ID"]').value=id;find('참조 연결',inspector).click();
  };
  addWarp('path-out');
  await wait(()=>inspector.textContent.includes('연결 확인')||inspector.textContent.includes('path-out'));
  expect(!document.querySelector('.scene-map-travel-edge'),'A one-way portal must not appear as reciprocal travel');
  addWarp('path-back');addWarp('scripted');
  await wait(()=>document.querySelector('.scene-map-travel-edge')?.getAttribute('d'));
  const travels=[...document.querySelectorAll('.scene-map-travel-edge')];
  expect(travels.length===1&&travels[0].getAttribute('marker-start')&&travels[0].getAttribute('marker-end')&&
   travels[0].dataset.mapTravelFrom===mapRow.backgroundId&&travels[0].dataset.mapTravelTo===rearMap.backgroundId,
   'The reciprocal map route must use a distinct two-headed connector');
  const oldTravelPath=travels[0].getAttribute('d');
  const rearFrame=document.querySelector('[data-background-frame="'+rearMap.backgroundId+'"]');
  dragResource(rearFrame,70,15);
  expect(oldTravelPath!==travels[0].getAttribute('d'),'Travel path did not follow its map frame');
  phase='portal dialog';
  let legacyReads=0;
  const mockFetch=globalThis.fetch;
  globalThis.fetch=(url,opts)=>{if(new URL(url,location.href).pathname==='/api/map-start')legacyReads++;return mockFetch(url,opts);};
  async function warp(origin,direction){
   document.querySelector('[data-map-placement="'+origin.bundleId+'"] .scene-map-preview').click();
   const dialog=document.querySelector('dialog[open]');
   find('일반 이동 워프 추가',dialog).click();
   await wait(()=>dialog.querySelectorAll('.map-portal-boards canvas').length===2);
   for(const panel of dialog.querySelectorAll('.map-portal-boards')){
    for(const [index,c] of [...panel.querySelectorAll('canvas')].entries()){
     const box=c.getBoundingClientRect();
     c.dispatchEvent(new MouseEvent('click',{clientX:box.left+box.width*.25,clientY:box.top+box.height*.75,bubbles:true}));
    }
   }
   const facing=[...dialog.querySelectorAll('select')].find(x=>[...x.options].some(o=>o.value==='nw'));
   facing.value=direction;facing.dispatchEvent(new Event('change',{bubbles:true}));
   expect(!find('워프 적용',dialog).disabled,'Image clicks must supply both normalized points');
   find('워프 적용',dialog).click();
   await wait(()=>!document.querySelector('dialog[open]'));
  }
  await warp(mapRow,'ne');await warp(rearMap,'sw');
  expect(document.querySelectorAll('.scene-map-travel-edge').length===1,'Logical reverse links should share one two-headed line');
  expect(legacyReads===0,'Logical warp editor must not fetch start-map assets');
  document.querySelector('[data-state-id="'+sub1+'"]').click();
  async function arrival(label,facing){
   find(label,inspector).click();
   phase='arrival image';
   const d=document.querySelector('dialog[open]'),select=d.querySelector('select');
   const expected=label.startsWith('씬 시작')?mapRow.backgroundId:rearMap.backgroundId;
   expect(select.value===expected,'The connected map was not selected automatically');
   if(select.value!==mapRow.backgroundId){
    select.value=mapRow.backgroundId;select.dispatchEvent(new Event('change',{bubbles:true}));
   }
   await wait(()=>d.querySelector('canvas'));
   const c=d.querySelector('canvas'),bounds=c.getBoundingClientRect();
   c.dispatchEvent(new MouseEvent('click',{clientX:bounds.left+bounds.width*.5,clientY:bounds.top+bounds.height*.5,bubbles:true}));
   d.querySelectorAll('select')[1].value=facing;d.querySelectorAll('select')[1].dispatchEvent(new Event('change',{bubbles:true}));
   expect(!find('위치 적용',d).disabled,'Arrival point could not be picked from image');
   phase='arrival close';
   find('위치 적용',d).click();await wait(()=>!document.querySelector('dialog[open]'));
  }
  await arrival('씬 시작 위치 편집','ne');
  document.querySelector('[data-state-id="'+second+'"]').click();
  await arrival('연출 이동 도착 위치 편집','s');
  const openMap=()=>document.querySelector('[data-map-placement="'+mapRow.bundleId+'"] .scene-map-preview').click();
  const clickOn=(c,rx,ry)=>{
   const b=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('click',{clientX:b.left+b.width*rx,clientY:b.top+b.height*ry,bubbles:true}));
  };
  openMap();find('프랍 배치',document.querySelector('dialog[open]')).click();
  let obj=document.querySelector('dialog[aria-label="프랍 위치·동작 편집"][open]');
  const propPicker=obj.querySelector('select:has(option[value="'+propDocumentId+'"])');expect(propPicker.options.length===2,'Prop picker escaped story-linked documents');
  propPicker.value=propDocumentId;propPicker.dispatchEvent(new Event('change',{bubbles:true}));
  await wait(()=>obj.querySelector('canvas'));
  const boundary=label=>[...obj.querySelectorAll('label')].find(x=>x.firstChild.textContent===label).querySelector('select');
  const setBoundary=(s,id)=>{s.value=id;s.dispatchEvent(new Event('change',{bubbles:true}));};
  const activation=boundary('켜지는 씬 상태'),deactivation=boundary('꺼지는 씬 상태');
  clickOn(obj.querySelector('canvas'),.45,.55);
  setBoundary(activation,sub1);setBoundary(deactivation,sub1);
  expect(find('프랍 적용',obj).disabled,'Same state cannot simultaneously turn prop on and off');
  setBoundary(deactivation,sub2);
  setBoundary(boundary('종료할 씬 상태'),sub1);
  expect(find('프랍 적용',obj).disabled,'Configured state ending needs a prop event');
  setBoundary(boundary('씬 종료 시점'),'close');
  const heightField=obj.querySelector('[aria-label="프랍 높이 (m)"]');
  obj.querySelector('[aria-label="프랍 충돌"]').checked=false;
  const scaleField=obj.querySelector('[aria-label="프랍 배치 크기 (%)"]');
  scaleField.value='120';scaleField.dispatchEvent(new Event('input',{bubbles:true}));
  [...obj.querySelectorAll('label')].find(l=>l.firstChild.textContent==='시작 상태 충돌').querySelector('select').value='solid';
  [...obj.querySelectorAll('label')].find(l=>l.firstChild.textContent==='완료 상태 충돌').querySelector('select').value='pass';
  heightField.value='1.35';heightField.dispatchEvent(new Event('input',{bubbles:true}));
  phase='prop image slots';
  await wait(()=>obj.querySelectorAll('[data-variant-id]').length===4);
  expect(!obj.querySelector('[data-variant-id="foreign-variant"]')&&obj.querySelector('[data-variant-id]').dataset.variantId===propBase,'Only the linked original and its variants should appear, with the original first');
  const propImageSlot=obj.querySelector('select[aria-label="프랍 이미지 적용 위치"]');
  expect([...propImageSlot.options].some(x=>x.value==='placement'&&x.textContent==='맵 배치 전용'),'No placement-only control');
  expect(obj.textContent.includes('미지정 · 메인 이미지 사용'),'Placement fallback was not explained');
  for(const [i,slot] of ['detail','placement','start','complete'].entries()){
   propImageSlot.value=slot;propImageSlot.dispatchEvent(new Event('change',{bubbles:true}));
   obj.querySelector('[data-variant-id="'+slotAssets[i]+'"]').click();
   expect(obj.querySelector('[data-variant-id="'+slotAssets[i]+'"]').getAttribute('aria-pressed')==='true','Active slot did not select its own variant');
  }
  propImageSlot.value='placement';propImageSlot.dispatchEvent(new Event('change',{bubbles:true}));
  find('선택 해제',obj).click();
  expect(obj.textContent.includes('미지정 · 메인 이미지 사용'),'Reset did not restore the main image fallback');
  obj.querySelector('[data-variant-id="'+slotAssets[1]+'"]').click();
  find('프랍 적용',obj).click();await wait(()=>!document.querySelector('dialog[open]'));
  expect(document.querySelector('[data-scene-prop]')?.parentElement===world,'Prop did not get an independent frame');
  const propVisual=document.querySelector('[data-prop-art-frame]');
  const propPuzzle=[...document.querySelectorAll('[data-puzzle-frame]')].find(node=>node.dataset.puzzleFrame===propVisual?.dataset.propArtFrame);
  expect(propVisual?.parentElement===world&&propPuzzle?.parentElement===world&&propVisual!==propPuzzle,
    'Prop art and puzzle must be independent canvas frames');
  expect(document.querySelector('[data-puzzle-prop-ref="'+propVisual.dataset.propArtFrame+'"][marker-end]'),'Puzzle does not reference the prop visually');
  expect([...propPuzzle.querySelectorAll('[data-puzzle-stage]')].map(x=>x.dataset.puzzleStage).join()==='detail,focused,afterClose',
    'Puzzle does not have three separate inspection stages');
  expect(propPuzzle.querySelector('[data-puzzle-stage="afterClose"] li')?.textContent==='씬에 완료 알림',
    'Close completion was not separated from active inspection');
  find('이미지 편집',propVisual).click();
  obj=document.querySelector('dialog[aria-label="프랍 외형 이미지 편집"][open]');
  expect(obj&&!obj.querySelector('[aria-label="프랍 충돌"]')&&!obj.querySelector('canvas'),
    'Appearance dialog is mixed with placement or action fields');
  await wait(()=>obj.querySelector('[data-variant-id="'+slotAssets[0]+'"]'));
  obj.querySelector('[data-variant-id="'+slotAssets[0]+'"]').click();
  find('이미지 적용',obj).click();await wait(()=>!document.querySelector('dialog[open]'));
  const pick=(label,value,root)=>{
   const input=[...root.querySelectorAll('label')].find(x=>x.firstChild.textContent===label)?.querySelector('select');
   expect(input,'Missing selector '+label);
   input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const ordinaryPropId=propVisual.dataset.propArtFrame;
  find('퍼즐 단계 편집',propPuzzle).click();
  let ordinary=document.querySelector('dialog[aria-label="퍼즐 단계 편집"][open]');
  expect(!ordinary.querySelector('[data-rubbing-settings]'),'Gauge and finish settings must only appear on a rubbing puzzle');
  const ordinaryPicker=ordinary.querySelector('[aria-label="이미지 클릭 후 퍼즐 종류"]');
  expect([...ordinaryPicker.options].map(o=>o.value).join()===',none,rubbing'&&ordinaryPicker.value==='none'&&
   !find('퍼즐 추가',ordinary),'Focused stage must be a single selector, not a stack');
  pick('퍼즐 종류','rubbing',ordinary);
  expect(find('제거',ordinary.querySelector('[data-puzzle-action="focus-image"]')).disabled,
    'Selecting rubbing did not derive and lock its detail dependency');
  const duration=ordinary.querySelector('[data-rubbing-settings] input[type="number"]');
  duration.value='0';duration.dispatchEvent(new Event('input',{bubbles:true}));
  find('퍼즐 단계 적용',ordinary).click();
  expect(ordinary.open,'Invalid rub time must not apply');
  duration.value='4';duration.dispatchEvent(new Event('input',{bubbles:true}));
  pick('게이지 표시','drawn-strokes',ordinary);
  pick('100% 완료 파티클','rough',ordinary);
  pick('완료 후 처리','auto-close',ordinary);
  expect(!ordinary.textContent.includes('대기 중 후속 동작'),'Automatic close should hide wait options');
  find('퍼즐 단계 적용',ordinary).click();await wait(()=>!ordinary.open);
  const ordinaryFrame=document.querySelector('[data-puzzle-frame="'+ordinaryPropId+'"]');
  expect(ordinaryFrame.textContent.includes('비비기 게이지: 부적 획 · 완료: 거친 불티'),'Applied combination summary missing from the puzzle frame');
  find('퍼즐 단계 편집',ordinaryFrame).click();
  ordinary=document.querySelector('dialog[aria-label="퍼즐 단계 편집"][open]');
  expect(ordinary.querySelector('[data-rubbing-settings] input[type="number"]').value==='4','Reviewing the puzzle did not restore its duration');
  pick('퍼즐 종류','none',ordinary);
  expect(!ordinary.querySelector('[data-rubbing-settings],[data-puzzle-action="focus-image"]'),'Removed rubbing kept its private options or dependency');
  find('닫기',ordinary).click();
  const memoryFrame=()=>document.querySelector('[data-puzzle-frame="memory-stage-test"]');
  const openStages=()=>{find('퍼즐 단계 편집',memoryFrame()).click();return document.querySelector('dialog[aria-label="퍼즐 단계 편집"][open]');};
  let stages=openStages();
  const stageGroup=(stage)=>stages.querySelector('[data-edit-puzzle-stage="'+stage+'"]');
  find('위로',stageGroup('detail').querySelector('[data-puzzle-action="put-down"]')).click();
  pick('퍼즐 종류','none',stages);
  expect(!stages.querySelector('[data-rubbing-settings]'),'Selecting none should remove the rubbing fields');
  pick('퍼즐 종류','rubbing',stages);
  find('비비기 옵션 편집',stageGroup('focused')).click();
  pick('비비기 입력','free-pointer',stages);
  pick('게이지 표시','drawn-strokes',stages);
  pick('100% 완료 파티클','soft',stages);
  expect(![...stages.querySelectorAll('option')].some(o=>o.value==='confirm-ritual'),'Market must not offer a ritual-only followup');
  find('제거',stageGroup('afterClose')).click();
  find('퍼즐 단계 적용',stages).click();await wait(()=>!document.querySelector('dialog[open]'));
  stages=openStages();
  expect([...stageGroup('detail').querySelectorAll('li')].map(n=>n.dataset.puzzleAction).join()==='focus-image,put-down,buy',
    'Button display order did not survive applying the puzzle configuration');
  expect(stageGroup('afterClose').querySelectorAll('li').length===0,'Disabled close signal silently reverted to its default');
  find('퍼즐 단계 적용',stages).click();await wait(()=>!document.querySelector('dialog[open]'));
  const endProp=document.querySelector('[data-end-prop][data-ends-state="'+sub1+'"]');
  expect(endProp?.getAttribute('marker-end')&&endProp.getAttribute('d')?.length>5,'End prop arrow did not point to selected state');
  expect(endProp.getAttribute('aria-label').includes('상세 닫힘'),'End prop arrow missed its trigger');
  openMap();find('이벤트 구역 추가',document.querySelector('dialog[open]')).click();
  obj=document.querySelector('dialog[aria-label="이벤트 구역 편집"][open]');
  const name=obj.querySelector('input');name.value='굿 시작 지점';name.dispatchEvent(new Event('input',{bubbles:true}));
  await wait(()=>obj.querySelector('canvas'));
  clickOn(obj.querySelector('canvas'),.2,.2);clickOn(obj.querySelector('canvas'),.5,.55);
  find('구역 적용',obj).click();await wait(()=>!document.querySelector('dialog[open]'));
  openMap();find('씬 종료 워프 추가',document.querySelector('dialog[open]')).click();
  obj=document.querySelector('dialog[aria-label="씬 종료 워프 편집"][open]');
  const warpName=obj.querySelector('input');warpName.value='굿 시작 워프';warpName.dispatchEvent(new Event('input',{bubbles:true}));
  const ends=[...obj.querySelectorAll('label')].find(l=>l.firstChild.textContent==='종료할 씬 상태').querySelector('select');
  ends.value=sub1;ends.dispatchEvent(new Event('change',{bubbles:true}));
  expect(!obj.textContent.includes('도착 상태 선택'),'End-only warp offered a destination');
  await wait(()=>obj.querySelector('canvas'));
  clickOn(obj.querySelector('canvas'),.3,.8);find('씬 종료 워프 적용',obj).click();await wait(()=>!document.querySelector('dialog[open]'));
  const endArrow=document.querySelector('[data-ends-state="'+sub1+'"]');
  expect(document.querySelector('[data-scene-end-warp]'),'End warp edit card is missing');
  document.querySelector('[data-scene-end-warp] button').click();
  obj=document.querySelector('dialog[open]');
  const times=[...obj.querySelectorAll('fieldset input')];
  expect(times.map(i=>i.value).join(',')==='240,280','Warp must start with fast fade defaults');
  times[0].value='-1';times[0].dispatchEvent(new Event('input',{bubbles:true}));
  expect(find('씬 종료 워프 적용',obj).disabled,'Invalid fade was not rejected');
  times[0].value='350';times[0].dispatchEvent(new Event('input',{bubbles:true}));
  find('씬 종료 워프 적용',obj).click();await wait(()=>!document.querySelector('dialog[open]'));
  expect(endArrow?.getAttribute('marker-end')&&endArrow.getAttribute('d')?.length>5,'No directed arrival into the state being ended');
  document.querySelector('[data-state-id="'+sub2+'"]').click();
  const lock=inspector.querySelector('input[type=checkbox]');
  expect(!lock.checked,'Movement must be allowed by default');
  lock.click();
  for(const type of ['fadeOut','align','walk','dialogue']){
   const cue=[...inspector.querySelectorAll('label')].find(l=>l.firstChild.textContent==='진입 액션').querySelector('select');
   cue.value=type;find('진입 액션 추가',inspector).click();
  }
  expect(!find('목표점 편집',inspector)?.disabled,'Walk target setup needs a linked map in the test');
  {
   find('목표점 편집',inspector).click();
   const walkDlg=document.querySelector('dialog[aria-label="자동 걷기 목표점 편집"][open]');
   expect(walkDlg,'Walk target image picker did not open');
   await wait(()=>walkDlg.querySelector('canvas'));
   clickOn(walkDlg.querySelector('canvas'),.60,.62);
   const speed=walkDlg.querySelector('input[type=number]');speed.value='50';speed.dispatchEvent(new Event('input',{bubbles:true}));
   find('목표점 적용',walkDlg).click();await wait(()=>!document.querySelector('dialog[open]'));
   expect(inspector.querySelector('[data-scene-cue="walk"]').textContent.includes('50%'),'Walk target speed not displayed');
  }
  document.querySelector('[data-state-id="'+sub1+'"]').click();
  const opts=[...inspector.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value.startsWith('zone-')));
  opts.value=[...opts.options].find(o=>o.value.startsWith('zone-')).value;opts.dispatchEvent(new Event('change',{bubbles:true}));
  const condition=[...inspector.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='enter'));
  condition.value='enter';condition.dispatchEvent(new Event('change',{bubbles:true}));
  const nextState=[...inspector.querySelectorAll('label')].find(x=>x.firstChild.textContent==='다음 상태').querySelector('select');
  nextState.value=sub2;nextState.dispatchEvent(new Event('change',{bubbles:true}));find('이벤트 전이 연결',inspector).click();
  document.querySelector('[data-state-id="'+sub2+'"]').click();
  find('시네마틱 묶음 추가',inspector).click();
  const cine=document.querySelector('dialog[open]');
  const editField=name=>[...cine.querySelectorAll('label')].find(l=>l.firstChild.textContent===name)?.querySelector('input,select,textarea');
  await wait(()=>editField('두 번째 컷')&&editField('BGM').options.length===2);
  expect(!editField('다른 스토리 컷'),'Foreign direction became selectable');
  editField('두 번째 컷').click();editField('첫 컷').click();find('선택한 연출 컷 추가',cine).click();
  find('자막 추가',cine).click();
  const text=editField('자막 1');text.value='온이가 태어나던 그날';text.dispatchEvent(new Event('input',{bubbles:true}));
  const time=editField('종료 페이드아웃 (초)');time.value='0.8';time.dispatchEvent(new Event('input',{bubbles:true}));
  const audio=editField('BGM');audio.selectedIndex=1;audio.dispatchEvent(new Event('change',{bubbles:true}));
  expect(!find('시네마틱 묶음 적용',cine).disabled,'Valid cinematic with subtitles and BGM was rejected');
  find('미리보기',cine).click();
  const cinemaPreview=document.querySelector('dialog[aria-label^="시네마틱 미리보기"][open]');
  find('재생',cinemaPreview).click();
  await wait(()=>cinemaPreview.querySelectorAll('.scene-cinematic-preview img').length===2);
  expect([...cinemaPreview.querySelectorAll('.scene-cinematic-preview img')].every(img=>new URL(img.src).searchParams.get('sourceSha256')===directionSha),'Preview did not load exact direction pins');
  find('닫기',cinemaPreview).click(); await wait(()=>!cinemaPreview.open);
  find('시네마틱 묶음 적용',cine).click();await wait(()=>!document.querySelector('dialog[open]'));
  const cineFrame=id=>document.querySelector('section[data-cinematic-group="'+id+'"]');
  expect(cineFrame(sub2)&&document.querySelector('[data-cinematic-from="'+sub2+'"][marker-end]'),'State cinematic frame and arrow not rendered');
  expect([...cineFrame(sub2).querySelectorAll('li')].map(row=>row.dataset.directionId).join()===directionB+','+directionA,'Cinematic frame did not preserve cut playback order');
  document.querySelector('[data-state-id="'+sub1+'"]').click();
  find('시네마틱 묶음 추가',inspector).click();
  const earlier=document.querySelector('dialog[open]');
  await wait(()=>[...earlier.querySelectorAll('label')].some(l=>l.firstChild.textContent==='첫 컷'));
  [...earlier.querySelectorAll('label')].find(l=>l.firstChild.textContent==='첫 컷').querySelector('input').click();
  find('선택한 연출 컷 추가',earlier).click();
  find('시네마틱 묶음 적용',earlier).click();await wait(()=>!document.querySelector('dialog[open]'));
  expect(cineFrame(sub1)&&cineFrame(sub2)&&cineFrame(sub1)!==cineFrame(sub2),'Cinematic groups were not separated');
  expect(cineFrame(sub1).dataset.resourceFrame==='cinematic:'+sub1&&
   cineFrame(sub1).offsetHeight>0&&
   parseFloat(cineFrame(sub1).style.top)+cineFrame(sub1).offsetHeight+16<=parseFloat(cineFrame(sub2).style.top),'Cinematic frames overlap or follow edit order instead of scene state order');
  expect([...cineFrame(sub2).querySelectorAll('li')].map(row=>row.dataset.directionId).join()===directionB+','+directionA,'Adding another frame changed cut order');
  expect(!find('저장').disabled,'Broken reference blocks save');
  const playerFrames=()=>[...document.querySelectorAll('[data-player-actor-frame]')];
  const setChoice=(select,id)=>{select.value=id;select.dispatchEvent(new Event('change',{bubbles:true}));};
  find('플레이 액터 프레임 추가').click();
  const defaultFrameId=playerFrames()[0].dataset.playerActorFrame;
  const byFrame=id=>document.querySelector('[data-player-actor-frame="'+id+'"]');
  const selectPlayer=()=>byFrame(defaultFrameId).querySelector('select');
  const defaultFrame=()=>document.querySelector('select[aria-label="조립 기본 플레이 액터 프레임"]');
  await wait(()=>selectPlayer()&&!selectPlayer().disabled);
  expect(selectPlayer().options.length===3,'Unpublished Actor became selectable');
  expect(!document.querySelector('[data-default-player-arrow]'),'Unreferenced frame already has an arrow');
  setChoice(selectPlayer(),playerId);setChoice(defaultFrame(),defaultFrameId);
  const playerFrame=byFrame(defaultFrameId);
  const playerArrow=()=>document.querySelector('[data-default-player-arrow="'+defaultFrameId+'"]').getAttribute('d');
  const beforePlayerDrag=playerArrow();
  const playerLeft=dragResource(playerFrame,48,18);
  const playerTop=playerFrame.style.top;
  expect(beforePlayerDrag!==playerArrow(),'Player actor arrow did not follow the player frame');
  find('플레이 액터 프레임 추가').click();
  const stateFrameId=playerFrames()[1].dataset.playerActorFrame;
  const statePicker=()=>byFrame(stateFrameId).querySelector('select');
  expect(statePicker().value===''&&find('Actor 목록 새로고침',byFrame(stateFrameId))&&
    statePicker().options.length===selectPlayer().options.length&&
    byFrame(stateFrameId).querySelector('h3').textContent===playerFrame.querySelector('h3').textContent,
    'An unlinked Actor frame can be created and uses the same controls as the default frame');
  const actorFrame=()=>byFrame(stateFrameId);
  const sceneActor=()=>document.querySelector('select[aria-label="씬 상태 플레이 액터 프레임"]');
  const chooseState=id=>document.querySelector('[data-state-id="'+id+'"]').click();
  chooseState(sub2);setChoice(sceneActor(),stateFrameId);
  chooseState(sub1);setChoice(sceneActor(),stateFrameId);
  setChoice(statePicker(),memoryActorId);
  expect(sceneActor().value===stateFrameId&&defaultFrame().value===defaultFrameId&&selectPlayer().value===playerId&&
    document.activeElement===statePicker()&&document.querySelectorAll('[data-state-player-arrow]').length===2,
    'Editing one shared frame must preserve both state pointers and leave the default Asset alone');
  expect(find('프레임 삭제',actorFrame()).disabled,'Linked frames must not be removed');
  setChoice(sceneActor(),'');
  expect(actorFrame()?.dataset.actorId===memoryActorId&&sceneActor().value==='', 'Unlinking one state removed the shared Frame');
  chooseState(sub2);
  expect(sceneActor().value===stateFrameId,'Another state lost its shared frame');
  setChoice(statePicker(),playerId);
  expect(actorFrame().dataset.actorId===playerId&&actorFrame()!==byFrame(defaultFrameId)&&sceneActor().value===stateFrameId,
    'A shared Asset ID must not merge independent frame objects or edit state IDs');
  const stateActorArrow=()=>document.querySelector('[data-state-player-arrow="'+sub2+'"]');
  const stateActorBefore=stateActorArrow().getAttribute('d');
  expect(stateActorArrow().getAttribute('marker-end'),'State-specific Actor arrow must be directed');
  const stateActorLeft=dragResource(actorFrame(),85,38);
  const stateActorTop=actorFrame().style.top;
  expect(stateActorBefore!==stateActorArrow().getAttribute('d'),'Actor arrow did not follow the independent frame');
  const transformBefore=world.style.transform,worldCamera=document.querySelector('[aria-label="캔버스 위치와 확대 초기화"]');
  const priorZoom=worldCamera.textContent;
  find('플레이 액터 프레임 보기',inspector).click();
  expect(document.activeElement===statePicker()&&world.style.transform!==transformBefore&&worldCamera.textContent===priorZoom,
    'Inspector must reveal the own frame without changing zoom');
  worldCamera.click();
  chooseState(sub1);
  expect(sceneActor().value==='','Sibling does not inherit another substate override');
  phase='save';
  drag(frame(),-800,12500);
  const siblingBefore=frame().querySelector('[data-state-id="'+sub2+'"]').getBoundingClientRect();
  drag(child(),-225,-70);
  const siblingAfter=frame().querySelector('[data-state-id="'+sub2+'"]').getBoundingClientRect();
  expect(Math.abs(siblingBefore.left-siblingAfter.left)<1&&Math.abs(siblingBefore.top-siblingAfter.top)<1,
    'Expanding a frame around a signed child moved another child');
  expect(left(frame())===-860&&child().getBoundingClientRect().left>=frame().getBoundingClientRect().left,
    'Negative substate should remain inside its main frame');
  find('저장').click();
  await wait(()=>document.querySelector('.flow-status').textContent==='저장 완료');
  expect(sent.target.kind==='scene-graph'&&sent.target.path===id&&sent.content.references[0].id==='missing.prop','Wrong save envelope');
  expect(sent.content.defaultPlayerActorFrameId===defaultFrameId&&!Object.hasOwn(sent.content,'playerActorId')&&
    sent.content.playerActorFrames.find(f=>f.id===defaultFrameId).actorId===playerId&&selectPlayer().value===playerId,
    'Default frame reference and resource did not round-trip');
  const savedPlayerFrame=byFrame(defaultFrameId);
  expect(savedPlayerFrame.style.left===playerLeft&&savedPlayerFrame.style.top===playerTop,'Player actor frame position was lost after saving');
  expect(sent.content.storyId===storyId,'Linked story was not persisted');
  const savedCinematic=sent.content.cinematicBindings[0];
  expect(savedCinematic.stateId===sub2&&savedCinematic.fadeOutMs===800&&savedCinematic.bgm.id===audioPin&&
   savedCinematic.cuts.map(c=>c.directionId).join()===directionB+','+directionA&&
   savedCinematic.subtitles[0].text==='온이가 태어나던 그날','Cinematic selection order, group fade, audio or timed subtitle failed to round-trip');
  const plan=sent.content.playback.actions.find(a=>a.type==='memory').params.inspection;
  expect(plan.schemaVersion==='ngs.inspection-puzzles.v3'&&plan.detail.map(x=>x.type).join()==='focus-image,put-down,buy'&&
    plan.focused.type==='rubbing'&&plan.afterClose.length===0,'Three independent stage lists did not round-trip through the normal save');
  expect(plan.focused.settings.input==='free-pointer'&&plan.focused.settings.gauge==='drawn-strokes'&&plan.focused.settings.completion[0].preset==='soft',
    'Rubbing composition did not round-trip');
  const generic=sent.content.playback.propRecipes.find(x=>x.propId===ordinaryPropId);
  expect(generic.type==='inspect'&&generic.params.inspectionPuzzles.focused.type==='rubbing'&&
    generic.params.inspectionPuzzles.detail.length===0&&generic.params.inspectionPuzzles.focused.settings.seconds===4&&generic.params.inspectionPuzzles.focused.after.mode==='auto-close'&&
    generic.params.inspectionPuzzles.focused.settings.gauge==='drawn-strokes'&&
    generic.params.inspectionPuzzles.focused.settings.completion[0].preset==='rough','Ordinary prop rubbing did not persist on normal save: '+JSON.stringify(generic));
  const targetWalk=sent.content.playback.actions.find(x=>x.type==='walkTarget'&&x.stateId===sub2);
  expect(targetWalk?.params.speedScale===.5&&Math.abs(targetWalk.params.x-600)<8&&Math.abs(targetWalk.params.y-620)<8,
   'Image coordinates and data-driven speed were not saved');
  const objects=sent.content.mapObjects;
  expect(['detail','placement','start','complete'].every((k,i)=>JSON.stringify(objects.props[0].images[k])===JSON.stringify(propVariantPin(slotAssets[i]))),'Independent detail, placement and state pins did not round-trip');
  expect(objects.props[0].heightMm===1350&&objects.props[0].collisionDisabled===true&&objects.props[0].scalePercent===120&&objects.props[0].collisionByState.start===true&&objects.props[0].collisionByState.complete===false,'Prop height did not round-trip');
  const endWarp=objects.stateWarps[0];
  expect(endWarp.endsStateId===sub1&&endWarp.x>290&&Object.keys(endWarp).length===7&&endWarp.fade.outMs===350&&endWarp.fade.inMs===280&&!Object.hasOwn(endWarp,'to'),'End-only warp persisted a destination or lost its placed point');
  const staging=sent.content.mainStates.flatMap(m=>m.subStates).find(x=>x.id===sub2);
  expect(staging.playerActorFrameId===stateFrameId&&!Object.hasOwn(staging,'playerActorId'),'State frame reference did not round-trip');
  expect(actorFrame()?.dataset.actorId===playerId&&actorFrame().style.left===stateActorLeft&&actorFrame().style.top===stateActorTop,
    'Independent Actor frame or its position was lost after saving');
  expect(stateActorArrow()?.getAttribute('marker-end')&&document.querySelectorAll('[data-state-player-arrow]').length===1,
    'Inherited Actor must not produce an extra frame');
  expect(staging.movementLocked===true&&staging.onEnterActions.map(x=>x.type).join(',')==='fadeOut,align,walk,dialogue'&&
    staging.onEnterActions[2].durationMs===2000&&staging.onEnterActions[2].direction==='ne','Movement lock and ordered actions were not saved');
  expect(objects.props[0].activationStateId===sub1&&objects.props[0].deactivationStateId===sub2,'Prop boundaries did not round-trip');
  expect(objects.props[0].endSceneOn?.stateId===sub1&&objects.props[0].endSceneOn.when==='close'&&
   Object.keys(objects.props[0].endSceneOn).length===2,'End prop event must save no next state');
  expect(document.querySelector('[data-scene-prop]').textContent.includes('켜짐:'),'Saved prop frame lost its lifecycle');
  expect(objects.props[0].propDocumentId===propDocumentId&&objects.zones[0].width>290&&objects.events[0].from===sub1&&objects.events[0].to===sub2&&
    objects.events[0].sourceId===objects.zones[0].id&&objects.events[0].when==='enter','Scoped prop, rectangle and authored scene trigger did not round-trip');

  expect(sent.content.mapWarps.length===2&&sent.content.mapWarps[0].from===mapRow.backgroundId&&sent.content.mapWarps[0].to===rearMap.backgroundId&&
    sent.content.mapWarps.every(r=>r.fade?.outMs===240&&r.fade?.inMs===280&&Math.abs(r.point.x-250)<=4&&Math.abs(r.arrival.y-750)<=4&&!Object.hasOwn(r,'placementRevision')),'Warps must persist logical maps, their two points, and no artwork pin');

  expect(sent.content.mapArrivals.length===2&&sent.content.mapArrivals.every(a=>a.backgroundId===mapRow.backgroundId&&Math.abs(a.x-500)<=3&&Math.abs(a.y-500)<=3&&!Object.hasOwn(a,'bundleId'))&&
   sent.content.mapArrivals[0].facing==='ne'&&!Object.hasOwn(sent.content.mapArrivals[0],'fade')&&sent.content.mapArrivals[1].facing==='s'&&sent.content.mapArrivals[1].fade.outMs===240&&sent.content.mapArrivals[1].fade.inMs===280,'Scene arrivals must store only logical frame ID, relative point and direction');

  const binding=sent.content.dialogueBindings[0];
  expect(binding.id===groupId&&binding.presentation==='billboard'&&binding.trigger==='onEnter','Wrong scene dialogue binding');
  expect(binding.lines.map(l=>l.lineId).join(',')==='line-1,line-2,line-3'&&binding.lines.every(l=>l.dialogueId===docId&&l.officialRequestId===docId&&!Object.hasOwn(l,'text')),'Lines must be saved as ordered pinned references');
  expect(document.querySelectorAll('[data-dialogue-group-id]').length===3&&document.querySelectorAll('[data-dialogue-document]').length===2,'Dialogue document frames and state groups missing after save readback');
  const mapBinding=sent.content.mapBindings[0];
  expect(mapBinding.stateId===sub1&&mapBinding.bundleId===mapRow.bundleId&&mapBinding.placementRevision===3&&mapBinding.sourceSha256===mapRow.sourceSha256,'The exact placement pin was not saved');
  expect(document.querySelector('[data-map-placement]'),'Map frame missing on reload');
  expect(sent.content.mapBindings[1].bundleId===mapVariant.bundleId,'Background grouping must not merge distinct placement pins');
  expect(document.querySelector('[data-background-frame]').style.left===mapLeft&&document.querySelector('.scene-dialogue-area').style.left===dialogueLeft,'Frame positions were lost after publication readback');
  const layout=JSON.parse(localStorage.getItem('ngs.scene.frame-layout.v1:'+JSON.stringify(['binari',id])));
  expect(layout['dialogue:'+docId].x+'px'===dialogueLeft&&layout['background:'+mapRow.backgroundId].x+'px'===mapLeft,'Frame layout missing from per-scene preferences');
  const actorBinding=sent.content.actorBindings[0];
  expect(actorBinding.speaker==='명선'&&actorBinding.characterId===charId&&actorBinding.portraits[0].sha256===portraitSha&&actorBinding.portraits[0].emotion==='차분함','Actor and emotion portrait pins were not saved');
  const savedMain=sent.content.mainStates.find(s=>s.id===first);
  expect(savedMain.x===-660&&savedMain.y>12000&&savedMain.subStates.find(s=>s.id===sub1).x===-200,
   'Signed and large frame/child drag coordinates were not saved independently');
  expect(left(frame())===-860&&parseFloat(frame().style.top)===savedMain.y-65,
   'Signed and large state frame coordinates were lost after reloading');
  expect(savedMain.entryStateId===sub1&&savedMain.exitStateId===sub2,'Wrong substate start/end');
  expect(savedMain.subTransitions.some(e=>e.from===sub1&&e.to===sub2&&e.trigger?.type==='dialogue-complete'),'Substate transition not saved');
  expect(savedMain.subStates.some(s=>s.id===sub2&&!Object.hasOwn(s,'parentId')),'Substate parent not saved');
  expect(new URL(location.href).searchParams.get('item')===id,'Missing backend ID after save');
  await wait(()=>document.querySelector('[data-map-placement="'+mapRow.bundleId+'"] button.scene-map-preview:not(:disabled)'));
  document.querySelector('[data-map-placement="'+mapRow.bundleId+'"] .scene-map-preview').click();
  const mapDetail=document.querySelector('dialog[open]');
  const kinds=[...mapDetail.querySelectorAll('.scene-map-event-pin')].map(p=>p.dataset.eventKind).sort();
  expect(kinds.join(',')==='arrival,departure,prop,start,state-warp,travel,zone','Map overview must mark start, scene arrival and both normal portal endpoints');
  expect(!!mapDetail.querySelector('.scene-event-area'),'The ordinary portal trigger region must be drawn on the map');
  find('편집',mapDetail.querySelector('.scene-map-event-row[data-event-kind="travel"]')).click();
  expect(document.querySelector('dialog[aria-label="연출 이동 도착 위치"][open]'),'Scene warp row must open its existing edit dialog');

  // Convert an existing scene, then create two independent maps using one exact placement.
  for(const d of [...document.querySelectorAll('dialog[open]')].reverse())d.close();
  document.querySelector('[data-state-id="'+sub2+'"]').click();
  find('맵 연결 해제',inspector).click(); // the legacy data intentionally pinned an incompatible variant
  const addPlayableMap=async name=>{
   find('맵 추가').click();
   await wait(()=>document.querySelector('dialog[aria-label="맵 만들기"][open]'));
   const d=document.querySelector('dialog[aria-label="맵 만들기"][open]');
   d.querySelector('input').value=name;d.querySelector('input').dispatchEvent(new Event('input'));
   const [bg,detail]=d.querySelectorAll('select');
   expect(detail.disabled,'Detail list must wait for a story background');
   bg.value=mapRow.backgroundId;bg.dispatchEvent(new Event('change'));
   expect(detail.options.length===3&&!detail.textContent.includes(rearMap.backgroundTitle),'Only details from the selected background should be offered');
   detail.selectedIndex=1;detail.dispatchEvent(new Event('change'));
   find('맵 만들기',d).click();
   const frame=[...document.querySelectorAll('[data-map-frame]')].find(x=>x.querySelector('h3').textContent===name);
   expect(frame?.dataset.mapFrame.startsWith('map.instance.'),'A playable map has no independent identity');
   return frame.dataset.mapFrame;
  };
  const past=await addPlayableMap('굿 마당 · 과거'),now=await addPlayableMap('굿 마당 · 현재');
  expect(past!==now&&document.querySelector('[data-map-frame="'+past+'"] [data-map-placement]').dataset.mapPlacement===
   document.querySelector('[data-map-frame="'+now+'"] [data-map-placement]').dataset.mapPlacement,'The same exact background pin must be shareable across two maps');
  toggle('플레이 맵',now);
  const pastFrame=document.querySelector('[data-map-frame="'+past+'"]');
  find('참조 배경 변경',pastFrame).click();
  await wait(()=>document.querySelector('dialog[aria-label="맵 배경 변경"][open]'));
  const replace=document.querySelector('dialog[aria-label="맵 배경 변경"][open]');
  const [bgChoice,detailChoice]=replace.querySelectorAll('select');
  expect(bgChoice.value===mapRow.backgroundId&&detailChoice.selectedIndex===1,'Both existing pins should be selected on open');
  bgChoice.value='background.layers.'+'f'.repeat(64);bgChoice.dispatchEvent(new Event('change'));
  expect(detailChoice.disabled&&find('맵 변경 적용',replace).disabled,'A referenced background with no saved detail must not alter the existing map');
  bgChoice.value=rearMap.backgroundId;bgChoice.dispatchEvent(new Event('change'));
  expect(detailChoice.options.length===2&&!detailChoice.value,'Changing background should clear the old detail selection');
  detailChoice.selectedIndex=1;detailChoice.dispatchEvent(new Event('change'));
  find('맵 변경 적용',replace).click();
  expect(document.querySelector('[data-map-frame="'+past+'"] [data-map-placement]').dataset.mapPlacement===rearMap.bundleId&&
   document.querySelector('[data-map-frame="'+now+'"] [data-map-placement]').dataset.mapPlacement===mapRow.bundleId,
   'Updating a map background should keep its identity and not update another map');
  seedRitual=true;find('저장').click();
  await wait(()=>sent?.content?.maps);
  expect(sent.content.maps.some(r=>r.id===past&&r.background.bundleId===rearMap.bundleId)&&
   sent.content.mapBindings.some(r=>r.stateId===sub2&&r.mapId===now&&!Object.hasOwn(r,'bundleId'))&&
   sent.content.mapArrivals.every(r=>r.mapId.startsWith('map.instance.')&&!Object.hasOwn(r,'backgroundId'))&&
   sent.content.mapObjects.props.every(r=>r.mapId.startsWith('map.instance.'))&&
   sent.content.mapWarps.every(r=>r.from.startsWith('map.instance.')&&r.to.startsWith('map.instance.')),
   'Saved states, arrivals, objects and portals must reference independent maps');

  phase='ritual single-choice migration';
  const jarFrame=()=>document.querySelector('[data-puzzle-frame="'+ordinaryPropId+'"]');
  await wait(()=>jarFrame()?.textContent.includes('기존 퍼즐 여러 개'));
  find('퍼즐 단계 편집',jarFrame()).click();
  const jar=document.querySelector('dialog[open]');
  const focus=()=>jar.querySelector('[aria-label="이미지 클릭 후 퍼즐 종류"]');
  expect(find('퍼즐 단계 적용',jar).disabled&&[...focus().options].map(x=>x.value).join()===',none,rubbing,erase-spirit',
   'Conflicting legacy actions must require an explicit choice and confirmation must not be a puzzle choice');
  pick('퍼즐 종류','rubbing',jar);
  const waitAction=()=>[...jar.querySelectorAll('label')].find(l=>l.firstChild.textContent==='대기 중 후속 동작')?.querySelector('select');
  expect(waitAction()?.value==='confirm-ritual','First ritual must offer confirmation only under wait');
  pick('대기 중 후속 동작','none',jar);
  expect(waitAction().value==='none','User could not choose no additional action');
  pick('완료 후 처리','auto-close',jar);
  expect(!waitAction(),'Automated completion still offered a manual confirmation');
  pick('퍼즐 종류','erase-spirit',jar);
  expect(!jar.querySelector('[data-rubbing-settings]'),'Single selection did not replace the previous puzzle');
  pick('퍼즐 종류','rubbing',jar);
  pick('완료 후 처리','wait',jar);
  pick('대기 중 후속 동작','confirm-ritual',jar);
  find('비비기 옵션 편집',jar).click();
  pick('게이지 표시','cursor-ring',jar);
  pick('진행량 설정','custom',jar);
  pick('자동 하락','on',jar);
  const setRubbingAmount=(key,value)=>{
   const item=[...jar.querySelectorAll('label')].find(l=>l.firstChild.textContent===key)?.querySelector('input');
   expect(item,key+' input is missing');item.value=String(value);item.dispatchEvent(new Event('input',{bubbles:true}));
  };
  setRubbingAmount('완료 목표량',180);
  setRubbingAmount('상승 속도 (진행량/초)',45);
  setRubbingAmount('하락 속도 (진행량/초)',20);

  pick('비비는 중 추가 효과','rough',jar);
  pick('100% 완료 파티클','soft',jar);
  pick('비비는 중 추가 효과','none',jar);
  pick('비비는 중 추가 효과','rough',jar);
  find('퍼즐 단계 적용',jar).click();
  find('저장').click();
  await wait(()=>sent.content.playback.propRecipes.find(x=>x.propId===ordinaryPropId)?.params.inspectionPuzzles?.focused?.after?.action==='confirm-ritual');
  const jarPlan=sent.content.playback.propRecipes.find(x=>x.propId===ordinaryPropId).params.inspectionPuzzles;
  const progress=jarPlan.focused.settings.progress;
  expect(progress?.target===180&&progress.risePerSecond===45&&progress.autoDecay&&progress.decayPerSecond===20,
    'Common progress settings were not saved for drawn strokes');
  expect(jarPlan.focused.settings.effects?.[0]?.preset==='rough'&&
    jarPlan.focused.settings.completion?.[0]?.preset==='soft',
    'Optional rubbing visuals must persist independently from the completion visual');
  expect(jarPlan.focused.type==='rubbing'&&jarPlan.focused.after.mode==='wait'&&jarPlan.focused.settings.gauge==='cursor-ring',
   'Single rubbing choice, manual followup, or independent ring gauge did not persist');
  phase='data-driven detail buttons';
  await wait(()=>!find('메인 상태 추가').disabled);
  const buttons=openStages();
  find('버튼 직접 설정',buttons).click();
  const rows=()=>[...buttons.querySelectorAll('[data-inspection-button]')];
  expect(rows().map(row=>row.dataset.inspectionButton).join()==='builtin-put-down,builtin-buy',
    'Migrating button controls must preserve existing order and both legacy bindings');
  expect(rows()[0].querySelector('input[type=checkbox]').checked,'The legacy put-down Escape binding was lost');
  find('버튼 추가',buttons).click();
  const into=(root,label,value)=>{
   const input=[...root.querySelectorAll('label')].find(x=>x.firstChild.textContent===label)?.querySelector('input');
   expect(input,'Missing input '+label);input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));
  };
  into(rows()[2],'버튼 이름','팔기');
  pick('누르면 실행','set-prop-state',rows()[2]);
  into(rows()[2],'바뀔 프랍 상태','sale-confirmation');
  into([...rows()[2].querySelectorAll('fieldset')].find(x=>x.querySelector('legend').textContent==='눌러도 되는 조건'),'프랍 상태','lining-checked');
  find('딤드 이벤트 추가',rows()[2]).click();
  const dim=()=>rows()[2].querySelector('[data-button-dim-event]');
  pick('대상 프랍','prop-cloth-b',dim());
  into(dim(),'시작될 프랍 상태','lining-checked');
  expect(rows()[0].querySelector('legend').textContent==='버튼 #2'&&rows()[1].querySelector('legend').textContent==='버튼 #1',
    'Migrating order accidentally renumbered the existing buttons');
  const assigned=rows()[2].querySelector('legend').textContent;
  find('위로',rows()[2]).click();
  expect(rows()[1].querySelector('legend').textContent===assigned&&
   rows()[1].querySelector('[data-button-dim-event]').textContent.includes('대상 버튼 인덱스: 3'),
    'Changing display order incorrectly retargeted the dim event');
  find('아래로',rows()[1]).click();
  find('퍼즐 단계 적용',buttons).click();
  seedBridge=true;find('저장').click();
  await wait(()=>sent.content.playback.actions.find(a=>a.type==='memory').params.inspection?.buttons?.length===3);
  const authored=sent.content.playback.actions.find(a=>a.type==='memory').params.inspection;
  expect(authored.detail.map(x=>x.type).join()==='focus-image'&&authored.buttons[2].label==='팔기'&&
   authored.buttons[2].action.type==='set-prop-state'&&authored.buttons[2].action.stateId==='sale-confirmation'&&
   authored.buttons[2].enabledWhen.propState==='lining-checked'&&
   authored.buttons[2].index===3&&authored.buttons[2].dimEvents[0].targetIndex===3&&
   authored.buttons[2].dimEvents[0].targetPropId==='prop-cloth-b'&&authored.buttons[2].dimEvents[0].when.propId==='prop-cloth-a'&&
   authored.buttons[2].dimEvents[0].dimmed===true,'A new button and its cross-prop dim event did not round-trip via stable IDs');
  await wait(()=>memoryFrame()?.textContent.includes('팔기 · 프랍 상태 변경'));
  phase='market bridge parent and child';
  const parent=()=>document.querySelector('[data-market-bridge="memory-stage-test"]');
  await wait(()=>parent()&&!find('장터 연결 편집',parent()).disabled);
  const marketChild=id=>document.querySelector('[data-puzzle-frame="market-child:'+id+'"]');
  const clothA='prop-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',clothB='prop-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  expect(marketChild(clothA)&&marketChild(clothB)&&document.querySelectorAll('[data-market-child-buttons]').length===2&&
   document.querySelectorAll('[data-market-required-prop]').length===2&&
   document.querySelector('[data-market-purchase-index="1"][data-market-purchase-prop="'+clothA+'"][marker-end]'),
    'Each child must have separate focused and button frames with an exact indexed purchase link');
  find('퍼즐 단계 편집',marketChild('prop-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')).click();
  const cloth=document.querySelector('dialog[open]');
  expect(!cloth.querySelector('[data-detail-buttons]'),'Focused child editor should not embed the button editor');
  if(find('비비기 옵션 편집',cloth))find('비비기 옵션 편집',cloth).click();
  pick('게이지 표시','hidden',cloth);
  find('퍼즐 단계 적용',cloth).click();
  const buyerFrame=marketChild('prop-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  find('퍼즐 단계 편집',buyerFrame).click();
  const buyer=document.querySelector('dialog[open]');
  expect(buyer.querySelector('[aria-label="이미지 클릭 후 퍼즐 종류"]').value==='none','Button-only child incorrectly inherited a rub puzzle');
  find('닫기',buyer).click();
  const buttonFrame=document.querySelector('[data-market-button-frame="'+clothA+'"]');
  find('버튼 퍼즐 편집',buttonFrame).click();
  const buttonDialog=document.querySelector('dialog[aria-label="버튼 퍼즐 편집"][open]');
  expect(buttonDialog?.querySelector('[data-detail-buttons]')&&!buttonDialog.querySelector('[data-rubbing-settings]'),'Buttons must be separately editable');
  find('닫기',buttonDialog).click();
  find('장터 연결 편집',parent()).click();
  const b=document.querySelector('dialog[aria-label="장터 연결 편집"][open]');
  expect(b.querySelectorAll('[data-market-requirement]').length===2&&!find('장터 연결 적용',b).disabled,'Existing authored market states were not inferred');
  expect(b.querySelectorAll('[data-market-preview-role]').length===2,'Preview roles not inferred from actual connections');
  const choose=(slot,id)=>{const select=b.querySelector('[data-market-preview-role="'+slot+'"] select');select.value=id;select.dispatchEvent(new Event('change',{bubbles:true}));};
  choose('preview-buy',clothB);
  expect(find('장터 연결 적용',b).disabled,'Two slots must not bind the same exact button');
  choose('preview-compare',clothA);
  const state=b.querySelector('[data-market-requirement="1"] input');state.value='fold-checked';state.dispatchEvent(new Event('input',{bubbles:true}));
  find('장터 연결 적용',b).click();seedPuzzleScene=true;find('저장').click();
  await wait(()=>sent.content.playback.actions.find(a=>a.type==='memory').params.stateBridge?.requires[1].state==='fold-checked');
  const market=sent.content.playback.actions.find(a=>a.type==='memory').params;
  expect(market.stateBridge.previewRoles[0].propId===clothB&&market.stateBridge.previewRoles[1].propId===clothA&&market.stateBridge.requires[1].propId===clothA&&market.stateBridge.complete.propId===clothB&&market.reactions.filter(r=>r.scene==='market-purchase').every(r=>r.propId===clothB),'Slot replacement must move dialogue, requirements and purchase as one binding');
  expect(market.stateBridge.unlock.propId===clothB&&market.stateBridge.unlock.buttonIndex===1&&market.stateBridge.transaction.price===5&&
    market.stateBridge.complete.state==='purchased'&&!Object.hasOwn(market.scenes[0],'requiredPropStates')&&!Object.hasOwn(market.scenes[1],'required'),
    'Parent must store state conditions, explicit button and transaction without duplicating legacy progression gates');
  expect(!market.props[0].inspection&&market.props[1].inspection.focused.settings.gauge==='hidden'&&market.inspection.focused.settings.gauge==='drawn-strokes',
    'Editing one child changed the other child or the shared preset');
  phase='puzzle scene grouped real state cards';
  const puzzleGroup=()=>document.querySelector('[data-puzzle-scene-frame="memory-stage-test"]');
  await wait(()=>puzzleGroup()?.querySelector('[data-puzzle-item="purchase"]')&&sceneProof);
  const hostFrame=()=>document.querySelector('[data-main-state-id="'+first+'"]');
  expect(puzzleGroup().parentElement===world&&hostFrame().parentElement===world&&
   !hostFrame().contains(puzzleGroup()),'Puzzle scene must be an independent sibling on the canvas');
  expect(puzzleGroup().querySelectorAll('[data-state-id]').length===6&&puzzleGroup().querySelector('[data-state-id="'+sceneProof.reaction+'"]')&&
   !puzzleGroup().querySelector('[data-state-id="'+sceneProof.exit+'"]'),'Region must enclose exactly its real, reachable scene cards');
  expect(document.querySelectorAll('[data-state-id="'+sceneProof.reaction+'"]').length===1,'State was cloned instead of visually nested');
  const externalGroup=document.querySelector('[data-dialogue-group-id="dialogue-'+sceneProof.reaction+'"]');
  const externalDialogue=externalGroup?.closest('[data-dialogue-document]');
  const dialogueWire=()=>document.querySelector('path[data-dialogue-from="'+sceneProof.reaction+'"]:not([display="none"])');
  expect(puzzleGroup().querySelector('[data-puzzle-item="button"]')&&!puzzleGroup().querySelector('[data-market-button-frame],.scene-puzzle-button-board,.scene-puzzle-scene-rack')&&externalDialogue&&externalDialogue.parentElement===world&&
   !puzzleGroup().querySelector('[data-dialogue-document], .scene-prop-frame, .scene-prop-art-frame')&&dialogueWire()?.getTotalLength()>0&&
   getComputedStyle(dialogueWire()).strokeDasharray!=='none','Keep original dialogue and prop frames outside while their reference links remain visible');
  expect(document.querySelector('[data-from="'+sceneProof.origin+'"][data-puzzle-scene-boundary="entry"]')&&
   document.querySelector('[data-from="'+sceneProof.completion+'"][data-puzzle-scene-boundary="exit"]')&&
   document.querySelector('[data-from="'+sceneProof.reaction+'"][data-puzzle-scene-boundary="broken"]'),'External entry, completion and broken cross-boundary wiring must be distinct');
  const isVisibleDependency=path=>path&&getComputedStyle(path).display!=='none'&&getComputedStyle(path).strokeDasharray!=='none'&&
   path.getTotalLength()>0&&!path.hasAttribute('data-puzzle-scene-boundary');
  const propInputs=[...world.querySelectorAll('path[data-market-child],path[data-market-child-buttons],path[data-market-required-prop]')];
  expect(propInputs.length>=6&&propInputs.every(isVisibleDependency),'External prop/button/rub and prerequisite lines must be visible, dashed resource arrows');
  const buttonWires=[...world.querySelectorAll('path[data-market-button-source]')];
  expect(buttonWires.length===2&&buttonWires.every(isVisibleDependency)&&new Set(buttonWires.map(e=>e.dataset.marketButtonTo)).size===2&&
   buttonWires.some(e=>e.dataset.marketButtonProp===sceneProof.primaryProp&&e.dataset.marketButtonTo===sceneProof.reaction)&&
   buttonWires.some(e=>e.dataset.marketButtonProp===sceneProof.alternateProp&&e.dataset.marketButtonTo===sceneProof.secondReaction),
   'Each market button must visibly address its graph-authored response, not the shared entry card');
  const outerRub=world.querySelector('[data-puzzle-frame="market-child:'+sceneProof.primaryProp+'"]');
  expect(outerRub?.parentElement===world&&!puzzleGroup().contains(outerRub)&&
   outerRub.querySelector('[data-puzzle-action="rubbing"]'),'Rubbing is a prop puzzle and must be a movable resource outside the puzzle scene');
  const rubSignal=world.querySelector('path[data-market-property-producer="비비기"]');
  expect(isVisibleDependency(rubSignal)&&rubSignal.dataset.marketPropertySource===sceneProof.primaryProp&&
   rubSignal.dataset.marketPropertyState===sceneProof.condition&&rubSignal.dataset.marketPropertyFrom===sceneProof.entry&&
   rubSignal.dataset.marketPropertyTo===sceneProof.checked,
   'Actual rubbing prerequisite must point to its own authored state trigger');
  const puzzleItem=(kind)=>puzzleGroup().querySelector(':scope > [data-puzzle-item="'+kind+'"]');
  const buttonCard=(propId,index=1)=>puzzleGroup().querySelector(':scope > [data-puzzle-item="button"][data-market-button-prop="'+propId+'"][data-market-button-index="'+index+'"]');
  const gripOf=card=>card.querySelector('[data-puzzle-item-grip]')??card;
  const itemEditor=el=>gripOf(el).click();
  itemEditor(puzzleItem('purchase'));
  const graphMarket=document.querySelector('dialog[aria-label="장터 연결 편집"][open]');
  expect(graphMarket?.textContent.includes('구매가 열리면: 구매 가능'),'Graph mode purchase destination must be inferred from the scene edge');
  find('닫기',graphMarket).click();
  const movableButton=buttonCard(sceneProof.primaryProp),otherButton=buttonCard(sceneProof.alternateProp),
   samePropOtherButton=buttonCard(sceneProof.primaryProp,2);
  const buttonGrip=gripOf(movableButton);
  const ownWire=()=>world.querySelector('path[data-market-button-prop="'+sceneProof.primaryProp+'"]');
  const oldButtonY=movableButton.offsetTop,otherX=left(otherButton),otherY=otherButton.offsetTop,
   samePropPosition=[samePropOtherButton.offsetLeft,samePropOtherButton.offsetTop],
   oldPuzzleX=left(puzzleGroup()),oldWire=ownWire().getAttribute('d');
  expect([movableButton,otherButton,samePropOtherButton,puzzleItem('purchase'),puzzleItem('completion')].every(card=>card?.parentElement===puzzleGroup()),'Each indexed button and market link needs a direct puzzle frame child');
  drag(buttonGrip,18,30);
  expect(movableButton.offsetTop!==oldButtonY&&left(otherButton)===otherX&&otherButton.offsetTop===otherY&&
   samePropOtherButton.offsetLeft===samePropPosition[0]&&samePropOtherButton.offsetTop===samePropPosition[1]&&
   left(puzzleGroup())===oldPuzzleX&&ownWire().getAttribute('d')!==oldWire,
   'Dragging one button must only move that card, even next to another button on the same prop');
  drag(buttonGrip,-9999,-9999);
  expect(movableButton.offsetLeft>=0&&movableButton.offsetTop>=0&&movableButton.offsetTop<oldButtonY,'Button movement must clamp inside the puzzle frame');
  const clampedLeft=movableButton.offsetLeft;
  buttonGrip.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',cancelable:true,bubbles:true}));
  const savedButtonLayout=JSON.parse(localStorage.getItem('ngs.scene.frame-layout.v1:'+JSON.stringify(['binari',id])));
  const movableKey='puzzle-item:memory-stage-test:button:'+sceneProof.primaryProp+'#1';
  const savedButtonX=movableButton.offsetLeft,savedButtonY=movableButton.offsetTop;
  expect(savedButtonX>clampedLeft&&savedButtonLayout[movableKey]?.x===savedButtonX&&savedButtonLayout[movableKey]?.y===savedButtonY,
   'Keyboard moves must persist per puzzle, prop and button index');
  const originalHost=stored.content.mainStates[0],original=originalHost.subStates.find(q=>q.id===sceneProof.reaction);
  const originalOutside=originalHost.subStates.find(q=>q.id===sceneProof.exit);
  const beforePuzzle=left(puzzleGroup()),beforeHost=left(hostFrame()),beforeDialogue=left(externalDialogue);
  const beforePuzzleDragWire=dialogueWire().getAttribute('d');
  drag(puzzleGroup().querySelector('.scene-puzzle-scene-grip'),80,20);
  expect(left(puzzleGroup())===beforePuzzle+80&&left(hostFrame())===beforeHost,'Dragging a puzzle scene should not move its host');
  expect(left(externalDialogue)===beforeDialogue&&dialogueWire().getAttribute('d')!==beforePuzzleDragWire,
   'Independent dialogue frame must stay in place and its arrow follow the moved puzzle');
  const beforeMainDrag=left(puzzleGroup());
  const beforeDialogueArrow=document.querySelector('path[data-dialogue-from="'+sceneProof.reaction+'"]').getAttribute('d');
  drag(hostFrame(),110,36);
  expect(left(hostFrame())===beforeHost+110&&left(puzzleGroup())===beforeMainDrag,'Dragging the host should leave the puzzle frame in place');
  expect(document.querySelector('path[data-dialogue-from="'+sceneProof.reaction+'"]').getAttribute('d')===beforeDialogueArrow,
   'External dialogue reference must not move with the host');
  document.querySelector('[data-state-id="'+sceneProof.reaction+'"]').click();
  expect(inspector.querySelector('[data-scene-trigger-from="'+sceneProof.reaction+'"]'),'Actual cards must still drive the existing inspector');
  seedIndependent=true;find('저장').click();
  await wait(()=>sent.content.mainStates[0].x===originalHost.x+110&&
   sent.content.mainStates[0].subStates.some(q=>q.id===sceneProof.reaction&&q.x===original.x+80-110));
  await wait(()=>find('저장').disabled&&left(hostFrame())===beforeHost+110&&left(puzzleGroup())===beforeMainDrag);
  expect(buttonCard(sceneProof.primaryProp).offsetLeft===savedButtonX&&buttonCard(sceneProof.primaryProp).offsetTop===savedButtonY&&
   !JSON.stringify(sent.content).includes(movableKey),'Readback must preserve button layout without saving it in playback');
  expect(sent.content.mainStates[0].subStates.find(q=>q.id===sceneProof.exit).x===originalOutside.x&&
   !Object.hasOwn(sent.content,'puzzleScenes')&&sent.content.mainStates[0].subTransitions.some(t=>t.from===sceneProof.reaction&&t.to===sceneProof.entry&&t.trigger?.type==='dialogue-complete'),
   'Independent movements must round-trip within real scene geometry and preserve the exact authored signal');
  phase='independent puzzle scene read and edit';
  await wait(()=>puzzleGroup()?.textContent.includes('독립 장터 씬')&&sceneProof.scopeId);
  expect(puzzleGroup().querySelectorAll('[data-state-id]').length===6&&!hostFrame().querySelector('[data-state-id="'+sceneProof.reaction+'"]'),'Wire-independent scene cards should project into one frame only');
  const marketActor=world.querySelector('[data-player-actor-frame="'+sceneProof.actorFrameId+'"]');
  const marketActorLink=world.querySelector('[data-state-player-arrow="'+sceneProof.entry+'"]');
  expect(marketActor?.parentElement===world&&marketActorLink?.getAttribute('d')&&
   !marketActorLink.hasAttribute('display')&&marketActorLink.getAttribute('marker-end'),
   'An authored puzzle-scene actor must visibly link to its external independent actor frame');
  const marketActorPath=marketActorLink.getAttribute('d');
  drag(marketActor.querySelector('.scene-resource-grip'),31,27);
  expect(marketActorPath!==marketActorLink.getAttribute('d'),'Puzzle actor link should follow its external actor frame');
  const connectors=[...world.querySelectorAll('[data-puzzle-scene-projection]')];
  expect(connectors.length===2&&connectors.some(e=>e.dataset.puzzleSceneBoundary==='entry')&&connectors.some(e=>e.dataset.puzzleSceneBoundary==='exit'),
   'Only the two external attachment connectors should be projected');
  document.querySelector('[data-state-id="'+sceneProof.reaction+'"]').click();
  const stateTitle=inspector.querySelector('input');stateTitle.value='독립 씬에서 편집한 대사 상태';stateTitle.dispatchEvent(new Event('change',{bubbles:true}));
  find('퍼즐 서브 상태 추가',inspector).click();
  expect(puzzleGroup().querySelectorAll('[data-state-id]').length===7,'Disconnected puzzle state must remain in its own independent frame');
  find('저장').click();
  await wait(()=>sent.content.puzzleScenes?.[0]?.states.length===7);
  const output=sent.content, scope=output.puzzleScenes[0],external=output.playback.actions.find(a=>a.type==='memory').params;
  const outsideIds=new Set(output.mainStates.flatMap(m=>m.subStates.map(x=>x.id)));
  expect(!scope.states.some(x=>outsideIds.has(x.id))&&outsideIds.has(sceneProof.origin)&&outsideIds.has(sceneProof.exit)&&
    !output.mainStates.flatMap(m=>m.subTransitions).some(e=>!outsideIds.has(e.from)||!outsideIds.has(e.to))&&
    !output.dialogueBindings.some(d=>d.stateId===sceneProof.reaction),
   'Save must not leak independent states, synthetic arrows or dialogue back into host graph');
  expect(scope.states.find(x=>x.id===sceneProof.reaction)?.title==='독립 씬에서 편집한 대사 상태'&&
    scope.dialogueBindings.some(d=>d.stateId===sceneProof.reaction)&&scope.transitions.some(e=>e.from===sceneProof.reaction&&e.to===sceneProof.entry)&&
    external.puzzleSceneId===sceneProof.scopeId&&!Object.hasOwn(external,'props'),
   'Independent edit has to stay in puzzle-scenes, host playback only links');
  phase='reading phase-only puzzle';
  const fixtureTitle=document.querySelector('input[aria-label="조립 이름"]');
  await wait(()=>find('저장').disabled&&!fixtureTitle.disabled);
  seedPhaseReactions=true;
  fixtureTitle.value='단계 반응 검증';fixtureTitle.dispatchEvent(new Event('input',{bubbles:true}));
  find('저장').click();
  await wait(()=>puzzleGroup().querySelector('[data-puzzle-reaction="checked-proof"]'));
  expect(puzzleGroup().querySelector('.scene-puzzle-scene-header').textContent.includes('3개 진행 단계')&&
   puzzleGroup().querySelector('[data-puzzle-completion-port]')?.textContent==='완료 신호','Completion marker must not be counted as a playable stage');
  expect(!puzzleGroup().querySelector('[data-state-id="checked-proof"]')&&
   world.querySelector('path[data-puzzle-reaction-phase="checked-proof"]')&&world.querySelector('path[data-puzzle-reaction-prop="checked-proof"]')&&
   world.querySelector('path[data-dialogue-from="checked-proof"]'),'Reaction must be a non-state with state, prop and dialogue links');
  expect(puzzleGroup().querySelector('[data-puzzle-reaction="dangling-proof"]').closest('[data-puzzle-item]').dataset.broken==='true','Missing prop reaction must flag a broken reference');
  await wait(()=>document.querySelector('[data-dialogue-document="'+docId+'"]'));
  itemEditor(puzzleGroup().querySelector('[data-puzzle-reaction="dangling-proof"]'));
  find('반응 연결 해제',document.querySelector('dialog[open]')).click();
  phase='editing phase-only reaction';
  find('반응 연결 추가',puzzleGroup()).click();
  const dlg=document.querySelector('dialog[open]');
  const edit=(label,value)=>{
   const node=[...dlg.querySelectorAll('label')].find(l=>l.firstChild.nodeValue===label)?.querySelector('input,select');
   expect(node,'Missing reaction field '+label);node.value=value;
   node.dispatchEvent(new Event(node.tagName==='INPUT'?'input':'change',{bubbles:true}));
  };
  edit('반응 이름','사기 미리보기');
  edit('신호','prop-button');
  edit('프랍',sceneProof.primaryProp);
  const bIndex=[...dlg.querySelectorAll('label')].find(l=>l.firstChild.nodeValue==='버튼').querySelector('select').options[1].value;
  edit('버튼',bIndex);edit('프랍 상태 조건 (선택)',sceneProof.condition);
  edit('대사 원본',[docId,1,docId].join('|'));edit('시작 줄','line-1');edit('끝 줄','line-1');
  expect(!find('반응 연결 적용',dlg).disabled,dlg.querySelector('.scene-editor-warning')?.textContent??'Reaction may not save');
  find('반응 연결 적용',dlg).click();
  const created=find('사기 미리보기',puzzleGroup()).closest('[data-puzzle-reaction]').dataset.puzzleReaction;
  expect(world.querySelector('path[data-puzzle-reaction-button="'+created+'"]'),'Indexed button wire was not rendered');
  find('저장').click();
  phase='saving phase-only reaction';
  await wait(()=>sent.content.puzzleScenes?.[0]?.reactions?.some(x=>x.id===created));
  const written=sent.content.puzzleScenes[0],authoredReaction=written.reactions.find(x=>x.id===created);
  expect(written.states.length===4&&written.transitions.length===3&&authoredReaction.stateId===sceneProof.entry&&
   authoredReaction.trigger.buttonIndex===Number(bIndex)&&authoredReaction.trigger.propState===sceneProof.condition&&authoredReaction.dialogue.lines[0].lineId==='line-1'&&
   !written.reactions.some(q=>q.id==='dangling-proof')&&!JSON.stringify(sent.content.playback).includes(created),
   'Reaction authoring must round-trip exact pins without modifying progression or host playback');
  phase='authoring independent indexed button state';
  await wait(()=>find('저장').disabled&&!fixtureTitle.disabled);
  await wait(()=>world.querySelector('path[data-puzzle-reaction-button="'+created+'"]'));
  const setField=(container,label,value)=>{
   const node=[...container.querySelectorAll('label')].find(l=>l.firstChild.nodeValue===label)?.querySelector('input,select');
   expect(node,'Missing button state field '+label);node.value=value;
   node.dispatchEvent(new Event(node.tagName==='INPUT'?'input':'change',{bubbles:true}));
  };
  itemEditor(buttonCard(sceneProof.primaryProp));
  const stateDialog=document.querySelector('dialog[open]');
  const buttonRow=()=>[...stateDialog.querySelectorAll('[data-inspection-button]')].find(r=>r.firstElementChild.textContent==='버튼 #'+bIndex);
  expect(buttonRow(),'Missing original indexed button');
  setField(buttonRow(),'누르면 실행','set-button-state');
  setField(buttonRow(),'버튼의 시작·복귀 상태','ready');
  setField(buttonRow(),'누른 뒤의 버튼 상태','activated');
  setField(buttonRow(),'누른 뒤의 버튼 상태','ready');
  expect(!buttonRow().querySelector('input[required]:invalid')?.validity.valid&&
   [...buttonRow().querySelectorAll('input')].some(i=>i.validity.customError),'Identical start/pressed state must be rejected');
  setField(buttonRow(),'누른 뒤의 버튼 상태','activated');
  expect(stateDialog.querySelectorAll('[data-inspection-button]').length===1,'Opening one indexed card must edit only that button');
  find('퍼즐 단계 적용',stateDialog).click();
  itemEditor(buttonCard(sceneProof.primaryProp,2));
  const closeDialog=document.querySelector('dialog[open]');
  const closeButtonRow=()=>[...closeDialog.querySelectorAll('[data-inspection-button]')].find(r=>r.firstElementChild.textContent==='버튼 #2');
  expect(closeButtonRow()&&closeDialog.querySelectorAll('[data-inspection-button]').length===1,'The second card must open only indexed button #2');
  setField(closeButtonRow(),'누르면 실행','close-detail');
  find('딤드 이벤트 추가',closeButtonRow()).click();
  const closeDimRule=()=>closeButtonRow().querySelector('[data-button-dim-event]');
  setField(closeDimRule(),'이벤트 발생 조건','scene-state-entered');
  setField(closeDimRule(),'시작될 씬 상태',sceneProof.ready);
  find('퍼즐 단계 적용',closeDialog).click();
  expect(buttonCard(sceneProof.primaryProp).dataset.marketButtonOutput==='activated','State output must be shown on the original button index');
  const oldReaction=puzzleGroup().querySelector('[data-puzzle-reaction="'+created+'"]');
  expect(oldReaction.closest('[data-puzzle-item]').dataset.broken==='true','Previously clicked button ref must visibly break when switched to state output');
  itemEditor(oldReaction);
  const stateReaction=document.querySelector('dialog[open]');
  setField(stateReaction,'신호','prop-button-state');
  setField(stateReaction,'버튼',bIndex);
  expect([...stateReaction.querySelectorAll('select')].some(x=>x.value==='activated'),'Available state output was not selected');
  find('반응 연결 적용',stateReaction).click();
  expect(world.querySelector('path[data-puzzle-reaction-button="'+created+'"][data-puzzle-reaction-button-state="activated"]'),
   'Reaction must link to indexed button state output, not a raw button click');
  itemEditor(puzzleItem('purchase'));
  const newBridge=document.querySelector('dialog[open]');
  setField(newBridge,'구매를 요청할 버튼 상태','activated');
  expect(!find('장터 연결 적용',newBridge).disabled,'Purchase output could not be selected');
  find('장터 연결 적용',newBridge).click();
  expect(world.querySelector('path[data-market-purchase-button-state="activated"]'),'Purchase wire must follow selected output');
  expect(world.querySelector('path[data-market-button-dim="dim"][data-market-button-dim-target="'+sceneProof.primaryProp+'#2"][data-market-button-dim-source="'+sceneProof.ready+'"]'),
   'Purchase-ready stage must visibly control the exact close button index');
  find('저장').click();
  phase='saving independent button state';
  await wait(()=>sent.content.puzzleScenes?.[0]?.puzzle.params.stateBridge.unlock.buttonState==='activated');
  const savedScope=sent.content.puzzleScenes[0],savedChild=savedScope.puzzle.params.props.find(x=>x.id===sceneProof.primaryProp);
  const savedButton=savedChild.inspection.buttons.find(b=>b.index===Number(bIndex)),savedReaction=savedScope.reactions.find(x=>x.id===created);
  expect(savedButton.initialState==='ready'&&savedButton.action.type==='set-button-state'&&savedButton.action.stateId==='activated'&&
   savedReaction.trigger.type==='prop-button-state'&&savedReaction.trigger.state==='activated'&&savedReaction.trigger.buttonIndex===Number(bIndex)&&
   !Object.hasOwn(savedReaction.trigger,'propState')&&!JSON.stringify(sent.content.playback).includes('activated'),
   'Button should store its own state, and puzzle scene separately owns both consumers');
  const savedClose=savedChild.inspection.buttons.find(b=>b.index===2);
  expect(savedClose.action.type==='close-detail'&&savedClose.escape&&savedClose.dimEvents.some(rule=>
   rule.targetIndex===2&&rule.when.type==='scene-state-entered'&&rule.when.stateId===sceneProof.ready&&rule.dimmed),
   'Escape must stay on close detail and the ready event must lock that same index');
  await wait(()=>find('저장').disabled&&!fixtureTitle.disabled);
  expect(world.querySelector('path[data-market-purchase-button-state="activated"]')&&
   world.querySelector('path[data-puzzle-reaction-button-state="activated"]'),'Readback lost button state connections');
  phase='independent reaction and market connection placement';
  const reactionCard=id=>puzzleGroup().querySelector(':scope > [data-puzzle-item="reaction"][data-puzzle-reaction="'+id+'"]')??
    puzzleGroup().querySelector('[data-puzzle-reaction="'+id+'"]')?.closest('[data-puzzle-item]');
  const linkedReaction=reactionCard(created),anotherReaction=reactionCard('checked-proof');
  const requirement=puzzleGroup().querySelector(':scope > [data-puzzle-item="requirement"][data-market-requirement-prop="'+sceneProof.primaryProp+'"]');
  const anotherRequirement=puzzleGroup().querySelector(':scope > [data-puzzle-item="requirement"][data-market-requirement-prop="'+sceneProof.alternateProp+'"]');
  const purchaseCard=puzzleItem('purchase'),completedCard=puzzleItem('completion');
  expect([linkedReaction,anotherReaction,requirement,anotherRequirement,purchaseCard,completedCard].every(card=>card?.parentElement===puzzleGroup()),
   'Every reaction, prerequisite, purchase and completion must be a direct puzzle frame child');
  itemEditor(requirement);
  const requirementDialog=document.querySelector('dialog[aria-label="장터 연결 편집"][open]');
  expect(document.activeElement?.closest('[data-market-bridge-field]')?.dataset.marketBridgeField==='requirement:'+sceneProof.primaryProp,
   'Each prerequisite must focus its own field');
  find('닫기',requirementDialog).click();
  itemEditor(completedCard);
  const completionDialog=document.querySelector('dialog[aria-label="장터 연결 편집"][open]');
  expect(document.activeElement?.closest('[data-market-bridge-field]')?.dataset.marketBridgeField==='completion',
   'The completion card must focus the completion action');
  find('닫기',completionDialog).click();
  const reactionEdge=()=>world.querySelector('path[data-puzzle-reaction-button="'+created+'"]');
  const reqEdge=()=>world.querySelector('path[data-market-required-prop="'+sceneProof.primaryProp+'"]');
  const purchaseEdge=()=>world.querySelector('path[data-market-purchase-button-state="activated"]');
  const positions=card=>JSON.stringify([card.offsetLeft,card.offsetTop]);
  const relocate=(card,stationary,wire,label)=>{
   const old=positions(card),stays=positions(stationary),d=wire().getAttribute('d'),owner=left(puzzleGroup());
   drag(gripOf(card),18,22);
   expect(positions(card)!==old&&positions(stationary)===stays&&left(puzzleGroup())===owner&&wire().getAttribute('d')!==d,
    label+' did not move independently with its arrow');
  };
  relocate(linkedReaction,anotherReaction,reactionEdge,'Button reaction');
  relocate(requirement,anotherRequirement,reqEdge,'Prop prerequisite');
  relocate(purchaseCard,completedCard,purchaseEdge,'Purchase input');
  const completeBefore=positions(completedCard),samePurchase=positions(purchaseCard);
  gripOf(completedCard).dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true,cancelable:true}));
  expect(positions(completedCard)!==completeBefore&&positions(purchaseCard)===samePurchase,'Completion output was not independently movable');
  expect(find('저장').disabled,'Layout-only moves must not create a game data edit');
  const persisted=[positions(linkedReaction),positions(requirement),positions(purchaseCard),positions(completedCard)];
  fixtureTitle.value='개별 배치 저장 검증';fixtureTitle.dispatchEvent(new Event('input',{bubbles:true}));
  find('저장').click();
  await wait(()=>sent.content.title==='개별 배치 저장 검증'&&find('저장').disabled&&!fixtureTitle.disabled);
  const freshRequirement=puzzleGroup().querySelector(':scope > [data-puzzle-item="requirement"][data-market-requirement-prop="'+sceneProof.primaryProp+'"]');
  expect(JSON.stringify([positions(reactionCard(created)),positions(freshRequirement),positions(puzzleItem('purchase')),positions(puzzleItem('completion'))])===JSON.stringify(persisted)&&
   !JSON.stringify(sent.content).includes('puzzle-item:'),'Readback must preserve individual positions without persisting layout in authored data');
  phase='world actor frame placement and readback';
  const existingPlayerFrames=JSON.stringify(sent.content.playerActorFrames);
  find('비조작 액터 프레임 추가').click();
  const worldFrame=()=>world.querySelector('[data-world-actor-frame]');
  const worldId=worldFrame()?.dataset.worldActorFrame;
  expect(worldId?.startsWith('world-actor-frame-'),'World Actor must be a distinct frame, not a player binding');
  const npcName=worldFrame().querySelector('input');npcName.value='금례 자리';npcName.dispatchEvent(new Event('change',{bubbles:true}));
  const npcArt=worldFrame().querySelector('select');npcArt.value=playerId;npcArt.dispatchEvent(new Event('change',{bubbles:true}));
  find('맵에 배치',worldFrame()).click();
  const placementDialog=document.querySelector('dialog[aria-label="비조작 액터 맵 배치"][open]');
  const npcMap=placementDialog.querySelector('select');npcMap.value=sent.content.maps[0].id;
  npcMap.dispatchEvent(new Event('change',{bubbles:true}));
  for(const [label,v] of [['비조작 액터 가로 좌표',510],['비조작 액터 세로 좌표',699]]){
   const input=placementDialog.querySelector('input[aria-label="'+label+'"]');
   input.value=v;input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  find('배치 적용',placementDialog).click();
  expect(world.querySelector('[data-world-actor-map="'+worldId+'"]'),'Map connection must be visible');
  find('저장').click();
  await wait(()=>sent.content.worldActorFrames?.[0]?.placement?.y===699&&find('저장').disabled&&!fixtureTitle.disabled);
  expect(sent.content.worldActorFrames[0].actorId===playerId&&sent.content.worldActorFrames[0].title==='금례 자리'&&
   JSON.stringify(sent.content.playerActorFrames)===existingPlayerFrames&&worldFrame().dataset.worldActorFrame===worldId,
   'Same actor asset must roundtrip without changing any player actor link');
  phase='shared puzzle scene authoring';
  const marketGrip=puzzleGroup().querySelector('.scene-puzzle-scene-grip');
  expect(marketGrip.textContent.startsWith('퍼즐 씬 · '),'Market is missing the shared puzzle scene header');
  find('퍼즐 씬 보기').click();
  const focused=puzzleGroup().getBoundingClientRect(),hostCanvas=puzzleGroup().closest('.scene-editor-canvas').getBoundingClientRect();
  expect(Math.abs(focused.left+focused.right-hostCanvas.left-hostCanvas.right)<6,'Shared puzzle navigator did not frame market');
  find('퍼즐 씬 추가').click();
  const createPuzzle=document.querySelector('dialog[aria-label="퍼즐 씬 편집"][open]');
  expect(createPuzzle&&createPuzzle.textContent.includes('새 퍼즐 씬')&&
   createPuzzle.textContent.includes('퍼즐 상태 · 진입')&&createPuzzle.textContent.includes('상태 전이')&&
   createPuzzle.textContent.includes('진입·복귀 연결')&&createPuzzle.textContent.includes('자르기')&&
   !createPuzzle.textContent.includes('장터 상호작용 대사'),'New scene is not scaffolded as an independent editable scope');
  const trigger=[...createPuzzle.querySelectorAll('label')].find(l=>l.firstChild.textContent.trim()==='전이 신호').querySelector('select');
  expect(JSON.parse(trigger.value)[1]==='completed','New puzzle template must wire the initial completion by default');
  find('취소',createPuzzle).click();
  expect(find('저장').disabled&&puzzleGroup(),'Cancelling scene creation should not dirty or remove the market');
  document.querySelector('#result').textContent='PASS';
 }catch(e){document.querySelector('#result').textContent='FAIL '+e.message;}
 </script>`;
 const server=createServer((req,res)=>{
  if(req.url==='/')return res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(html);
  const dest=new URL(req.url,'http://127.0.0.1'),pathname=dest.pathname;
  if(pathname==='/api/story-workspace'&&dest.searchParams.get('view')==='directions'&&dest.searchParams.get('sourceSha256')==='c'.repeat(64))
   return res.writeHead(200,{'content-type':'image/png'}).end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
  if(!/^\/[a-z0-9.-]+\.(?:m?js|css)$/u.test(pathname))return res.writeHead(404).end();
  res.setHeader('content-type',pathname.endsWith('.css')?'text/css':'text/javascript');
  const stream=createReadStream(new URL('../build'+pathname,import.meta.url));stream.on('error',()=>res.end(''));stream.pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const {stdout}=await promisify(execFile)(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,
 '--window-size=1440,900','--dump-dom','--virtual-time-budget=12000','http://127.0.0.1:'+server.address().port+'/'],{timeout:26000,maxBuffer:2*1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/u,stdout.match(/<p id="result">[^<]*<\/p>/u)?.[0]);
});
