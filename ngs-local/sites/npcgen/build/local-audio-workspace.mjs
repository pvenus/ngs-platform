import {soundGuideIds,conceptReferenceTargets} from './concept-reference-roles.mjs';
import {sha256Hex} from './browser-sha256.mjs';
import {mountCatalogDetailTabs,mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster,setCatalogRosterCurrent,styleCategoryCreate,styleCategoryEdit,styleCategoryRefresh} from './catalog-roster-edit.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
export const audioEffectType='audio.effect.generate',audioEffectSchema='ngs.audio-effect-generate.v1';
export function validAudioEffectPayload(v){
 const validText=(x,n,control)=>typeof x==='string'&&x.isWellFormed()&&x===x.trim()&&[...x].length>=1&&[...x].length<=n&&!control.test(x);
 return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')==='durationSeconds,projectId,prompt,schemaVersion,title'&&
  v.schemaVersion===audioEffectSchema&&v.projectId==='binari'&&validText(v.title,120,/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u)&&validText(v.prompt,2000,/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u)&&
  Number.isFinite(v.durationSeconds)&&v.durationSeconds>=.25&&v.durationSeconds<=8;
}
const ttsVoiceModelNames=Object.freeze({'qwen3-tts':'Qwen3-TTS',voxcpm2:'VoxCPM2'});
export const ttsVoiceType='audio.tts.voice.generate',ttsVoiceSchema='ngs.audio-tts-voice.v1';
export const ttsVoiceSample='쉿, 잠깐. 저 문 너머에서 들었느냐? … 괜찮다. 내 손을 잡아라. 내가 먼저 가마.';
export function validTtsVoicePayload(v){
 const text=(x,n)=>typeof x==='string'&&x.isWellFormed()&&x.trim()===x&&x.normalize('NFC')===x&&x.length>0&&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(x)&&new TextEncoder().encode(x).length<=n;
 return !!v&&typeof v==='object'&&Object.keys(v).sort().join(',')==='label,model,projectId,referenceText,schemaVersion,voiceDirection'&&typeof v.model==='string'&&Object.hasOwn(ttsVoiceModelNames,v.model)&&
  v.projectId==='binari'&&v.schemaVersion===ttsVoiceSchema&&
  text(v.label,160)&&text(v.voiceDirection,3200)&&text(v.referenceText,1100)&&/[가-힣]/u.test(v.referenceText);
}
export const ttsDialogueType='audio.tts.dialogue.generate',ttsDialogueSchema='ngs.audio-tts-dialogue.v1';
const ttsId=/^request\.official\.[a-f0-9]{64}$/u;
const ttsHash=/^[a-f0-9]{64}$/u;
function fields(row,names){return row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).sort().join(',')===names;}
const isString=(v,re)=>typeof v==='string'&&re.test(v);
const ttsPin=v=>fields(v,'id,sha256')&&isString(v.id,ttsId)&&isString(v.sha256,ttsHash);
export function validTtsDialoguePayload(v){
 if(v?.mode==='direct')return validTtsDirectPayload(v);
 const custom=v&&Object.hasOwn(v,'performanceRequest');
 return fields(v,custom?'actorId,lineId,lineTextSha256,npcId,performanceRequest,projectId,schemaVersion,story,voice':
  'actorId,lineId,lineTextSha256,npcId,projectId,schemaVersion,story,voice')&&(!custom||validPerformanceRequest(v.performanceRequest))&&
  v.projectId==='binari'&&v.schemaVersion===ttsDialogueSchema&&isString(v.actorId,ttsId)&&ttsPin(v.story)&&ttsPin(v.voice)&&
  [v.npcId,v.lineId].every(x=>isString(x,/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/u))&&isString(v.lineTextSha256,ttsHash);
}
const dialogueSpeech=x=>typeof x==='string'&&x.isWellFormed()&&x.length>0&&x===x.trim()&&x.normalize('NFC')===x&&
 !/[\[\]\x00-\x1f\x7f]/u.test(x)&&new TextEncoder().encode(x).length<=3200;
const inlineDirectionPrefix='큐시트: ', inlineDirectionTag=/(?<!\S)\[([A-Za-z]+(?:[ -][A-Za-z]+){0,3})\] /gu;
function validDirectDirection(direction,spoken){
 if(typeof direction!=='string'||!direction.isWellFormed()||direction!==direction.trim()||
    direction.normalize('NFC')!==direction||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(direction))return false;
 if(!direction.startsWith(inlineDirectionPrefix))return new TextEncoder().encode(direction).length<=3200;
 if(new TextEncoder().encode(direction).length>16384)return false;
 const tagged=direction.slice(inlineDirectionPrefix.length),tags=[...tagged.matchAll(inlineDirectionTag)];
 return tags.length>0&&tags.every(x=>x[1].length<=32)&&tagged.replace(inlineDirectionTag,'')===spoken;
}
export function validTtsDirectPayload(v){
 return fields(v,'actorId,direction,mode,npcId,projectId,schemaVersion,text,voice')&&
  v.projectId==='binari'&&v.mode==='direct'&&v.schemaVersion===ttsDialogueSchema&&isString(v.actorId,ttsId)&&ttsPin(v.voice)&&
  isString(v.npcId,/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/u)&&dialogueSpeech(v.text)&&/\p{Script=Hangul}/u.test(v.text)&&validDirectDirection(v.direction,v.text);
}
const validPerformanceRequest=v=>typeof v==='string'&&v.length>0&&v.isWellFormed()&&v===v.trim()&&v.normalize('NFC')===v&&
 !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(v)&&new TextEncoder().encode(v).length<=3200;
function ttsDirectPayload(actor,text,direction){
 return {schemaVersion:ttsDialogueSchema,projectId:'binari',mode:'direct',actorId:actor?.actorId,npcId:actor?.settings?.npcId,
  voice:actor?.settings?.tts,text:text.trim().normalize('NFC'),direction:direction.trim().normalize('NFC')};
}
export async function ttsLinePayload(actor,story,sha256,lineId,performanceRequest=''){
 const beat=story?.script?.beats.find(row=>row.id===lineId&&row.kind==='dialogue');
 if(!actor||!beat||!dialogueSpeech(beat.text)||
    !story?.bindings?.actors?.some(row=>row.roleId===beat.roleId&&row.actorId===actor.actorId))
  throw Error('NGS_AUDIO_TTS_PAYLOAD_INVALID');
 const payload={schemaVersion:ttsDialogueSchema,projectId:'binari',actorId:actor.actorId,npcId:actor.settings?.npcId,
  ...(performanceRequest?{performanceRequest}:{}),story:{id:story.storyId,sha256},lineId,lineTextSha256:await sha256Hex(new TextEncoder().encode(beat.text)),voice:actor.settings?.tts};
 if(!validTtsDialoguePayload(payload))throw Error('NGS_AUDIO_TTS_PAYLOAD_INVALID');
 return payload;
}
const audioRequestType='audio.generate',schemaVersion='ngs.audio-generate.v1';
export const audioSeparationType='audio.separate',audioSeparationSchema='ngs.audio-separate.v1';
const officialAudioId=/^request\.official\.[a-f0-9]{64}$/u;
const audioSha256=/^[a-f0-9]{64}$/u;
export function validAudioSeparationPayload(value){
 return value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).sort().join(',')==='projectId,schemaVersion,sourceOfficialRequestId,sourceSha256'&&
  value.schemaVersion===audioSeparationSchema&&value.projectId==='binari'&&
  typeof value.sourceOfficialRequestId==='string'&&value.sourceOfficialRequestId.length===81&&officialAudioId.test(value.sourceOfficialRequestId)&&
  typeof value.sourceSha256==='string'&&value.sourceSha256.length===64&&audioSha256.test(value.sourceSha256);
}
export function audioResultTaskKey(meta,id){
 if(!Object.hasOwn(meta,'separation'))return 'audio_generate';
 const source=meta.separation;
 if(!source||typeof source!=='object'||Array.isArray(source)||
   Object.keys(source).sort().join(',')!=='sourceOfficialRequestId,sourceSha256'||
   source.sourceOfficialRequestId===id||
   !validAudioSeparationPayload({schemaVersion:audioSeparationSchema,projectId:'binari',...source}))return null;
 return 'audio_separate';
}
const kinds=[['bgm','BGM'],['effect','효과음'],['tts','TTS']];
const id=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const receiptId=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const definite=new Set(['NGS_AUDIO_TTS_PAYLOAD_INVALID','REQUEST_SUBMIT_INVALID','NGS_AUDIO_GENERATE_PAYLOAD_INVALID',
 'NGS_AUDIO_DELETE_PAYLOAD_INVALID','NGS_AUDIO_EFFECT_PAYLOAD_INVALID','NGS_AUDIO_SEPARATE_PAYLOAD_INVALID','AUDIO_SEPARATION_UNAVAILABLE',
 'AUDIO_SEPARATION_SOURCE_NOT_FOUND','SPACE_QUEUE_WRITE_NOT_GRANTED','AUDIO_WORKSPACE_UNAVAILABLE','OFFICIAL_REQUEST_IDEMPOTENCY_CONFLICT','PROJECT_OR_RESOURCE_DENIED',
 'LOCAL_SIGN_IN_REQUIRED','LOCAL_SESSION_EXPIRED_OR_REVOKED','FRONTEND_SESSION_CONTEXT_CHANGED',
 'CSRF_INVALID','ORIGIN_OR_CSRF_REJECTED']);
const limits=Object.freeze({title:120,brief:4000,conceptText:4000,lyrics:4000});
const directConcept='direct',requestBytes=32*1024;
const baseAudioKeys=['brief','conceptId','durationSeconds','kind','projectId','schemaVersion','text','title'];
const optionalAudioKeys=['conceptText','lyricsRequest','targetDurationSeconds'];

const control=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;
function validText(value,max,multiline=true){
 return typeof value==='string'&&value.isWellFormed()&&value===value.trim()&&value!==''&&[...value].length<=max&&
  !control.test(value)&&(multiline||!/[\r\n\t\u2028\u2029]/u.test(value));
}

