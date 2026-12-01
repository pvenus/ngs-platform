import {mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {createNpcOneStopIntake} from './local-npc-one-stop-ui.mjs';
import {npcI2vType,npcI2vSchema,npcI2vDirections,npcI2vSource,npcI2vStages,npcI2vSeedMax,validateNpcI2v} from './npc-i2v-contract.mjs';

// Six bytes fit exactly in a JavaScript integer and avoid modulo bias.
export function randomNpcI2vSeed(crypto=globalThis.crypto){
 return Array.from(crypto.getRandomValues(new Uint8Array(6))).reduce((seed,b)=>seed*256+b,0);
}
const labels={n:'북',ne:'북동',se:'남동',s:'남',sw:'남서',nw:'북서'};
const variantLabels={original:'원본',quarter:'축소',pixel:'픽셀'};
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
  group.variants.get(stage).set(direction,{sourceId,direction,stage,sha256:row.sha256});
 }
 return groups;
}

export function mountNpcI2v(data,panel,signal,{submit,refresh,remove}={}){
 const doc=panel.ownerDocument,abort=new AbortController(),life=AbortSignal.any([abort.signal,signal]);
 const node=(tag,cls,value)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el;};
 const {rows,tools,viewer}=mountCatalogMediaSplit(panel,{kind:'npc-i2v'});
 const gallery=node('div','npc-i2v-grid'),more=node('details','npc-i2v-metadata');
 const summary=node('summary','','프롬프트 및 포트레이트 정보'),metadata=node('div','npc-i2v-grid');
 more.append(summary,metadata);viewer.append(gallery,more);
 const groups=npcI2vPortraitChoices(data);
 const known=data.i2vAnimations??[];
 let intake=submit?createNpcOneStopIntake(submit,{requestType:npcI2vType}):null;
 let modal,lastSeed;
 function open(){
  if(modal)return;
  modal=node('dialog','npc-one-stop-dialog');modal.setAttribute('aria-label','I2V 애니메이션 생성');
  const heading=node('h2','','I2V 애니메이션 생성'),form=node('form');
  const name=node('input'),source=node('select'),variant=node('select'),dir=node('select'),prompt=node('textarea'),seed=node('input');
  let next=randomNpcI2vSeed();
  if(next===lastSeed)next=(next+1)%(npcI2vSeedMax+1);
  lastSeed=next;seed.type='number';seed.min='0';seed.max=String(npcI2vSeedMax);seed.step='1';seed.required=true;seed.value=String(next);
  name.maxLength=90;name.required=true;source.required=true;variant.required=true;dir.required=true;prompt.required=true;prompt.maxLength=1000;prompt.rows=7;
  const option=(label,value='')=>{const o=node('option','',label);o.value=value;return o;};
  source.append(option('포트레이트 선택'),...[...groups.values()].map(g=>{
   const el=option(g.variants.size?g.name:g.name+' (방향 이미지 없음)',g.id);el.disabled=!g.variants.size;return el;
  }));
  const directions=()=>groups.get(source.value)?.variants.get(variant.value);
  const updateDirections=()=>{dir.replaceChildren(option('방향 선택'));const d=directions();
   dir.disabled=!d;if(d)for(const k of npcI2vDirections)if(d.has(k))dir.append(option(labels[k],k));};
  const updateVariants=()=>{variant.replaceChildren(option('이미지 종류 선택'));const g=groups.get(source.value);
   variant.disabled=!g?.variants.size;if(g)for(const k of npcI2vStages)if(g.variants.has(k))variant.append(option(variantLabels[k],k));
   updateDirections();};
  source.addEventListener('change',updateVariants);variant.addEventListener('change',updateDirections);updateVariants();
  const status=node('p','meta');status.setAttribute('role','status');
  const close=node('button','','닫기'),send=node('button','npc-one-stop-submit','생성 요청');close.type='button';send.type='submit';
  close.addEventListener('click',()=>modal?.close());
  for(const [label,input] of [['애니메이션 이름',name],['포트레이트',source],['이미지 종류',variant],['방향',dir],['시드',seed],['I2V 프롬프트',prompt]]){
   const field=node('label','prop-form-field',label);field.append(input);form.append(field);
  }
  form.append(status,close,send);modal.append(heading,form);panel.append(modal);
  modal.addEventListener('close',()=>{modal?.remove();modal=null;},{once:true});
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(send.disabled)return;
   try{
    const payload=validateNpcI2v({schemaVersion:npcI2vSchema,projectId:'binari',npcId:data.npc.id,name:name.value.trim(),portrait:directions()?.get(dir.value),motionPrompt:prompt.value.trim(),seed:seed.valueAsNumber});
    send.disabled=true;const v=await intake.send(()=>payload);
    if(v){status.textContent='생성 요청을 접수했어요. 게시되면 갱신으로 확인할 수 있어요.';send.textContent='접수 완료';intake=createNpcOneStopIntake(submit,{requestType:npcI2vType});}
    else send.disabled=false;
   }catch(err){send.disabled=false;status.textContent=err?.message==='NGS_NPC_I2V_PAYLOAD_INVALID'?'이름, 방향, 시드, 프롬프트를 확인해 주세요.':'요청을 확인하지 못했어요. 같은 요청으로 다시 시도할 수 있어요.';}
  });
  modal.showModal();
 }
 const available=[...groups.values()].some(g=>g.variants.size);
 const add=node('button','','+');add.type='button';add.disabled=!intake||!available;
 add.title=available?'I2V 애니메이션 추가':'생성된 방향 포트레이트가 필요해요.';
 add.addEventListener('click',open,{signal:life});
 const layout=mountCatalogRosterLayout({items:rows,tools,signal:life,modalOwner:panel,onChange:draw,
  create:()=>add,createLabel:'I2V 애니메이션 생성',refresh,searchLabel:'I2V 애니메이션 검색',searchId:'npc-i2v-search',
  searchKey:'ngs:npc-i2v-search:'+data.npc.id,deleteItem:remove,canDelete:row=>Boolean(row.expected),confirmDelete:true});
 function draw(){
  for(const video of gallery.querySelectorAll('video'))video.pause();
  const list=layout.page(searchCatalogRoster(known,layout.query,['name','motionPrompt','sourceLabel','directionLabel']));
  gallery.replaceChildren();metadata.replaceChildren();
  layout.replace(list.length?list.map(item=>{
   const anchor='npc-i2v-'+item.id;
   const {entry}=layout.row({id:item.id,title:item.name,subtitle:item.directionLabel,href:'#'+anchor,expected:item});
   const card=node('article','npc-i2v-card');card.id=anchor;
   const video=node('video');video.src=item.url;video.muted=true;video.defaultMuted=true;video.loop=true;video.autoplay=true;video.playsInline=true;
   video.setAttribute('aria-label',item.name);video.preload='auto';
   card.append(video,node('strong','',item.name));gallery.append(card);
   const info=node('article','npc-i2v-card');
   info.append(node('strong','',item.name),node('p','meta',item.sourceLabel+' · '+(variantLabels[item.portrait?.stage]??'원본')+' · '+item.directionLabel));
   if(Number.isSafeInteger(item.seed))info.append(node('p','meta','시드 '+item.seed));
   info.append(node('p','npc-i2v-prompt',item.motionPrompt));
   metadata.append(info);
   return entry;
  }):[node('li','meta',layout.query.trim()?'검색 결과가 없습니다.':'게시된 I2V 애니메이션이 없습니다.')]);
  more.hidden=!list.length;
 }
 draw();
 return ()=>{abort.abort();modal?.remove();for(const v of gallery.querySelectorAll('video')){v.pause();v.removeAttribute('src');v.load();}};
}
