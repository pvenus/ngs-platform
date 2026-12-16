import {backgroundPlacementCanvas,backgroundPlacementIds,isBackgroundPlacementProp,backgroundPlacementPoint,backgroundCollisionRegionLimit,backgroundCollisionRegionCorners,validBackgroundCollisionOverrides,validBackgroundHillZones,backgroundHillMotion,validateBackgroundActorPerspective,backgroundActorPerspectiveScale,backgroundMapExtraHitsFoot,backgroundFullCollisionMinAlpha,validateBackgroundPlacement,backgroundPlacementFiles,backgroundPlacementRenderPlan,backgroundPlacementDefault,backgroundPlacementCenteredScale,backgroundPlacementCenter,backgroundPlacementAtCenter,backgroundPlacementRect,validBackgroundPropHeightBand,backgroundPropDepth,backgroundPropDrawsInFront,createBackgroundPropInteraction,createBackgroundPropOpacityTransition,stepBackgroundPlayer,backgroundPropPerspective,backgroundPropPerspectiveRow,backgroundPropMaxWidth,backgroundPropMaxHeight,backgroundFarParallax,backgroundFarParallaxRect} from './background-layer-placement-contract.mjs';

const labels=Object.freeze({sky:'하늘','distant-scenery':'하늘 외 원경','whole-ground':'땅','scene-props':'집·언덕 등 주요 프랍',
 'left-foreground-props':'왼쪽 돌·식생','right-foreground-props':'오른쪽 돌·식생'});
const {width,height}=backgroundPlacementCanvas;
const make=(tag,txt,css)=>{const e=document.createElement(tag);if(txt)e.textContent=txt;if(css)e.className=css;return e;};
const btn=(txt,fn,signal)=>{const e=make('button',txt,'prop-control');e.type='button';e.addEventListener('click',fn,{signal});return e;};
const glyphs=Object.freeze({
 save:'M4 3h13l3 3v15H4z M7 3v6h9V3 M7 21v-8h10v8',
 close:'M6 6l12 12 M18 6L6 18',
 eye:'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0z',
 hidden:'M3 3l18 18 M10 6c.7-.1 1.3-.2 2-.2 6.4 0 10 6.2 10 6.2s-1.1 2-3.3 3.7 M6.3 7.5C3.5 9.3 2 12 2 12s3.6 6 10 6c1.5 0 2.9-.3 4.1-.8',
});
function icon(button,name,label){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',glyphs[name]);svg.append(path);button.replaceChildren(svg);button.title=label;button.setAttribute('aria-label',label);
}
const readAsset=async(url,signal)=>{const r=await fetch(url,{signal});if(!r.ok)throw Error('BACKGROUND_PLACEMENT_ASSET');return r.blob();};

export async function loadBackgroundPlacementPieces(set,assetUrl,signal){
 const files=backgroundPlacementFiles(set);
 if(!files)throw Error('BACKGROUND_PLACEMENT_SOURCE');
 const pieces=await Promise.all(files.map(async a=>{
  const id=a.id,png=await readAsset(assetUrl(a.sha256),signal);
  return {id,label:labels[id],sourceBundleId:set.id,sha256:a.sha256,width:a.width,height:a.height,png,needsPlacement:isBackgroundPlacementProp(id)};
 }));
 signal?.throwIfAborted();
 return pieces.filter(Boolean);
}
async function loadPlacementBitmap(piece){
 const bitmap=await createImageBitmap(piece.png);
 if(bitmap.width!==piece.width||bitmap.height!==piece.height){
  bitmap.close();throw Error('BACKGROUND_PLACEMENT_DIMENSIONS_MISMATCH');
 }
 return {bitmap,width:piece.width,height:piece.height};
}
export function backgroundPlacementDraft(pieces,prior){
 const saved=new Map((validateBackgroundPlacement(prior)?prior.assets:[]).map(a=>[a.id,a]));
 return pieces.map(p=>{
  const row=saved.get(p.id),a={id:p.id,sourceBundleId:p.sourceBundleId,sha256:p.sha256};
  const same=row&&row.sourceBundleId===p.sourceBundleId&&row.sha256===p.sha256;
  const transform=same?{x:row.x,y:row.y,scale:row.scale}:backgroundPlacementDefault(p.id,p.width,p.height);
  return {...a,...transform,visible:same?row.visible:true,placed:Boolean(same||!p.needsPlacement),...(same&&row.heightBand?{heightBand:{...row.heightBand}}:{})};
 });
}
export const backgroundPlacementResult=(draft,collisionOverrides,actorPerspective,hillZones)=>{
 if(draft.some(p=>p.visible&&!p.placed))return null;
 const value={canvas:{width,height},assets:draft.map(({placed,...a})=>a),
  ...(collisionOverrides?.clearances.length||collisionOverrides?.extra.length?{collisionOverrides:structuredClone(collisionOverrides)}:{}),
  ...(actorPerspective?{actorPerspective:structuredClone(actorPerspective)}:{}),
  ...(hillZones?{hillZones:structuredClone(hillZones)}:{})};
 return validateBackgroundPlacement(value)?value:null;
};

// The inputs and play preview both measure height upward from the canvas bottom.
function drawPerspectiveGuides(ctx,perspective){
 if(!perspective)return;
 ctx.save();
 ctx.lineWidth=4;
 ctx.font='bold 29px sans-serif';
 ctx.textBaseline='middle';
 for(const [key,caption,color,dash] of [
  ['start','원근 시작','#71e4ff',[20,10]],['end','원근 끝','#f3a6ff',[5,9]],
 ]){
  const {height:level,scale}=perspective[key];
  if(!Number.isInteger(level)||level<0||level>height)continue;
  const y=Math.max(2,Math.min(height-2,height-level));
  ctx.strokeStyle=color;ctx.setLineDash(dash);
  ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke();
  const label=caption+' · '+level+' px'+(Number.isInteger(scale)&&scale>=1&&scale<=400?' · '+scale+'%':'');
  const labelWidth=Math.ceil(ctx.measureText(label).width)+28,labelHeight=44;
  const x=key==='start'?22:width-labelWidth-22;
  const top=y>=54?y-labelHeight-8:y+8;
  ctx.fillStyle='#12202a';ctx.fillRect(x,top,labelWidth,labelHeight);
  ctx.fillStyle=color;ctx.fillText(label,x+14,top+labelHeight/2);
 }
 ctx.restore();
}