function validLyrics(value){
 return typeof value==='string'&&value.isWellFormed()&&value.trim()!==''&&
  [...value].length<=limits.lyrics&&!control.test(value);
}
export function validLocalAudioPayload(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||
    !baseAudioKeys.every(key=>Object.hasOwn(v,key))||
    !Object.keys(v).every(key=>baseAudioKeys.includes(key)||optionalAudioKeys.includes(key))||
    v.schemaVersion!==schemaVersion||v.projectId!=='binari'||v.kind!=='bgm'||
    typeof v.conceptId!=='string'||!id.test(v.conceptId)||
    !validText(v.title,limits.title,false)||!validText(v.brief,limits.brief))return false;
 const direct=v.conceptId===directConcept,hasConceptText=Object.hasOwn(v,'conceptText');
 if(direct!==hasConceptText||direct&&!validText(v.conceptText,limits.conceptText))return false;
 const requested=Object.hasOwn(v,'lyricsRequest');
 if(requested&&(!validText(v.lyricsRequest,limits.lyrics)||v.text!==''))return false;
 if(Object.hasOwn(v,'targetDurationSeconds')&&(v.durationSeconds!==null||v.targetDurationSeconds!==60))return false;
 return v.durationSeconds===null?(v.text===''||validLyrics(v.text)):
  v.text===''&&!requested&&Number.isFinite(v.durationSeconds)&&v.durationSeconds>=10&&v.durationSeconds<=30;
}
export function soundConceptOptions(index,targets=conceptReferenceTargets){
 if(index?.projectId!=='binari'||index.tab!=='concept'||!Array.isArray(index.items))return [];
 const switched=Object.keys(targets).length>0;
 const ids=switched?soundGuideIds.map(id=>targets[id]):soundGuideIds;
 const flat=switched||!Object.hasOwn(index,'groups');
 if(!flat&&(!Array.isArray(index.groups)||!index.groups.some(group=>group?.id==='group.sound')))return [];
 const found=new Set();
 return index.items.flatMap(row=>{
  if((flat?!ids.includes(row?.id):row?.groupId!=='group.sound')||row.archived===true||row.id===directConcept||typeof row.id!=='string'||!id.test(row.id)||
     typeof row.label!=='string'||!row.label.trim()||found.has(row.id))return [];
  found.add(row.id);return [{id:row.id,label:row.label}];
 });
}
export function makeAudioPayload({kind,title,conceptId,brief,duration,targetFullLength=false,conceptText,lyricsRequest,lyricsText},options){
 const v={schemaVersion,projectId:'binari',kind,title:title.trim(),conceptId,brief:brief.trim(),
  text:lyricsText??'',
  durationSeconds:duration===null||typeof duration==='string'&&!duration.trim()?null:Number(duration)};
 if(lyricsText!==undefined&&!validLyrics(lyricsText))throw Error('AUDIO_FORM_INVALID');
 if(conceptText!==undefined)v.conceptText=conceptText.trim();
 if(lyricsRequest!==undefined)v.lyricsRequest=lyricsRequest.trim();
 if(targetFullLength)v.targetDurationSeconds=60;
 if((conceptId!==directConcept&&!options.some(row=>row.id===conceptId))||!validLocalAudioPayload(v))
  throw Error('AUDIO_FORM_INVALID');
 const bytes=new TextEncoder().encode(JSON.stringify({requestType:audioRequestType,idempotencyKey:'x'.repeat(36),payload:v})).length;
 if(bytes>requestBytes)throw Error('AUDIO_FORM_TOO_LARGE');
 return v;
}

export function createAudioIntake(submit,{uuid=()=>browserRequestId(),requestType=audioRequestType}={}){
 let pending=null,busy=false,receipt=null;
 return {
  get uncertain(){return pending!==null&&!receipt;},
  async send(makePayload){
   if(busy||receipt)return null;
   if(!pending)pending={requestType,idempotencyKey:uuid(),payload:makePayload()};
   busy=true;
   try{
    const response=await submit(pending),value=await response.json();
    if(isQueuedRequest(response,value)){receipt=value;return value;}
    if(response.status===201&&value?.status==='registered'&&typeof value.officialRequestId==='string'&&
       receiptId.test(value.officialRequestId)&&Object.keys(value).sort().join(',')==='officialRequestId,status'){
     receipt=value;return value;
    }
    if((response.status>=400&&response.status<500&&definite.has(value?.error))||
       ([ttsVoiceType,ttsDialogueType].includes(requestType)&&response.status===503&&value?.error==='NGS_AUDIO_TTS_UNAVAILABLE')){
     pending=null;throw Object.assign(Error(value.error),{definitive:true});
    }
    throw Error('AUDIO_RECEIPT_UNCONFIRMED');
   }finally{busy=false;}
  },
 };
}

export async function readAudioSoundConcepts({post,request,signal}){
 const scope='binari/concept',comparison=await post('compare',{scope});
 if(signal.aborted)return [];
 if(comparison.unavailable?.includes(''))throw Error('AUDIO_SOUND_CONCEPTS_UNAVAILABLE');
 for(const row of comparison.groups){
  if(row.folder===''||soundGuideIds.some(id=>(conceptReferenceTargets[id]??id)===row.folder))await post('refresh',{scope,folder:row.folder});
 }
 if(signal.aborted)return [];
 return soundConceptOptions(await request('/api/project-workspace?projectId=binari&tab=concept'));
}

