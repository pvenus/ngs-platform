import {npcImageDesignButton,renderNpcDesignOriginal,renderNpcDesignVariants,npcPortraitSourceRows} from './npc-image-design-ui.mjs';
import {npcImageDesignType,npcImageDesignSchema,validNpcImageDesign} from './npc-image-design-contract.mjs';
import {mountNpcSpritesheet} from './npc-spritesheet-ui.mjs';
import {mountNpcI2v} from './npc-i2v-ui.mjs';
import {createImageFramePresenter} from './animation-frame-player.mjs';
import {eightWayPortraitAction,directionRepairAction} from './named-portrait-ui.mjs';
import {createCatalogRosterRow,mountCatalogMediaSplit,mountCatalogRosterLayout,mountCategoryRosterToolbar,styleCategoryCreate,setCatalogRosterCurrent,paginateCatalogRoster,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {createNpcPlanningEditor,editableNpcPlanningDocument,npcPlanningSelection,renderNpcPlanningDocument} from './local-npc-planning-ui.mjs';
import {mountDesignRecommendation} from './design-recommendation-ui.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {createNpcOneStopIntake,newNpcBasicRequest,npcBasicFieldDefinitions,npcBasicFormVersion,readOneStopMotionPresets} from './local-npc-one-stop-ui.mjs';
import {animationGenerateType,animationRegenerateType,motionSelectionOf,npcAnimationNamedRequest,npcAnimationRegenerateRequest,
 npcBasicSchema,npcPublishedMotionLabel,validNpcAnimationTarget,portraitRegenerateType,portraitRegenerateSchema,validNpcPortraitRegeneration} from './npc-motion-selection.mjs';

/* Only the typed NPC read model is used here; no generic files or legacy transport. */
function nodeOf(tag,className,text){
 const node=document.createElement(tag);
 if(className)node.className=className;
 if(text!==undefined)node.textContent=text;
 return node;
}
function navigation(values){
 const params=new URLSearchParams();
 for(const [key,value] of Object.entries(values))if(value)params.set(key,value);
 return params.size?'/?'+params:'/';
}

const npcPanels=[['original','원본'],['variants','변형 이미지'],['portraits','포트레이트'],['six','6방향 포트레이트'],['traits','성향'],['planning','기획'],['animations','V2V'],['i2v','I2V'],['spritesheet','SpriteSheet']];
const npcStates={active:'활성',approved:'승인',draft:'초안',published:'게시',archived:'보관',retired:'보관'};
const npcKinds={player:'플레이어',npc:'NPC',combat:'전투',noncombat:'비전투',nonCombat:'비전투',support:'조연'};
const directions={n:'북',ne:'북동',e:'동',se:'남동',s:'남',sw:'남서',w:'서',nw:'북서'};
const npcFieldLabels={name:'이름',kind:'유형',role:'역할',status:'상태',chapters:'등장 챕터',
 summary:'핵심 요약',publicFace:'겉으로 드러나는 모습',actualTruth:'실제 모습',arc:'변화',behavior:'행동',
 belief:'신념',desire:'욕구',fear:'두려움',relationships:'인물 관계',traits:'성향',values:'가치관',
 voice:'말투',numericProfile:'수치 프로필',openQuestions:'열린 질문',title:'제목',purpose:'목적',description:'설명',
 label:'이름',notes:'참고',text:'내용',overview:'개요',background:'배경',personality:'성격',
 content:'내용',body:'본문',value:'내용',goal:'목표',rule:'규칙',motivation:'동기',appearance:'외형',
 action:'행동 성향',cognition:'사고 성향',inner:'내면',relations:'관계 성향',context:'맥락',groups:'수치 기준',
 rules:'판단 규칙',reviewStatus:'검토 상태',version:'버전',score:'점수',reason:'근거',target:'대상'};
const npcInfoKeys=['role','kind','status','chapters','summary','publicFace','actualTruth','desire','fear',
 'values','belief','behavior','voice','relationships','arc','traits','numericProfile','openQuestions'];
const present=value=>value!==undefined&&value!==null&&(typeof value!=='string'||!!value.trim())
 &&(typeof value!=='object'||Object.keys(value).length>0);
function hierarchyLabel(id,kind){
 const match=String(id).match(/(?:^|[.])(?:act|chapter)0*(\d+)$/i);
 return match?kind+' '+Number(match[1]):id;
}
function fieldLabel(key){return npcFieldLabels[key]??String(key).replace(/[_-]+/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2');}
function npcAsset(value){
 if(typeof value!=='string'||!value.startsWith('/api/npc-workspace?'))return null;
 try{const url=new URL(value,location.origin);return url.origin===location.origin&&url.pathname==='/api/npc-workspace'?url.pathname+url.search:null;}
 catch{return null;}
}
function inlineText(parent,text){
 const pattern=/(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\([^\s)]+\))/g;
 let offset=0;
 for(const part of text.matchAll(pattern)){
  parent.append(document.createTextNode(text.slice(offset,part.index)));
  parent.append(part[2]?nodeOf('strong','',part[2]):part[3]?nodeOf('code','',part[3]):document.createTextNode(part[4]));
  offset=part.index+part[0].length;
 }
 parent.append(document.createTextNode(text.slice(offset)));
}
function authoredText(value){
 const fragment=document.createDocumentFragment(),lines=value.replace(/\r\n?/g,'\n').split('\n');
 let prose=[],list=null,code=null;
 const flush=()=>{
  if(!prose.length)return;
  const p=nodeOf('p');inlineText(p,prose.join('\n'));fragment.append(p);prose=[];
 };
 for(const line of lines){
  if(/^\s*```/.test(line)){
   flush();list=null;
   if(code){fragment.append(nodeOf('div','npc-authored-code',code.join('\n')));code=null;}else code=[];
   continue;
  }
  if(code){code.push(line);continue;}
  const title=/^\s{0,3}#{1,6}\s+(.+)$/.exec(line);
  const bullet=/^\s*(?:(\d+)[.)]|[-+*])\s+(.+)$/.exec(line);
  const quote=/^\s*>\s?(.*)$/.exec(line);
  if(bullet){
   flush();
   const tag=bullet[1]?'ol':'ul';
   if(list?.localName!==tag){list=nodeOf(tag,'npc-authored-list');fragment.append(list);}
   const item=nodeOf('li');inlineText(item,bullet[2]);list.append(item);continue;
  }
  list=null;
  if(title||quote){
   flush();
   const block=nodeOf(title?'h5':'blockquote');inlineText(block,(title??quote)[1]);fragment.append(block);
  }else if(!line.trim()){flush();}
  else prose.push(line);
 }
 flush();
 if(code?.length)fragment.append(nodeOf('div','npc-authored-code',code.join('\n')));
 return fragment;
}
function authoredValue(value,depth=0){
 if(depth>=6)return nodeOf('p','meta','중첩된 내용은 이 보기에서 펼칠 수 없습니다.');
 if(typeof value==='string')return authoredText(value);
 if(typeof value==='number'||typeof value==='boolean')return nodeOf('p','',typeof value==='boolean'?(value?'예':'아니요'):String(value));
 if(Array.isArray(value)){
  const list=nodeOf('ul','npc-authored-list');
  for(const entry of value.slice(0,180).filter(present)){const item=nodeOf('li');item.append(authoredValue(entry,depth+1));list.append(item);}
  return list;
 }
 const fields=nodeOf('dl','npc-authored-fields');
 for(const [key,entry] of Object.entries(value??{}).slice(0,180)){
  if(!present(entry)||['id','schemaVersion','sourceRefs','assetId','sha256','url'].includes(key))continue;
  const data=nodeOf('dd'),field=nodeOf('div');
  data.append(authoredValue(entry,depth+1));field.append(nodeOf('dt','',fieldLabel(key)),data);fields.append(field);
 }
 return fields;
}

const portraitDiamond=Object.freeze(['n','nw','ne','center','sw','se','s']);
export const npcPortraitCompass=Object.freeze(['nw','n','ne','w','center','e','sw','s','se']);
const portraitReferenceLabels={portrait:'원본',quarter:'원본 축소','pixel-source':'픽셀 처리용 원본',pixel:'픽셀 후처리','sprite-quarter':'축소-스프라이트','sprite-pixel':'픽셀-스프라이트'};
const portraitPoseLabels={representative:'대표',idle:'아이들',combat:'전투'};
const portraitOrder=['representative','idle','combat'];
const portraitReferenceOrder=['portrait','quarter','pixel-source','pixel','sprite-quarter','sprite-pixel'];

export function groupNpcPortraits(assets,{keepRepresentativeFormats=false}={}){
 const folders=new Map();
 for(const asset of assets??[]){
  const pose=asset?.posePreset,reference=asset?.referenceType;
  const direction=asset?.direction===undefined?'center':asset.direction;
  if(typeof pose!=='string'||!pose||!portraitReferenceOrder.includes(reference)
      ||!npcPortraitCompass.includes(direction))continue;
  if(!folders.has(pose))folders.set(pose,new Map());
  const refs=folders.get(pose);
  if(!refs.has(reference))refs.set(reference,new Map());
  const cells=refs.get(reference);
  if(!cells.has(direction)||asset.expansion===true)cells.set(direction,asset);
 }
 const order=[...portraitOrder.filter(key=>folders.has(key)),...[...folders.keys()].filter(key=>!portraitOrder.includes(key))];
 return order.map(pose=>{
  const original=folders.get(pose),name=original.get('portrait')?.get('center')?.portraitName,references=portraitReferenceOrder.filter(ref=>original.has(ref))
   .map(ref=>({type:ref,cells:original.get(ref)}));
  const visible=pose==='representative'&&!keepRepresentativeFormats?references.filter(ref=>ref.type==='portrait'):references;
  const production=visible.some(ref=>[...ref.cells.values()].some(asset=>asset.production));
  const pixel=visible.find(ref=>ref.type==='pixel');
  const raw=visible.find(ref=>ref.type==='portrait');
  return {pose,...(name?{name}:{}),defaultReference:pose==='representative'||production?'portrait':(pixel??raw??visible[0]).type,
          references:visible,production,pixelAvailable:pose!=='representative'&&Boolean(pixel)};

 });
}

let mediaPreviewSequence=0;
function enlargeButton(label,image){
 const trigger=nodeOf('button','npc-media-enlarge-trigger');
 trigger.type='button';trigger.setAttribute('aria-label',label+' 확대');
 trigger.setAttribute('aria-haspopup','dialog');trigger.append(image);
 return trigger;
}
function openMediaPreview(owner,trigger,image,{label,kind,pixel=false,toolbar,onClose}){
 const origin=image.parentNode;
 if(!origin||trigger.isConnected===false)return null;
 const dialog=nodeOf('dialog','npc-media-enlarge');
 dialog.dataset.kind=kind;if(pixel)dialog.dataset.pixel='true';
 const title=nodeOf('h3','',label),closeButton=nodeOf('button','npc-media-enlarge-close','닫기');
 title.id='npc-media-enlarge-title-'+ ++mediaPreviewSequence;
 dialog.setAttribute('aria-labelledby',title.id);
 closeButton.type='button';closeButton.setAttribute('autofocus','');
 const header=nodeOf('header');header.append(title,closeButton);dialog.append(header);
 const stage=nodeOf('div','npc-media-enlarge-stage'),note=nodeOf('p','meta');note.hidden=true;
 stage.append(note);dialog.append(stage);
 if(toolbar)dialog.append(toolbar);
 let ended=false;
 function finish(restoreFocus){
  if(ended)return;
  ended=true;
  // The same image node (and URL) returns to its original button.
  if(dialog.open)dialog.close();
  if(origin.isConnected!==false&&image.parentNode===stage)origin.append(image);
  dialog.remove();onClose?.();
  if(restoreFocus&&trigger.isConnected!==false)trigger.focus({preventScroll:true});
 }
 function close({restoreFocus=true}={}){
  finish(restoreFocus);
 }
 closeButton.addEventListener('click',()=>close());
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 dialog.addEventListener('close',()=>finish(true));
 dialog.addEventListener('click',event=>{
  if(event.target!==dialog)return;
  const box=dialog.getBoundingClientRect();
  if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)close();
 });
 owner.append(dialog);stage.append(image);
 try{dialog.showModal();closeButton.focus({preventScroll:true});}
 catch{finish(true);return null;}
 return {dialog,image,note,close};
}

export function scopedPortraitAction(data,owner,submit,intakes,poses){
 const npcId=data.npc.id;
 if(!validNpcAnimationTarget(npcId))return null;
 const button=nodeOf('button','npc-portrait-scoped-trigger','추가·재생성');
 button.type='button';button.setAttribute('aria-haspopup','dialog');
 button.setAttribute('aria-label','아이들·전투 포트레이트 추가 또는 재생성');
 let dialog=null,close=()=>{};
 button.addEventListener('click',()=>{
  if(dialog)return;
  const intake=intakes.get(npcId)??createNpcOneStopIntake(submit,{requestType:portraitRegenerateType});
  intakes.set(npcId,intake);
  dialog=nodeOf('dialog','npc-one-stop-dialog');
  const title=nodeOf('h3','','포트레이트 추가·재생성'),form=nodeOf('form','one-stop-intake');
  const notice=nodeOf('p','meta');notice.setAttribute('role','status');
  const pose=nodeOf('select'),scope=nodeOf('select'),intent=nodeOf('textarea');
  pose.setAttribute('aria-label','포트레이트 포즈');scope.setAttribute('aria-label','생성 범위');
  intent.setAttribute('aria-label','수정 요청');intent.placeholder='바꾸려는 내용을 입력하세요 (선택)';intent.maxLength=3500;
  function option(select,value,label){const option=nodeOf('option','',label);option.value=value;select.append(option);return option;}
  option(pose,'idle','아이들');option(pose,'combat','전투');
  option(scope,'reference-and-directions','기준 원본 + 6방향');const directionOnly=option(scope,'directions','6방향만');
  pose.value=poses.get(npcId)==='combat'?'combat':'idle';scope.value='reference-and-directions';
  const explain=nodeOf('p','meta'),send=nodeOf('button','npc-one-stop-submit','생성 요청'),cancel=nodeOf('button','','닫기');
  send.type='submit';cancel.type='button';
  let pending=false;
  function available(){
   directionOnly.disabled=!(data.portraits??[]).some(p=>p.posePreset===pose.value&&p.referenceType==='portrait'&&(p.direction??'center')==='center');
   if(directionOnly.disabled&&scope.value==='directions')scope.value='reference-and-directions';
   explain.textContent=directionOnly.disabled?'원본이 아직 없어 기준 원본과 6방향을 함께 생성합니다.':scope.value==='directions'
    ?'기준 원본을 그대로 두고 6방향만 바꿉니다.':'기준 원본을 새로 만들고 그 원본으로 6방향도 바꿉니다.';
  }
  function controls(){
   pose.disabled=scope.disabled=intent.disabled=pending||intake.waitingConfirmation||intake.accepted;
   send.disabled=pending||intake.accepted;
   send.textContent=intake.waitingConfirmation?'접수 다시 확인':'생성 요청';
  }
  pose.addEventListener('change',available);scope.addEventListener('change',available);available();controls();
  form.append(nodeOf('p','meta','대표 포트레이트와 다른 포즈는 그대로 유지합니다.'),pose,scope,explain,intent,send,cancel,notice);
  dialog.append(title,form);dialog.setAttribute('aria-label',title.textContent);owner.append(dialog);dialog.showModal();
  const opened=dialog;
  close=()=>{if(dialog!==opened)return;dialog=null;opened.close();opened.remove();if(!intake.waitingConfirmation)intakes.delete(npcId);};
  cancel.addEventListener('click',close);opened.addEventListener('cancel',e=>{e.preventDefault();close();});
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(pending||intake.accepted)return;
   const payload={schemaVersion:portraitRegenerateSchema,projectId:'binari',npcId,posePreset:pose.value,scope:scope.value,intent:intent.value.trim()};
   if(!intake.waitingConfirmation&&(!validNpcPortraitRegeneration(payload)||(directionOnly.disabled&&payload.scope==='directions'))){notice.textContent='포즈와 생성 범위를 다시 확인해 주세요.';return;}
   pending=true;controls();
   try{const receipt=await intake.send(()=>payload);if(dialog===opened&&receipt)notice.textContent='포트레이트 생성 요청을 접수했습니다.';}
   catch(error){if(dialog===opened)notice.textContent=error.definitive?'요청을 접수하지 못했습니다: '+error.message:'접수 응답을 확인하지 못했습니다. 같은 접수를 다시 확인해 주세요.';}
   finally{pending=false;if(dialog===opened)controls();else if(!intake.waitingConfirmation)intakes.delete(npcId);}
  });
 });
 return {button,close:()=>close()};
}

export function renderNpcPortraitPanel(data,panel,{variants=new Map(),poses=new Map(),portraitActions=null,originalOnly=false,
 deletePortrait,refresh,signal,repairPortrait,detailOnly=false,display='all'}={}){
 const assets=(data.portraits??[]).filter(asset=>npcAsset(asset.url)&&(!originalOnly||asset.referenceType==='portrait'||asset.production===true));
 const sixNames=['n','ne','se','s','sw','nw'];
 const eligible=new Set(assets.filter(a=>sixNames.includes(a.direction)).map(a=>a.posePreset));
 const directionOrder=display==='six'?portraitDiamond.filter(d=>d==='center'||sixNames.includes(d)):portraitDiamond;
 const exactSha=asset=>{try{return new URL(asset.url,document.baseURI).searchParams.get('sha256');}catch{return null;}};
 const legacyAlias=data.npc.id.startsWith('npc.design-')?
  exactSha(assets.find(asset=>asset.posePreset==='representative'&&asset.referenceType==='portrait')):null;
 const folders=groupNpcPortraits(assets.filter(asset=>{
  if(display==='center')return (!asset.direction||asset.direction==='center')&&asset.referenceType==='portrait'&&!asset.expansion&&
   !(legacyAlias&&asset.posePreset.startsWith('named-design-')&&exactSha(asset)===legacyAlias);
  if(display==='six')return eligible.has(asset.posePreset)&&(!asset.direction||asset.direction==='center'||sixNames.includes(asset.direction));
  return true;
 }),{keepRepresentativeFormats:display==='six'});
 const controller=new AbortController();
 const life=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
 const {rows,tools,viewer}=detailOnly?{viewer:panel}:mountCatalogMediaSplit(panel,{kind:'npc-portraits'});
 const activePanel=nodeOf('div','npc-portrait-pose-panel');
 activePanel.id='npc-portrait-pose-panel';activePanel.setAttribute('role','region');activePanel.tabIndex=0;
 viewer.append(activePanel);
 const removals=new Map();
 for(const {id:sourceId,sha256} of data.eightWayReferences??[]){
  if(typeof sourceId!=='string'||!/^(?:standard-(?:idle|combat)|named-[a-z0-9][a-z0-9_-]{0,47})$/u.test(sourceId)
     ||typeof sha256!=='string'||!/^[a-f0-9]{64}$/u.test(sha256))continue;
  removals.set(sourceId.startsWith('standard-')?sourceId.slice(9):sourceId,{sourceId,sourceSha256:sha256});
 }
 const links=new Map();
 const choices=folders.map(folder=>({...folder,id:folder.pose,title:folder.name??portraitPoseLabels[folder.pose]??folder.pose}));
 let current=choices.find(row=>row.pose===poses.get(data.npc.id))?.pose??
  choices.find(row=>row.pose==='representative')?.pose??choices[0]?.pose,preview=null;
 const closePreview=()=>preview?.close({restoreFocus:false});
 const layout=detailOnly?null:mountCatalogRosterLayout({
  items:rows,tools,modalOwner:panel,signal:life,searchLabel:'포트레이트 검색',searchId:'npc-portrait-search',
  searchKey:'ngs:npc-portrait-search:'+data.npc.id,create:portraitActions?.button?()=>portraitActions.button:undefined,
  refresh,onChange:renderRows,deleteItem:typeof deletePortrait==='function'&&removals.size?
   row=>deletePortrait({npcId:data.npc.id,sourceId:row.expected.sourceId,sourceSha256:row.expected.sourceSha256}):undefined,
  canDelete:row=>row.id!=='representative'&&removals.has(row.id)&&Boolean(row.expected),
  confirmDelete:true,deleteMessage:'선택한 포트레이트 폴더만 삭제해요. 대표와 선택하지 않은 포트레이트는 그대로예요.',
 });
 function renderRows(){
  links.clear();
  const visible=layout.page(searchCatalogRoster(choices,layout.query,['title']),current);
  const nodes=visible.map(({pose,title})=>{
   const {entry,link}=layout.row({id:pose,title,current:pose===current,href:'#'+activePanel.id,expected:removals.get(pose)});
   entry.classList.add('cinematic-version');link.classList.add('cinematic-animation-select');
   link.setAttribute('aria-controls',activePanel.id);
   link.dataset.posePreset=pose;links.set(pose,link);
   link.addEventListener('click',event=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();if(current!==pose)select(pose);
   },{signal:life});
   return entry;
  });
  layout.replace(nodes.length?nodes:[nodeOf('li','meta',layout.query.trim()?'검색 결과가 없습니다.':'게시된 포트레이트가 없습니다.')]);
 }
 function select(pose){
  closePreview();repairPortrait?.close();
  const folder=choices.find(row=>row.pose===pose);
  if(!folder){
   activePanel.replaceChildren(nodeOf('p','meta','왼쪽 목록에서 포트레이트를 선택하세요.'));return;
  }
  current=pose;poses.set(data.npc.id,pose);
  for(const [id,link] of links)setCatalogRosterCurrent(link,id===pose);
  const {title:folderLabel,references,defaultReference}=folder;
  const representative=display==='center'||display!=='six'&&pose==='representative',section=nodeOf('section','npc-portrait-folder'),
   header=nodeOf('header','npc-portrait-compass-heading');
  section.dataset.posePreset=pose;activePanel.setAttribute('aria-label',folderLabel+' 포트레이트');
  const media=nodeOf('div',representative?'npc-portrait-representative':'npc-portrait-compass');
  if(!representative){media.setAttribute('role','group');media.setAttribute('aria-label',folderLabel+(display==='six'?' 6방향 포트레이트':' 9방향 포트레이트'));}
  const preferenceKey=data.npc.id+':'+display+':'+pose,formats=['portrait','quarter','pixel','sprite-quarter','sprite-pixel'];
  function show(reference){
   closePreview();
   const choice=references.find(entry=>entry.type===reference)??{type:reference,cells:new Map()};
   variants.set(preferenceKey,choice.type);media.dataset.referenceType=choice.type;
   const render=(direction)=>{
    const label=direction==='center'?'중앙':directions[direction];
    const tile=nodeOf('figure',representative?'npc-portrait-card':'npc-portrait-card npc-portrait-direction'),art=nodeOf('div','npc-portrait-art');
    if(!representative){tile.dataset.direction=direction;tile.setAttribute('aria-label',label);}
    const asset=choice.cells.get(direction),url=asset&&npcAsset(asset.url);
    if(url){
     const image=nodeOf('img');image.src=url;image.loading='lazy';image.decoding='async';
     image.alt=[data.npc.name,folderLabel,representative?'':label,portraitReferenceLabels[choice.type]].filter(Boolean).join(' ');
     const trigger=enlargeButton(image.alt,image);
     trigger.addEventListener('click',()=>{
      if(preview)return;
      preview=openMediaPreview(panel,trigger,image,{label:image.alt,kind:'portrait',pixel:choice.type==='pixel'||choice.type==='sprite-pixel',
       onClose:()=>{preview=null;}});
     },{signal:life});
     image.addEventListener('error',()=>{
      if(preview?.image===image)closePreview();
      art.replaceChildren(nodeOf('span','meta','읽기 실패'));
     },{once:true,signal:life});
     art.append(trigger);
    }else{
     tile.classList.add('empty');
     art.append(nodeOf('span','meta',choice.type==='pixel'?'픽셀 미게시':'게시 없음'));
    }
    tile.append(art);
    const repair=representative?null:repairPortrait?.forTile(pose,direction);
    if(repair)tile.append(repair);
    return tile;
   };
   media.classList.toggle('npc-portrait-diamond',!representative);
   media.replaceChildren(...(representative?['center']:directionOrder).map(render));
  }
  const controls=nodeOf('div','npc-portrait-actions');
  const allowed=type=>(representative?type==='portrait':formats.includes(type))&&references.some(ref=>ref.type===type);
  const prior=variants.get(preferenceKey);
  const selected=representative?'portrait':allowed(prior)?prior:allowed(defaultReference)?defaultReference:formats.find(allowed)??'portrait';
  if(!representative){
   const picker=nodeOf('select','npc-portrait-reference');
   picker.setAttribute('aria-label',folderLabel+' 포트레이트 형식');
   for(const type of formats){
    const available=allowed(type),label=portraitReferenceLabels[type]+(available?'':' · 미게시');
    const option=nodeOf('option','',label);option.value=type;option.disabled=!available;picker.append(option);
   }
   picker.value=selected;picker.addEventListener('change',()=>show(picker.value),{signal:life});
   controls.append(picker);
  }
  const sourceId=pose.startsWith('named-')?pose:'standard-'+pose;
  const expansion=data.portraitExpansionStates?.find(row=>row.sourceId===sourceId&&row.complete);
  if(expansion&&representative&&display==='all'){
    // The default representative view remains a single intact original.
    // Its derived views can still be reviewed before they become animation input.
    const review=nodeOf('button','catalog-roster-icon','대표 6방향 미리보기');review.type='button';
    review.setAttribute('aria-haspopup','dialog');controls.append(review);
    review.addEventListener('click',()=>{
     const modal=nodeOf('dialog','npc-one-stop-dialog'),heading=nodeOf('h3','','대표 6방향 미리보기'),
      picker=nodeOf('select','npc-portrait-reference'),grid=nodeOf('div','npc-portrait-compass npc-portrait-diamond'),
      dismiss=nodeOf('button','','닫기');
     modal.setAttribute('aria-label',heading.textContent);picker.setAttribute('aria-label','대표 6방향 보기 형식');
     dismiss.type='button';grid.style.marginBlock='0.75rem';
     for(const value of formats.filter(value=>!value.startsWith('sprite-')||data.portraits.some(row=>row.expansion&&row.posePreset===pose&&row.referenceType===value))){const option=nodeOf('option','',portraitReferenceLabels[value]);option.value=value;picker.append(option);}
     picker.value='pixel';
     function draw(){
      grid.dataset.referenceType=picker.value;
      grid.replaceChildren(...portraitDiamond.map(direction=>{
       const asset=direction==='center'&&picker.value==='portrait'?
        references.find(r=>r.type==='portrait')?.cells.get(direction):
        data.portraits.find(row=>row.expansion&&row.posePreset===pose&&row.direction===direction&&row.referenceType===picker.value);
       const tile=nodeOf('figure','npc-portrait-card npc-portrait-direction'),art=nodeOf('div','npc-portrait-art'),link=asset&&npcAsset(asset.url);
       tile.dataset.direction=direction;tile.append(art);
       const repair=repairPortrait?.forTile(pose,direction,()=>modal.close());if(repair)tile.append(repair);
       if(link){const img=nodeOf('img');img.src=link;img.alt='대표 '+(direction==='center'?'중앙':directions[direction]);art.append(img);}
       return tile;
      }));
     }
     picker.addEventListener('change',draw);
     dismiss.addEventListener('click',()=>modal.close());
     modal.addEventListener('close',()=>{modal.remove();if(review.isConnected)review.focus();},{once:true});
     life.addEventListener('abort',()=>{if(modal.open)modal.close();},{once:true});
     modal.append(heading,picker,grid,dismiss);panel.append(modal);draw();modal.showModal();
    },{signal:life});
  }
  if(portraitActions?.eightWay?.button)controls.append(portraitActions.eightWay.button);
  if(controls.childElementCount){header.append(controls);section.append(header);}
  section.append(media);activePanel.replaceChildren(section);show(selected);
 }
 if(layout)renderRows();select(current);
 // A new owner can request expansion before any direction files exist.
 if(display==='six'&&!choices.length&&portraitActions?.eightWay?.button){
  activePanel.prepend(portraitActions.eightWay.button);
 }
 return ()=>{controller.abort();closePreview();repairPortrait?.close();portraitActions?.close?.();portraitActions?.eightWay?.close();};
}

function npcDetailNavigation(item,npcTab){
 return {item,npcTab};
}
function npcRosterRows(rows,query,predicate){
 const matching=searchCatalogRoster(rows,query,['name','role'],{predicate});
 return [...matching.filter(npc=>!npc.chapters?.length),...matching.filter(npc=>npc.chapters?.length)];
}
export function npcRosterPage(rows,query='',requestedPage=null,selected=null,predicate){
 return paginateCatalogRoster(npcRosterRows(rows,query,predicate),requestedPage,selected);
}

export function mountNpcAnimationRegenerate(owner,{npc,request,submit,intakes,modalOwner=owner,poseSelectionV2Enabled=false,portraitChoices,confirmedExpansion,detached=false}){
 const expansionFlow=Array.isArray(portraitChoices);
 const complete=(portraitChoices??[]).filter(row=>row.complete===true);
 if(!validNpcAnimationTarget(npc?.id)||typeof submit!=='function')return ()=>{};
 const actions=nodeOf('div','npc-animation-request-actions'),trigger=nodeOf('button','npc-one-stop-trigger','+');
 trigger.type='button';trigger.setAttribute('aria-label','애니메이션 신규 생성');trigger.setAttribute('aria-haspopup','dialog');
 trigger.title='애니메이션 신규 생성';actions.append(trigger);if(!detached)owner.append(actions);
 if(expansionFlow&&!complete.length&&!intakes.get(npc.id)?.waitingConfirmation){
  trigger.disabled=true;trigger.title='6방향 포트레이트 확장 완료 후 생성할 수 있어요.';
  actions.append(nodeOf('span','meta','포트레이트 탭에서 6방향 생성·후처리를 먼저 완료해 주세요.'));
 }
 let disposeDialog=()=>{},mounted=true;
 trigger.addEventListener('click',()=>{
  if(!mounted)return;
  const controller=new AbortController(),modal=nodeOf('dialog','npc-one-stop-dialog');
  const intake=intakes.get(npc.id)??createNpcOneStopIntake(submit,{requestType:expansionFlow?animationGenerateType:animationRegenerateType});
  const title=nodeOf('h2','','애니메이션 신규 생성'),head=nodeOf('header'),close=nodeOf('button','','닫기');
  title.id='npc-animation-request-heading';modal.setAttribute('aria-labelledby',title.id);
  close.type='button';head.append(title,close);
  const intro=nodeOf('p','meta',expansionFlow?'모션 한 종과 생성할 버전을 선택해 주세요. 선택한 버전마다 8방향 생성 후 2× 업스케일과 1/4 축소를 거칩니다. 픽셀판만 픽셀 후처리를 더하며 최종 프레임만 저장합니다.':
   npc.name+'의 선택한 모션만 8방향으로 생성합니다. 기존 방향별 포트레이트를 사용하며, 기획·포트레이트·다른 모션은 그대로 둡니다.');
  const form=nodeOf('form'),fields=nodeOf('fieldset','one-stop-section'),legend=nodeOf('legend','','등록된 모션 프리셋');
  const choices=nodeOf('div','one-stop-motion-choices'),count=nodeOf('p','meta'),status=nodeOf('p','meta');
  const send=nodeOf('button','npc-one-stop-submit','생성 요청');send.type='submit';
  status.setAttribute('role','status');fields.append(legend,choices,count);
  const selected=new Map(),namesByPreset=new Map();let rows=null,busy=false,closed=false;
  let sourceSelect,presetSelect,animationName,portraitFields;
  const presentationBoxes=new Map();
  const presentations=()=>[...presentationBoxes].filter(([,box])=>box.checked).map(([key])=>key);
  if(expansionFlow){
   portraitFields=nodeOf('fieldset','one-stop-section');portraitFields.append(nodeOf('legend','','기준 포트레이트'));
   const portraitLabel=nodeOf('label','prop-form-field','포트레이트'),presetLabel=nodeOf('label','prop-form-field','모션 프리셋'),nameLabel=nodeOf('label','prop-form-field','애니메이션 이름');
   sourceSelect=nodeOf('select');sourceSelect.setAttribute('aria-label','6방향 기준 포트레이트');sourceSelect.required=true;
   presetSelect=nodeOf('select');presetSelect.setAttribute('aria-label','모션 프리셋');presetSelect.required=true;
   animationName=nodeOf('input');animationName.type='text';animationName.maxLength=90;animationName.required=true;
   animationName.setAttribute('aria-label','애니메이션 이름');animationName.placeholder='예: 처마 밑 걷기';
   const option=(label,value)=>{const node=nodeOf('option','',label);node.value=value;return node;};
   sourceSelect.append(option('포트레이트 선택',''));
   presetSelect.append(option('프리셋 선택',''));
   complete.forEach((row,i)=>sourceSelect.append(option(row.name??row.sourceId,String(i+1))));
   const confirmedIndex=complete.findIndex(row=>row.sourceId===confirmedExpansion?.sourceId&&
    row.sourceSha256===confirmedExpansion?.sourceSha256&&row.officialRequestId===confirmedExpansion?.officialRequestId);
   sourceSelect.value=confirmedIndex<0?'':String(confirmedIndex+1);
   presetSelect.value='';
   portraitLabel.append(sourceSelect);presetLabel.append(presetSelect);nameLabel.append(animationName);
   portraitFields.append(portraitLabel,nodeOf('p','meta','6방향 후처리가 끝난 포트레이트만 선택할 수 있어요.'));
   const outputs=nodeOf('div','one-stop-motion-group');
   outputs.setAttribute('role','group');outputs.setAttribute('aria-label','생성할 버전');
   outputs.append(nodeOf('strong','','생성할 버전'));
   for(const [key,label] of [['quarter','축소'],['pixel','픽셀']]){
    const item=nodeOf('label'),box=nodeOf('input');
    box.type='checkbox';box.checked=true;
    box.addEventListener('change',update);
    presentationBoxes.set(key,box);
    item.append(box,nodeOf('span','',label));outputs.append(item);
   }
   choices.append(presetLabel,nameLabel,outputs);
   form.append(portraitFields);
   sourceSelect.addEventListener('change',update);presetSelect.addEventListener('change',update);
   animationName.addEventListener('input',update);
  }
  const confirmedPortrait=()=>Number(sourceSelect?.value)>0?complete[Number(sourceSelect.value)-1]:null;
  form.append(fields,send);
  modal.append(head,intro,form,status);
  function update(){
   const confirmed=!expansionFlow||Boolean(confirmedPortrait());
   if(portraitFields){portraitFields.hidden=intake.waitingConfirmation;portraitFields.disabled=busy||intake.waitingConfirmation;}
   fields.hidden=intake.waitingConfirmation;fields.disabled=busy||intake.waitingConfirmation;
   if(expansionFlow){
    presetSelect.disabled=!rows?.length;
    selected.clear();namesByPreset.clear();
    const row=rows?.find(row=>row.presetId===presetSelect.value);
    if(row){selected.set(row.presetId,motionSelectionOf(row));namesByPreset.set(row.presetId,animationName.value?.trim()??'');}
   }
   const picked=presentations(),missingName=expansionFlow&&![...namesByPreset.values()][0];
   close.disabled=busy;send.disabled=busy||intake.accepted||(!intake.waitingConfirmation&&(!confirmed||!selected.size||missingName||expansionFlow&&!picked.length));
   send.textContent=busy?'접수 중…':intake.waitingConfirmation?'같은 접수 다시 확인':'생성 요청';
   count.textContent=expansionFlow&&!picked.length?'축소 또는 픽셀을 하나 이상 선택해 주세요.':
    selected.size+'개 선택'+(expansionFlow&&selected.size?' · '+picked.map(key=>(key==='quarter'?'축소':'픽셀')+' 8방향').join(' + '):'');
  }
  function dismiss(restore=true){
   if(closed)return;closed=true;controller.abort();if(modal.open)modal.close();modal.remove();
   if(restore&&trigger.isConnected)trigger.focus();
  }
  disposeDialog=()=>dismiss(false);
  close.addEventListener('click',()=>{if(!busy)dismiss();});
  modal.addEventListener('cancel',event=>{event.preventDefault();if(!busy)dismiss();});
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(send.disabled||closed)return;
   busy=true;update();status.textContent='';
   try{
    const receipt=await intake.send(()=>{
     const row=confirmedPortrait();
     const pin=row?{sourceId:row.sourceId,sourceSha256:row.sourceSha256,officialRequestId:row.officialRequestId}:undefined;
     if(expansionFlow)return npcAnimationNamedRequest(npc.id,[...selected.values()],pin,namesByPreset,presentations());
     return npcAnimationRegenerateRequest(npc.id,[...selected.values()],rows??[],poseSelectionV2Enabled,pin);
    });
    if(receipt)intakes.delete(npc.id);
    if(closed)return;
    if(receipt){form.hidden=true;status.textContent=receipt.status==='queued'?'NGS 대기열에 저장했습니다.':'요청을 접수했습니다.';}
   }catch(error){
    if(intake.waitingConfirmation)intakes.set(npc.id,intake);
    else intakes.delete(npc.id);
    if(!closed){
     if(error.message==='NPC_ANIMATION_REGENERATE_PRESETS_STALE'){
      status.textContent='프리셋이 변경됐습니다. 창을 다시 열고 선택해 주세요.';form.hidden=true;
     }else status.textContent=intake.waitingConfirmation?'접수 응답을 확인하지 못했습니다. 같은 접수를 다시 확인해 주세요.':'요청을 받지 못했습니다. 선택한 NPC와 프리셋을 확인해 주세요.';
    }
   }finally{if(!closed){busy=false;update();if(intake.accepted)close.focus();}}
  });
  update();modalOwner.append(modal);modal.showModal();
  if(intake.waitingConfirmation){send.focus();return;}
  status.textContent='등록된 프리셋을 확인하는 중…';
  void readOneStopMotionPresets(request,controller.signal).then(catalog=>{
   if(closed)return;rows=catalog;
   status.textContent=rows.length?'':'게시된 8방향 모션 프리셋이 없습니다.';
   for(const [pose,label] of [['idle','아이들'],['combat','전투']]){
    const matches=rows.filter(row=>row.posePreset===pose);if(!matches.length)continue;
    if(expansionFlow){
     const group=nodeOf('optgroup');group.label=label;
     for(const row of matches){const option=nodeOf('option','',row.label);option.value=row.presetId;group.append(option);}
     presetSelect.append(group);continue;
    }
    const group=nodeOf('div','one-stop-motion-group');group.append(nodeOf('strong','',label));choices.append(group);
    for(const row of matches){
     const item=nodeOf('label'),box=nodeOf('input');box.type='checkbox';
     box.addEventListener('change',()=>{
      if(!box.checked)selected.delete(row.presetId);
      else selected.set(row.presetId,motionSelectionOf(row));
      box.checked=selected.has(row.presetId);update();
     });
     item.append(box,nodeOf('span','',row.label+' · '+row.presetId));group.append(item);
    }
   }
   update();
  }).catch(()=>{if(!closed)status.textContent='모션 프리셋을 읽지 못했습니다. 창을 다시 열어 주세요.';});
 });
 return Object.assign(()=>{mounted=false;disposeDialog();trigger.remove();actions.remove();},{trigger});
}

async function recommendationPortrait(src,signal){
 if(!src)return undefined;
 const response=await fetch(src,{signal,cache:'no-store',redirect:'error'});
 if(!response.ok)throw Error('대표 포트레이트를 불러오지 못했어요.');
 const blob=await response.blob();
 if(!/^image\/(png|jpeg|webp)$/u.test(blob.type)||blob.size>16*1024*1024)
  throw Error('대표 포트레이트 형식이나 크기를 확인해 주세요.');
 const image=await createImageBitmap(blob);
 try{
  const size=Math.min(1,1024/Math.max(image.width,image.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.width*size));canvas.height=Math.max(1,Math.round(image.height*size));
  canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/webp',0.92);
 }finally{image.close();}
}
export function npcRecommendationAdapter({submit,loadRoster,get,makeId=browserRequestId,loadPortrait=recommendationPortrait}){
 const intakes=new Map();
 return {
  title:'NPC 디자인 추천',
  requestType:'npc.workflow',formVersion:npcBasicFormVersion,submissionSchema:npcBasicSchema,
  fields:ref=>npcBasicFieldDefinitions(ref),
  async loadReferences(signal){
   const roster=await loadRoster(signal);
   return roster.npcs.map(npc=>{
    const {id,name,role,actId}=npc;
    return {id,label:name+' · '+id,name,role,actId,chapterId:npc.chapters?.[0],async load(life){
     const {npc:subject,portraits}=await get(id,life,false);
     const ref=(portraits??[]).find(asset=>asset.posePreset==='representative'&&asset.referenceType==='portrait'&&(!asset.direction||asset.direction==='center'));
     const imageDataUrl=await loadPortrait(npcAsset(ref?.url),life);
     const description=[role,subject?.summary].filter(value=>typeof value==='string'&&value.trim()).join('\n').slice(0,2000);
     return {name,...(description?{description}:{}),...(imageDataUrl?{imageDataUrl}:{})};
    }};
   });
  },
  prepare(values){
   const stem=(values.slug??'').toLowerCase().replace(/[^a-z0-9]+/gu,'-').slice(0,94).replace(/^-+|-+$/gu,'')||'design';
   return {...values,slug:stem+'-'+makeId().replaceAll('-','').slice(0,20)};
  },
  async submit(values,{candidateId,batchId}){
   let payload;
   try{
    const legacy=newNpcBasicRequest(values);
    payload={projectId:'binari',schemaVersion:npcImageDesignSchema,kind:'original',
     intent:['이름: '+legacy.character.name,'역할: '+legacy.character.role,legacy.intent].join('\n')};
    if(!validNpcImageDesign(payload))throw Error('NPC_DESIGN_INTENT_INVALID');
   }catch(error){throw Object.assign(error,{definitive:true});}
   const id=JSON.stringify([batchId,candidateId]);
   let intake=intakes.get(id);
   if(!intake){intake=createNpcOneStopIntake(submit,{requestType:npcImageDesignType});intakes.set(id,intake);}
   return intake.send(()=>payload);
  },
 };
}

export function spaceRecommendationViewerUrl(origin,projectId,canSubmit){
 if(origin!=='https://vinus-npcgen.park-venus0518.chatgpt.site'||projectId!=='binari'||canSubmit!==true)return undefined;
 return 'http://127.0.0.1:5281/?projectId=binari&catalogArea=npcs';
}
export async function loadNpcFolder({search,projectId,signal,request,recommendationRequest,recommendationViewerUrl,submitOneStop,submitPlanning,note,items,detail,workspace,poseSelectionV2Enabled=false,basicPortraitRequests=false,scopedPortraitRequests=false,namedPortraitRequests=false,deleteItem,deletePortrait,deleteVariant,deleteAnimation,deleteI2v,listTools}){

 const planEditor=projectId==='binari'&&typeof submitPlanning==='function'?createNpcPlanningEditor({owner:workspace,submit:submitPlanning,signal}):null;
 const listPane=items.parentElement;
 listPane.classList.add('npc-roster-list');
 detail.classList.add('npc-detail');
 listPane.querySelector('h3').hidden=true;
 listPane.querySelector('.npc-search-label')?.remove();
 listPane.querySelector('.npc-search')?.remove();
 const designIntakes=new Map();
 const layout=mountCatalogRosterLayout({
  items,tools:listTools,signal,searchLabel:'이름이나 역할 검색',searchId:'npc-search',searchMaxLength:null,
  create:projectId==='binari'&&typeof submitOneStop==='function'
   ?actions=>{
    const add=npcImageDesignButton({kind:'original',owner:workspace,submit:submitOneStop,intakes:designIntakes,signal})?.button;
    if(add)actions.append(add);
    if(recommendationRequest&&add)mountDesignRecommendation(workspace,{before:add,request:recommendationRequest,signal,
     adapter:npcRecommendationAdapter({submit:submitOneStop,loadRoster:live=>base??get('',live,false),get:(...args)=>get(...args)})});
    else if(recommendationViewerUrl&&add){
     const link=document.createElement('a');
     link.href=recommendationViewerUrl;link.target='_blank';link.rel='noopener noreferrer';
     link.textContent='✦';link.className='concept-category-trigger concept-category-icon design-recommendation-open';
     link.setAttribute('aria-label','Viewer에서 PRS 열기');
     link.title='이 PC의 NGS Viewer에서 PRS 추천을 열어요. Viewer가 먼저 실행되어 있어야 합니다.';
     add.before(link);signal?.addEventListener('abort',()=>link.remove(),{once:true});
    }
    return add;
   }:undefined,
  deleteItem,modalOwner:workspace,canDelete:row=>typeof row.expected?.creationTaskId==='string'&&!!row.expected.creationTaskId,
  onChange:()=>{if(base)roster(base);},
  refresh:async()=>{
   note('NPC 목록 메타데이터를 갱신하는 중…');
   try{
    if(!(await refreshRoster(true))&&!signal.aborted)await routeDetail(search);
   }catch{if(!signal.aborted)note('목록을 갱신하지 못했습니다.',true);}
  },
 });
 const chapterLabels=new Map(),portraitVariantPreferences=new Map(),portraitPosePreferences=new Map();
 let selected='',disposeMedia=()=>{};
 const animationSettings=new Map(),animationIntakes=new Map(),portraitIntakes=new Map(),eightWayIntakes=new Map(),repairIntakes=new Map();
 signal.addEventListener('abort',()=>{disposeMedia();},{once:true});
 const nav=values=>navigation({projectId,catalogArea:'npcs',...values});
 const get=(npcId='',readSignal=signal,trackStatus=true)=>request('/api/npc-workspace?'+new URLSearchParams({projectId,...(npcId?{npcId}:{})}),{signal:readSignal,trackStatus});
 function updateChapterLabels(data){
  chapterLabels.clear();
  for(const entry of data.chapters??[])chapterLabels.set(entry.id,entry.label!==entry.id?entry.label:hierarchyLabel(entry.id,'챕터'));
 }
 const rosterLinks=new Map();
 function syncSelection(){
  for(const [id,link] of rosterLinks){
   link.href=nav({item:id,npcTab:search.get('npcTab')??''});
   setCatalogRosterCurrent(link,id===selected);
  }
 }
 function roster(data,{keepScroll=false}={}){
  const scrollTop=items.scrollTop;
  const focused=[...rosterLinks].find(([,link])=>link===document.activeElement)?.[0];
  rosterLinks.clear();
  const filter=layout.query.trim();
  const rows=layout.page(npcRosterRows(data.npcs,layout.query),search.get('item'));
  const grouped=[['공통',rows.filter(npc=>!npc.chapters?.length)],['',rows.filter(npc=>npc.chapters?.length)]];
  const content=[];
  for(const [label,group] of grouped){
   if(!group.length)continue;
   const section=nodeOf('li','npc-roster-group'),pool=nodeOf('ul');
   if(label)section.append(nodeOf('h4','',label));
   section.append(pool);content.push(section);
   for(const npc of group){
    const {entry,link}=layout.row({
     id:npc.id,title:npc.name,subtitle:present(npc.role)?npc.role:'',href:nav({item:npc.id,npcTab:search.get('npcTab')??''}),
     expected:{creationTaskId:npc.creationTaskId},
    });
    rosterLinks.set(npc.id,link);
    pool.append(entry);
   }
  }
  if(!content.length)content.push(nodeOf('li','meta',filter?'검색 결과가 없습니다.':'조건에 맞는 항목이 없습니다.'));
  layout.replace(content);syncSelection();
  if(keepScroll){
   if(focused)rosterLinks.get(focused)?.focus({preventScroll:true});
   items.scrollTop=scrollTop;
  }
 }
 function planPanel(data,panel){
  const npc=data.npc,plans=(data.planning??[]).filter(row=>typeof row.id==='string'&&typeof row.name==='string');
  const wanted=search.get('npcCategory'),{choices,selected,legacy,custom,selectedCustom}=npcPlanningSelection(plans,wanted);
  const basic=wanted==='__basic',selectedPlan=selectedCustom??legacy??selected.document;
  const {list,viewer:content,tools,rows}=mountCatalogMediaSplit(panel,{kind:'npc-planning'});
  list.setAttribute('aria-label','기획 문서 목록');
  content.classList.add('npc-planning-page');
  const add=planEditor?.addButton({npcId:npc.id,npcName:npc.name});
  if(add)mountCategoryRosterToolbar(tools).actions.append(styleCategoryCreate(add,'기획 문서 추가'));
  else tools.parentElement.hidden=true;
  function appendRow(id,title,current){
   const {entry}=createCatalogRosterRow(rows.ownerDocument,{title,current,
    href:nav({item:npc.id,npcTab:'planning',npcCategory:id})});
   entry.classList.add('cinematic-version');rows.append(entry);
  }
  for(const row of choices)appendRow(row.role,row.name,!selectedCustom&&!legacy&&!basic&&row.role===selected.role);
  if(custom.length){
   const group=nodeOf('li','npc-planning-list-label');
   group.append(nodeOf('h4','','추가 기획'));rows.append(group);
   for(const document of custom)appendRow(document.id,document.name,selectedCustom?.id===document.id);
  }
  content.setAttribute('aria-label','선택한 기획 문서');
  const heading=nodeOf('header','npc-planning-document-heading');
  heading.append(nodeOf('h4','',basic?'기본 정보':selectedCustom?.name??legacy?.name??selected.name));
  if(planEditor&&!basic&&!legacy&&!selectedCustom&&editableNpcPlanningDocument(selectedPlan))
   heading.append(planEditor.button({npcId:npc.id,npcName:npc.name,role:selected.role,name:selected.name}));
  content.append(heading);
  if(basic){
   const info={};
   for(const key of npcInfoKeys){
    if(!present(npc[key]))continue;
    const raw=npc[key];
    info[key]=key==='kind'?npcKinds[raw]??raw:key==='status'?npcStates[raw]??raw
     :key==='chapters'&&Array.isArray(raw)?raw.map(id=>chapterLabels.get(id)??hierarchyLabel(id,'챕터')):raw;
   }
   if(Object.keys(info).length)content.append(authoredValue(info));
   else content.append(nodeOf('p','meta','작성된 기본 정보가 없습니다.'));
  }else content.append(renderNpcPlanningDocument(selectedPlan,value=>present(value)?authoredValue(value):
   nodeOf('p','meta','작성된 기획 문서가 없습니다.')));
 }
 function traitsPanel(data,panel){
  const npc=data.npc,groups=nodeOf('div','npc-traits-grid');
  function append(title,value){
   if(!present(value))return;
   const block=nodeOf('section','npc-traits-card');block.append(nodeOf('h4','',title),authoredValue(value));groups.append(block);
  }
  if(present(npc.traits)){
   for(const [key,value] of Object.entries(npc.traits))append(fieldLabel(key),value);
  }
  if(present(npc.numericProfile)){
   for(const key of ['groups','context','rules','relationships'])append(fieldLabel(key),npc.numericProfile[key]);
  }
  if(groups.childElementCount)panel.append(groups);
  else panel.append(nodeOf('p','meta','게시된 성향과 수치 프로필이 없습니다.'));
 }
 function npcShell(npc,{tab,loading=false}={}){
  if(!npc){

   const header=nodeOf('header','npc-detail-heading');
   header.append(nodeOf('h3','','NPC'));
   const empty=nodeOf('div','npc-tab-panel');
   empty.append(nodeOf('p','meta','왼쪽 목록에서 인물을 선택하세요.'));
   detail.replaceChildren(header,empty);
   return;
  }
  const panels=npcPanels.filter(([id])=>id!=='traits'||loading||present(npc.traits)||present(npc.numericProfile));
  if(!panels.some(([id])=>id===tab))tab='planning';
  const focusedTab=detail.contains(document.activeElement)&&document.activeElement?.getAttribute('role')==='tab';
  const header=nodeOf('header','npc-detail-heading'),identity=nodeOf('div','npc-character-identity');
  identity.append(nodeOf('h3','',npc.name));
  const badges=nodeOf('div','npc-character-badges');
  for(const value of [npc.role,npcKinds[npc.kind]??npc.kind,npcStates[npc.status]??npc.status]){
   if(present(value))badges.append(nodeOf('span','',value));
  }
  identity.append(badges);
  header.append(identity);
  const tabs=nodeOf('nav','npc-detail-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','NPC 상세 영역');
  const links=panels.map(([id,name],i)=>{
   const anchor=nodeOf('a','',name);anchor.id='npc-tab-'+id;anchor.href=nav(npcDetailNavigation(npc.id,id));
   anchor.setAttribute('role','tab');anchor.setAttribute('aria-controls','npc-tab-panel');
   anchor.setAttribute('aria-selected',String(id===tab));anchor.tabIndex=id===tab?0:-1;
   anchor.addEventListener('keydown',event=>{
    const next=event.key==='ArrowRight'?(i+1)%links.length:event.key==='ArrowLeft'?(i+links.length-1)%links.length
     :event.key==='Home'?0:event.key==='End'?links.length-1:null;
    if(next!==null){event.preventDefault();links[next].click();}
   });
   return anchor;
  });
  tabs.append(...links);
  const panel=nodeOf('section','npc-tab-panel');panel.id='npc-tab-panel';panel.setAttribute('role','tabpanel');
  panel.setAttribute('aria-labelledby','npc-tab-'+tab);panel.tabIndex=0;
  detail.replaceChildren(header,tabs,panel);
  if(focusedTab)tabs.querySelector('[aria-selected="true"]')?.focus({preventScroll:true});
  return {panel,tab};
 }
 function showNpc(data){
  const npc=data.npc;
  const explicit=search.get('npcTab');
  const tabName=npcPanels.some(([id])=>id===explicit)?explicit:'original';
  const shell=npcShell(npc,{tab:tabName});
  if(!shell)return;
  const {tab,panel}=shell;
  const makeAction=(kind,preferred)=>npcImageDesignButton({kind,owner:workspace,submit:submitOneStop,intakes:designIntakes,
   signal,npcId:npc.id,variants:data.design?.variants,portraits:kind==='portrait'?npcPortraitSourceRows(data):[],preferred});
  const refresh=async()=>{
   try{await routeDetail(search);}catch{note('NPC 이미지 목록을 갱신하지 못했습니다.',true);}
  };
  if(tab==='original')disposeMedia=renderNpcDesignOriginal(data,panel);
  else if(tab==='variants')disposeMedia=renderNpcDesignVariants(data,panel,{makeAction:id=>makeAction('variant',id),deleteVariant,signal,refresh});
  else if(tab==='portraits'){
   disposeMedia=renderNpcPortraitPanel(data,panel,{display:'center',variants:portraitVariantPreferences,poses:portraitPosePreferences,
    portraitActions:makeAction('portrait'),deletePortrait,signal,refresh});
  }
  else if(tab==='six'){
   const portraitActions=typeof submitOneStop==='function'&&(namedPortraitRequests||data.eightWayReferences?.length)?
    {eightWay:eightWayPortraitAction(data,workspace,submitOneStop,eightWayIntakes)}:null;
   const repairPortrait=typeof submitOneStop==='function'&&namedPortraitRequests?
    directionRepairAction(data,workspace,submitOneStop,repairIntakes,signal,{onAccepted:()=>note('한 방향 재생성 요청을 접수했어요.',false)}):null;
   disposeMedia=renderNpcPortraitPanel(data,panel,{display:'six',repairPortrait,variants:portraitVariantPreferences,
    poses:portraitPosePreferences,portraitActions,signal,refresh});
  }
  else if(tab==='traits')traitsPanel(data,panel);
  else if(tab==='animations'){
   if(!animationSettings.has(npc.id))animationSettings.set(npc.id,{percent:100,intervalMs:null});
   const disposeRequest=projectId==='binari'?mountNpcAnimationRegenerate(panel,{npc,request,submit:submitOneStop,
    intakes:animationIntakes,modalOwner:workspace,poseSelectionV2Enabled,detached:true,
    ...(namedPortraitRequests?{portraitChoices:(data.portraitExpansionStates??[]).map(row=>({
     ...row,name:(data.eightWayReferences??[]).find(ref=>ref.id===row.sourceId)?.name??row.sourceId,
    }))}:{})}):()=>{};
   const catalog=projectId==='binari'?readOneStopMotionPresets(request,signal).catch(()=>[]):Promise.resolve([]);
   const disposePlayback=renderNpcAnimationCatalog(data,panel,signal,animationSettings.get(npc.id),catalog,{
    create:disposeRequest.trigger,refresh:()=>routeDetail(search),readLatest:life=>get(npc.id,life),deleteAnimation,
   });
   disposeMedia=()=>{disposeRequest();disposePlayback();};
  }
  else if(tab==='spritesheet'){
   if(!animationSettings.has(npc.id))animationSettings.set(npc.id,{percent:100,intervalMs:null});
   disposeMedia=mountNpcSpritesheet(data,panel,signal,{submit:submitOneStop,refresh:()=>routeDetail(search),
    readLatest:life=>get(npc.id,life),selection:animationSettings.get(npc.id)});
  }
  else if(tab==='i2v')disposeMedia=mountNpcI2v(data,panel,signal,{submit:submitOneStop,refresh:()=>routeDetail(search),remove:deleteI2v,
   onStatus:(text,error)=>note(text,error,npc.name+' · I2V')});
  else planPanel(data,panel);
 }
 let base, detailRequest, rosterKey, rosterRead;
 const rosterSignature=value=>JSON.stringify([value.chapters,value.npcs]);
 function renderRoster(value){
  const key=rosterSignature(value);
  base=value;
  if(key===rosterKey)return;
  rosterKey=key;updateChapterLabels(value);roster(value,{keepScroll:true});
 }
 function chooseId(){
  const wanted=search.get('item'),rows=base.npcs;
  return rows.some(npc=>npc.id===wanted)?wanted:rows[0]?.id??'';
 }
 async function loadDetail(readSignal,selection){
  const value=selection?await get(selection,readSignal):base;
  if(readSignal.aborted)return;
  // Give the shell a paint opportunity before heavy synchronous DOM work.
  await new Promise(resolve=>{
   const win=detail.ownerDocument.defaultView;
   let frame;
   const finish=()=>{win.clearTimeout(timer);win.cancelAnimationFrame(frame);readSignal.removeEventListener('abort',finish);resolve();};
   const timer=win.setTimeout(finish,80);
   if(!win.document.hidden)frame=win.requestAnimationFrame(()=>{frame=win.requestAnimationFrame(finish);});
   readSignal.addEventListener('abort',finish,{once:true});
  });
  if(!readSignal.aborted){note('');showNpc(value);}
 }
 async function refreshRoster(trackStatus=false){
  if(rosterRead)return rosterRead;
  rosterRead=(async()=>{
   const value=await get('',signal,trackStatus);
   if(signal.aborted)return false;
   const selection=selected;
   renderRoster(value);
   if(selection&&!value.npcs.some(npc=>npc.id===selection)){
    const fallback=chooseId();
    const href=nav({item:fallback,npcTab:search.get('npcTab')??''});
    history.replaceState(null,'',href);
    await routeDetail(new URL(href,location.origin).searchParams);
    return true;
   }
   if(!selection&&chooseId()){
    await routeDetail(search);return true;
   }
   return false;
  })().finally(()=>{rosterRead=null;});
  return rosterRead;
 }
 async function routeDetail(params){
  if(signal.aborted||!base)return;
  detailRequest?.abort();detailRequest=new AbortController();
  const readSignal=AbortSignal.any([signal,detailRequest.signal]);
  search=params;
  const selection=chooseId();
  // Abort old playback before reading the next tab, including within one NPC.
  disposeMedia();disposeMedia=()=>{};
  selected=selection;syncSelection();
  detail.setAttribute('aria-busy','true');
  if(selection){
   const npc=base.npcs.find(npc=>npc.id===selection);
   const {tab}=npcShell(npc,{tab:search.get('npcTab')??'original',loading:true});
   const name=npcPanels.find(([id])=>id===tab)?.[1]??'NPC';
   note('목록과 메타데이터를 읽는 중…',false,npc.name+' · '+name);
  }
  try{
   await loadDetail(readSignal,selection);
  }catch{
   if(!readSignal.aborted){
    note('NPC 상세를 읽지 못했습니다.',true);
    detail.replaceChildren(nodeOf('p','meta','선택한 NPC 상세를 읽지 못했습니다.'));
   }
  }finally{if(!readSignal.aborted)detail.removeAttribute('aria-busy');}
 }
 function localNpcRoute(url){
  const p=url.searchParams;
  return url.origin===location.origin&&url.pathname===location.pathname&&p.get('projectId')===projectId&&
   p.get('catalogArea')==='npcs';
 }
 function onClick(event){
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const link=event.target.closest?.('a[href]');
  if(!link||link.target||link.hasAttribute('download'))return;
  const url=new URL(link.href,location.href);
  if(!localNpcRoute(url)||!url.searchParams.has('item'))return;
  event.preventDefault();
  if(url.href!==location.href)history.pushState(null,'',url);
  void routeDetail(url.searchParams);
 }
 items.addEventListener('click',onClick,{signal});
 detail.addEventListener('click',onClick,{signal});
 window.addEventListener('popstate',()=>{
  const url=new URL(location.href);
  if(localNpcRoute(url))void routeDetail(url.searchParams);
 },{signal});
 note('NPC 목록 메타데이터를 읽는 중…');
 const initial=await get();
 if(signal.aborted)return;
 renderRoster(initial);
 const timer=setInterval(()=>{
  if(!document.hidden&&!signal.aborted)void refreshRoster().catch(()=>{});
 },30_000);
 signal.addEventListener('abort',()=>{
  clearInterval(timer);detailRequest?.abort();
 },{once:true});
 window.addEventListener('focus',()=>{if(!signal.aborted)void refreshRoster().catch(()=>{});},{signal});
 await routeDetail(search);
}

const npcPoseLabels={idle:'아이들',combat:'전투',representative:'대표'};
const npcMotionLabels={walk:'걷기',run:'달리기','sword-attack':'검 공격'};
const frameModes=[['pixelUrl','픽셀'],['alphaUrl','알파'],['rawUrl','원본']];
const namedFrameModes=[['rawUrl','원본']];
const frameCacheLimit=64*1024*1024,frameCacheEntries=512;

export function groupNpcAnimations(sets,asset=npcAsset,{modes:frameLayers=frameModes,withCenter=true}={}){
 const poses=new Map();
 for(const set of sets??[]){
  if(typeof set?.posePreset!=='string'||!set.posePreset||typeof set.presetId!=='string'||!set.presetId)continue;
  const tracks=new Map();
  for(const track of set.directions??[]){
   if(!npcPortraitCompass.includes(track.direction)||!withCenter&&track.direction==='center'||tracks.has(track.direction))continue;
   const frames=new Map();
   for(const frame of track.frames??[]){
    if(!Number.isSafeInteger(frame.index)||frame.index<0||frames.has(frame.index))continue;
    const layers=Object.fromEntries(frameLayers.flatMap(([mode])=>{const url=asset(frame[mode]);return url?[[mode,url]]:[];}));
    if(Object.keys(layers).length)frames.set(frame.index,layers);
   }
   if(!frames.size)continue;
   const end=Math.max(...frames.keys())+1;
   const count=Number.isSafeInteger(track.frameCount)&&track.frameCount>=end?track.frameCount:end;
   tracks.set(track.direction,{frames,count,fps:Number.isFinite(track.fps)&&track.fps>0?track.fps:12});
  }
  if(!tracks.size)continue;
  if(!poses.has(set.posePreset))poses.set(set.posePreset,new Map());
  const actions=poses.get(set.posePreset);
  if(!actions.has(set.presetId)){
   const modes=frameLayers.filter(([mode])=>[...tracks.values()].some(track=>[...track.frames.values()].some(frame=>frame[mode])));
   actions.set(set.presetId,{id:set.presetId,tracks,modes});
  }
 }
 const order=[...['idle','combat'].filter(pose=>poses.has(pose)),...[...poses.keys()].filter(pose=>!['idle','combat'].includes(pose))];
 return order.map(pose=>({pose,actions:[...poses.get(pose).values()]}));
}

export function npcPreviewIndices(total,percent){
 if(total<=1)return total?[0]:[];
 const selected=Math.min(total,Math.max(2,Math.floor(total*percent/100+0.5)));
 return Array.from({length:selected},(_,i)=>Math.floor(i*(total-1)/(selected-1)+0.5));
}
export function parseNpcPreviewInterval(value){
 const n=typeof value==='string'&&value.trim()?Number(value):NaN;
 return Number.isFinite(n)&&n>=1&&n<=10000?n:null;
}
const recordedInterval=fps=>Math.min(10000,Math.max(1,1000/fps));
export function npcPreviewTiming(track,{percent,intervalMs}){
 return {indices:npcPreviewIndices(track.count,percent),intervalMs:intervalMs??recordedInterval(track.fps)};
}
export function npcFrameAt(track,milliseconds,mode,timing){
 const count=timing?.indices.length??track.count;
 const interval=timing?.intervalMs??recordedInterval(track.fps);
 const position=Math.floor(Math.max(0,milliseconds)/interval+1e-7)%count;
 const index=timing?.indices[position]??position;
 return {index,position,url:track.frames.get(index)?.[mode]??null};
}

export function createNpcFrameCache({fetchFrame,makeURL=URL.createObjectURL.bind(URL),dropURL=URL.revokeObjectURL.bind(URL),
 maxBytes=frameCacheLimit,maxEntries=frameCacheEntries,parallel=4}){
 const saved=new Map(),pending=new Map(),queue=[],failed=new Set();
 let bytes=0,active=0,disposed=false,pinned=new Set(),warmLimit=false;
 function trim(extra){
  for(const [key,entry] of saved){
   if(bytes+extra<=maxBytes&&saved.size<maxEntries)break;
   if(pinned.has(key))continue;
   saved.delete(key);bytes-=entry.size;dropURL(entry.url);warmLimit=true;
  }
  return bytes+extra<=maxBytes&&saved.size<maxEntries;
 }
 function pump(){
  while(!disposed&&active<parallel&&queue.length){
   const job=queue.shift();active++;
   Promise.resolve().then(()=>disposed?null:fetchFrame(job.key)).then(blob=>{
    if(disposed)return;
    if(!blob||blob.type!=='image/png'||!blob.size||!trim(blob.size))throw Error('FRAME_NOT_AVAILABLE');
    const entry={url:makeURL(blob),size:blob.size};saved.set(job.key,entry);bytes+=entry.size;
    if(saved.size>=maxEntries||bytes>=maxBytes)warmLimit=true;
   }).catch(()=>{
    if(!disposed){
     if(failed.size>=maxEntries)failed.delete(failed.values().next().value);
     failed.add(job.key);
    }
   }).finally(()=>{active--;pending.delete(job.key);job.done();pump();});
  }
 }
 function load(key,priority=false){
  if(disposed||saved.has(key)||failed.has(key))return Promise.resolve();
  if(pending.has(key))return pending.get(key);
  const promise=new Promise(done=>{const job={key,done};if(priority)queue.unshift(job);else queue.push(job);});
  pending.set(key,promise);pump();return promise;
 }
 function value(key){
  const entry=saved.get(key);
  if(entry){saved.delete(key);saved.set(key,entry);return entry.url;}
  return failed.has(key)?null:undefined;
 }
 return {load,value,pin:keys=>{pinned=new Set(keys);},get warmLimit(){return warmLimit;},
  dispose(){
   if(disposed)return;disposed=true;
   for(const entry of saved.values())dropURL(entry.url);
   saved.clear();failed.clear();
   for(const job of queue)job.done();
   queue.length=0;pending.clear();pinned.clear();
  },
 };
}

export function npcAnimationCatalogRows(data){
 const named=[],legacy=new Map();
 for(const row of data.animationCatalog??[]){
  if(typeof row?.id!=='string'||!row.id||typeof row.name!=='string'||!row.name.trim())continue;
  named.push({...row,key:'named:'+row.id,title:row.name.trim(),named:true});
 }
 function add(row,key){
  if(typeof row?.posePreset!=='string'||!row.posePreset||typeof row.presetId!=='string'||!row.presetId)return;
  const id=row.posePreset+':'+row.presetId;
  if(!legacy.has(id))legacy.set(id,{id,key:'legacy:'+id,posePreset:row.posePreset,presetId:row.presetId,
   title:npcMotionLabels[row.presetId]??row.presetId,frameSets:[],animations:[]});
  legacy.get(id)[key].push(row);
 }
 for(const row of data.frameSets??[])add(row,'frameSets');
 for(const row of data.animations??[])add(row,'animations');
 return [...named,...legacy.values()];
}

export function renderNpcAnimationCatalog(data,panel,signal,settings,catalog,{create,refresh,readLatest,deleteAnimation}={}){
 const controller=new AbortController(),life=AbortSignal.any([controller.signal,signal]);
 const {rows,tools,viewer}=mountCatalogMediaSplit(panel,{kind:'npc-animations'});
 let choices=npcAnimationCatalogRows(data);const links=new Map();
 const activePanel=nodeOf('section','npc-animation-catalog-detail');
 activePanel.id='npc-animation-catalog-detail';viewer.append(activePanel);
 let current=choices.find(row=>row.key===settings.selectedAnimation)??choices[0],dispose=()=>{},presetLabels=[],reading=false,selectionLife;
 const viewKey=row=>JSON.stringify([row.key,row.name,row.directionCount,row.totalDirections,row.expected,row.frameSets?.flatMap(set=>set.directions??[]).map(d=>
  [d.direction,d.fps,d.frameCount,d.frames?.[0]?.rawUrl,d.frames?.at(-1)?.rawUrl])]);
 const catalogKey=rows=>JSON.stringify(rows.filter(row=>row.named).map(viewKey));
 const decorate=row=>{
  row.poseLabel=npcPoseLabels[row.posePreset]??row.posePreset;
  if(!row.named)row.title=npcPublishedMotionLabel(row.posePreset,row.presetId,presetLabels)??row.title;
 };
 const progress=row=>{
  const count=row.frameSets?.[0]?.directions?.length??0;
  return row.named&&count>0&&count<8?count+'/8 방향 준비':'';
 };
 const layout=mountCatalogRosterLayout({items:rows,tools,signal:life,modalOwner:panel,onChange:draw,
  searchLabel:'애니메이션 검색',searchId:'npc-animation-search',searchKey:'ngs:npc-animation-search:'+data.npc.id,
  create:create?()=>create:undefined,createLabel:'애니메이션 신규 생성',refresh,
  deleteItem:typeof deleteAnimation==='function'?
   row=>deleteAnimation({npcId:data.npc.id,id:row.expected.id,expected:row.expected}):undefined,
  canDelete:row=>Boolean(row.expected?.id),confirmDelete:true,
 });
 function draw(){
  links.clear();
  const visible=layout.page(searchCatalogRoster(choices,layout.query,['title','presetId','poseLabel']),current?.key);
  const nodes=visible.map(row=>{
   const {entry,link}=layout.row({id:row.key,title:row.title,
    subtitle:[row.poseLabel,progress(row)].filter(Boolean).join(' · '),current:row===current,href:'#'+activePanel.id,expected:row.named&&row.expected?{...row.expected,id:row.id}:undefined});
   entry.classList.add('cinematic-version');link.classList.add('cinematic-animation-select');
   link.setAttribute('aria-controls',activePanel.id);link.dataset.animationId=row.id;links.set(row.key,link);
   link.addEventListener('click',event=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();if(row!==current)select(row);
   },{signal:life});
   return entry;
  });
  layout.replace(nodes.length?nodes:[nodeOf('li','meta',layout.query.trim()?'검색 결과가 없습니다.':'게시된 애니메이션이 없습니다.')]);
 }
 function select(row){
  dispose();selectionLife?.abort();selectionLife=new AbortController();current=row;
  for(const [key,link] of links)setCatalogRosterCurrent(link,key===row?.key);
  if(!row){activePanel.replaceChildren(nodeOf('p','meta','왼쪽 목록에서 애니메이션을 선택하세요.'));return;}
  settings.selectedAnimation=row.key;
  const heading=nodeOf('h4','npc-media-heading',row.title),body=nodeOf('div','npc-animation-catalog-player');
  const hint=progress(row),header=nodeOf('div','prop-panel-heading cinematic-preview-heading');
  header.append(heading);
  activePanel.replaceChildren(header,...(hint?[nodeOf('p','meta',hint+' · 준비된 방향부터 재생할 수 있어요.')]:[]),body);
  const frameSets=row.frameSets??[];
  const hasFrames=groupNpcAnimations(frameSets,npcAsset,row.named?{modes:namedFrameModes,withCenter:false}:undefined).length>0;
  if(hasFrames)dispose=renderNpcAnimations({...data,frameSets},body,life,settings,catalog,{single:true,named:row.named});
  const videos=(row.animations??[]).filter(item=>npcAsset(item.url));
  if(videos.length){
   const section=nodeOf('details','npc-animation-legacy-videos');section.open=!hasFrames;
   section.append(nodeOf('summary','','기존 MP4'));
   for(const item of videos){
    const tile=nodeOf('figure'),video=nodeOf('video'),label=directions[item.direction]??item.direction??'동작';
    video.controls=true;video.playsInline=true;video.preload='none';video.src=npcAsset(item.url);
    video.setAttribute('aria-label',row.title+' '+label);
    tile.append(video,nodeOf('figcaption','',label));section.append(tile);
   }
   body.append(section);
  }
  if(!hasFrames&&!videos.length)body.append(nodeOf('p','meta','게시된 애니메이션 프레임이 없습니다.'));
 }
 for(const row of choices)decorate(row);
 draw();select(current);
 void catalog.then(presets=>{
  if(life.aborted)return;
  presetLabels=presets;choices.forEach(decorate);
  draw();const heading=activePanel.querySelector('h4');if(heading&&current)heading.textContent=current.title;
 }).catch(()=>{});
 async function tick(){
  if(document.hidden||life.aborted||reading)return;
  reading=true;
  try{
   const latest=await readLatest(life);
   if(life.aborted)return;
   const next=npcAnimationCatalogRows(latest);
   if(catalogKey(next)===catalogKey(choices))return;
   // Keep a verified display if a newer replica pass is still filling in.
   const nextByKey=new Map(next.map(row=>[row.key,row]));
   for(const old of choices)if(old.named&&nextByKey.has(old.key)){
    const updated=nextByKey.get(old.key);
    if((updated.frameSets?.[0]?.directions?.length??0)<(old.frameSets?.[0]?.directions?.length??0))
     next[next.indexOf(updated)]=old;
   }
   if(catalogKey(next)===catalogKey(choices))return;
   choices=next;choices.forEach(decorate);
   const same=choices.find(row=>row.key===current?.key),replacement=same??choices[0];
   const updateDetail=!current||!replacement||viewKey(current)!==viewKey(replacement);
   if(!updateDetail)current=replacement;
   draw();
   if(updateDetail)select(replacement);
  }catch{/* A temporary sync read must not interrupt playback. */}
  finally{reading=false;}
 }
 const timer=typeof readLatest==='function'?setInterval(()=>void tick(),20_000):null;
 if(timer!==null)window.addEventListener('focus',()=>void tick(),{signal:life});
 return ()=>{if(timer!==null)clearInterval(timer);dispose();controller.abort();};
}

export function renderNpcAnimations(data,panel,signal,settings={percent:100,intervalMs:null},catalog=Promise.resolve([]),{single=false,named=false}={}){
 const poses=groupNpcAnimations(data.frameSets,npcAsset,named?{modes:namedFrameModes,withCenter:false}:undefined);
 if(!poses.length){panel.append(nodeOf('p','meta','게시된 애니메이션 프레임이 없습니다.'));return ()=>{};}
 const tabs=nodeOf('div','npc-animation-pose-tabs npc-portrait-pose-tabs');
 tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','애니메이션 포즈');
 const activePanel=nodeOf('section','npc-animation-pose-panel');activePanel.id='npc-animation-pose-panel';
 activePanel.setAttribute('role','tabpanel');
 let poseIndex=-1,dispose=()=>{};
 const actionsByPose=new Map(),modesByAction=new Map();
 const buttons=poses.map(({pose},index)=>{
  const button=nodeOf('button','npc-animation-pose-tab npc-portrait-pose-tab',npcPoseLabels[pose]??pose);
  button.type='button';button.id='npc-animation-pose-tab-'+index;button.dataset.posePreset=pose;
  button.setAttribute('role','tab');button.setAttribute('aria-controls',activePanel.id);
  button.addEventListener('click',()=>choosePose(index));
  button.addEventListener('keydown',event=>{
   const next=event.key==='ArrowRight'?(index+1)%poses.length
    :event.key==='ArrowLeft'?(index+poses.length-1)%poses.length
     :event.key==='Home'?0:event.key==='End'?poses.length-1:null;
   if(next!==null){event.preventDefault();choosePose(next);buttons[next].focus();}
  });
  return button;
 });
 tabs.append(...buttons);tabs.hidden=single;panel.append(tabs,activePanel);
 function choosePose(index){
  if(poseIndex===index)return;
  dispose();poseIndex=index;
  const {pose,actions}=poses[index];
  buttons.forEach((button,i)=>{button.setAttribute('aria-selected',String(i===index));button.tabIndex=i===index?0:-1;});
  activePanel.setAttribute('aria-labelledby',buttons[index].id);activePanel.dataset.posePreset=pose;
  const head=nodeOf('div','npc-frame-controls npc-animation-controls'),actionSelect=nodeOf('select','npc-animation-action');
  const modeSelect=nodeOf('select','npc-animation-variant'),body=nodeOf('div','npc-animation-playback');
  const actionLabel=nodeOf('label','','동작'),modeLabel=nodeOf('label','','프레임 표시');
  actionSelect.id='npc-animation-action';actionLabel.htmlFor=actionSelect.id;
  modeSelect.id='npc-animation-variant';modeLabel.htmlFor=modeSelect.id;
  const tools=nodeOf('div','npc-animation-preview-settings');
  const percentLabel=nodeOf('label','','표시 프레임 비율'),percentInput=nodeOf('input'),percentOutput=nodeOf('output','npc-animation-percent-output');
  const intervalLabel=nodeOf('label','','프레임 간격 (ms)'),intervalInput=nodeOf('input');
  const resetInterval=nodeOf('button','','기본 FPS');
  percentInput.id='npc-animation-percent';percentInput.type='range';
  percentInput.min='1';percentInput.max='100';percentInput.step='1';percentInput.value=String(settings.percent);
  percentLabel.htmlFor=percentInput.id;
  percentOutput.textContent=settings.percent+'%';
  intervalInput.id='npc-animation-interval';intervalInput.type='number';
  intervalInput.min='1';intervalInput.max='10000';intervalInput.step='0.01';
  intervalLabel.htmlFor=intervalInput.id;resetInterval.type='button';
  tools.append(percentLabel,percentInput,percentOutput,intervalLabel,intervalInput,resetInterval);
  let player;
  for(const action of actions){
   const option=nodeOf('option','',npcMotionLabels[action.id]??action.id);option.value=action.id;actionSelect.append(option);
   void catalog.then(rows=>{
    if(signal.aborted||!option.isConnected)return;
    const label=npcPublishedMotionLabel(pose,action.id,rows);
    if(label)option.textContent=label;
   });
  }
  actionSelect.value=actionsByPose.get(pose)??actions.find(action=>action.id==='walk')?.id??actions[0].id;
  actionLabel.hidden=actionSelect.hidden=single;
  head.append(actionLabel,actionSelect,...(named?[]:[modeLabel,modeSelect]),tools);activePanel.replaceChildren(head,body);
  function showInterval(){
   if(!player)return;
   intervalInput.value=String(settings.intervalMs??Number(player.sourceInterval.toFixed(2)));
   intervalInput.setAttribute('aria-invalid','false');
   resetInterval.disabled=settings.intervalMs===null;
  }
  percentInput.addEventListener('input',()=>{
   const value=Number(percentInput.value);
   if(!Number.isSafeInteger(value)||value<1||value>100||value===settings.percent)return;
   settings.percent=value;percentOutput.textContent=value+'%';player?.setTiming();
  });
  intervalInput.addEventListener('input',()=>{
   const value=parseNpcPreviewInterval(intervalInput.value);
   intervalInput.setAttribute('aria-invalid',String(value===null));
   if(value===null||value===settings.intervalMs)return;
   settings.intervalMs=value;resetInterval.disabled=false;player?.setTiming();
  });
  intervalInput.addEventListener('blur',showInterval);
  resetInterval.addEventListener('click',()=>{settings.intervalMs=null;showInterval();player?.setTiming();});
  function playSelection(){
   dispose();
   const action=actions.find(row=>row.id===actionSelect.value),key=pose+':'+action.id;
   modesByAction.set(key,modeSelect.value);
   body.replaceChildren();
   player=mountFrameCompass(action,modeSelect.value,body,data.npc.name,settings,{directionsOnly:named});
   dispose=()=>{player?.dispose();player=null;};
   showInterval();
  }
  function chooseAction(){
   const action=actions.find(row=>row.id===actionSelect.value)??actions[0];
   actionsByPose.set(pose,action.id);actionSelect.value=action.id;
   modeSelect.replaceChildren(...action.modes.map(([mode,name])=>{const option=nodeOf('option','',name);option.value=mode;return option;}));
   const prior=modesByAction.get(pose+':'+action.id);
   modeSelect.value=action.modes.some(([mode])=>mode===prior)?prior:action.modes[0][0];
   playSelection();
  }
  actionSelect.addEventListener('change',chooseAction);
  modeSelect.addEventListener('change',playSelection);
  chooseAction();
 }
 choosePose(0);
 const end=()=>dispose();
 signal.addEventListener('abort',end,{once:true});
 return ()=>{signal.removeEventListener('abort',end);end();};
}

function mountFrameCompass(action,mode,body,npcName,settings,{directionsOnly=false}={}){
 const abort=new AbortController(),clock=()=>performance.now();
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
 const grid=nodeOf('div','npc-animation-compass npc-portrait-compass');
 grid.setAttribute('role','group');grid.setAttribute('aria-label',(directionsOnly?'8':'9')+'방향 애니메이션 프레임');
 grid.dataset.referenceType=mode==='pixelUrl'?'pixel':mode==='alphaUrl'?'alpha':'raw';
 grid.dataset.action=action.id;
 const tracks=new Map([...action.tracks].filter(([,track])=>[...track.frames.values()].some(frame=>frame[mode])));
 const reference=tracks.get('center')??tracks.get('s')??tracks.values().next().value;
 const cells=npcPortraitCompass.map(direction=>{
  const label=direction==='center'?'중앙':directions[direction],track=tracks.get(direction);
  const figure=nodeOf('figure','npc-portrait-card npc-animation-direction'),art=nodeOf('div','npc-portrait-art');
  if(directionsOnly&&direction==='center'){
   figure.classList.add('npc-animation-compass-spacer');figure.setAttribute('aria-hidden','true');
  }else{figure.dataset.direction=direction;figure.setAttribute('aria-label',label);}
  const note=nodeOf('span','meta',track?'프레임 준비 중':'게시 없음');
  const image=nodeOf('span','npc-animation-frame-buffer');
  image.alt=npcName+' '+label+' 방향';image.hidden=true;
  const buffers=[nodeOf('img'),nodeOf('img')];
  for(const img of buffers){img.alt='';img.decoding='async';img.dataset.presented='false';image.append(img);}
  const buffer=createImageFramePresenter(buffers);
  const trigger=track?enlargeButton(image.alt+' 애니메이션',image):null;
  if(trigger){
   trigger.hidden=true;
   trigger.addEventListener('click',()=>openDirection(cell));
  }else figure.classList.add('empty');
  art.append(note);
  if(trigger)art.append(trigger);
  figure.append(art);grid.append(figure);
  const cell={figure,image,buffer,note,track,trigger,displayedUrl:null};
  return cell;
 });
 const controls=nodeOf('div','npc-frame-toolbar npc-animation-transport');
 const previous=nodeOf('button','','이전'),toggle=nodeOf('button','','재생'),next=nodeOf('button','','다음');
 const position=nodeOf('span','npc-frame-position'),status=nodeOf('span','meta');status.setAttribute('role','status');
 for(const button of [previous,toggle,next]){button.type='button';button.disabled=true;}
 toggle.setAttribute('aria-pressed','false');
 status.textContent='프레임 준비 중';
 controls.append(previous,toggle,next,position,status);body.append(controls,grid);
 const cache=createNpcFrameCache({fetchFrame:async url=>{
  const response=await fetch(url,{signal:abort.signal,cache:'no-store',credentials:'same-origin'});
  if(!response.ok)throw Error('FRAME_NOT_AVAILABLE');
  return response.blob();
 }});
 let disposed=false,playing=false,started=false,waiting=false,raf=0,elapsed=0,anchor=0,version=0,visible=[];
 let paintedTime=0,lastPaintSignature='',warmVersion=0,timings,referenceTiming,preview=null;
 function playbackClick(){if(playing)pause();else setPlaying(true);}
 function syncPreview(){
  if(!preview)return;
  const {cell,toggle:play,previous:back,next:forward,dialog,note}=preview;
  const frameIndex=cell.figure.dataset.frameIndex;
  if(frameIndex===undefined)delete dialog.dataset.frameIndex;else dialog.dataset.frameIndex=frameIndex;
  play.textContent=playing?'일시 정지':'재생';play.setAttribute('aria-pressed',String(playing));
  for(const button of [play,back,forward])button.disabled=toggle.disabled;
  note.hidden=!cell.image.hidden;note.textContent=cell.note.textContent;
 }
 function openDirection(cell){
  if(preview||cell.image.hidden||!cell.buffer.ready)return;
  const toolbar=nodeOf('div','npc-frame-toolbar npc-media-enlarge-transport');
  const back=nodeOf('button','','이전'),play=nodeOf('button','','재생'),forward=nodeOf('button','','다음');
  for(const button of [back,play,forward])button.type='button';
  back.addEventListener('click',()=>step(-1));play.addEventListener('click',playbackClick);forward.addEventListener('click',()=>step(1));
  toolbar.append(back,play,forward);
  const opened=openMediaPreview(body,cell.trigger,cell.image,{label:cell.image.alt+' 애니메이션',
   kind:'animation',pixel:mode==='pixelUrl',toolbar,onClose:()=>{preview=null;}});
  if(opened){preview={...opened,cell,toggle:play,previous:back,next:forward};syncPreview();}
 }
 const frameAt=(track,t)=>npcFrameAt(track,t,mode,timings.get(track));
 const desiredAt=t=>cells.map(cell=>cell.track?frameAt(cell.track,t):null);
 const urls=desired=>[...new Set(desired.flatMap(frame=>frame?.url?[frame.url]:[]))];
 async function paint(desired,t,mine){
  const signature=desired.map(frame=>frame?.index??'').join(':');
  if(signature===lastPaintSignature){paintedTime=t;return true;}
  const staged=await Promise.all(desired.map((frame,i)=>frame?
   cells[i].buffer.stage(frame.url&&cache.value(frame.url)):null));
  if(disposed||mine!==version)return false;
  paintedTime=t;lastPaintSignature=signature;
  for(const [i,frame] of desired.entries()){
   if(!frame)continue;
   const cell=cells[i],{figure,image,buffer,note,trigger}=cell;
   if(!staged[i]?.()){
    if(buffer.ready)continue; // An unavailable next frame must not erase the previous paint.
    note.textContent=frame.url?'읽기 실패':'게시 없음';
    trigger.hidden=false;trigger.setAttribute('aria-disabled','true');trigger.tabIndex=-1;
    continue;
   }
   image.hidden=false;note.hidden=true;trigger.hidden=false;
   trigger.removeAttribute('aria-disabled');trigger.tabIndex=0;figure.dataset.frameIndex=String(frame.index);cell.displayedUrl=frame.url;
  }
  const frame=frameAt(reference,t);
  position.textContent=(frame.position+1)+' / '+referenceTiming.indices.length+' 프레임';
  grid.dataset.frameIndex=String(frame.index);
  // Decoded front nodes remain mounted; pin their encoded blobs as well until displaced.
  visible=cells.flatMap(cell=>cell.displayedUrl?[cell.displayedUrl]:[]);
  cache.pin(visible);syncPreview();return true;
 }
 function setPlaying(value){
  playing=value;
  toggle.textContent=value?'일시 정지':'재생';toggle.setAttribute('aria-pressed',String(value));
  grid.dataset.playbackState=value?'playing':started?'paused':'loading';
  if(value){anchor=clock();schedule();}
  else{cancelAnimationFrame(raf);raf=0;}
  syncPreview();
 }
 function schedule(){if(playing&&!waiting&&!raf)raf=requestAnimationFrame(tick);}
 function tick(time){
  raf=0;
  if(!playing||disposed)return;
  const target=elapsed+Math.max(0,time-anchor),desired=desiredAt(target);
  if(desired.map(frame=>frame?.index??'').join(':')===lastPaintSignature){paintedTime=target;schedule();return;}
  // Do not move the real-time clock for normal playback. A late frame can
  // hold the front buffer, but cannot accumulate delay into the next loop.
  void seek(target,{playback:true});
 }
 async function seek(target,{playback=false}={}){
  const mine=++version,desired=desiredAt(target),wanted=urls(desired);
  waiting=true;
  cache.pin([...visible,...wanted]);
  await Promise.all(wanted.map(url=>cache.load(url,true)));
  if(disposed||mine!==version||!await paint(desired,target,mine))return false;
  if(disposed||mine!==version)return false;
  if(!playback){elapsed=target;anchor=clock();}
  waiting=false;schedule();return true;
 }
 async function warm(){
  // Preload only the selected temporal sample; settings changes reuse stored bytes.
  const mine=++warmVersion,seen=new Set(),byTime=[...tracks.values()].map(track=>
   timings.get(track).indices.map(index=>track.frames.get(index)?.[mode]));
  const last=Math.max(...byTime.map(track=>track.length));
  for(let i=0;i<last&&!disposed&&mine===warmVersion&&!cache.warmLimit;i++){
   const batch=[];
   for(const track of byTime){
    const url=track[i];
    if(url&&!seen.has(url)){seen.add(url);batch.push(cache.load(url));}
   }
   await Promise.all(batch);
  }
 }
 function pause(){
  if(playing){
   elapsed=paintedTime;
   if(waiting){version++;waiting=false;cache.pin(visible);}
  }
  setPlaying(false);
 }
 function step(delta){
  pause();
  const stepMs=referenceTiming.intervalMs,number=Math.floor(paintedTime/stepMs+1e-7)+delta;
  void seek((number<0?referenceTiming.indices.length-1:number)*stepMs);
 }
 previous.addEventListener('click',()=>step(-1));next.addEventListener('click',()=>step(1));
 toggle.addEventListener('click',playbackClick);
 const hidden=()=>{if(document.hidden)pause();};
 const motionChanged=()=>{if(reduced.matches)pause();};
 document.addEventListener('visibilitychange',hidden);
 reduced.addEventListener('change',motionChanged);
 function setTiming(){
  if(disposed)return;
  timings=new Map([...tracks.values()].map(track=>[track,npcPreviewTiming(track,settings)]));
  referenceTiming=timings.get(reference);
  grid.dataset.framePercent=String(settings.percent);
  grid.dataset.frameIntervalMs=String(Number(referenceTiming.intervalMs.toFixed(2)));
  grid.dataset.frameTiming=settings.intervalMs===null?'recorded':'custom';
  grid.dataset.previewFrameCount=String(referenceTiming.indices.length);
  for(const cell of cells)if(cell.track)cell.figure.dataset.frameIntervalMs=String(Number(timings.get(cell.track).intervalMs.toFixed(2)));
  warmVersion++;cancelAnimationFrame(raf);raf=0;lastPaintSignature='';elapsed=0;paintedTime=0;
  void seek(0).then(ready=>{
   if(!ready||disposed)return;
   const hasFrame=cells.some(cell=>cell.figure.dataset.frameIndex!==undefined),canPlay=referenceTiming.indices.length>1;
   status.textContent=hasFrame?'':'첫 프레임을 읽지 못했습니다.';
   for(const button of [previous,toggle,next])button.disabled=!canPlay;
   syncPreview();
   if(!started){started=true;setPlaying(hasFrame&&canPlay&&!reduced.matches&&!document.hidden);}
   else if(!canPlay)setPlaying(false);
   void warm();
  });
 }
 setPlaying(false);
 setTiming();
 return {sourceInterval:recordedInterval(reference.fps),setTiming,dispose(){
  if(disposed)return;disposed=true;preview?.close({restoreFocus:false});setPlaying(false);
  abort.abort();cache.dispose();
  document.removeEventListener('visibilitychange',hidden);
  reduced.removeEventListener('change',motionChanged);
 }};
}