export async function drawSavedBackgroundPlacement({canvas,set,assetUrl,signal,previewWidth=width}){
 const plan=backgroundPlacementRenderPlan(set,set?.placement);
 if(!plan)return false;
 const pieces=await loadBackgroundPlacementPieces(set,assetUrl,signal),ctx=canvas.getContext('2d');
 if(!ctx)return false;
 const loaded=await Promise.allSettled(pieces.map(loadPlacementBitmap));
 try{
  signal.throwIfAborted();
  if(loaded.some(item=>item.status!=='fulfilled'))return false;
  const images=new Map(pieces.map((p,i)=>[p.id,loaded[i].value]));
  canvas.width=previewWidth;canvas.height=Math.round(height*previewWidth/width);
  ctx.scale(canvas.width/width,canvas.height/height);
  for(const row of plan.layers){

   if(!row.visible||!row.clip&&!row.parallax)continue;
   const image=images.get(row.id),r=backgroundFarParallaxRect(row.parallax,row);
   if(image)ctx.drawImage(image.bitmap,r.left,r.top,r.width,r.height);
  }
  return true;
 }finally{for(const item of loaded)if(item.status==='fulfilled')item.value.bitmap.close();}
}
export function openBackgroundPlacementDialog({set,assetUrl,signal,save,open3D}){
 const dialog=make('dialog',null,'prop-workspace-dialog background-placement-dialog');
 const h=make('h3','배경 조립 및 배치'),panel=make('div',null,'background-placement-layout');
 const toolbox=make('div',null,'background-placement-palette'),stage=make('div',null,'background-placement-stage');
 const canvas=make('canvas');canvas.width=width;canvas.height=height;canvas.setAttribute('aria-label','배경 합성 미리보기');
 const status=make('p','이미지를 불러오는 중…','meta');status.setAttribute('role','status');
 canvas.tabIndex=0;
 const controller=new AbortController(),local=AbortSignal.any([signal,controller.signal]);
 const ctx=canvas.getContext('2d');
 const collisionOverlay=make('canvas');collisionOverlay.width=width;collisionOverlay.height=height;
 const overlayCtx=collisionOverlay.getContext('2d');
 const collisionMasks=new Map();
 const header=make('header',null,'background-placement-header'),headerActions=make('div',null,'background-placement-header-actions');
 let editing='common';
 const close=btn('',()=>dialog.close(),local);
 const commonTab=btn('1. 공용 배치',()=>switchStage('common'),local);
 const planarTab=btn('2. 2D 설정',()=>switchStage('2d'),local);
 const spatialTab=open3D?btn('2. 3D 설정',async()=>{
  if(changed||busy||pending)return;
  // Keep the common dialog beneath the 3D dialog, with no unsaved coordinates.
  spatialTab.disabled=true;
  try{await open3D(local);}catch{if(!local.aborted)status.textContent='3D 메타를 불러오지 못했어요.';}
  finally{if(!local.aborted)refresh();}
 },local):null;
 const steps=make('nav',null,'map-row');
 steps.setAttribute('aria-label','배경 배치 편집 단계');steps.append(commonTab,planarTab);if(spatialTab)steps.append(spatialTab);
 const saveBtn=btn('',()=>void persist(),local);saveBtn.disabled=true;
 const playBtn=btn('플레이 테스트',togglePlay,local);playBtn.disabled=true;
 const fixed=make('div',null,'background-placement-fixed'),selectedHeader=make('div',null,'background-placement-selected');
 const selectedName=make('strong','레이어'),layerList=make('ul',null,'background-placement-layer-list');
 const eye=btn('',()=>{
  const a=draft.find(row=>row.id===chosen);if(editing!=='common'||!a||busy||pending||foot)return;
  a.visible=!a.visible;changed=true;refresh();
 },local);
 for(const b of [saveBtn,close,eye])b.classList.add('background-placement-icon');
 icon(saveBtn,'save','배치 메타 저장');icon(close,'close','닫기');icon(eye,'eye','레이어 표시');
 eye.setAttribute('aria-pressed','true');
 selectedHeader.append(selectedName,eye);fixed.append(selectedHeader);
 headerActions.append(playBtn,saveBtn,close);header.append(h,headerActions);
 toolbox.append(fixed,layerList);stage.append(canvas);panel.append(toolbox,stage);
 dialog.append(header,steps,panel,status);
 const controls=new Map(),images=new Map();
 let pieces=[],draft=[],chosen=null,drag=null,busy=false,changed=false,pending=false,published=Boolean(set.placement);
 const masks=new Map(),interactions=new Map(),views=new Map(),keys=new Set();
 let foot=null,frame=0,lastTime=0,markStart=false;
 let hillZones={left:[],right:[]},showHills=true;
 let mapAreas={clearances:[],extra:[]},drawKind=null,areaDrag=null,moveArea=null,selection=null,showMapAreas=true;
 const regionStyle={clearances:{label:'Clearance',stroke:'#80eeae'},extra:{label:'Extra',stroke:'#ff9076'},
  left:{label:'왼쪽 언덕',stroke:'#53d8ff'},right:{label:'오른쪽 언덕',stroke:'#f09aff'}};
 const areaGroup=kind=>mapAreas[kind]??hillZones[kind];
 const isHill=kind=>kind==='left'||kind==='right';
 const areaBox=make('fieldset',null,'background-placement-coordinates');
 const areaList=make('ul',null,'background-placement-layer-list');
 const hillBox=make('fieldset',null,'background-placement-coordinates'),hillList=make('ul',null,'background-placement-layer-list');
 const areaButtons={};
 for(const kind of Object.keys(regionStyle)){
  areaButtons[kind]=btn(regionStyle[kind].label+' 추가',()=>{
   drawKind=drawKind===kind?null:kind;mapAreaCancel();selection=null;markStart=false;
   status.textContent=drawKind?'캔버스에서 사각형을 드래그하세요.':'';
   refresh();
  },local);
 }
 const areaToggle=btn('충돌 영역 표시',()=>{showMapAreas=!showMapAreas;refresh();},local);
 areaBox.append(make('legend','맵 전체 충돌 영역'),areaButtons.clearances,areaButtons.extra,areaToggle,areaList);
 const hillToggle=btn('언덕 영역 표시',()=>{showHills=!showHills;refresh();},local);
 hillBox.append(make('legend','언덕 애니메이션 구역'),areaButtons.left,areaButtons.right,hillToggle,hillList);
 toolbox.append(areaBox,hillBox);
 let actorPerspective=null;
 const perspectiveBox=make('fieldset',null,'background-placement-coordinates');
 perspectiveBox.append(make('legend','캐릭터 원근'));
 const perspectiveEnabled=make('input');perspectiveEnabled.type='checkbox';
 const perspectiveToggle=make('label');perspectiveToggle.append(perspectiveEnabled,make('span','높이에 따른 크기 사용'));
 perspectiveBox.append(perspectiveToggle,make('p','높이는 화면 하단 기준 px. 100%는 기본 크기입니다.','meta'));
 const perspectiveInputs={start:{},end:{}};
 for(const [key,caption] of [['start','시작'],['end','끝']]){
  for(const [field,suffix,min,max] of [['height','높이 (px)',0,height],['scale','배율 (%)',1,400]]){
   const label=make('label'),input=make('input');input.type='number';input.min=String(min);input.max=String(max);
   input.step='1';input.required=true;input.setAttribute('aria-label',caption+' '+suffix);
   perspectiveInputs[key][field]=input;
   label.append(make('span',caption+' '+suffix),input);perspectiveBox.append(label);
   input.addEventListener('input',()=>{
    if(!actorPerspective)return;
    actorPerspective[key][field]=input.valueAsNumber;changed=true;refreshPerspective();draw();
   },{signal:local});
  }
 }
 const perspectiveStatus=make('small',null,'meta');perspectiveBox.append(perspectiveStatus);toolbox.append(perspectiveBox);
 perspectiveEnabled.addEventListener('change',()=>{
  actorPerspective=perspectiveEnabled.checked?{start:{height:0,scale:100},end:{height,scale:100}}:null;
  changed=true;syncPerspective();refresh();
 },{signal:local});
 function syncPerspective(){
  perspectiveEnabled.checked=!!actorPerspective;
  for(const key of ['start','end'])for(const field of ['height','scale'])
   perspectiveInputs[key][field].value=actorPerspective?String(actorPerspective[key][field]):'';
 }
 function refreshPerspective(){
  const locked=busy||pending||!!foot||!draft.length;
  for(const row of Object.values(perspectiveInputs))for(const n of Object.values(row))n.disabled=locked||!actorPerspective;
  perspectiveEnabled.disabled=locked;
  const valid=!actorPerspective||validateBackgroundActorPerspective(actorPerspective);
  perspectiveStatus.textContent=valid?'':'시작과 끝 높이는 서로 달라야 하고, 배율은 1–400%입니다.';
  saveBtn.disabled=!!foot||busy||pending||!changed||!save||!complete()||!valid||!backgroundPlacementResult(draft,mapAreas,actorPerspective,hillZones);
  return valid;
 }
 function mapAreaCancel(){areaDrag=null;moveArea=null;}
 function moveMapArea(r,x,y){
  const nextX=Math.max(0,Math.min(width-r.width,Math.round(x))),nextY=Math.max(0,Math.min(height-r.height,Math.round(y)));
  if(nextX===r.x&&nextY===r.y)return;
  r.x=nextX;r.y=nextY;changed=true;
 }
 function inMapArea(r,pt){
  const corners=backgroundCollisionRegionCorners(r);
  return corners.every((a,i)=>{
   const b=corners[(i+1)%corners.length];
   return (b.x-a.x)*(pt.y-a.y)>=(b.y-a.y)*(pt.x-a.x);
  });
 }
 function areaRect(a,b){
  const x=Math.max(0,Math.min(width,a.x,b.x)),y=Math.max(0,Math.min(height,a.y,b.y));
  return {x,y,width:Math.min(width,Math.max(a.x,b.x))-x,height:Math.min(height,Math.max(a.y,b.y))-y};
 }
 function regionPath(target,r){
  const [first,...rest]=Array.isArray(r)?r:backgroundCollisionRegionCorners(r);
  target.beginPath();target.moveTo(first.x,first.y);for(const p of rest)target.lineTo(p.x,p.y);
  target.closePath();
 }
 function paintArea(kind,r){
  const style=regionStyle[kind];
  ctx.save();ctx.strokeStyle=style.stroke;ctx.lineWidth=r===selection?8:4;
  if(!r.angle)ctx.strokeRect(r.x,r.y,r.width,r.height);
  else{regionPath(ctx,r);ctx.stroke();}
  ctx.restore();
 }
 function collisionMaskFor(row,img){
  const alphaMin=row.heightBand?1:backgroundFullCollisionMinAlpha;
  const key=row.id+':'+alphaMin;
  if(collisionMasks.has(key))return collisionMasks.get(key);
  if(!masks.has(row.id))masks.set(row.id,getMask(img));
  const source=masks.get(row.id),bitmap=make('canvas');
  bitmap.width=source.width;bitmap.height=source.height;
  const target=bitmap.getContext('2d'),pixels=target.createImageData(source.width,source.height);
  for(let i=0;i<source.alpha.length;i++){
   if(source.alpha[i]<alphaMin)continue;
   const k=i*4;pixels.data[k]=255;pixels.data[k+1]=212;pixels.data[k+2]=85;pixels.data[k+3]=255;
  }
  target.putImageData(pixels,0,0);collisionMasks.set(key,bitmap);
  return bitmap;
 }
 function drawActualCollision(){
  if(!overlayCtx)return;
  const target=overlayCtx;
  target.clearRect(0,0,width,height);target.imageSmoothingEnabled=false;
  target.fillStyle='#ffd455';target.globalCompositeOperation='source-over';
  for(const p of draft){
   if(!p.visible||!p.placed||!isBackgroundPlacementProp(p.id))continue;
   const image=images.get(p.id);if(!image)continue;
   const row=foot?visualRow(p,foot):p;
   const rect=backgroundPlacementRect(row,image.width,image.height);
   if(!rect.clip)continue;
   let mask;
   try{mask=collisionMaskFor(row,image);}catch{continue;}
   target.save();
   const d=row.heightBand&&backgroundPropDepth(row,image.width,image.height);
   if(d){
    const unit=row.scale/100;
    if(d.collisionPolygon)regionPath(target,d.collisionPolygon.map(p=>({x:rect.left+p.x*unit,y:rect.top+p.y*unit})));
    else {target.beginPath();target.rect(rect.left+d.collisionLeft*unit,d.endY,(d.collisionRight-d.collisionLeft)*unit,d.startY-d.endY);}
    target.clip();
   }
   target.drawImage(mask,rect.left,rect.top,rect.width,rect.height);
   target.restore();
  }
  for(const region of mapAreas.extra){regionPath(target,region);target.fill();}
  target.globalCompositeOperation='destination-out';
  for(const region of mapAreas.clearances){regionPath(target,region);target.fill();}
  target.globalCompositeOperation='source-over';
  ctx.save();ctx.globalAlpha=.28;ctx.drawImage(collisionOverlay,0,0);ctx.restore();
 }
 const opacityTransitions=new Map();
 let opacityAnimating=false;
 const motionKeys=new Set(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','a','d','w','s']);
 function drawSlice(img,c,opacity=1){
  if(!c)return;
  ctx.globalAlpha=opacity;
  ctx.drawImage(img.bitmap,c.sourceX,c.sourceY,c.sourceWidth,c.sourceHeight,c.left,c.top,c.width,c.height);
  ctx.globalAlpha=1;
 }
 const visualRow=(row,actor)=>backgroundPropPerspectiveRow(views.get(row.id),row,actor.y);
 const blocked=actor=>backgroundMapExtraHitsFoot(mapAreas,actor)||draft.some(row=>{
  const component=interactions.get(row.id);
  return component?.collidesWithActor(actor,visualRow(row,actor),mapAreas.clearances);
 });
 function getMask(img){
  const {width,height,bitmap}=img;
  const temp=make('canvas');temp.width=width;temp.height=height;
  const read=temp.getContext('2d',{willReadFrequently:true}); if(!read)throw Error('BACKGROUND_PLACEMENT_ALPHA');
  read.drawImage(bitmap,0,0);const pixels=read.getImageData(0,0,width,height).data,alpha=new Uint8Array(width*height);
  for(let i=0;i<alpha.length;i++)alpha[i]=pixels[i*4+3];
  return {width,height,alpha};
 }
 function stopPlay(){
  cancelAnimationFrame(frame);frame=0;lastTime=0;keys.clear();interactions.clear();views.clear();opacityTransitions.clear();opacityAnimating=false;foot=null;
  playBtn.textContent='플레이 테스트';clearNotice();refresh();
 }
 function tick(t){
  if(!foot||local.aborted)return;
  if(lastTime){
   const dt=Math.min(32,t-lastTime)/1000;
   const x=Number(keys.has('ArrowRight')||keys.has('d'))-Number(keys.has('ArrowLeft')||keys.has('a'));
   const y=Number(keys.has('ArrowDown')||keys.has('s'))-Number(keys.has('ArrowUp')||keys.has('w'));
   if(x||y){
    const hill=backgroundHillMotion(hillZones,foot,x,-y);
    if(!hill?.blocked){const d=240*dt/Math.hypot(x,y);foot=stepBackgroundPlayer(foot,x*d,y*d,blocked);}
    const headings={nw:'↖ 북서',se:'↘ 남동',ne:'↗ 북동',sw:'↙ 남서'};
    status.textContent=hill?regionStyle[hill.side].label+' · '+(headings[hill.direction]??'이 방향은 이동하지 않음'):playNotice;
   }else status.textContent=playNotice;
   if(x||y||opacityAnimating)draw(dt);
  }
  lastTime=t;frame=requestAnimationFrame(tick);
 }
 const playNotice='방향키 또는 WASD로 이동 · 클릭으로 시작점 이동 · Esc로 테스트 종료';
 function togglePlay(){
  if(foot){stopPlay();return;}
  try{
   interactions.clear();views.clear();
   for(const p of draft){
    if(!p.placed||!p.visible)continue;
    const img=images.get(p.id);
    const perspective=backgroundPropPerspective(p,img.width,img.height);
    if(perspective)views.set(p.id,perspective);
    if(!isBackgroundPlacementProp(p.id))continue;
    if(!masks.has(p.id))masks.set(p.id,getMask(images.get(p.id)));
    const component=createBackgroundPropInteraction(p,masks.get(p.id));
    if(component)interactions.set(p.id,component);
   }
  }catch{interactions.clear();status.textContent='플레이 테스트용 투명도 정보를 읽지 못했습니다.';return;}
  for(const [x,y] of [[1280,1250],[300,1300],[2200,1300],[1280,800],[200,200],[1280,80]]){
   const start={x,y,radius:18,bodyHeight:110};if(!blocked(start)){foot=start;break;}
  }
  if(!foot){status.textContent='시작 지점에 충돌이 있습니다. 프랍 배치를 확인해 주세요.';return;}
  markStart=false;drawKind=null;areaDrag=null;playBtn.textContent='플레이 종료';
  status.textContent=playNotice;
  refresh();canvas.focus();frame=requestAnimationFrame(tick);
 }
 dialog.addEventListener('keydown',e=>{
  if(!foot){
   if(e.key==='Escape'&&(selection||drawKind)){e.preventDefault();selection=null;drawKind=null;mapAreaCancel();refresh();}
   return;
  }
  const k=e.key.length===1?e.key.toLowerCase():e.key;
  if(k==='Escape'){e.preventDefault();stopPlay();return;}
  if(!motionKeys.has(k))return;
  e.preventDefault();keys.add(k);
 },{signal:local});
 dialog.addEventListener('keyup',e=>keys.delete(e.key.length===1?e.key.toLowerCase():e.key),{signal:local});
 canvas.addEventListener('blur',()=>keys.clear(),{signal:local});

 const numeric=(label,min,max,step)=>{
  const wrap=make('label',label),field=make('input');field.type='number';field.min=String(min);field.max=String(max);field.step=String(step);wrap.append(field);return [wrap,field];
 };
 const [xLabel,xInput]=numeric('중심 X',-16384,16384,'any'),[yLabel,yInput]=numeric('중심 Y',-16384,16384,'any'),[scaleLabel,scaleInput]=numeric('크기 (%)',1,400,1);
 xInput.title='캔버스 중앙이 0, 오른쪽이 +X';
 yInput.title='캔버스 중앙이 0, 아래쪽이 +Y';
 const nums=make('div',null,'background-placement-coordinates');nums.append(xLabel,yLabel,scaleLabel);
 const bandBox=make('fieldset',null,'background-placement-coordinates');
 const legend=make('legend','프랍 높이 (PNG 바닥에서 위로, px)'),enable=make('input'),opt=make('label',' 이 프랍에만 적용');opt.title='끄면 프랍 전체 실루엣을 충돌 영역으로 사용합니다.';
 enable.type='checkbox';opt.prepend(enable);
 const [startLabel,startInput]=numeric('시작 높이',0,backgroundPropMaxHeight-1,1),[endLabel,endInput]=numeric('끝 높이',1,backgroundPropMaxHeight,1);
 const [leftLabel,leftInput]=numeric('충돌 왼쪽(px)',0,backgroundPropMaxWidth-1,1),[rightLabel,rightInput]=numeric('충돌 오른쪽(px)',1,backgroundPropMaxWidth,1);
 const [angleLabel,angleInput]=numeric('충돌 회전 (°)',-180,180,1);
 angleInput.title='충돌 사각형만 회전합니다. 양수는 시계 방향입니다.';
 const marker=btn('캔버스에서 시작선 찍기',()=>{markStart=!markStart;drawKind=null;selection=null;marker.setAttribute('aria-pressed',String(markStart));},local);
 bandBox.append(legend,opt,startLabel,endLabel,leftLabel,rightLabel,angleLabel,marker);
 function setBand(a,b){
  const img=images.get(a.id);
  if(b&&!validBackgroundPropHeightBand(b,img?.height,img?.width)){status.textContent='시작 < 끝, 왼쪽 < 오른쪽이어야 하고 범위는 프랍 원본 안에, 회전은 -180°부터 180°까지 입력하세요.';return false;}
  if(b)a.heightBand=b;else {delete a.heightBand;markStart=false;}
  changed=true;clearNotice();refresh();return true;
 }
 enable.addEventListener('change',()=>{
  const a=draft.find(p=>p.id===chosen),img=a&&images.get(a.id);
  if(!img||foot)return;
  setBand(a,enable.checked?{start:0,end:img.height}:null);
 },{signal:local});
 for(const f of [startInput,endInput,leftInput,rightInput,angleInput])f.addEventListener('change',()=>{
  const a=draft.find(p=>p.id===chosen);
  if(!a?.heightBand||foot||[startInput,endInput,leftInput,rightInput,angleInput].some(n=>n.value===''))return;
  const left=Number(leftInput.value),right=Number(rightInput.value),img=images.get(a.id);
  const widthBounds=left===0&&right===img.width?{}:{left,right};
  const angle=Number(angleInput.value);
  if(!setBand(a,{start:Number(startInput.value),end:Number(endInput.value),...widthBounds,...(angle?{angle}:{})})){const issue=status.textContent;refresh();status.textContent=issue;}
 },{signal:local});
 const complete=()=>pieces.length===backgroundPlacementIds.length;
 const clearNotice=()=>{status.textContent=complete()?(editing==='common'?'공용 위치·배율을 맞추고 저장하세요.':'2D 충돌·원근 설정을 조정하고 저장하세요.'):'이전 세트는 두 원경 레이어가 없어 미리보기만 가능합니다.';};
 function switchStage(next){
  if(editing===next||busy||pending)return;
  if(foot)stopPlay();
  editing=next;drag=null;drawKind=null;markStart=false;selection=null;mapAreaCancel();
  clearNotice();refresh();
 }
 function refresh(){
  const a=draft.find(s=>s.id===chosen);
  for(const f of [xInput,yInput,scaleInput])f.disabled=!a||busy||!!foot;
  const img=a&&images.get(a.id),common=editing==='common',canBand=!common&&!!img&&isBackgroundPlacementProp(a.id);
  commonTab.setAttribute('aria-pressed',String(common));planarTab.setAttribute('aria-pressed',String(!common));
  commonTab.disabled=planarTab.disabled=busy||pending;
  if(spatialTab){
   spatialTab.disabled=changed||busy||pending||(!set.placement&&published===false);
   spatialTab.title=changed?'공용 또는 2D 변경을 먼저 저장하세요.':'';
  }
  nums.hidden=eye.hidden=!common;
  areaBox.hidden=hillBox.hidden=perspectiveBox.hidden=common;
  playBtn.hidden=common;
  bandBox.hidden=!canBand;enable.disabled=!canBand||!!foot||busy;enable.checked=!!a?.heightBand;
  startInput.disabled=endInput.disabled=leftInput.disabled=rightInput.disabled=angleInput.disabled=marker.disabled=!a?.heightBand||!!foot||busy;
  startInput.max=String(Math.max(0,(img?.height??1)-1));endInput.max=String(img?.height??1);
  startInput.value=a?.heightBand?.start??(canBand?0:'');endInput.value=a?.heightBand?.end??(canBand?img.height:'');
  leftInput.max=String(Math.max(0,(img?.width??1)-1));rightInput.max=String(img?.width??1);
  leftInput.value=a?.heightBand?.left??(canBand?0:'');rightInput.value=a?.heightBand?.right??(canBand?img.width:'');
  angleInput.value=a?.heightBand?.angle??0;
  marker.setAttribute('aria-pressed',String(markStart));
  playBtn.disabled=!complete()||busy;

  if(a&&img){
   const center=backgroundPlacementCenter(a,img.width,img.height);
   const min=backgroundPlacementCenter({...a,x:-16384,y:-16384},img.width,img.height);
   const max=backgroundPlacementCenter({...a,x:16384,y:16384},img.width,img.height);
   const decimal=value=>String(Number(value.toFixed(3)));
   xInput.min=decimal(min.x);xInput.max=decimal(max.x);
   yInput.min=decimal(min.y);yInput.max=decimal(max.y);
   xInput.value=decimal(center.x);yInput.value=decimal(center.y);scaleInput.value=String(a.scale);
  }
  for(const [kind,b] of Object.entries(areaButtons)){
   b.disabled=busy||!!foot||areaGroup(kind).length>=backgroundCollisionRegionLimit;
   b.setAttribute('aria-pressed',String(drawKind===kind));
  }
  areaToggle.setAttribute('aria-pressed',String(showMapAreas));
  hillToggle.setAttribute('aria-pressed',String(showHills));
  areaList.replaceChildren();hillList.replaceChildren();
  for(const [kind,list] of Object.entries({...mapAreas,...hillZones}))for(const [i,r] of list.entries()){
   const row=make('li');
   const label=regionStyle[kind].label+' '+(i+1);
   const pick=btn(label,()=>{selection=selection===r?null:r;drawKind=null;markStart=false;refresh();},local);
   pick.setAttribute('aria-pressed',String(selection===r));pick.disabled=busy||!!foot;
   const remove=btn(label+' 삭제',()=>{
    if(selection===r)selection=null;
    list.splice(i,1);changed=true;refresh();
   },local);
   remove.disabled=busy||!!foot;
   row.append(pick,remove);
   if(selection===r){
    const values=make('div',null,'background-placement-coordinates');
    if(isHill(kind)){
     const select=make('select');select.setAttribute('aria-label',label+' 유형');select.disabled=busy||!!foot;
     for(const side of ['left','right']){
      const option=make('option',regionStyle[side].label);option.value=side;
      option.disabled=side!==kind&&hillZones[side].length>=backgroundCollisionRegionLimit;select.append(option);
     }
     select.value=kind;
     select.addEventListener('change',()=>{
      if(!isHill(select.value)||select.value===kind||hillZones[select.value].length>=backgroundCollisionRegionLimit)return;
      list.splice(i,1);hillZones[select.value].push(r);changed=true;refresh();
     },{signal:local});
     values.append(select);
    }
    for(const [key,caption,min,max,value] of [
     ['x','중심 X',-width/2,width/2,r.x+r.width/2-width/2],
     ['y','중심 Y',-height/2,height/2,r.y+r.height/2-height/2],
     ['width','가로',1,width,r.width],['height','세로',1,height,r.height],
     ['angle','각도 °',-180,180,r.angle??0],
    ]){
     const [wrap,input]=numeric(caption,min,max,key==='x'||key==='y'?'any':1);
     input.setAttribute('aria-label',label+' '+caption);input.disabled=busy||!!foot;input.value=String(value);
     input.addEventListener('change',()=>{
      if(input.value===''||!input.checkValidity()){refresh();return;}
      const n=Number(input.value);
      if(key==='x'||key==='y')moveMapArea(r,key==='x'?n+width/2-r.width/2:r.x,key==='y'?n+height/2-r.height/2:r.y);
      else if(key==='angle'){if(n)r.angle=n;else delete r.angle;changed=true;}
      else{
       const cx=r.x+r.width/2,cy=r.y+r.height/2;
       r[key]=n;moveMapArea(r,cx-r.width/2,cy-r.height/2);changed=true;
      }
      refresh();
     },{signal:local});
     values.append(wrap);
    }
    row.append(values);
   }
   (isHill(kind)?hillList:areaList).append(row);
  }
  selectedName.textContent=a?labels[a.id]:'레이어';
  eye.disabled=!a||busy||!!foot;
  eye.setAttribute('aria-pressed',String(a?.visible===true));
  const eyeGlyph=a?.visible===false?'hidden':'eye';
  if(eye.dataset.glyph!==eyeGlyph){icon(eye,eyeGlyph,'레이어 표시');eye.dataset.glyph=eyeGlyph;}
  for(const [id,c] of controls){
   const p=draft.find(s=>s.id===id);c.pick.setAttribute('aria-pressed',String(chosen===id));
   c.pick.disabled=!!foot||busy;
   c.row.classList.toggle('layer-hidden',!p.visible);
   c.place.textContent=[!p.visible?'숨김':'',!p.placed?'미배치':''].filter(Boolean).join(' · ');
  }
  refreshPerspective();
  draw();
 }
 function draw(dt=0){
  if(!ctx||local.aborted)return;
  opacityAnimating=false;
  ctx.clearRect(0,0,width,height);
  const front=[];
  for(const p of draft){
   const image=images.get(p.id);
   if(!image||!p.visible||!p.placed)continue;
   const component=foot&&interactions.get(p.id),row=foot?visualRow(p,foot):p;
   if(component?.depth){
    const depth=row===p?component.depth:backgroundPropDepth(row,image.width,image.height);
    drawSlice(image,depth.back);
    const inFront=backgroundPropDrawsInFront(depth,foot.y);
    if(!opacityTransitions.has(p.id))opacityTransitions.set(p.id,createBackgroundPropOpacityTransition());
    const transition=opacityTransitions.get(p.id)(inFront?component.frontOpacityForActor(foot,row):1,dt);
    opacityAnimating ||= transition.active;
    if(inFront)front.push({image,depth,opacity:transition.value});
    else drawSlice(image,depth.front,transition.value);
   }else{
    const original=backgroundPlacementRect(row,image.width,image.height),far=backgroundFarParallax(row,image.width,image.height);
    const r=backgroundFarParallaxRect(far,original,foot?.x);
    if(original.clip||far)ctx.drawImage(image.bitmap,r.left,r.top,r.width,r.height);
   }
  }
  if(foot){
   ctx.fillStyle='#e6ebf0';ctx.strokeStyle='#17232e';ctx.lineWidth=4;
   const scale=backgroundActorPerspectiveScale(actorPerspective,height-foot.y);
   const bodyHeight=foot.bodyHeight*scale,bodyRadius=foot.radius*scale;
   ctx.fillRect(foot.x-bodyRadius*.75,foot.y-bodyHeight*.77,bodyRadius*1.5,bodyHeight*.77);
   ctx.strokeRect(foot.x-bodyRadius*.75,foot.y-bodyHeight*.77,bodyRadius*1.5,bodyHeight*.77);
   ctx.beginPath();ctx.arc(foot.x,foot.y-bodyHeight*.83,bodyRadius,0,Math.PI*2);ctx.fill();ctx.stroke();
   ctx.beginPath();ctx.arc(foot.x,foot.y,foot.radius,0,Math.PI*2);ctx.strokeStyle='#81e8ff';ctx.stroke();
   for(const {image,depth,opacity} of front)drawSlice(image,depth.front,opacity);
  }else{
   const p=draft.find(row=>row.id===chosen&&row.placed),image=p&&images.get(p.id);
   const depth=editing==='2d'&&image&&p.heightBand&&backgroundPropDepth(p,image.width,image.height);
   if(depth){
    const r=backgroundPlacementRect(p,image.width,image.height);
    const scale=p.scale/100,left=r.left+depth.collisionLeft*scale,right=r.left+depth.collisionRight*scale;
    ctx.fillStyle='#ffcd5422';ctx.strokeStyle='#ffcd54';ctx.lineWidth=3;
    if(depth.collisionPolygon){
     regionPath(ctx,depth.collisionPolygon.map(q=>({x:r.left+q.x*scale,y:r.top+q.y*scale})));ctx.fill();ctx.stroke();
    }else{
     ctx.fillRect(left,depth.endY,right-left,depth.startY-depth.endY);
     ctx.strokeRect(left,depth.endY,right-left,depth.startY-depth.endY);
    }
   }
  }
  if(editing==='2d'&&showMapAreas){
   drawActualCollision();
   for(const [kind,list] of Object.entries(mapAreas))for(const area of list)paintArea(kind,area);
  }
  if(editing==='2d'&&!foot&&showHills)for(const [side,rows] of Object.entries(hillZones))for(const region of rows)paintArea(side,region);
  if(areaDrag)paintArea(areaDrag.kind,areaRect(areaDrag.from,areaDrag.to));
  if(editing==='2d'&&!foot)drawPerspectiveGuides(ctx,actorPerspective);

 }
 function edit(a,x,y,scale=a.scale){
  if(editing!=='common'||busy||pending||!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(scale))return;
  a.x=Math.max(-16384,Math.min(16384,Math.round(x)));a.y=Math.max(-16384,Math.min(16384,Math.round(y)));
  a.scale=Math.max(1,Math.min(400,Math.round(scale)));a.placed=true;changed=true;refresh();
 }
 for(const f of [xInput,yInput,scaleInput])f.addEventListener('change',()=>{
  const a=draft.find(s=>s.id===chosen);
  if(!a||![xInput,yInput,scaleInput].every(i=>i.value!==''&&i.checkValidity()))return;
  const img=images.get(a.id);if(!img)return;
  if(f===scaleInput){
   const {x,y,scale}=backgroundPlacementCenteredScale(a,img.width,img.height,Number(scaleInput.value));
   edit(a,x,y,scale);
  }else{
   const {x,y}=backgroundPlacementAtCenter({x:Number(xInput.value),y:Number(yInput.value)},img.width,img.height,a.scale);
   edit(a,x,y);
  }
 },{signal:local});
 canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0||busy)return;
  if(foot){
   const pt=backgroundPlacementPoint(canvas.getBoundingClientRect(),e.clientX,e.clientY);
   if(pt){const next=stepBackgroundPlayer({...foot},pt.x-foot.x,pt.y-foot.y,()=>false);if(!blocked(next)){foot=next;draw();}}
   return;
  }
  const a=draft.find(p=>p.id===chosen),pt=backgroundPlacementPoint(canvas.getBoundingClientRect(),e.clientX,e.clientY);
  if(drawKind&&pt){
   if(areaGroup(drawKind).length>=backgroundCollisionRegionLimit)return;
   areaDrag={id:e.pointerId,kind:drawKind,from:pt,to:pt};
   canvas.setPointerCapture(e.pointerId);draw();return;
  }
  if(selection&&pt&&inMapArea(selection,pt)){
   moveArea={id:e.pointerId,r:selection,dx:pt.x-selection.x,dy:pt.y-selection.y};
   canvas.setPointerCapture(e.pointerId);return;
  }
  const img=a&&images.get(a.id);
  if(!a||!img||!pt)return;
  if(markStart){
   const start=Math.max(0,Math.min(a.heightBand.end-1,Math.round(img.height-(pt.y-a.y)*100/a.scale)));
   markStart=false;setBand(a,{...a.heightBand,start});refresh();return;
  }
  if(editing!=='common')return;
  const r=backgroundFarParallaxRect(backgroundFarParallax(a,img.width,img.height),backgroundPlacementRect(a,img.width,img.height));
  if(!a.placed||pt.x<r.left||pt.x>r.left+r.width||pt.y<r.top||pt.y>r.top+r.height)edit(a,pt.x-r.width/2,pt.y-r.height/2);
  drag={id:e.pointerId,a,dx:pt.x-a.x,dy:pt.y-a.y};canvas.setPointerCapture(e.pointerId);
 },{signal:local});
 canvas.addEventListener('pointermove',e=>{
  if(moveArea?.id===e.pointerId){
   const pt=backgroundPlacementPoint(canvas.getBoundingClientRect(),e.clientX,e.clientY);
   if(pt){moveMapArea(moveArea.r,pt.x-moveArea.dx,pt.y-moveArea.dy);draw();}return;
  }
  if(areaDrag?.id===e.pointerId){
   const pt=backgroundPlacementPoint(canvas.getBoundingClientRect(),e.clientX,e.clientY);
   if(pt){areaDrag.to=pt;draw();}return;
  }
  if(!drag||drag.id!==e.pointerId)return;
  const pt=backgroundPlacementPoint(canvas.getBoundingClientRect(),e.clientX,e.clientY);if(pt)edit(drag.a,pt.x-drag.dx,pt.y-drag.dy);
 },{signal:local});
 canvas.addEventListener('pointerup',e=>{
  if(moveArea?.id===e.pointerId){moveArea=null;refresh();return;}
  if(areaDrag?.id!==e.pointerId){drag=null;return;}
  const pt=backgroundPlacementPoint(canvas.getBoundingClientRect(),e.clientX,e.clientY);
  const r=areaRect(areaDrag.from,pt??areaDrag.to),kind=areaDrag.kind;
  areaDrag=null;
  if(r.width>0&&r.height>0){areaGroup(kind).push(r);selection=r;changed=true;if(isHill(kind))showHills=true;else showMapAreas=true;drawKind=null;}
  refresh();
 },{signal:local});
 for(const event of ['pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{
  drag=null;if(areaDrag||moveArea){mapAreaCancel();refresh();}
 },{signal:local});
 async function persist(){
  const result=backgroundPlacementResult(draft,mapAreas,actorPerspective,hillZones);
  if(!result||!complete()||!save||busy)return;
  busy=true;status.textContent='배치 메타 저장 요청을 접수하는 중…';refresh();
  try{
   const outcome=await save(result,local);local.throwIfAborted();changed=false;
   pending=!outcome?.confirmed;published ||= !pending;
   status.textContent=pending?'배치 메타 저장 요청을 접수했습니다. 게시 확인 중…':'배치 메타 저장을 확인했습니다.';
   if(pending&&outcome?.waitForPublication){
    const confirmed=await outcome.waitForPublication();local.throwIfAborted();
    if(confirmed){pending=false;published=true;status.textContent='배치 메타 저장을 확인했습니다.';}
    else status.textContent='저장 요청이 대기 중입니다. 진행 상태를 확인한 뒤 편집 창을 다시 열어 주세요.';
   }
  }catch{if(!local.aborted)status.textContent='저장하지 못했습니다. 최신 배치 메타를 확인한 뒤 다시 시도하세요.';}
  finally{if(!local.aborted){busy=false;refresh();}}
 }
 local.addEventListener('abort',()=>{cancelAnimationFrame(frame);for(const image of images.values())image.bitmap.close();images.clear();masks.clear();collisionMasks.clear();interactions.clear();views.clear();dialog.remove();},{once:true});
 dialog.addEventListener('close',()=>controller.abort(),{once:true});
 document.body.append(dialog);dialog.showModal();
 void (async()=>{
  try{
   pieces=await loadBackgroundPlacementPieces(set,assetUrl,local);
   const bitmaps=await Promise.allSettled(pieces.map(loadPlacementBitmap));
   for(const [i,result] of bitmaps.entries())if(result.status==='fulfilled')images.set(pieces[i].id,result.value);
   if(local.aborted||bitmaps.some(result=>result.status!=='fulfilled')){
    for(const image of images.values())image.bitmap.close();images.clear();
    local.throwIfAborted();throw Error('BACKGROUND_PLACEMENT_DECODE');
   }
   draft=backgroundPlacementDraft(pieces,set.placement?.content);
   const savedPerspective=set.placement?.content?.actorPerspective;
   if(validateBackgroundActorPerspective(savedPerspective))actorPerspective=structuredClone(savedPerspective);
   syncPerspective();
   const savedHills=set.placement?.content?.hillZones;
   if(validBackgroundHillZones(savedHills))hillZones=structuredClone(savedHills);
   const savedAreas=set.placement?.content?.collisionOverrides;
   if(validBackgroundCollisionOverrides(savedAreas))mapAreas=structuredClone(savedAreas);
   chosen=draft.find(s=>!s.placed)?.id??draft[0]?.id;
   for(const p of pieces){
    const row=make('li',null,'background-placement-item'),pick=btn('',()=>{chosen=p.id;markStart=false;refresh();},local);
    const thumb=make('img'),place=make('span',null,'meta');thumb.alt='';
    const url=URL.createObjectURL(p.png);thumb.src=url;local.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
    pick.append(thumb,make('span',p.label),place);row.append(pick);layerList.append(row);controls.set(p.id,{row,pick,place});
   }
   fixed.append(nums,bandBox);clearNotice();refresh();
  }catch{if(!local.aborted)status.textContent='조립에 필요한 이미지를 읽지 못했습니다.';}
 })();
}