function node(tag,className='',label){
 const child=document.createElement(tag);
 if(className)child.className=className;
 if(label!==undefined)child.textContent=label;
 return child;
}
function separationIcon(){
 const ns='http://www.w3.org/2000/svg';
 const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 for(const [name,value] of Object.entries({class:'audio-separate-icon',viewBox:'0 0 24 24','aria-hidden':'true',
  fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round'}))svg.setAttribute(name,value);
 path.setAttribute('d','M4 12h5c5 0 4-6 9-6h2m-4-3 4 3-4 3M9 12c5 0 4 6 9 6h2m-4-3 4 3-4 3');
 svg.append(path);return svg;
}
function field(label,tag,options){
 const wrapper=node('label','',label),input=Object.assign(node(tag),options);wrapper.append(input);return {wrapper,input};
}
export const audioIndex='/api/audio-workspace?projectId=binari';
const formatter=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2});
const playlists=new WeakMap(),audioPageSize=30;
function makePlaylist(container,signal,{request,refresh,submitDelete,onDeleteAccepted=()=>{},submitSeparation,onSeparationAccepted=()=>{}}={}){
 const list=node('ol','audio-results-list'),empty=node('p','meta','아직 게시된 BGM이 없습니다.');
 const actions=node('div','audio-playlist-actions'),playSelected=node('button','concept-category-trigger','선택 재생');
 const selectAll=node('button','concept-category-trigger','현재 페이지 전체 선택'),selectionCount=node('span','meta');
 const edit=styleCategoryEdit(node('button','concept-category-trigger'));
 edit.type='button';edit.title='목록 편집 · 재생·삭제할 곡 선택';
 for(const button of [playSelected,selectAll])button.classList.add('category-roster-button');
 const nav=node('nav','audio-playlist-pages'),previous=node('button','concept-category-trigger','이전'),
  pageStatus=node('span','meta'),next=node('button','concept-category-trigger','다음');
 for(const button of [playSelected,selectAll,previous,next]){button.type='button';button.classList.add('category-roster-button');}
 playSelected.disabled=true;actions.append(edit,playSelected,selectAll,selectionCount);actions.hidden=true;
 if(refresh){
  const reload=styleCategoryRefresh(node('button','concept-category-trigger'));
  reload.type='button';reload.addEventListener('click',async()=>{
   if(signal?.aborted||reload.disabled)return;
   reload.disabled=true;try{await refresh();}finally{reload.disabled=false;}
  });
  actions.append(reload);
 }
 selectionCount.setAttribute('role','status');nav.setAttribute('aria-label','BGM 목록 페이지');
 pageStatus.setAttribute('role','status');nav.append(previous,pageStatus,next);nav.hidden=true;
 const head=node('div','audio-playlist-columns'+(submitSeparation?' audio-with-separation':''));
 head.setAttribute('aria-hidden','true');
 head.append(node('span'),node('span'),node('span','','제목'),node('span','','BPM'),node('span','','총길이'));
 if(submitSeparation)head.append(node('span'));
 const now=node('div','audio-now-playing'),label=node('p','audio-now-title'),player=node('audio'),error=node('p','meta error');
 player.controls=true;player.preload='none';now.hidden=true;list.hidden=true;head.hidden=true;
 error.setAttribute('role','status');now.append(label,player,error);
 container.replaceChildren(now,actions,head,list,nav,empty);
 const checked=new Set();
 let editing=false,selected=null,allRows=new Map(),activeButtons=new Map(),page=0,queued=[],playAttempt=0,deleting=false;
 const separations=new Map();
 let pages=[],epoch=0,loading=false,firstSignature=null,pageError='';
 const deletions=new Map(),deleteButton=node('button','concept-category-trigger audio-delete category-roster-button','선택 삭제'),
  deleteSummary=node('p','meta'),dialog=node('dialog','npc-one-stop-dialog audio-dialog'),
  heading=node('h2','','선택한 BGM 삭제'),description=node('p'),targets=node('ul'),
  footer=node('div','audio-delete-actions'),cancel=node('button','','취소'),confirm=node('button','audio-delete','삭제 요청');
 const candidates=()=>{
  const seen=new Set();
  return [...allRows.values()].filter(({row,audioId})=>{
   if(!audioId||!checked.has(row.url)||seen.has(audioId)||deletions.get(audioId)?.state==='registered')return false;
   seen.add(audioId);return true;
  });
 };
 const updateSelection=()=>{
  edit.disabled=deleting;
  edit.setAttribute('aria-pressed',String(editing));
  playSelected.hidden=selectAll.hidden=selectionCount.hidden=deleteButton.hidden=!editing;
  playSelected.disabled=deleting||checked.size===0;
  const current=pages[page]?.rows??[];
  selectAll.disabled=deleting||!current.length;
  selectAll.textContent=current.length&&current.every(({row})=>checked.has(row.url))?'현재 페이지 선택 해제':'현재 페이지 전체 선택';
  selectionCount.textContent=checked.size+'곡 선택';
  deleteButton.disabled=!editing||deleting||candidates().length===0;
 };
 edit.addEventListener('click',()=>{
  if(signal?.aborted||deleting)return;
  editing=!editing;if(!editing)checked.clear();
  updateSelection();paint();
 });
 updateSelection();
 if(submitDelete){
  let confirmed=[];
  deleteButton.type=cancel.type=confirm.type='button';deleteButton.disabled=true;
  heading.id='bgm-delete-title';description.id='bgm-delete-description';
  dialog.setAttribute('aria-labelledby',heading.id);dialog.setAttribute('aria-describedby',description.id);
  deleteSummary.setAttribute('role','status');deleteSummary.hidden=true;
  footer.append(cancel,confirm);dialog.append(heading,description,targets,footer);
  actions.append(deleteButton);container.append(deleteSummary,dialog);
  deleteButton.addEventListener('click',()=>{
   if(dialog.open||signal?.aborted||deleting)return;
   confirmed=candidates();
   if(!confirmed.length)return;
   description.textContent='선택한 '+confirmed.length+'곡의 삭제를 요청할까요?';
   targets.replaceChildren(...confirmed.map(({row})=>node('li','',row.title)));
   dialog.showModal();cancel.focus();
  });
  cancel.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{if(!signal?.aborted&&!deleteButton.disabled)deleteButton.focus();});
  signal?.addEventListener('abort',()=>{if(dialog.open)dialog.close();},{once:true});
  confirm.addEventListener('click',async()=>{
   if(!dialog.open||signal?.aborted||deleting)return;
   const batch=confirmed.filter(({row})=>allRows.has(row.url));
   if(!batch.length){dialog.close();return;}
   deleting=true;updateSelection();dialog.close();
   const stats={registered:0,rejected:0,uncertain:0},accepted=[];
   deleteSummary.hidden=false;deleteSummary.textContent=batch.length+'곡의 삭제 요청을 접수 중입니다.';
   for(const {row,audioId} of batch){
    if(signal?.aborted)break;
    let operation=deletions.get(audioId);
    if(!operation){operation={state:'queued',intake:createAudioIntake(submitDelete,{requestType:'audio.delete'})};deletions.set(audioId,operation);}
    try{
     const receipt=await operation.intake.send(()=>({schemaVersion:'ngs.audio-delete.v1',projectId:'binari',officialRequestId:audioId}));
     if(!receipt)continue;
     operation.state='registered';checked.delete(row.url);stats.registered++;accepted.push(audioId);
    }catch(error){
     operation.state=error.definitive?'rejected':'uncertain';stats[operation.state]++;
    }
    if(!signal?.aborted)paint();
   }
   deleting=false;
   if(signal?.aborted)return;
   deleteSummary.textContent=['삭제 요청 저장 '+stats.registered+'곡',stats.rejected?'접수 실패 '+stats.rejected+'곡':'',
    stats.uncertain?'접수 확인 필요 '+stats.uncertain+'곡':''].filter(Boolean).join(' · ')+
    (stats.registered?' · 파일 동기화 후 목록에서 사라집니다.':'');
   if(!stats.rejected&&!stats.uncertain&&!checked.size)editing=false;
   updateSelection();paint();
   if(!editing)edit.focus();
   else if(!deleteButton.disabled)deleteButton.focus();
   else if(!playSelected.disabled)playSelected.focus();
   else if(!selectAll.disabled)selectAll.focus();
   if(accepted.length)onDeleteAccepted(accepted);
  });
 }
 playSelected.addEventListener('click',()=>{
  queued=[...allRows.keys()].filter(url=>checked.has(url));
  playNext();
 });
 selectAll.addEventListener('click',()=>{
  if(signal?.aborted)return;
  const current=pages[page]?.rows??[];
  const clear=current.every(({row})=>checked.has(row.url));
  for(const {row} of current){if(clear)checked.delete(row.url);else checked.add(row.url);}
  updateSelection();paint();
 });
 previous.addEventListener('click',()=>{if(!signal?.aborted&&page>0){++epoch;loading=false;pageError='';--page;renderPage();}});
 next.addEventListener('click',async()=>{
  if(signal?.aborted||loading)return;
  if(pages[page+1]){pageError='';++page;renderPage();return;}
  const cursor=pages[page]?.nextCursor;
  if(!cursor||typeof request!=='function')return;
  const attempt=++epoch;
  loading=true;pageError='';renderPage();
  try{
   const nextPage=normalizeAudioPage(await request(audioIndex+'&cursor='+encodeURIComponent(cursor)));
   if(signal?.aborted||epoch!==attempt)return;
   if(nextPage.nextCursor===cursor)throw Error('AUDIO_PAGE_INVALID');
   if(nextPage.rows.length){
    pages.push(nextPage);
    for(const item of nextPage.rows)allRows.set(item.row.url,item);
    ++page;
   }else pages[page]={...pages[page],nextCursor:null};
  }catch{
   if(!signal?.aborted&&epoch===attempt)pageError='다음 페이지를 불러오지 못했습니다.';
  }finally{
   if(!signal?.aborted&&epoch===attempt){loading=false;renderPage();}
  }
 });
 function playNext(){
  if(signal?.aborted)return;
  while(queued.length){
   const row=allRows.get(queued.shift())?.row;
   if(row){select(row,true);return;}
  }
 }
 function paint(){
  for(const [url,{button,item,title,audioId,deleteStatus,separate,separateStatus,check}] of activeButtons){
   const current=selected===url,playing=current&&!player.paused&&!player.ended;
   item.classList.toggle('audio-result-current',current);
   button.textContent=playing?'❚❚':'▶';
   button.setAttribute('aria-label',title+(playing?' 일시 정지':' 재생'));
   button.setAttribute('aria-pressed',String(current));
   const deletion=deletions.get(audioId)?.state;
   if(deleteStatus){
    deleteStatus.textContent={registered:'삭제 요청 저장됨',rejected:'삭제 접수 실패',uncertain:'접수 확인 필요'}[deletion]??'';
    deleteStatus.hidden=!deleteStatus.textContent;
   }
   if(separate){
    const state=separations.get(url)?.state;
    separate.disabled=state==='pending'||state==='queued';
    const action=state==='uncertain'?'같은 접수 다시 확인':'보컬 분리 요청';
    separate.title=action;separate.setAttribute('aria-label',title+' '+action);
    separateStatus.textContent={pending:'반주 요청 접수 중…',queued:'반주 요청 저장됨',rejected:'반주 요청을 접수하지 못했습니다.',
     uncertain:'접수 확인 필요'}[state]??'';
    separateStatus.hidden=!separateStatus.textContent;
   }
   check.checked=checked.has(url);check.hidden=!editing;check.disabled=deleting;
  }
 }
 for(const event of ['playing','play','pause'])player.addEventListener(event,paint);
 player.addEventListener('ended',()=>{paint();playNext();});
 player.addEventListener('error',()=>{if(selected)error.textContent='이 곡을 재생하지 못했습니다.';});
 function select(row,fromQueue=false){
  if(signal?.aborted)return;
  const attempt=++playAttempt;
  error.textContent='';
  if(!fromQueue)queued=[];
  if(selected===row.url&&!player.paused&&!player.ended&&!fromQueue){player.pause();return;}
  if(fromQueue&&selected===row.url)player.currentTime=0;
  if(selected!==row.url){
   player.pause();selected=row.url;player.src=row.url;
   label.textContent=row.title;player.setAttribute('aria-label',row.title+' 재생 컨트롤');now.hidden=false;
  }
  paint();
  void player.play().catch(cause=>{
   if(attempt===playAttempt&&cause?.name!=='AbortError')error.textContent='이 곡을 재생하지 못했습니다.';
  });
 }
 function releasePlayer(){
  ++playAttempt;selected=null;player.pause();player.removeAttribute('src');player.load();now.hidden=true;error.textContent='';
 }
 signal?.addEventListener('abort',()=>{queued=[];releasePlayer();},{once:true});
 function renderPage(){
  const start=page*audioPageSize,rows=pages[page]?.rows??[];
  const nextButtons=new Map(),entries=[];
  for(const {row,audioId} of rows){
   const item=node('li','audio-result'+(submitSeparation?' audio-with-separation':'')),button=node('button','audio-play', '▶'),check=node('input','audio-select');
   check.type='checkbox';check.hidden=!editing;check.checked=checked.has(row.url);check.setAttribute('aria-label',row.title+' 선택');
   check.addEventListener('change',()=>{if(!editing||deleting)return;if(check.checked)checked.add(row.url);else checked.delete(row.url);updateSelection();});
   button.type='button';button.addEventListener('click',()=>select(row));
   const title=node('button','audio-track-title',row.title);
   title.type='button';title.addEventListener('click',()=>select(row));
   if(row.manual===true)title.title='수동 등록 음원';
   const modeled=Number.isInteger(row.bpm)&&row.bpm>=30&&row.bpm<=300&&row.bpmBasis==='model';
   const bpm=node('span','audio-bpm',modeled?formatter.format(row.bpm):'—');
   bpm.setAttribute('aria-label',modeled?bpm.textContent+' BPM (모델 추정)':'BPM 미제공');
   if(modeled)bpm.title='모델 추정 BPM';
   const duration=node('span','audio-duration',formatter.format(row.durationSeconds)+'초');
   duration.setAttribute('aria-label','총길이 '+duration.textContent);
   const deleteStatus=submitDelete?node('span','audio-delete-status'):null;
   const source=submitSeparation&&row.manual!==true&&row.separated!==true?audioSeparationSource(row):null;
   const separate=source?node('button','audio-separate'):null;
   const separateStatus=separate?node('span','audio-separate-status'):null;
   const separateSlot=submitSeparation?node('span','audio-separate-slot'):null;
   if(separate){
    separate.type='button';
    separate.append(separationIcon());separateSlot.append(separate);
    separateStatus.setAttribute('role','status');separateStatus.hidden=true;
    separate.addEventListener('click',async()=>{
     if(signal?.aborted||!allRows.has(row.url))return;
     let op=separations.get(row.url);
     if(op?.state==='pending'||op?.state==='queued')return;
     if(!op){op={intake:createAudioIntake(submitSeparation,{requestType:audioSeparationType})};separations.set(row.url,op);}
     op.state='pending';paint();
     let receipt;
     try {receipt=await op.intake.send(()=>source);op.state='queued';}
     catch(error){op.state=error.definitive?'rejected':'uncertain';}
     if(signal?.aborted)return;
     paint();
     if(receipt)onSeparationAccepted(receipt);
    });
   }
   let song=title;
   if(deleteStatus||separate){
    song=node('span','audio-track-song'+(separate?' audio-track-separable':''));song.append(title);
    if(deleteStatus)song.append(deleteStatus);
    if(separateStatus)song.append(separateStatus);
   }
   item.append(check,button,song,bpm,duration);
   if(separateSlot)item.append(separateSlot);
   nextButtons.set(row.url,{button,item,title:row.title,row,audioId,deleteStatus,separate,separateStatus,check});entries.push(item);
  }
  activeButtons=nextButtons;
  list.replaceChildren(...entries);
  updateSelection();
  list.hidden=head.hidden=entries.length===0;actions.hidden=entries.length===0&&!refresh;
  empty.hidden=entries.length!==0;empty.textContent='아직 게시된 BGM이 없습니다.';
  const more=!!pages[page+1]||!!pages[page]?.nextCursor;
  nav.hidden=page===0&&!more&&!pageError;previous.disabled=page===0;next.disabled=loading||!more;
  pageStatus.textContent=loading?'다음 페이지를 읽고 있습니다.':pageError||
   (entries.length?(page+1)+' 페이지 · '+(start+1)+'–'+(start+entries.length)+'곡':'');
  paint();
 }
 return (data,{force=false,removed=[]}={})=>{
  if(signal?.aborted)return;
  if(data===null){empty.textContent='게시된 BGM을 읽고 있습니다.';return;}
  const first=normalizeAudioPage(data),signature=JSON.stringify(data);
  if(!force&&firstSignature===signature)return;
  firstSignature=signature;++epoch;loading=false;pageError='';page=0;pages=[first];
  allRows=new Map(first.rows.map(item=>[item.row.url,item]));
  for(const url of checked)if(!allRows.has(url))checked.delete(url);
  queued=queued.filter(url=>allRows.has(url));
  if(selected&&(removed.includes(publishedAudioId({url:selected}))||first.nextCursor===null&&!allRows.has(selected)))releasePlayer();
  renderPage();
 };
}
function normalizeAudioPage(data){
 if(data?.projectId!=='binari'||!Array.isArray(data.results)||data.results.length>audioPageSize||
    !(data.nextCursor===null||typeof data.nextCursor==='string'&&/^a[12]\./u.test(data.nextCursor)&&data.nextCursor.length<=2048))
  throw Error('AUDIO_PAGE_INVALID');
 const rows=new Map();
 for(const row of data.results){
  if(typeof row?.title!=='string'||typeof row.url!=='string'||!row.url.startsWith(audioIndex+'&id=')||
     !Number.isFinite(row.durationSeconds)||row.durationSeconds<=0||rows.has(row.url))continue;
  rows.set(row.url,{row,audioId:publishedAudioId(row)});
 }
 return {rows:[...rows.values()],nextCursor:data.nextCursor};
}
export function showAudioResults(container,data,signal,options,refreshOptions){
 let display=playlists.get(container);
 if(!display){display=makePlaylist(container,signal,options);playlists.set(container,display);}
 display(data,refreshOptions);
}

