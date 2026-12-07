import {cropPropPng} from './prop-package-contract.mjs';
import {backgroundPropSheetCuts} from './background-prop-sheet-cuts.mjs';
import {backgroundPlacementCanvas,backgroundPlacementIds,isBackgroundPlacementProp,backgroundPlacementPoint,validateBackgroundPlacement} from './background-layer-placement-contract.mjs';

const labels=Object.freeze({sky:'하늘','distant-scenery':'하늘 외 원경','whole-ground':'땅','scene-props':'집·언덕 등 주요 프랍',
 'left-foreground-props':'왼쪽 돌·식생','right-foreground-props':'오른쪽 돌·식생'});
const {width,height}=backgroundPlacementCanvas;
const make=(tag,txt,css)=>{const e=document.createElement(tag);if(txt)e.textContent=txt;if(css)e.className=css;return e;};
const btn=(txt,fn,signal)=>{const e=make('button',txt,'prop-control');e.type='button';e.addEventListener('click',fn,{signal});return e;};
const asset=(bundle,id)=>bundle?.assets?.find(a=>a.id===id);
const readAsset=async(url,signal)=>{const r=await fetch(url,{signal});if(!r.ok)throw Error('BACKGROUND_PLACEMENT_ASSET');return r.blob();};

export async function loadBackgroundPlacementPieces(set,source,assetUrl,signal){
 const sheet=asset(set,'prop-sheet');
 if(!sheet||!source)throw Error('BACKGROUND_PLACEMENT_SOURCE');
 const parts=await cropPropPng(new Uint8Array(await (await readAsset(assetUrl(sheet.sha256),signal)).arrayBuffer()),backgroundPropSheetCuts);
 const crops=new Map(parts.map(p=>[p.id,p]));
 const pieces=await Promise.all(backgroundPlacementIds.map(async id=>{
  const prop=isBackgroundPlacementProp(id);
  const legacySky=id==='sky'&&!asset(set,'sky');
  const owner=id==='whole-ground'||legacySky?source:set;
  const a=prop?sheet:asset(owner,legacySky?'far':id);
  if(!a)return null;
  const piece=prop?crops.get(id):null;
  if(prop&&!piece)throw Error('BACKGROUND_PLACEMENT_ASSET');
  const png=piece?.png??await readAsset(assetUrl(a.sha256),signal);
  return {id,label:legacySky?'기준 원경 (분리 전)':labels[id],sourceBundleId:owner.id,sha256:a.sha256,
   crop:piece?.rect??null,png,needsPlacement:prop,legacySky};
 }));
 signal?.throwIfAborted();
 return pieces.filter(Boolean);
}
export function backgroundPlacementDraft(pieces,prior){
 const saved=new Map((validateBackgroundPlacement(prior)?prior.assets:[]).map(a=>[a.id,a]));
 return pieces.map(p=>{
  const row=saved.get(p.id),a={id:p.id,sourceBundleId:p.sourceBundleId,sha256:p.sha256,crop:p.crop};
  const same=row&&row.sourceBundleId===p.sourceBundleId&&row.sha256===p.sha256&&JSON.stringify(row.crop)===JSON.stringify(p.crop);
  return {...a,x:same?row.x:0,y:same?row.y:0,scale:same?row.scale:100,visible:same?row.visible:true,placed:Boolean(same||!p.needsPlacement)};
 });
}
export const backgroundPlacementResult=draft=>{
 if(draft.some(p=>p.visible&&!p.placed))return null;
 const value={canvas:{width,height},assets:draft.map(({placed,...a})=>a)};
 return validateBackgroundPlacement(value)?value:null;
};

