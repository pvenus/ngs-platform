import {mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {createNpcOneStopIntake} from './local-npc-one-stop-ui.mjs';
import {npcI2vType,npcI2vSchema,npcI2vDirections,npcI2vSource,npcI2vFps,npcI2vSteps,npcI2vFrameMin,npcI2vFrameMax,npcI2vFrameStep,npcI2vFrameCounts,npcI2vStages,npcI2vSeedMax,npcI2vReferenceInfo,validateNpcI2v} from './npc-i2v-contract.mjs';

// Six bytes fit exactly in a JavaScript integer and avoid modulo bias.
export function randomNpcI2vSeed(crypto=globalThis.crypto){
 return Array.from(crypto.getRandomValues(new Uint8Array(6))).reduce((seed,b)=>seed*256+b,0);
}
export function makeI2vSeedInput(create,previous){
 const seed=create('input');
 let next=randomNpcI2vSeed();
 if(next===previous)next=(next+1)%(npcI2vSeedMax+1);
 seed.type='number';seed.min='0';seed.max=String(npcI2vSeedMax);seed.step='1';seed.required=true;seed.value=String(next);
 return {seed,next};
}
export function i2vGenerationInfo(doc,{referenceLabel,referenceUrl,referenceField='레퍼런스',seed,fps,steps,frameCount,motionPrompt}){
 const node=(tag,cls,text)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
 const info=node('section','npc-i2v-preview-info'),source=node('div','npc-i2v-preview-source'),fields=node('dl');
 if(referenceUrl){const image=node('img');image.src=referenceUrl;image.alt=referenceLabel;source.append(image);}
 for(const [label,value] of [[referenceField,referenceLabel],['시드',seed],['FPS',fps===undefined?undefined:fps+'fps'],['스텝',steps],['프레임',frameCount]]){
  fields.append(node('dt','',label),node('dd','',value==null?'기록 없음':String(value)));
 }
 source.append(fields);
 info.append(source,node('h3','','프롬프트'),node('p','npc-i2v-prompt',motionPrompt??'기록 없음'));
 return info;
}
// Shared FPS, frame slider and step controls. Only NPC derives its initial count from FPS.
export function makeI2vTuning(create,{fps:initialFps=16,steps:initialSteps=4,frameCount=17,followFps=false}={}){
 const fps=create('select'),steps=create('select'),frames=create('input'),display=create('output');
 const option=(name,value)=>{const o=create('option',name);o.value=String(value);return o;};
 fps.append(...npcI2vFps.map(v=>option(v+'fps',v)));
 steps.append(...npcI2vSteps.map(v=>option('×'+v/4,v)));
 fps.value=String(initialFps);steps.value=String(initialSteps);
 frames.type='range';frames.min=String(npcI2vFrameMin);frames.max=String(npcI2vFrameMax);
 frames.step=String(npcI2vFrameStep);frames.value=String(frameCount);frames.setAttribute('aria-label','총 프레임');
 const frameControl=create('span');frameControl.className='npc-i2v-frame-control';frameControl.append(frames,display);
 const show=()=>{display.textContent=frames.value+' 프레임';frames.setAttribute('aria-valuetext',display.textContent);};
 let manual=false;
 frames.addEventListener('input',()=>{manual=true;show();});
 fps.addEventListener('change',()=>{if(followFps&&!manual){frames.value=String(Number(fps.value)+1);show();}});
 show();
 function fill(value){
  fps.value=String(value.fps);steps.value=String(value.steps);frames.value=String(value.frameCount);
  manual=value.frameCount!==value.fps+1;show();
 }
 return {fps,steps,frames,frameControl,fill,read:()=>({fps:Number(fps.value),steps:Number(steps.value),frameCount:Number(frames.value)})};
}
const labels={n:'북',ne:'북동',se:'남동',s:'남',sw:'남서',nw:'북서'};
const variantLabels={original:'원본',quarter:'축소',pixel:'픽셀','sprite-quarter':'축소-스프라이트','sprite-pixel':'픽셀-스프라이트'};
export function npcI2vPortraitChoices(data){
 const groups=new Map();
 for(const row of data.eightWayReferences??[]){
  if(row.id!=='standard-representative'&&npcI2vSource.test(row.id??''))
   groups.set(row.id,{id:row.id,name:row.name??row.id,variants:new Map()});
 }
 for(const row of data.i2vPortraits??data.portraits??[]){
  const [kind,key,direction,stage]=String(row.id??'').split('/');
  const sourceId=row.sourceId??(kind==='portrait-production'?'named-'+key:key);
  if(!['portrait-expansion','portrait-production'].includes(kind)||sourceId==='standard-representative'||!npcI2vSource.test(sourceId)||
     !npcI2vStages.includes(stage)||!npcI2vDirections.includes(direction)||!/^[a-f0-9]{64}$/u.test(row.sha256??''))continue;
  if(!groups.has(sourceId))groups.set(sourceId,{id:sourceId,name:row.portraitName??sourceId,variants:new Map()});
  const group=groups.get(sourceId);
  if(!group.variants.has(stage))group.variants.set(stage,new Map());
  group.variants.get(stage).set(direction,{sourceId,direction,stage,sha256:row.sha256,referencePath:row.referencePath,fits:!(row.width>480||row.height>480)});
 }
 return groups;
}

const previewLoadsAtOnce=3;
function releaseClip(video){
 video.pause();
 if(!video.src)return;
 video.removeAttribute('src');video.load();
}
function clipVideo(node,item,start=true){
 const video=node('video');video.muted=true;video.defaultMuted=true;video.loop=true;video.autoplay=true;video.playsInline=true;
 video.setAttribute('aria-label',item.name);video.preload=start?'auto':'none';
 if(start)video.src=item.url;
 return video;
}
const portraitDescription=item=>item.sourceLabel+' · '+(variantLabels[item.portrait?.stage]??'원본')+' · '+item.directionLabel;
export function openNpcI2vPreview(panel,item,portrait,trigger,onDuplicate){
 const doc=panel.ownerDocument;
 const node=(tag,cls,text)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
 const dialog=node('dialog','npc-i2v-preview-dialog');
 dialog.setAttribute('aria-label',item.name+' 상세 보기');
 const header=node('header','npc-i2v-preview-header'),close=node('button','','닫기');
 close.type='button';close.addEventListener('click',()=>dialog.close());
 const actions=node('div','npc-i2v-preview-actions');let duplicating=false;
 if(onDuplicate){
  const duplicate=node('button','npc-i2v-duplicate','⤒');duplicate.type='button';
  duplicate.title='생성 설정 복제';duplicate.setAttribute('aria-label',duplicate.title);duplicate.setAttribute('aria-haspopup','dialog');
  duplicate.addEventListener('click',()=>{if(!dialog.open)return;duplicating=true;dialog.close();onDuplicate(item,trigger);});
  actions.append(duplicate);
 }
 actions.append(close);header.append(node('h2','',item.name),actions);
 const video=clipVideo(node,item);video.className='npc-i2v-preview-video';
 const info=i2vGenerationInfo(doc,{referenceField:'포트레이트',referenceLabel:portraitDescription(item),referenceUrl:portrait?.url,seed:item.seed,
  fps:item.fps??16,steps:item.steps??4,frameCount:item.frameCount??((item.fps??16)+1),motionPrompt:item.motionPrompt});
 dialog.append(header,video,info);panel.append(dialog);
 dialog.addEventListener('close',()=>{releaseClip(video);dialog.remove();if(!duplicating&&trigger?.isConnected)trigger.focus();},{once:true});
 dialog.showModal();close.focus();
 return dialog;
}
export function npcI2vPreviewPortrait(item,rows=[]){
 const pin=item.portrait;
 if(!pin)return null;
 return rows.find(x=>x.sourceId===pin.sourceId&&x.direction===pin.direction&&x.stage===(pin.stage??'original')&&x.sha256===pin.sha256)??null;
}

export function npcI2vLoadValues(item,groups){
 const {sourceId,direction,stage='original',sha256}=item.portrait??{};
 const pin=groups.get(sourceId)?.variants.get(stage)?.get(direction);
 return {name:item.name??'',motionPrompt:item.motionPrompt??'',seed:Number.isSafeInteger(item.seed)?item.seed:null,
  fps:npcI2vFps.includes(item.fps)?item.fps:16,steps:npcI2vSteps.includes(item.steps)?item.steps:4,
  frameCount:npcI2vFrameCounts.includes(item.frameCount)?item.frameCount:(npcI2vFps.includes(item.fps)?item.fps:16)+1,
  portrait:pin?.fits&&pin.sha256===sha256?{sourceId,direction,stage}:null};
}
export function mountNpcI2v(data,panel,signal,{submit,refresh,remove,onStatus=()=>{}}={}){
 const doc=panel.ownerDocument,abort=new AbortController(),life=AbortSignal.any([abort.signal,signal]);
 const node=(tag,cls,value)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el;};
 const {rows,tools,viewer}=mountCatalogMediaSplit(panel,{kind:'npc-i2v'});
 const gallery=node('div','npc-i2v-grid'),more=node('details','npc-i2v-metadata');
 const summary=node('summary','','프롬프트 및 포트레이트 정보'),metadata=node('div','npc-i2v-grid');
 more.append(summary,metadata);viewer.append(gallery,more);
 const win=doc.defaultView;
 let pageLoad;
 function clearClips(){
  pageLoad?.abort();pageLoad=null;
  for(const video of gallery.querySelectorAll('video'))releaseClip(video);
 }
 function startClips(clips){
  if(!clips.length||life.aborted)return;
  const ctl=new AbortController();pageLoad=ctl;
  const signal=ctl.signal;
  let next=0,inFlight=0,ready=0,failed=0,paint,timer;
  const show=()=>{
   const count=clips.length;
   const done=ready+failed===count;
   onStatus(!done?`미리보기 영상 불러오는 중… ${ready+failed}/${count}`
    :failed?`미리보기 ${failed}개를 불러오지 못했습니다.`:'',done&&failed>0);
  };
  function pump(){
   if(signal.aborted)return;
   while(inFlight<previewLoadsAtOnce&&next<clips.length){
    const {video,item}=clips[next++];inFlight++;
    const complete=event=>{
     video.removeEventListener('loadeddata',complete);video.removeEventListener('error',complete);
     if(signal.aborted)return;
     inFlight--;
     if(event.type==='error')failed++;else ready++;
     show();pump();
    };
    video.addEventListener('loadeddata',complete,{signal});
    video.addEventListener('error',complete,{signal});
    video.preload='auto';video.src=item.url;
   }
  }
  function begin(){
   win.clearTimeout(timer);win.cancelAnimationFrame(paint);
   pump();
  }
  show();
  // Render labels and list controls before issuing any MP4 requests.
  timer=win.setTimeout(begin,80);
  if(!doc.hidden)paint=win.requestAnimationFrame(()=>{paint=win.requestAnimationFrame(begin);});
  signal.addEventListener('abort',()=>{win.clearTimeout(timer);win.cancelAnimationFrame(paint);},{once:true});
 }
 const groups=npcI2vPortraitChoices(data);
 const known=data.i2vAnimations??[];
 let intake=submit?createNpcOneStopIntake(submit,{requestType:npcI2vType}):null;
 let modal,preview,loadDialog,lastSeed;
 function open(initialItem,returnFocus){
  if(modal||!intake)return;
  modal=node('dialog','npc-one-stop-dialog');modal.setAttribute('aria-label','I2V 애니메이션 생성');
  const heading=node('h2','','I2V 애니메이션 생성'),form=node('form');
  const name=node('input'),source=node('select'),variant=node('select'),dir=node('select'),prompt=node('textarea');
  const {seed,next}=makeI2vSeedInput(tag=>node(tag),lastSeed);lastSeed=next;
  name.maxLength=90;name.required=true;source.required=true;variant.required=true;dir.required=true;prompt.required=true;prompt.maxLength=1000;prompt.rows=7;
  const option=(label,value='')=>{const o=node('option','',label);o.value=value;return o;};
  const tuning=makeI2vTuning((tag,text)=>node(tag,'',text),{followFps:true});
  const {fps,steps,frameControl}=tuning;
  source.append(option('포트레이트 선택'),...[...groups.values()].map(g=>{
   const el=option(g.variants.size?g.name:g.name+' (방향 이미지 없음)',g.id);el.disabled=!g.variants.size;return el;
  }));
  const directions=()=>groups.get(source.value)?.variants.get(variant.value);
  const updateDirections=()=>{dir.replaceChildren(option('방향 선택'));const d=directions();
   dir.disabled=!d;if(d)for(const k of npcI2vDirections)if(d.has(k)){
    const fits=d.get(k).fits;
    const o=option(labels[k]+(fits?'':' (480×480 초과)'),k);o.disabled=!fits;dir.append(o);
   }};
  const updateVariants=()=>{variant.replaceChildren(option('이미지 종류 선택'));const g=groups.get(source.value);
   variant.disabled=!g?.variants.size;if(g)for(const k of npcI2vStages)if(g.variants.has(k))variant.append(option(variantLabels[k],k));
   updateDirections();};
  source.addEventListener('change',updateVariants);variant.addEventListener('change',updateDirections);updateVariants();
  const status=node('p','meta');status.setAttribute('role','status');
  const fill=item=>{
   const v=npcI2vLoadValues(item,groups);
   name.value=v.name;prompt.value=v.motionPrompt;tuning.fill(v);
   if(v.seed!==null)seed.value=String(v.seed);
   source.value=v.portrait?.sourceId??'';updateVariants();
   if(v.portrait){variant.value=v.portrait.stage;updateDirections();dir.value=v.portrait.direction;}
   status.textContent=v.portrait?'설정을 불러왔어요. 자유롭게 수정할 수 있어요.':'설정을 불러왔어요. 기존 참조를 찾을 수 없어 포트레이트를 다시 선택해 주세요.';
  };
  const load=node('button','npc-i2v-load','⤓');load.type='button';load.title='기존 애니메이션 설정 불러오기';
  load.setAttribute('aria-label',load.title);load.setAttribute('aria-haspopup','dialog');load.disabled=!known.length;
  load.addEventListener('click',()=>{
   if(loadDialog?.open)return;
   const dialog=node('dialog','npc-one-stop-dialog npc-i2v-load-dialog');loadDialog=dialog;
   dialog.setAttribute('aria-label','기존 애니메이션 설정 불러오기');
   const title=node('h2','','기존 애니메이션 설정 불러오기'), search=node('input'), results=node('ul','npc-i2v-load-list'), back=node('button','','닫기');
   search.type='search';search.placeholder='애니메이션 검색';search.setAttribute('aria-label',search.placeholder);
   back.type='button';back.addEventListener('click',()=>dialog.close());
   const drawList=()=>{
    const items=searchCatalogRoster(known,search.value,['name','sourceLabel']);
    results.replaceChildren(...items.map(item=>{
     const li=node('li'),pick=node('button','',item.name);pick.type='button';
     pick.addEventListener('click',()=>{
      fill(item);
      dialog.close();
     });
     li.append(pick);return li;
    }));
   };
   search.addEventListener('input',drawList);drawList();
   dialog.append(title,search,results,back);panel.append(dialog);
   dialog.addEventListener('close',()=>{dialog.remove();loadDialog=null;if(load.isConnected)load.focus();},{once:true});
   dialog.showModal();search.focus();
  });
  const close=node('button','','닫기'),send=node('button','npc-one-stop-submit','생성 요청');close.type='button';send.type='submit';
  close.addEventListener('click',()=>modal?.close());
  for(const [label,input] of [['애니메이션 이름',name],['포트레이트',source],['이미지 종류',variant],['방향',dir],['FPS',fps],['총 프레임',frameControl],['스텝',steps],['시드',seed],['I2V 프롬프트',prompt]]){
   const field=node('label','prop-form-field',label);field.append(input);form.append(field);
  }
  form.append(status,close,send);const header=node('header','npc-i2v-preview-header');header.append(heading,load);modal.append(header,form);panel.append(modal);
  modal.addEventListener('close',()=>{modal?.remove();modal=null;if(returnFocus?.isConnected)returnFocus.focus();},{once:true});
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(send.disabled)return;
   try{
    const pin=directions()?.get(dir.value);
    const portrait=pin&&{referencePath:pin.referencePath,sha256:pin.sha256};
    if(!pin?.fits||!npcI2vReferenceInfo(portrait?.referencePath,data.npc.id))throw Error('NGS_NPC_I2V_PAYLOAD_INVALID');
    const payload=validateNpcI2v({schemaVersion:npcI2vSchema,projectId:'binari',npcId:data.npc.id,name:name.value.trim(),portrait,motionPrompt:prompt.value.trim(),seed:seed.valueAsNumber,...tuning.read()});
    send.disabled=true;const v=await intake.send(()=>payload);
    if(v){status.textContent='생성 요청을 접수했어요. 게시되면 갱신으로 확인할 수 있어요.';send.textContent='접수 완료';intake=createNpcOneStopIntake(submit,{requestType:npcI2vType});}
    else send.disabled=false;
   }catch(err){send.disabled=false;status.textContent=err?.message==='NGS_NPC_I2V_PAYLOAD_INVALID'?'이름, 방향, 시드, 프롬프트를 확인해 주세요.':'요청을 확인하지 못했어요. 같은 요청으로 다시 시도할 수 있어요.';}
  });
  if(initialItem)fill(initialItem);
  modal.showModal();
  if(initialItem)name.focus();
 }
 const available=[...groups.values()].some(g=>g.variants.size);
 const add=node('button','','+');add.type='button';add.disabled=!intake||!available;
 add.title=available?'I2V 애니메이션 추가':'생성된 방향 포트레이트가 필요해요.';
 add.addEventListener('click',()=>open(),{signal:life});
 const layout=mountCatalogRosterLayout({items:rows,tools,signal:life,modalOwner:panel,onChange:draw,
  create:()=>add,createLabel:'I2V 애니메이션 생성',refresh,searchLabel:'I2V 애니메이션 검색',searchId:'npc-i2v-search',
  searchKey:'ngs:npc-i2v-search:'+data.npc.id,deleteItem:remove,canDelete:row=>Boolean(row.expected),confirmDelete:true});
 function draw(){
  clearClips();
  onStatus('');
  const clips=[];
  const list=layout.page(searchCatalogRoster(known,layout.query,['name','motionPrompt','sourceLabel','directionLabel']));
  gallery.replaceChildren();metadata.replaceChildren();
  layout.replace(list.length?list.map(item=>{
   const anchor='npc-i2v-'+item.id;
   const {entry,link}=layout.row({id:item.id,title:item.name,subtitle:item.directionLabel,href:'#'+anchor,expected:item});
   const card=node('article','npc-i2v-card');card.id=anchor;
   const video=clipVideo(node,item,false),detail=node('button','npc-i2v-open-detail');
   clips.push({video,item});
   if(item.width&&item.height)video.style.aspectRatio=item.width+' / '+item.height;
   detail.type='button';detail.setAttribute('aria-label',item.name+' 상세 보기');detail.setAttribute('aria-haspopup','dialog');
   detail.append(video,node('strong','',item.name));card.append(detail);gallery.append(card);
   const openDetail=trigger=>{
    if(preview?.open)return;
    preview=openNpcI2vPreview(panel,item,npcI2vPreviewPortrait(item,data.i2vPortraits),trigger,intake?open:undefined);
    preview.addEventListener('close',()=>{preview=null;},{once:true});
   };
   detail.addEventListener('click',()=>openDetail(detail));
   link.setAttribute('aria-haspopup','dialog');
   link.addEventListener('click',e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();openDetail(link);});
   const info=node('article','npc-i2v-card');
   info.append(node('strong','',item.name),node('p','meta',portraitDescription(item)));
   if(Number.isSafeInteger(item.seed))info.append(node('p','meta','시드 '+item.seed));
   info.append(node('p','npc-i2v-prompt',item.motionPrompt));
   metadata.append(info);
   return entry;
  }):[node('li','meta',layout.query.trim()?'검색 결과가 없습니다.':'게시된 I2V 애니메이션이 없습니다.')]);
  more.hidden=!list.length;
  startClips(clips);
 }
 function dispose(){
  clearClips();loadDialog?.close();modal?.remove();
  if(preview){const video=preview.querySelector('video');if(video)releaseClip(video);preview.close();}
 }
 life.addEventListener('abort',dispose,{once:true});
 draw();
 return ()=>abort.abort();
}