export async function refreshAudioResults({post,request,signal,display}){
 const scope='binari/audio',read=()=>request(audioIndex);let available=false;
 try{const initial=await read();if(!signal.aborted){display(initial);available=true;}}catch{/* Try refreshing the exact audio scope. */}
 if(signal.aborted)return;
 const comparison=await post('compare',{scope});
 if(signal.aborted)return;
 let applied=false,failed=!!comparison.unavailable?.length;
 for(const {folder} of comparison.groups){
  if(signal.aborted)return;
  try{await post('refresh',{scope,folder});applied=true;}catch{failed=true;}
 }
 if(!signal.aborted&&(applied||!available)){const next=await read();if(!signal.aborted)display(next);}
 if(failed)throw Error('AUDIO_RESULT_SYNC_UNAVAILABLE');
}

const refreshDelay=60_000,maxAcceptedChecks=10;
function untilNextAudioCheck(signal,ms){
 if(signal.aborted)return Promise.resolve(false);
 return new Promise(resolve=>{
  const completed=ready=>{
   clearTimeout(timer);signal.removeEventListener('abort',aborted);resolve(ready);
  };
  const aborted=()=>completed(false),timer=setTimeout(()=>completed(true),ms);
  signal.addEventListener('abort',aborted,{once:true});
 });
}
function audioSeparationSource(row){
 if(typeof row?.url!=='string'||!row.url.startsWith(audioIndex+'&id='))return null;
 const [sourceOfficialRequestId,sourceSha256,...extra]=row.url.slice((audioIndex+'&id=').length).split('&sha256=');
 const payload={schemaVersion:audioSeparationSchema,projectId:'binari',sourceOfficialRequestId,sourceSha256};
 return !extra.length&&validAudioSeparationPayload(payload)?payload:null;
}
const publishedAudioId=row=>audioSeparationSource(row)?.sourceOfficialRequestId??null;
async function exactPublishedAudio(request,id){
 const value=await request(audioIndex+'&resultId='+encodeURIComponent(id));
 if(value?.projectId!=='binari'||!(value.result===null||publishedAudioId(value.result)===id))
  throw Error('AUDIO_RESULT_INVALID');
 return value.result;
}
export async function followDeletedAudioResults({ids,post,request,signal,onChanged,wait=untilNextAudioCheck}){
 const pending=new Set(ids.filter(id=>typeof id==='string'&&officialAudioId.test(id)));
 for(let check=0;pending.size&&check<maxAcceptedChecks;check++){
  if(!await wait(signal,check===0?5000:refreshDelay)||signal.aborted)return false;
  try{
   const scope='binari/audio',comparison=await post('compare',{scope});
   for(const group of comparison.groups){
    if(signal.aborted)return false;
    if(pending.has(group.folder))await post('refresh',{scope,folder:group.folder});
   }
  }catch{/* A receipt does not guarantee publication. */}
  const removed=[];
  for(const id of pending){
   if(signal.aborted)return false;
   try{if(await exactPublishedAudio(request,id)===null&&!signal.aborted){pending.delete(id);removed.push(id);}}
   catch{/* A failed exact read is not evidence of deletion. */}
  }
  if(removed.length&&!signal.aborted)try{await onChanged(removed);}catch{for(const id of removed)pending.add(id);}
 }
 return !pending.size;
}
export async function followAcceptedAudioResult({id,post,request,signal,onChanged,wait=untilNextAudioCheck}){
 if(typeof id!=='string'||!officialAudioId.test(id)||signal.aborted)return false;
 const scope='binari/audio/'+id;
 async function found(){
  try{
   const row=await exactPublishedAudio(request,id);
   if(!signal.aborted&&row){await onChanged();return true;}
  }catch{/* Keep the published view until the exact result is available. */}
  return false;
 }
 for(let check=0;check<maxAcceptedChecks;check++){
  if(!await wait(signal,refreshDelay)||signal.aborted)return false;
  if(await found())return true;
  try{
   const comparison=await post('compare',{scope});
   if(signal.aborted)return false;
   if(comparison.groups.some(row=>row.folder==='')){
    await post('refresh',{scope,folder:''});
    if(!signal.aborted&&await found())return true;
   }
  }catch{/* A transient sync error does not change the official receipt. */}
 }
 return false;
}