export async function drawSavedBackgroundPlacement({canvas,set,source,assetUrl,signal}){
 if(!validateBackgroundPlacement(set?.placement?.content))return false;
 const pieces=await loadBackgroundPlacementPieces(set,source,assetUrl,signal);
 const rows=backgroundPlacementDraft(pieces,set.placement.content),ctx=canvas.getContext('2d');
 if(!ctx||pieces.length!==backgroundPlacementIds.length||rows.some(r=>r.visible&&!r.placed))return false;
 const loaded=await Promise.allSettled(pieces.map(p=>createImageBitmap(p.png)));
 try{
  signal.throwIfAborted();
  if(loaded.some(item=>item.status!=='fulfilled'))return false;
  const images=new Map(pieces.map((p,i)=>[p.id,loaded[i].value]));
  canvas.width=width;canvas.height=height;
  for(const row of rows){
   if(!row.visible)continue;
   const image=images.get(row.id);
   if(image)ctx.drawImage(image,row.x,row.y,image.width*row.scale/100,image.height*row.scale/100);
  }
  return true;
 }finally{for(const item of loaded)if(item.status==='fulfilled')item.value.close();}
}
export function openBackgroundPlacementDialog({set,source,assetUrl,signal,save}){
 const dialog=make('dialog',null,'prop-workspace-dialog background-placement-dialog');
 const h=make('h3','배경 조립 및 배치'),panel=make('div',null,'background-placement-layout');
 const toolbox=make('div',null,'background-placement-palette'),stage=make('div',null,'background-placement-stage');
 const canvas=make('canvas');canvas.width=width;canvas.height=height;canvas.setAttribute('aria-label','배경 합성 미리보기');
 const status=make('p','이미지를 불러오는 중…','meta');status.setAttribute('role','status');
 const controller=new AbortController(),local=AbortSignal.any([signal,controller.signal]);
 const ctx=canvas.getContext('2d');
 const buttonRow=make('div',null,'background-layer-comparison-controls');
 const close=btn('닫기',()=>dialog.close(),local);
 const saveBtn=btn('배치 메타 저장',()=>void persist(),local);saveBtn.disabled=true;
 const pngBtn=btn('합성 PNG 다운로드',()=>{
  canvas.toBlob(blob=>{if(!blob||local.aborted)return;const url=URL.createObjectURL(blob),link=make('a');
   link.href=url;link.download='background-composition.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  },'image/png');
 },local);pngBtn.disabled=true;
 buttonRow.append(saveBtn,pngBtn,close);stage.append(canvas);panel.append(toolbox,stage);
 dialog.append(h,make('p','레이어를 선택해 캔버스에서 놓거나 드래그하세요. X·Y 좌표와 크기도 직접 바꿀 수 있습니다.','meta'),panel,status,buttonRow);
 const controls=new Map(),images=new Map();
 let pieces=[],draft=[],chosen=null,drag=null,busy=false,changed=false,pending=false;
 const numeric=(label,min,max,step)=>{
  const wrap=make('label',label),field=make('input');field.type='number';field.min=String(min);field.max=String(max);field.step=String(step);wrap.append(field);return [wrap,field];
 };
 const [xLabel,xInput]=numeric('X',-16384,16384,1),[yLabel,yInput]=numeric('Y',-16384,16384,1),[scaleLabel,scaleInput]=numeric('크기 (%)',1,400,1);
 const nums=make('div',null,'background-placement-coordinates');nums.append(xLabel,yLabel,scaleLabel);
 const complete=()=>pieces.length===backgroundPlacementIds.length&&!pieces.some(p=>p.legacySky);
 const clearNotice=()=>{status.textContent=complete()?'위치를 조정한 뒤 배치 메타를 저장하세요.':'이전 세트는 두 원경 레이어가 없어 미리보기만 가능합니다.';};
 function refresh(){
  const a=draft.find(s=>s.id===chosen);
  for(const f of [xInput,yInput,scaleInput])f.disabled=!a||busy;
  if(a){xInput.value=String(a.x);yInput.value=String(a.y);scaleInput.value=String(a.scale);}
  for(const [id,c] of controls){
   const p=draft.find(s=>s.id===id);c.pick.setAttribute('aria-pressed',String(chosen===id));c.flag.checked=p.visible;c.place.textContent=p.placed?'':' · 미배치';
  }
  saveBtn.disabled=busy||pending||!changed||!save||!complete()||!backgroundPlacementResult(draft);
  pngBtn.disabled=!draft.length||busy;
  draw();
 }
 function draw(){
  if(!ctx||local.aborted)return;
  ctx.clearRect(0,0,width,height);
  for(const p of draft){
   const image=images.get(p.id);
   if(image&&p.visible&&p.placed)ctx.drawImage(image,p.x,p.y,image.width*p.scale/100,image.height*p.scale/100);
  }
 }
 function edit(a,x,y,scale=a.scale){
  if(busy||!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(scale))return;
  a.x=Math.max(-16384,Math.min(16384,Math.round(x)));a.y=Math.max(-16384,Math.min(16384,Math.round(y)));
  a.scale=Math.max(1,Math.min(400,Math.round(scale)));a.placed=true;changed=true;refresh();
 }
 for(const f of [xInput,yInput,scaleInput])f.addEventListener('change',()=>{
  const a=draft.find(s=>s.id===chosen);
  if(a&&[xInput,yInput,scaleInput].every(i=>i.value!==''&&i.checkValidity()))edit(a,Number(xInput.value),Number(yInput.value),Number(scaleInput.value));
 },{signal:local});
 canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0||busy)return;
  const a=draft.find(p=>p.id===chosen),pt=backgroundPlacementPoint(canvas.getBoundingClientRect(),e.clientX,e.clientY);
  const img=a&&images.get(a.id);
  if(!a||!img||!pt)return;
  const w=img.width*a.scale/100,h=img.height*a.scale/100;
  if(!a.placed||pt.x<a.x||pt.x>a.x+w||pt.y<a.y||pt.y>a.y+h)edit(a,pt.x,pt.y);
  drag={id:e.pointerId,a,dx:pt.x-a.x,dy:pt.y-a.y};canvas.setPointerCapture(e.pointerId);
 },{signal:local});
 canvas.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const pt=backgroundPlacementPoint(canvas.getBoundingClientRect(),e.clientX,e.clientY);if(pt)edit(drag.a,pt.x-drag.dx,pt.y-drag.dy);
 },{signal:local});
 for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{drag=null;},{signal:local});
 async function persist(){
  const result=backgroundPlacementResult(draft);
  if(!result||!complete()||!save||busy)return;
  busy=true;status.textContent='배치 메타 저장 요청을 접수하는 중…';refresh();
  try{
   const outcome=await save(result,local);local.throwIfAborted();changed=false;
   pending=!outcome?.confirmed;
   status.textContent=pending?'배치 메타 저장 요청을 접수했습니다. 게시 확인 중…':'배치 메타 저장을 확인했습니다.';
   if(pending&&outcome?.waitForPublication){
    const confirmed=await outcome.waitForPublication();local.throwIfAborted();
    if(confirmed){pending=false;status.textContent='배치 메타 저장을 확인했습니다.';}
    else status.textContent='저장 요청이 대기 중입니다. 진행 상태를 확인한 뒤 편집 창을 다시 열어 주세요.';
   }
  }catch{if(!local.aborted)status.textContent='저장하지 못했습니다. 최신 배치 메타를 확인한 뒤 다시 시도하세요.';}
  finally{if(!local.aborted){busy=false;refresh();}}
 }
 local.addEventListener('abort',()=>{for(const image of images.values())image.close();images.clear();dialog.remove();},{once:true});
 dialog.addEventListener('close',()=>controller.abort(),{once:true});
 document.body.append(dialog);dialog.showModal();
 void (async()=>{
  try{
   pieces=await loadBackgroundPlacementPieces(set,source,assetUrl,local);
   const bitmaps=await Promise.allSettled(pieces.map(p=>createImageBitmap(p.png)));
   for(const [i,result] of bitmaps.entries())if(result.status==='fulfilled')images.set(pieces[i].id,result.value);
   if(local.aborted||bitmaps.some(result=>result.status!=='fulfilled')){
    for(const image of images.values())image.close();images.clear();
    local.throwIfAborted();throw Error('BACKGROUND_PLACEMENT_DECODE');
   }
   draft=backgroundPlacementDraft(pieces,set.placement?.content);
   chosen=draft.find(s=>!s.placed)?.id??draft[0]?.id;
   for(const p of pieces){
    const row=make('div',null,'background-placement-item'),pick=btn(p.label,()=>{chosen=p.id;refresh();},local);
    const check=make('label',' 표시'),flag=make('input'),place=make('span',null,'meta');flag.type='checkbox';
    flag.addEventListener('change',()=>{const a=draft.find(s=>s.id===p.id);a.visible=flag.checked;changed=true;refresh();},{signal:local});
    check.prepend(flag);row.append(pick,check,place);toolbox.append(row);controls.set(p.id,{pick,flag,place});
   }
   toolbox.append(nums);clearNotice();refresh();
  }catch{if(!local.aborted)status.textContent='조립에 필요한 이미지를 읽지 못했습니다.';}
 })();
}
