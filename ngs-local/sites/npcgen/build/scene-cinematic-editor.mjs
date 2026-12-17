import {storyPath} from './story-contract.mjs';
import {readAudioCatalogRows} from './local-audio-workspace.mjs';
import {validSceneCinematicBindings} from './file-update-envelope.mjs';
import {mountSceneCinematicPreview} from './scene-cinematic-preview.mjs';

const framingChoices=[['fit','원본 비율'],['cover-to-fit','풀화면에서 원본으로'],['push-in','서서히 확대']];
const cueDefaults=Object.freeze({fadeInMs:1000,fadeOutMs:1000,crossfadeMs:340});
const pinKey=r=>r.id+'|'+r.sha256;
const audioDefaults={
 bgm:{gainPercent:70,afterGainPercent:50,fadeInMs:1000,fadeOutMs:1000,loop:true,loopEndMs:0,loopBlendMs:0},
 effect:{minGainPercent:18,maxGainPercent:35,cycleMs:1200}
};
function construct(doc){
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const button=(title,fn)=>{const b=el('button',title,'flow-control');b.type='button';b.addEventListener('click',fn);return b;};
 const field=(name,input)=>{const label=el('label',name,'scene-editor-field');label.append(input);return label;};
 const select=(entries,value)=>{const e=el('select');for(const [key,label] of entries){const opt=el('option',label);opt.value=key;e.append(opt);}e.value=value;return e;};
 return {el,button,field,select};
}
function dialogShell(host,title,signal){
 const {el,button}=construct(host.ownerDocument);
 const dlg=el('dialog',undefined,'scene-map-detail-dialog scene-cinematic-dialog');
 const close=button('닫기',()=>dlg.close());
 const heading=el('header');heading.append(el('h2',title),close);dlg.setAttribute('aria-label',title);dlg.append(heading);
 const ctl=new AbortController(),life=AbortSignal.any([signal,ctl.signal]);
 dlg.addEventListener('close',()=>{ctl.abort();dlg.remove();},{once:true});
 signal.addEventListener('abort',()=>{ctl.abort();dlg.remove();},{once:true,signal:ctl.signal});
 return {dlg,life,show:()=>{if(!life.aborted){host.append(dlg);dlg.showModal();}}};
}
function preview({host,stateTitle,storyId,projectId,group,signal}){
 const {dlg,life,show}=dialogShell(host,'시네마틱 미리보기 · '+stateTitle,signal);
 const {el,button}=construct(host.ownerDocument);
 const body=el('section'),start=button('재생',()=>{start.disabled=true;void run();});dlg.append(body,start);
 async function run(){
  try{
   await mountSceneCinematicPreview({dialog:body,group,signal:life,
    imageUrl:cut=>storyPath+'?'+new URLSearchParams({projectId,view:'directions',item:storyId,direction:cut.directionId,sourceSha256:cut.sha256}),
    audioUrl:(kind,pin)=>'/api/audio-workspace?'+new URLSearchParams(kind==='bgm'?{projectId,id:pin.id,sha256:pin.sha256}:{projectId,kind,id:pin.id,sha256:pin.sha256}),
    onFinish:()=>{if(!life.aborted)dlg.close();}});
   dlg.addEventListener('cancel',e=>{
    const skipping=body.querySelector('.scene-cinematic-preview button');
    if(!skipping)return;
    e.preventDefault();if(!skipping.disabled)skipping.click();
   },{signal:life});
  }catch{
   if(!life.aborted){body.replaceChildren(el('p','연결된 연출 소스가 바뀌었거나 아직 준비되지 않았어요.','scene-editor-warning'));start.disabled=false;}
  }
 }
 show();
}
export function openSceneCinematicEditor({host,storyId,projectId,state,prior,request,signal,editable,onApply}){
 const {el,button,field,select}=construct(host.ownerDocument),{dlg,life,show}=dialogShell(host,'시네마틱 묶음 · '+state.title,signal);
 const data=prior?structuredClone(prior):{stateId:state.id,...cueDefaults,cuts:[],subtitles:[]};
 const canEdit=()=>!life.aborted&&editable();
 const sourceById=new Map(),audioRows={bgm:[],effect:[]},audioErrors=new Set();
 let loaded=false,loadFailed=false;
 const wanted=new Set(),search=el('input'),choices=el('div',undefined,'scene-cinematic-choice-list');
 search.type='search';search.placeholder='스토리 연출 검색';search.setAttribute('aria-label','스토리 연출 검색');
 const cuts=el('section'),captions=el('section'),audio=el('section'),status=el('p','','meta');status.setAttribute('role','status');
 const apply=button('시네마틱 묶음 적용',()=>{
  if(apply.disabled||!canEdit())return;
  onApply(structuredClone(data));dlg.close();
 });
 const play=button('미리보기',()=>{
  if(play.disabled)return;
  preview({host,stateTitle:state.title,storyId,projectId,group:structuredClone(data),signal:life});
 });
 const remove=button('시네마틱 연결 해제',()=>{if(canEdit()){onApply(null);dlg.close();}});remove.disabled=!canEdit();
 const groupFields=el('div',undefined,'scene-cinematic-fields');
 const numeric=(parent,name,row,key,min,max,seconds=false,onUpdate=refresh)=>{
  const i=el('input');i.type='number';i.min=String(min);i.max=String(max);i.step=seconds?'0.001':'1';
  const multiplier=seconds?1000:1;
  i.value=String(row[key]/multiplier);i.disabled=!canEdit();
  i.addEventListener('input',()=>{row[key]=i.value.trim()&&i.checkValidity()?Math.round(i.valueAsNumber*multiplier):null;onUpdate();},{signal:life});
  parent.append(field(name,i));
 };
 numeric(groupFields,'시작 페이드인 (초)',data,'fadeInMs',0,30,true);
 numeric(groupFields,'종료 페이드아웃 (초)',data,'fadeOutMs',0,30,true);
 numeric(groupFields,'컷 사이 전환 (초)',data,'crossfadeMs',0,30,true);
 const add=button('선택한 연출 컷 추가',()=>{
  if(!canEdit()||add.disabled)return;
  for(const id of wanted){
   const found=sourceById.get(id);
   if(found&&!data.cuts.some(c=>c.directionId===id))data.cuts.push({directionId:id,sha256:found.sha256,durationMs:5000,framing:'fit',pushPercent:0});
  }
  wanted.clear();drawSources();drawCuts();
 });
 const addSubtitle=button('자막 추가',()=>{
  if(!canEdit()||data.subtitles.length>=32)return;
  const startMs=data.subtitles.at(-1)?.endMs??0;
  data.subtitles.push({startMs,endMs:startMs+1500,text:''});drawCaptions();
 });
 function refresh(){
  const valid=validSceneCinematicBindings([data],[state]);
  const unresolved=loaded?data.cuts.filter(c=>sourceById.get(c.directionId)?.sha256!==c.sha256).length:0;
  const total=data.cuts.reduce((sum,c)=>sum+(c.durationMs??0),0);
  const limit=data.cuts.length+ wanted.size>12;
  add.disabled=!canEdit()||!wanted.size||limit;
  addSubtitle.disabled=!canEdit()||data.subtitles.length>=32;
  apply.disabled=!canEdit()||!valid;
  play.disabled=!valid||!loaded||loadFailed||Boolean(unresolved);
  status.textContent=(data.cuts.length?'총 '+(total/1000)+'초. ':'컷을 하나 이상 추가하세요. ')+
   (limit?'한 묶음에 최대 12컷을 추가할 수 있어요. ':!valid&&data.cuts.length?'페이드·컷 시간과 겹치지 않는 자막 구간을 확인하세요. ':'')+
   (loadFailed?'연출 목록을 읽지 못했어요. ':unresolved?unresolved+'개 연출 참조의 확인이 필요해요. 기존 설정은 유지돼요. ':'');
 }
 function drawSources(){
  const query=search.value.trim().toLowerCase();
  const rows=[...sourceById.values()].filter(r=>!data.cuts.some(c=>c.directionId===r.id)&&(!query||r.title.toLowerCase().includes(query)));
  choices.replaceChildren();
  if(!rows.length)choices.append(el('p',loaded?(query?'검색 결과가 없어요.':'추가할 스토리 연출이 없어요.'):'스토리 연출을 읽는 중…','meta'));
  for(const row of rows){
   const check=el('input');check.type='checkbox';check.checked=wanted.has(row.id);check.disabled=!canEdit();
   check.addEventListener('change',()=>{if(check.checked)wanted.add(row.id);else wanted.delete(row.id);refresh();},{signal:life});
   choices.append(field(row.title,check));
  }
  refresh();
 }
 function drawCuts(){
  cuts.replaceChildren(el('h3','컷 재생 순서'));
  data.cuts.forEach((cut,i)=>{
   const item=el('section',undefined,'scene-cinematic-cut');
   const row=sourceById.get(cut.directionId),known=row?.sha256===cut.sha256;
   item.append(el('strong',(i+1)+'. '+(row?.title??cut.directionId)+(loaded&&!known?' · 연결 확인 필요':'')));
   const fields=el('div',undefined,'scene-cinematic-fields');
   numeric(fields,'컷 재생 시간 (초)',cut,'durationMs',.65,30,true);
   const framing=select(framingChoices,cut.framing);framing.disabled=!canEdit();
   framing.addEventListener('change',()=>{
    cut.framing=framing.value;cut.pushPercent=framing.value==='push-in'?12:0;drawCuts();
   },{signal:life});fields.append(field('화면 효과',framing));
   if(cut.framing==='push-in')numeric(fields,'최대 확대 (%)',cut,'pushPercent',0,24);
   const up=button('컷 위로',()=>{if(!canEdit()||i===0)return;[data.cuts[i-1],data.cuts[i]]=[data.cuts[i],data.cuts[i-1]];drawCuts();});
   const del=button('컷 제거',()=>{if(canEdit()){data.cuts.splice(i,1);drawSources();drawCuts();}});
   up.disabled=!canEdit()||i===0;del.disabled=!canEdit();
   item.append(fields,up,del);cuts.append(item);
  });
  refresh();
 }
 function drawCaptions(){
  captions.replaceChildren(el('h3','자막'),el('p','묶음 시작을 0초로 잡아요. 자막은 구간의 시작과 끝에서 자동으로 부드럽게 나타났다 사라져요.','meta'));
  data.subtitles.forEach((cue,i)=>{
   const row=el('section',undefined,'scene-cinematic-cut'),times=el('div',undefined,'scene-cinematic-fields');
   const text=el('textarea');text.value=cue.text;text.maxLength=240;text.rows=2;text.disabled=!canEdit();
   text.addEventListener('input',()=>{cue.text=text.value.trim();refresh();},{signal:life});
   row.append(field('자막 '+(i+1),text));
   numeric(times,'자막 시작 (초)',cue,'startMs',0,360,true);
   numeric(times,'자막 종료 (초)',cue,'endMs',.001,360,true);
   const del=button('자막 제거',()=>{if(canEdit()){data.subtitles.splice(i,1);drawCaptions();}});del.disabled=!canEdit();
   row.append(times,del);captions.append(row);
  });
  captions.append(addSubtitle);refresh();
 }
 function drawAudio(){
  audio.replaceChildren(el('h3','배경 음악 · 효과음'));
  for(const [kind,title] of [['bgm','BGM'],['effect','효과음']]){
   const current=data[kind],all=audioRows[kind],key=current?pinKey(current):'';
   const entries=[['',title+' 없음'],...all.map(x=>[pinKey(x),x.title])];
   if(current&&!all.some(x=>pinKey(x)===key))entries.push([key,'기존 참조 · 목록 확인 필요']);
   const pick=select(entries,key);pick.disabled=!canEdit();
   pick.addEventListener('change',()=>{
    const found=all.find(x=>pinKey(x)===pick.value);
    if(!pick.value)delete data[kind];
    else if(found)data[kind]={id:found.id,sha256:found.sha256,...audioDefaults[kind]};
    drawAudio();
   },{signal:life});
   const box=el('section',undefined,'scene-cinematic-fields');box.append(field(title,pick));
   if(audioErrors.has(kind))box.append(el('small',title+' 목록을 읽지 못했어요.','scene-editor-warning'));
   if(current&&kind==='bgm'){
    numeric(box,'재생 볼륨 (%)',current,'gainPercent',1,100);
    numeric(box,'종료 후 볼륨 (%)',current,'afterGainPercent',0,100);
    numeric(box,'BGM 페이드인 (초)',current,'fadeInMs',0,10,true);
    numeric(box,'BGM 페이드아웃 (초)',current,'fadeOutMs',0,10,true);
    const loop=el('input');loop.type='checkbox';loop.checked=current.loop;loop.disabled=!canEdit();
    loop.addEventListener('change',()=>{current.loop=loop.checked;if(!current.loop){current.loopEndMs=0;current.loopBlendMs=0;}drawAudio();},{signal:life});
    box.append(field('BGM 반복',loop));
    if(current.loop){
     numeric(box,'루프 끝 (초, 0은 파일 끝)',current,'loopEndMs',0,120,true);
     numeric(box,'루프 연결 페이드 (초)',current,'loopBlendMs',0,3,true);
    }
   }
   if(current&&kind==='effect'){
    numeric(box,'효과음 최소 볼륨 (%)',current,'minGainPercent',0,100);
    numeric(box,'효과음 최대 볼륨 (%)',current,'maxGainPercent',0,100);
    numeric(box,'볼륨 증감 주기 (초)',current,'cycleMs',.25,15,true);
   }
   audio.append(box);
  }
  refresh();
 }
 const footer=el('div',undefined,'prop-actions');footer.append(status,play,apply);if(prior)footer.append(remove);
 dlg.append(groupFields,el('h3','스토리 → 연출'),search,choices,add,cuts,captions,audio,footer);
 search.addEventListener('input',drawSources,{signal:life});
 show();drawSources();drawCuts();drawCaptions();drawAudio();
 void request(storyPath+'?'+new URLSearchParams({projectId,view:'directions',item:storyId}),{signal:life}).then(result=>{
  if(life.aborted)return;
  if(!Array.isArray(result?.directions)){loaded=true;loadFailed=true;drawSources();drawCuts();return;}
  for(const r of result.directions)if(r.storyOwnerId===storyId&&/^request\.official\.[a-f0-9]{64}$/u.test(r.officialRequestId??'')&&
    /^[a-f0-9]{64}$/u.test(r.sha256??'')&&typeof r.title==='string')sourceById.set(r.officialRequestId,{id:r.officialRequestId,title:r.title,sha256:r.sha256});
  loaded=true;drawSources();drawCuts();
 },()=>{if(!life.aborted){loaded=true;loadFailed=true;drawSources();drawCuts();}});
 for(const kind of ['bgm','effect'])void readAudioCatalogRows({kind,request,signal:life}).then(rows=>{
  if(!life.aborted){audioRows[kind]=rows;drawAudio();}
 },()=>{if(!life.aborted){audioErrors.add(kind);drawAudio();}});
}