export function mountAudioWorkspace({items,detail,concepts=[],loadConcepts,signal,submit,allowFullLength=true,onAccepted=()=>{},effectHref=null,rosterCreate=false}){
 let working=false,intake=createAudioIntake(submit);
 const resultList=node('section','audio-results');
 resultList.setAttribute('aria-label','게시된 BGM');
 const toolbar=node('div','audio-playlist-toolbar'),title=node('h3','','BGM');
 const open=styleCategoryCreate(node('button','concept-category-trigger audio-add'),'BGM 생성 요청');open.type='button';
 open.setAttribute('aria-label','BGM 생성 요청');open.setAttribute('aria-haspopup','dialog');open.title='BGM 생성 요청';
 open.disabled=typeof submit!=='function';toolbar.append(title,open);
 if(!rosterCreate)detail.replaceChildren(toolbar);
 const controls=kinds.map(([kind,label])=>{
  const entry=node('li');
  if(kind==='effect'&&effectHref){const link=node('a','request-item audio-kind',label);link.href=effectHref;entry.append(link);return entry;}
  const button=node('button','request-item audio-kind',label);button.type='button';
  button.disabled=kind!=='bgm';button.setAttribute('aria-pressed',String(kind==='bgm'));
  if(kind!=='bgm')button.title='아직 지원하지 않습니다.';
  entry.append(button);return entry;
 });
 if(!rosterCreate)items.replaceChildren(...controls);
 if(open.disabled){if(!rosterCreate)detail.append(resultList);return rosterCreate?open:resultList;}
 const dialog=node('dialog','npc-one-stop-dialog audio-dialog'),header=node('header'),heading=node('h2','','BGM 생성 요청');
 heading.id='bgm-create-title';dialog.setAttribute('aria-labelledby',heading.id);
 const close=node('button','','닫기');close.type='button';header.append(heading,close);
 const form=node('form','one-stop-intake audio-intake'),inputs=node('fieldset');
 inputs.append(node('legend','','BGM 생성 조건'));
 const fields=node('div','concept-category-fields');
 const name=field('제목','input',{required:true,maxLength:limits.title,autocomplete:'off'});
 const concept=field('사운드 컨셉','select',{required:true});
 const empty=node('option','','카테고리를 선택하세요');empty.value='';
 const direct=node('option','','직접 입력');direct.value=directConcept;
 function setConceptOptions(){
  const selected=concept.input.value;
  const choices=concepts.filter(row=>row.id!==directConcept);
  concept.input.replaceChildren(empty,...choices.map(row=>Object.assign(node('option','',row.label),{value:row.id})),direct);
  concept.input.value=selected===directConcept||choices.some(row=>row.id===selected)?selected:'';
 }
 setConceptOptions();
 const conceptText=field('사운드 컨셉 직접 입력','textarea',{maxLength:limits.conceptText});
 const brief=field('제작 설명','textarea',{required:true,maxLength:limits.brief});
 const duration=field('길이 (초, 선택)','input',{type:'number',min:10,max:30,step:'any',placeholder:'비우면 모델이 결정'});
 const full=allowFullLength?field('완곡 (60초 이상 목표)','input',{type:'checkbox'}):null;
 const vocals=field('가사 입력','input',{type:'checkbox',checked:false});
 const directLyrics=field('가사 직접 입력','input',{type:'checkbox',checked:false});
 const lyricsRequest=field('가사 제작 요청','textarea',{maxLength:limits.lyrics});
 const lyrics=field('가사 원문','textarea',{maxLength:limits.lyrics});
 function toggle(field,enabled){
  field.wrapper.hidden=!enabled;field.input.disabled=!enabled;field.input.required=enabled;
 }
 function updateModes(){
  const vocal=vocals.input.checked,verbatim=directLyrics.input.checked;
  toggle(conceptText,concept.input.value===directConcept);
  directLyrics.wrapper.hidden=!vocal;directLyrics.input.disabled=!vocal;
  toggle(lyricsRequest,vocal&&!verbatim);toggle(lyrics,vocal&&verbatim);
  duration.input.disabled=vocal||full?.input.checked===true;
 }
 fields.append(name.wrapper,concept.wrapper,conceptText.wrapper,brief.wrapper,vocals.wrapper,directLyrics.wrapper,
  lyricsRequest.wrapper,lyrics.wrapper,duration.wrapper);
 if(full){
  full.input.title='60초 이상인 완곡을 목표로 하며, 정확한 길이는 작곡 모델이 정합니다.';
  full.input.addEventListener('change',()=>{
   if(full.input.checked)duration.input.value='';
   updateModes();
  });
  fields.append(full.wrapper);
 }
 for(const input of [concept.input,vocals.input,directLyrics.input])input.addEventListener('change',updateModes);
 updateModes();
 inputs.append(fields);
 const send=node('button','concept-category-trigger','BGM 생성 요청');send.type='submit';form.append(inputs,send);
 const error=node('p','meta error'),notice=node('p','meta'),loading=node('p','meta');
 error.setAttribute('role','alert');notice.setAttribute('role','status');loading.setAttribute('role','status');
 dialog.append(header,loading,form,error);
 if(rosterCreate){detail.append(notice,dialog);signal.addEventListener('abort',()=>{notice.remove();dialog.remove();},{once:true});}
 else detail.append(notice,resultList,dialog);
 let conceptLookup=null;
 open.addEventListener('click',async()=>{
  if(dialog.open||signal.aborted)return;
  dialog.showModal();name.input.focus();
  if(!loadConcepts||concepts.length)return;
  error.textContent='';loading.textContent='저장된 사운드 컨셉을 읽고 있습니다.';
  const lookup=conceptLookup??=Promise.resolve().then(loadConcepts);
  try{
   const rows=await lookup;
   if(signal.aborted||!dialog.open)return;
   concepts=rows;
   setConceptOptions();updateModes();
  }catch{
   if(!signal.aborted&&dialog.open)
    error.textContent='저장된 사운드 컨셉을 확인하지 못했습니다. 직접 입력하거나 창을 닫고 다시 열어 주세요.';
  }finally{
   if(lookup===conceptLookup)conceptLookup=null;
   if(dialog.open)loading.textContent='';
  }
 });
 close.addEventListener('click',()=>{if(!working)dialog.close();});
 dialog.addEventListener('cancel',event=>{if(working)event.preventDefault();});
 dialog.addEventListener('close',()=>{if(!signal.aborted)open.focus();});
 signal.addEventListener('abort',()=>{if(dialog.open)dialog.close();},{once:true});
 function update(){
  inputs.disabled=working||intake.uncertain;
  close.disabled=send.disabled=working;
  send.textContent=working?'접수 중…':intake.uncertain?'같은 접수 다시 확인':'BGM 생성 요청';
 }
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(working||!dialog.open||signal.aborted)return;
  working=true;error.textContent='';update();
  try{
   const vocal=vocals.input.checked,verbatim=directLyrics.input.checked,directSound=concept.input.value===directConcept;
   const result=await intake.send(()=>makeAudioPayload({kind:'bgm',title:name.input.value,conceptId:concept.input.value,
    brief:brief.input.value,duration:vocal||full?.input.checked===true?null:duration.input.value,
    targetFullLength:full?.input.checked===true,conceptText:directSound?conceptText.input.value:undefined,
    ...(vocal?(verbatim?{lyricsText:lyrics.input.value}:{lyricsRequest:lyricsRequest.input.value}):{})},concepts));
   if(result&&!signal.aborted){
    intake=createAudioIntake(submit);
    for(const f of [name,concept,conceptText,brief,duration,lyricsRequest,lyrics])f.input.value='';
    vocals.input.checked=directLyrics.input.checked=false;
    if(full)full.input.checked=false;
    updateModes();dialog.close();notice.textContent=result.status==='queued'?'NGS 대기열에 저장했습니다.':'요청을 접수했습니다. 요청 ID: '+result.officialRequestId;
    if(result.officialRequestId)onAccepted(result.officialRequestId);
   }
  }catch(cause){
   if(!signal.aborted)error.textContent=cause.message==='AUDIO_FORM_TOO_LARGE'?'요청 내용이 너무 깁니다. 입력 분량을 줄여 주세요.':intake.uncertain?'접수 결과를 확인하지 못했습니다. 같은 요청만 다시 확인할 수 있습니다.':
    cause.definitive?'요청을 접수하지 못했습니다. 입력과 접수 권한을 확인해 주세요.':'입력 내용과 선택한 사운드 컨셉을 확인해 주세요.';
  }finally{working=false;update();}
 });
 update();
 return rosterCreate?open:resultList;
}

function effectCreate({detail,signal,submit,status,onAccepted}){
 const add=node('button');add.type='button';
 add.disabled=typeof submit!=='function';
 let opened=null;
 add.addEventListener('click',()=>{
  if(opened||signal.aborted||typeof submit!=='function')return;
  const dialog=opened=node('dialog','prop-workspace-dialog'),form=node('form'),notice=node('p','meta'),
   name=node('input'),intent=node('textarea'),duration=node('input'),
   create=node('button','prop-control','정식 생성 요청'),close=node('button','prop-control','닫기');
  name.required=intent.required=duration.required=true;name.maxLength=120;intent.maxLength=2000;intent.rows=4;
  duration.type='number';duration.min='.25';duration.max='8';duration.step='any';duration.value='1.4';
  create.type='submit';close.type='button';notice.setAttribute('role','status');
  const field=(text,input)=>{const l=node('label','prop-form-field',text);l.append(input);return l;};
  form.append(node('h3','','효과음 생성 요청'),field('이름',name),field('들려야 할 소리',intent),field('길이(초)',duration),notice,create,close);
  dialog.append(form);detail.append(dialog);
  dialog.addEventListener('close',()=>{opened=null;dialog.remove();},{once:true});
  close.addEventListener('click',()=>dialog.close(),{signal});
  const intake=createAudioIntake(submit,{requestType:audioEffectType});
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(create.disabled)return;
   const payload={schemaVersion:audioEffectSchema,projectId:'binari',title:name.value.trim(),prompt:intent.value.trim(),durationSeconds:Number(duration.value)};
   if(!intake.uncertain&&!validAudioEffectPayload(payload)){notice.textContent='이름과 소리 설명을 입력하고 길이를 0.25~8초로 지정해 주세요.';return;}
   create.disabled=close.disabled=true;
   try{const saved=await intake.send(()=>payload);if(saved&&!signal.aborted){status.textContent='정식 요청을 접수했어요. 게시된 효과음은 목록에서 확인할 수 있어요.';dialog.close();onAccepted?.(saved);}}
   catch(error){if(!signal.aborted){notice.textContent=error.definitive?'요청을 접수하지 못했습니다.':'같은 요청의 접수 상태를 다시 확인해 주세요.';name.disabled=intent.disabled=duration.disabled=intake.uncertain;}}
   finally{create.disabled=close.disabled=false;}
  },{signal});
  dialog.showModal();name.focus();
 },{signal});
 signal.addEventListener('abort',()=>opened?.close(),{once:true});
 return add;
}

function validTtsActor(row){
 const settings=row?.settings;
 return isString(row?.actorId,ttsId)&&typeof settings?.name==='string'&&settings.name.trim()&&
  isString(settings.npcId,/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/u);
}
export function filterTtsActors(actors,voices){
 const usable=new Set(voices.filter(row=>row.ttsKind==='voice')
  .map(row=>JSON.stringify([row.id,row.sha256])));
 return actors.filter(row=>{
  const voice=row?.settings?.tts;
  return validTtsActor(row)&&ttsPin(voice)&&usable.has(JSON.stringify([voice.id,voice.sha256]));
 });
}
async function readTtsActors({request,signal}){
 const [index,voices]=await Promise.all([request('/api/actor-workspace?projectId=binari'),readAudioCatalogRows({kind:'tts',request,signal})]);
 if(!Array.isArray(index?.actors))throw Error('TTS_ACTOR_LIST_INVALID');
 return filterTtsActors(index.actors,voices);
}

function ttsCreate({detail,signal,submit,status,onAccepted,request,voiceEnabled,parentVoice,revision}){
 const dialogue=Boolean(parentVoice),label=revision?'대사 수정 요청':dialogue?'대사 음성 생성':'기준 목소리 생성';
 const add=node('button',dialogue?'prop-control':'',dialogue?label:'');
 add.type='button';add.disabled=typeof submit!=='function'||typeof request!=='function'||!dialogue&&!voiceEnabled;
 if(add.disabled){
  add.title=!submit||!request?'정식 요청 연결이 필요합니다.':'기준 목소리 생성 기능이 준비되지 않았습니다.';
  return add;
 }
 let opened;
 add.addEventListener('click',()=>{
  if(opened?.open||signal.aborted)return;
  const dialog=opened=node('dialog','prop-workspace-dialog');
  const controller=new AbortController(),life=AbortSignal.any([signal,controller.signal]);
  dialog.setAttribute('aria-label',label);detail.append(dialog);
  dialog.addEventListener('close',()=>{
   controller.abort();opened=null;dialog.remove();
   if(!signal.aborted&&add.isConnected)add.focus();
  },{once:true});
  signal.addEventListener('abort',()=>dialog.close(),{once:true,signal:controller.signal});
  dialog.showModal();
  const make=dialogue?ttsDialogueForm:ttsVoiceForm;
  void make({dialog,signal:life,submit,status,onAccepted,request,parentVoice,revision});
 },{signal});
 return add;
}

function sameTtsVoice(pin,voice){
 return pin?.id===voice?.id&&pin?.sha256===voice?.sha256;
}

function ttsVoiceForm({dialog,signal,submit,status,onAccepted}){
  const form=node('form'),notice=node('p','meta'),model=node('select'),label=node('input'),speech=node('textarea'),texture=node('textarea'),delivery=node('textarea'),
   mandatory=node('fieldset'),optional=node('fieldset'),
   create=node('button','prop-control','정식 생성 요청'),close=node('button','prop-control','닫기');
  const field=(text,input)=>{const l=node('label','prop-form-field',text);l.append(input);return l;};
  model.required=label.required=speech.required=texture.required=true;
  for(const [value,title] of [['','모델을 선택하세요'],...Object.entries(ttsVoiceModelNames)]){const option=node('option','',title);option.value=value;model.append(option);}label.maxLength=160;speech.rows=3;texture.rows=3;delivery.rows=2;
  create.type='submit';close.type='button';notice.setAttribute('role','status');
  label.placeholder='예: 명선 · 쇤 중저음';
  speech.placeholder='예: 그래, 왔구나. 손이 왜 이리 차냐? 이리 앉거라.';
  texture.placeholder='예: 여든 후반의 한국 여성. 중저음에 살짝 쇤 결이 있지만 발음은 또렷하다.';
  delivery.placeholder='예: 다정한 말에서 음이 살짝 올라갔다가 부드럽게 내려온다. 귓속말은 하지 않는다.';
  mandatory.append(node('legend','','필수'),field('생성 모델',model),field('음성 이름',label),field('샘플 대사',speech),
   node('p','meta','적은 문장과 문장부호를 모델에 그대로 보내요. 음색을 비교할 땐 같은 대사를 쓰세요. 짧은 대사 1~3문장을 권장해요.'),
   field('기본 음색',texture),node('p','meta','나이대, 음높이, 소리의 결처럼 귀로 구별되는 특징을 적어 주세요.'));
  optional.append(node('legend','','선택'),field('말투·억양',delivery));
  form.append(node('h3','','기준 목소리 생성'),mandatory,optional,
   node('p','meta','요청마다 선택한 모델 하나만 사용해요. VoxCPM2는 음색 지시를 짧고 구체적으로 적는 편이 좋아요. 생성된 목소리는 나중에 Actor에 연결할 수 있어요.'),notice,create,close);
  dialog.append(form);label.focus();
  close.addEventListener('click',()=>dialog.close(),{signal});
  const intake=createAudioIntake(submit,{requestType:ttsVoiceType});
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(create.disabled)return;
   const basic=texture.value.trim().normalize('NFC'),style=delivery.value.trim().normalize('NFC');
   const payload={model:model.value,label:label.value.trim().normalize('NFC'),referenceText:speech.value,
    voiceDirection:style?basic+'\n\n'+style:basic,
    schemaVersion:ttsVoiceSchema,projectId:'binari'};
   if(!intake.uncertain&&(!basic||!validTtsVoicePayload(payload))){
    notice.textContent='모델·이름·기본 음색과 짧은 한국어 샘플 대사를 확인해 주세요. 대사의 앞뒤 공백은 빼고 입력해 주세요.';return;
   }
   create.disabled=close.disabled=true;
   try{const receipt=await intake.send(()=>payload);
    if(receipt&&!signal.aborted){status.textContent=receipt.status==='queued'?'요청을 전송 대기열에 저장했습니다. 정식 접수 상태는 요청 목록에서 확인해 주세요.':'기준 목소리 정식 요청을 접수했어요.';dialog.close();onAccepted?.(receipt);}}
   catch(error){if(!signal.aborted){notice.textContent=error.message==='NGS_AUDIO_TTS_UNAVAILABLE'?'로컬 TTS 서비스가 준비되지 않았습니다.':error.definitive?'요청을 접수하지 못했습니다.':'같은 요청의 접수 상태를 다시 확인해 주세요.';model.disabled=label.disabled=speech.disabled=texture.disabled=delivery.disabled=intake.uncertain;}}
   finally{create.disabled=close.disabled=false;}
  },{signal});

}

async function ttsDialogueForm({dialog,signal,request,submit,status,onAccepted,parentVoice,revision}){
  const form=node('form'),notice=node('p','meta');
  const actor=node('select'),directText=node('textarea'),directDirection=node('textarea'),story=node('select'),line=node('select'),speech=node('blockquote'),direction=node('p','meta'),performanceRequest=node('textarea'),
   send=node('button','prop-control','대사 음성 요청'),close=node('button','prop-control','닫기');
  const field=(text,input)=>{const label=node('label','prop-form-field',text);label.append(input);return label;};
  const options=(select,placeholder,rows)=>{
   const values=[['',placeholder],...rows];
   select.replaceChildren(...values.map(([value,text])=>{const opt=node('option','',text);opt.value=value;return opt;}));
   select.disabled=values.length<=1;
  };
  const placeholder='선택하세요.';
  [actor,story,line].forEach(select=>options(select,placeholder,[]));
  notice.setAttribute('role','status');send.type='submit';send.disabled=true;close.type='button';
  if(revision)send.textContent='수정본 생성 요청';
  const modes=node('div','prop-actions'),storyMode=node('button','prop-control','스토리에서 선택'),
   directMode=node('button','prop-control','직접 입력'),storyPane=node('div'),directPane=node('div');
  modes.setAttribute('role','group');modes.setAttribute('aria-label','대사 입력 방법');
  storyMode.type=directMode.type='button';modes.append(storyMode,directMode);
  performanceRequest.rows=3;performanceRequest.maxLength=3200;
  const assembly=node('a','prop-control','스토리 조립에서 연결하기');assembly.hidden=true;
  storyPane.append(field('스토리',story),field('대사와 연기 지시',line),
   node('h4','','실제로 발화할 대사'),speech,node('h4','','감정·상황·연기 지시'),direction,
   field('별도 연기 요청 사항 (선택)',performanceRequest),
   node('p','meta','스토리 조립에 연결된 액터와 대사를 선택하세요. Codex가 스토리 전문과 선택한 대사·지문을 참고해 감정과 말투를 정리해요. 실제 대사는 바꾸지 않습니다.'),assembly);
  directText.rows=3;directText.maxLength=3200;directDirection.rows=4;directDirection.maxLength=16384;
  directPane.append(field('실제로 발화할 대사',directText),field('별도 연기 요청 사항 (선택)',directDirection),
   node('p','meta','일반 연기 지시를 쓰거나, 같은 대사에 태그를 붙여 ‘큐시트: 그리고, [thoughtful pause] 다시 왔지.’처럼 입력하세요. 태그를 뺀 문장은 실제 대사와 같아야 해요.'));
  if(revision){
   directText.value=revision.spokenText??'';
   directDirection.value=revision.performanceText?'큐시트: '+revision.performanceText:revision.direction??'';
  }
  form.append(node('h3','',revision?'대사 수정 요청':'대사 음성 생성'),node('p','meta','기준 목소리: '+parentVoice.title));
  if(revision)form.append(node('p','meta','기존 음성은 유지하고 바꾼 대사와 지시로 수정본을 새로 생성합니다.'));
  form.append(field('발화 Actor',actor),modes,storyPane,directPane,notice,send,close);
  dialog.append(form);close.focus();
  close.addEventListener('click',()=>dialog.close(),{signal});
  const intakes={story:createAudioIntake(submit,{requestType:ttsDialogueType}),direct:createAudioIntake(submit,{requestType:ttsDialogueType})};
  let actors=[],stories=[],record,sha256,sequence=0,mode=revision?'direct':'story',posting=false,storyReady=false,storyFailed=false,detailState='',actorState='loading';
  const selectedActor=()=>actors.find(row=>row.actorId===actor.value);
  const directPayload=()=>ttsDirectPayload(selectedActor(),directText.value,directDirection.value);
  function paintMode(){
   storyPane.hidden=mode!=='story';directPane.hidden=mode!=='direct';
   storyMode.setAttribute('aria-pressed',String(mode==='story'));directMode.setAttribute('aria-pressed',String(mode==='direct'));
  }
  const refreshStoryOptions=()=>{
   const current=story.value;
   options(story,placeholder,stories.map(row=>{
    const count=dialogueRows(row).length;
    const suffix=actor.value?(count?' · 연결된 대사 '+count+'개':' · 연결된 대사 없음'):'';
    return [row.storyId,row.title+suffix];
   }));
   if(stories.some(row=>row.storyId===current))story.value=current;
  };
  function noticeForMode(){
   assembly.hidden=true;assembly.removeAttribute('href');
   if(actorState==='loading'){notice.textContent='게시 Actor 목록을 읽는 중입니다.';return;}
   if(actorState==='failed'){notice.textContent='게시 Actor 또는 기준 목소리 목록을 읽지 못했습니다.';return;}
   if(!actors.length){
    const actorLink=node('a','prop-control','Actor 제작에서 연결하기');
    actorLink.href='?projectId=binari&catalogArea=actors';
    notice.replaceChildren('이 기준 목소리가 연결된 게시 Actor가 없습니다. ',actorLink);return;
   }
   if(mode!=='story'){notice.textContent='';return;}
   const total=stories.length,linked=stories.filter(row=>dialogueRows(row).length).length;
   if(storyFailed){notice.textContent='스토리 목록을 읽지 못했습니다.';return;}
   if(!storyReady){notice.textContent='스토리 목록을 읽는 중입니다.';return;}
   if(!total){notice.textContent='아직 게시된 스토리가 없습니다.';return;}
   if(detailState==='loading'){notice.textContent='선택한 스토리의 대사를 읽는 중입니다.';return;}
   if(detailState==='failed'){notice.textContent='선택한 스토리의 대사를 읽지 못했습니다.';return;}
   if(!actor.value){notice.textContent='스토리 '+total+'개가 있습니다. 발화 Actor를 선택하면 연결된 대사를 확인할 수 있어요.';return;}
   if(record&&!dialogueRows(record).length){
    notice.textContent='선택한 스토리에 이 Actor와 연결된 대사가 없습니다. 스토리 조립에서 해당 배역에 Actor를 연결해 주세요.';
    assembly.href='/?'+new URLSearchParams({projectId:'binari',catalogArea:'story-assembly',item:record.storyId});
    assembly.hidden=false;return;
   }
   notice.textContent=record?'':'스토리 '+total+'개 · 이 Actor와 연결된 스토리 '+linked+'개';
  }
  function chooseMode(next){
   if(posting||intakes[mode].uncertain)return;
   mode=next;paintMode();noticeForMode();preview();
   if(mode==='direct'&&actor.value)directText.focus();
  }
  storyMode.addEventListener('click',()=>chooseMode('story'),{signal});
  directMode.addEventListener('click',()=>chooseMode('direct'),{signal});
  const dialogueRows=s=>s?.script?.beats.filter(row=>row.kind==='dialogue'&&s.bindings.actors.some(
   bind=>bind.roleId===row.roleId&&bind.actorId===actor.value))??[];
  const extra=()=>performanceRequest.value.trim().normalize('NFC');
  const preview=()=>{
   const row=dialogueRows(record).find(b=>b.id===line.value);
   speech.textContent=row?.text??'';direction.textContent=row?.direction??'';
   send.disabled=posting||(!intakes[mode].uncertain&&(mode==='direct'? !validTtsDirectPayload(directPayload()):
    !row||!ttsHash.test(sha256??'')||!dialogueSpeech(row.text)||!!extra()&&!validPerformanceRequest(extra())));
  };
  const refreshLines=()=>{
   options(line,placeholder,dialogueRows(record).map(row=>[row.id,row.direction?row.text+' · '+row.direction:row.text]));
   noticeForMode();preview();
  };
  actor.addEventListener('change',()=>{
   refreshStoryOptions();refreshLines();
  },{signal});
  story.addEventListener('change',async()=>{
   const pass=++sequence;record=undefined;sha256=undefined;detailState=story.value?'loading':'';refreshLines();
   if(!story.value)return;
   try{
    const selected=story.value;
    const data=await request('/api/story-workspace?'+new URLSearchParams({projectId:'binari',item:selected}),{signal});
    if(sequence!==pass||!dialog.open||signal.aborted)return;
    if(data?.story?.storyId!==selected||!isString(data.sha256,ttsHash))throw Error('source');
    record=data.story;sha256=data.sha256;detailState='';refreshLines();
   }catch{if(sequence===pass&&dialog.open&&!signal.aborted){detailState='failed';noticeForMode();}}
  },{signal});
  line.addEventListener('change',preview,{signal});performanceRequest.addEventListener('input',preview,{signal});
  directText.addEventListener('input',preview,{signal});directDirection.addEventListener('input',preview,{signal});
  paintMode();
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(send.disabled||posting)return;
   const intake=intakes[mode],controls=[actor,story,line,storyMode,directMode,directText,directDirection,performanceRequest];
   const disabled=controls.map(n=>n.disabled);
   posting=send.disabled=close.disabled=true;
   controls.forEach(n=>n.disabled=true);
   try{
    const payload=intake.uncertain?undefined:mode==='direct'?directPayload():await ttsLinePayload(selectedActor(),record,sha256,line.value,extra());
    const receipt=await intake.send(()=>payload);
    if(receipt&&!signal.aborted){status.textContent=receipt.status==='queued'?'대사 음성 요청을 대기열에 저장했습니다.':'대사 음성 정식 요청을 접수했어요.';dialog.close();onAccepted?.(receipt);}
   }catch(error){if(!signal.aborted)notice.textContent=error.definitive?'대사 음성 요청을 접수하지 못했습니다. 연결 및 음성 준비 상태를 확인해 주세요.':'같은 요청의 접수 상태를 다시 확인해 주세요.';}
   finally{posting=close.disabled=false;if(!intake.uncertain)controls.forEach((n,i)=>n.disabled=disabled[i]);preview();}
  },{signal});
  void request('/api/story-workspace?projectId=binari').then(data=>{
   if(!dialog.open||signal.aborted)return;
   if(!Array.isArray(data?.stories))throw Error('TTS_STORY_LIST_INVALID');
   stories=data.stories;storyReady=true;
   if(!posting&&!intakes[mode].uncertain){refreshStoryOptions();noticeForMode();}
  }).catch(()=>{
   if(!dialog.open||signal.aborted)return;
   storyFailed=true;noticeForMode();
  });
  try{
   actors=(await readTtsActors({request,signal})).filter(row=>sameTtsVoice(row.settings.tts,parentVoice));
   if(!dialog.open||signal.aborted)return;
   options(actor,placeholder,actors.map(row=>[row.actorId,row.settings.name]));
   if(revision&&actors.some(row=>row.actorId===revision.actorId))actor.value=revision.actorId;
   actorState='ready';noticeForMode();preview();
   if(actors.length)actor.focus();
  }catch{if(dialog.open&&!signal.aborted){actorState='failed';noticeForMode();}}
}

const libraryLabels={bgm:'BGM',effect:'효과음',tts:'TTS'};
const resourceId=/^(?:request\.official|audio\.import)\.[a-f0-9]{64}$/u;
export function normalizeAudioCatalogArea(area,kind){
 return area==='audio'?(kind==='effect'||kind==='tts'?kind:'bgm'):area;
}
function resourceFromAudio(kind,row){
 if(typeof row?.title!=='string'||!row.title.trim()||typeof row.url!=='string'||
    !Number.isFinite(row.durationSeconds)||row.durationSeconds<=0)return null;
 const query=row.url.startsWith(audioIndex+'&')?new URLSearchParams(row.url.slice(audioIndex.length+1)):null;
 const id=query?.get('id'),sha256=query?.get('sha256');
 if(!resourceId.test(id)||!audioSha256.test(sha256)||row.id!==undefined&&row.id!==id||row.sha256!==undefined&&row.sha256!==sha256)return null;
 const required=new URLSearchParams(kind==='bgm'?{id,sha256}:{kind,id,sha256});
 if(row.url!==audioIndex+'&'+required)return null;
 const pin=row.deleteExpected;
 const deleteExpected=pin&&Object.keys(pin).length===1&&audioSha256.test(pin.sha256)?{sha256:pin.sha256}:undefined;
 return {...row,id,sha256,deleteExpected};
}
export async function readAudioCatalogRows({kind,request,signal}){
 if(!Object.hasOwn(libraryLabels,kind))throw Error('AUDIO_KIND_INVALID');
 const path=kind==='bgm'?audioIndex:audioIndex+'&kind='+kind;
 const rows=new Map(),cursors=new Set();
 let cursor;
 do{
  if(signal.aborted)return [];
  let data;
  try{data=await request(path+(cursor?'&cursor='+encodeURIComponent(cursor):''));}
  catch(error){if(kind==='tts'&&[400,404].includes(error?.status))return [];throw error;}
  if(!Array.isArray(data?.results))throw Error('AUDIO_PAGE_INVALID');
  for(const row of data.results){
   const entry=resourceFromAudio(kind,row);
   if(entry&&!rows.has(entry.id))rows.set(entry.id,entry);
  }
  cursor=data.nextCursor??null;
  if(cursor!==null){
   if(typeof cursor!=='string'||!/^a[12]\./u.test(cursor)||cursor.length>2048||cursors.has(cursor)||cursors.size>=512)
    throw Error('AUDIO_PAGE_INVALID');
   cursors.add(cursor);
  }
 }while(cursor!==null);
 return [...rows.values()];
}

export async function mountAudioCatalog({kind,items,detail,tools,item,request,submit,navigate,signal,loadConcepts,
 allowFullLength,allowSeparation,deleteFolder,onAccepted,ttsVoiceEnabled=false,autoRefreshSeconds=60,ttsTab,ttsDialogue}){
 const name=libraryLabels[kind],state=node('p','meta'),surface=node('section','audio-catalog-detail');
 state.setAttribute('role','status');detail.replaceChildren(surface,state);
 const isTts=kind==='tts',accepted=new Set(),deleteIntakes=new Map();
 let rows=[],byId=new Map(),reading=null,rendered=null,selected=item,view=null,detailLife=null,loaded=false;
 let tab=ttsTab==='dialogue'?'dialogue':'voice',dialogueId=ttsDialogue;
 const createButton=kind==='bgm'
  ?mountAudioWorkspace({items,detail,signal,submit,loadConcepts,allowFullLength,onAccepted,rosterCreate:true})
  :kind==='effect'?effectCreate({detail,signal,submit,status:state,onAccepted}):ttsCreate({detail,signal,submit,status:state,onAccepted,request,voiceEnabled:ttsVoiceEnabled});
 const canDelete=({id,expected})=>!accepted.has(id)&&(deleteFolder?Boolean(expected):kind==='bgm'&&Boolean(submit)&&officialAudioId.test(id));
 async function remove(row){
  if(!canDelete(row))throw Error('AUDIO_DELETE_UNAVAILABLE');
  if(deleteFolder)await deleteFolder(row);
  else{
   let intake=deleteIntakes.get(row.id);
   if(!intake){intake=createAudioIntake(submit,{requestType:'audio.delete'});deleteIntakes.set(row.id,intake);}
   const receipt=await intake.send(()=>({schemaVersion:'ngs.audio-delete.v1',projectId:'binari',officialRequestId:row.id}));
   if(!receipt)throw Error('AUDIO_RECEIPT_UNCONFIRMED');
   deleteIntakes.delete(row.id);
  }
  accepted.add(row.id);
  // The row remains visible until the next replica read confirms deletion.
 }
 const layout=mountCatalogRosterLayout({items,tools,signal,searchLabel:isTts?'음색 검색':name+' 검색',createLabel:isTts?'TTS 기준 목소리 생성 요청':name+' 생성 요청',
  create:()=>createButton,onChange:render,refresh:()=>refresh(true),
  deleteItem:deleteFolder||kind==='bgm'&&submit?remove:undefined,canDelete,confirmDelete:true,
  ...(isTts?{deleteMessage:'선택한 음색과 연결된 대사를 공용 삭제 요청으로 처리합니다. 사용 중으로 보호된 묶음은 삭제되지 않습니다.'}:{})});
 const seconds=row=>formatter.format(row.durationSeconds)+'초'+(row.bpm?' · '+row.bpm+' BPM':'');
 function ttsParent(row){
  if(row?.ttsKind==='voice')return row;
  const parent=byId.get(row?.voice?.id);
  return parent?.ttsKind==='voice'&&sameTtsVoice(row.voice,parent)?parent:null;
 }
 function selection(){
  const row=byId.get(selected);
  if(!isTts)return {row};
  if(!row)return {};
  if(row.ttsKind!=='voice'){
   const parent=ttsParent(row);
   // Previously published dialogue links used the child ID as the roster item.
   return parent?{row:parent,tab:'dialogue',childId:row.id}:{row,legacy:true};
  }
  return {row,tab,childId:dialogueId};
 }
 function follow(link,href,apply,life){
  link.addEventListener('click',event=>{
   if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.altKey||event.shiftKey||event.metaKey)return;
   event.preventDefault();
   if(new URL(href,window.location.href).href!==window.location.href)window.history.pushState(null,'',href);
   apply();
  },{signal:life});
 }
 function address(id,page='voice',child=null){
  return navigate({item:id,...(page==='dialogue'?{ttsTab:page,...(child?{dialogue:child}:{})}:{})});
 }
 function rosterRow(row){
  const href=address(row.id);
  const {entry,link}=layout.row({id:row.id,title:row.title,deleteTitle:isTts?row.title+' (음색과 연결 대사 전체)':row.title,
   subtitle:seconds(row),expected:row.deleteExpected,href,current:selection().row?.id===row.id});
  link.dataset.audioRosterItem=row.id;
  follow(link,href,()=>select(row.id,'voice'),signal);
  return entry;
 }
 function render(){
  const scope=isTts?rows.filter(row=>row.ttsKind==='voice'):rows;
  const page=layout.page(searchCatalogRoster(scope,layout.query,['title']),selection().row?.id);
  layout.replace(page.length?page.map(rosterRow):[node('li','meta',layout.query.trim()?'검색 결과가 없습니다.':'게시된 '+(isTts?'음색':name+' 항목')+'이 없습니다.')]);
 }
 function select(id,page,child){
  selected=id;tab=page==='dialogue'?'dialogue':'voice';dialogueId=child??null;
  const current=selection().row?.id;
  for(const link of items.querySelectorAll('[data-audio-roster-item]'))setCatalogRosterCurrent(link,link.dataset.audioRosterItem===current);
  detailForSelection();
 }
 window.addEventListener('popstate',()=>{
  const q=new URLSearchParams(window.location.search);
  if(q.get('projectId')==='binari'&&normalizeAudioCatalogArea(q.get('catalogArea'),q.get('audioKind'))===kind)select(q.get('item'),q.get('ttsTab'),q.get('dialogue'));
 },{signal});
 function appendPlayer(owner,row,{title=false}={}){
  if(title)owner.append(node('h3','',row.title));
  const player=node('audio');player.controls=true;player.preload='none';player.src=row.url;
  player.setAttribute('aria-label',row.title+' 재생');
  const download=node('a','prop-control','WAV 다운로드');download.href=row.url;download.download=row.title+'.wav';
  owner.append(node('p','meta',seconds(row)),player,download);
 }
 function appendDialogue(owner,row){
  appendPlayer(owner,row,{title:true});
  owner.append(node('h4','','실제 발화 대사'),node('blockquote','',row.spokenText));
  if(row.direction)owner.append(node('h4','','원본 감정·상황 지시'),node('p','meta',row.direction));
  if(typeof row.cue==='string'&&row.cue.trim())owner.append(node('h4','','실제 합성에 사용된 입력'),
   node('blockquote','',row.performanceText??'['+row.cue+'] '+row.spokenText));
  if(row.performanceRequest)owner.append(node('h4','','별도 연기 요청 사항'),node('p','meta',row.performanceRequest));
 }
 function mountDialogueList(panel,parent,life){
  const {viewer,tools:listTools,rows:entries}=mountCatalogMediaSplit(panel,{title:'대사 목록',kind:'tts-dialogues'});
  const nested=mountCatalogRosterLayout({items:entries,tools:listTools,signal:life,modalOwner:detail,
   searchLabel:'대사 검색',searchKey:'ngs:tts-dialogue-search:'+parent.id,
   create:()=>ttsCreate({detail,signal:life,submit,status:state,onAccepted,request,parentVoice:parent}),createLabel:'대사 음성 생성',
   refresh:()=>refresh(true),onChange:draw,deleteItem:deleteFolder?remove:undefined,canDelete,confirmDelete:true,
   deleteMessage:'선택한 대사만 공용 삭제 요청으로 처리합니다. 음색과 선택하지 않은 대사는 유지합니다.'});
  let active=null,current=null,previewScope=null;
  function draw(){
   const children=rows.filter(row=>row.ttsKind!=='voice'&&sameTtsVoice(row.voice,parent));
   current=children.find(row=>row.id===selection().childId)??null;
   const matches=searchCatalogRoster(children,nested.query,['title','spokenText']);
   const page=nested.page(matches,current?.id);
   nested.replace(page.length?page.map(row=>{
    const href=address(parent.id,'dialogue',row.id);
    const {entry,link}=nested.row({id:row.id,title:row.title,subtitle:seconds(row),expected:row.deleteExpected,href,current:current?.id===row.id});
    link.dataset.ttsDialogueItem=row.id;
    follow(link,href,()=>select(parent.id,'dialogue',row.id),life);return entry;
   }):[node('li','meta',nested.query.trim()?'검색 결과가 없습니다.':'게시된 대사가 없습니다.')]);
   const identity=current&&JSON.stringify(current);
   if(identity===active&&viewer.childNodes.length)return;
   previewScope?.abort();previewScope=new AbortController();
   const childLife=AbortSignal.any([life,previewScope.signal]);
   active=identity;
   viewer.replaceChildren();
   if(!current){viewer.append(node('p','meta','대사 목록에서 항목을 선택해 주세요.'));return;}
   appendDialogue(viewer,current);
   if(submit)viewer.append(ttsCreate({detail,signal:childLife,submit,status:state,onAccepted,request,parentVoice:parent,revision:current}));
  }
  return draw;
 }
 function detailForSelection(){
  const selectedView=selection(),{row}=selectedView;
  if(isTts){
   const identity=JSON.stringify([row,selectedView.tab,selectedView.legacy]);
   if(identity===rendered&&surface.childNodes.length){view?.();return;}
   detailLife?.abort();detailLife=new AbortController();view=null;
   const life=AbortSignal.any([signal,detailLife.signal]);rendered=identity;
   if(!row){
    surface.replaceChildren(node('p','meta',rows.length?'목록에서 음색을 선택해 주세요.':'게시된 음색이 없습니다.'));return;
   }
   if(selectedView.legacy){
    // Read-only fallback for direct links to old dialogue data without a matching parent pin.
    surface.replaceChildren(node('p','meta','이 대사의 기준 음색을 확인할 수 없습니다.'));
    appendDialogue(surface,row);return;
   }
   const page=selectedView.tab;
   const href=key=>address(row.id,key,key==='dialogue'?selectedView.childId:null);
   const panel=mountCatalogDetailTabs(surface,{title:row.title,pages:[['voice','음색'],['dialogue','대사']],active:page,
    href,idPrefix:'tts-detail',label:'TTS 상세',signal:life});
   for(const link of surface.querySelectorAll('[role=tab]')){
    const key=link.id.endsWith('-dialogue')?'dialogue':'voice';
    follow(link,href(key),()=>{
     select(row.id,key,key==='dialogue'?selectedView.childId:null);
     surface.querySelector('[role=tab][aria-selected=true]')?.focus();
    },life);
   }
   if(page==='dialogue'){view=mountDialogueList(panel,row,life);view();}
   else{
    appendPlayer(panel,row);
    if(typeof row.model==='string'&&Object.hasOwn(ttsVoiceModelNames,row.model))panel.append(node('p','meta','생성 모델: '+ttsVoiceModelNames[row.model]));
    if(typeof row.referenceText==='string')panel.append(node('blockquote','',row.referenceText));
   }
   return;
  }
  const identity=row?.url??null;
  if(identity===rendered&&surface.childNodes.length)return;
  rendered=identity;surface.replaceChildren();
  if(!row){surface.append(node('p','meta','목록에서 '+name+' 항목을 선택해 주세요.'));return;}
  appendPlayer(surface,row,{title:true});
  const pin=kind==='bgm'&&allowSeparation&&submit?audioSeparationSource(row):null;
  if(pin&&!row.separated){
   const separation=node('button','prop-control','반주 만들기'),intake=createAudioIntake(submit,{requestType:audioSeparationType});
   separation.type='button';
   separation.addEventListener('click',async()=>{
    if(separation.disabled)return;
    separation.disabled=true;state.textContent='';
    try{const receipt=await intake.send(()=>pin);if(!signal.aborted&&receipt){state.textContent='반주 제작 요청을 접수했습니다.';onAccepted?.(receipt.officialRequestId);}}
    catch{if(!signal.aborted){state.textContent='반주 요청 접수를 확인하지 못했습니다.';separation.disabled=false;}}
   },{signal});
   surface.append(separation);
  }
 }
 function refresh(manual=false){
  if(reading||signal.aborted)return reading;
  reading=(async()=>{
   try{
    const fresh=await readAudioCatalogRows({kind,request,signal});
    if(signal.aborted)return;
    const unchanged=JSON.stringify(fresh)===JSON.stringify(rows);
    rows=fresh;
    if(!loaded||!unchanged||manual||!items.childNodes.length){
     loaded=true;byId=new Map(rows.map(row=>[row.id,row]));
     render();detailForSelection();
    }
    if(manual)state.textContent='';
   }catch{if(!signal.aborted)state.textContent=name+' 목록을 갱신하지 못했습니다.';}
   finally{reading=null;}
  })();
  return reading;
 }
 await refresh();
 if(!signal.aborted&&autoRefreshSeconds>0){
  const timer=setInterval(()=>void refresh(),autoRefreshSeconds*1000);
  signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
 }
 return {refresh:()=>refresh(true)};
}
