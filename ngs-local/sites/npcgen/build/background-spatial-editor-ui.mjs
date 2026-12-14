import {drawSavedBackgroundPlacement} from './background-layer-placement-ui.mjs';
import {fileUpdateSchema,fileUpdateType} from './file-update-envelope.mjs';
import {mapPresentationTarget,mapStartPath,mapStartRoot,validMapPresentation} from './map-start-contract.mjs';
import {hashBrowserMap,mapCanonical} from './map-contract.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,action)=>{const b=el('button',text);b.type='button';b.onclick=action;return b;};
const readPath=projectId=>mapStartPath+'?'+new URLSearchParams({projectId});
const pick=(head,id)=>head?.content.maps.find(map=>map.bundleId===id)??null;
const initial=bundleId=>({bundleId,strength:.8,depthUnits:0,obstacles:[]});

export async function openBackgroundSpatialEditor({projectId,request,submit,signal,set,assetUrl,defaults,drawPreview=drawSavedBackgroundPlacement}){
 const bundleId=set.id, path=readPath(projectId);
 const first=await request(path,{signal});signal.throwIfAborted();
 const controller=new AbortController(),local=AbortSignal.any([signal,controller.signal]);
 const unconfigured={...initial(bundleId),...(defaults?{strength:Math.round(defaults.strength*100)/100,depthUnits:defaults.depthUnits}:null)};
 let basemap=pick(first.mapPresentation,bundleId), draft=structuredClone(basemap??unconfigured);
 let busy=false,pending=null,timer=null,key=null;
 const registered=first.startMap?.content.layers.some(map=>map.bundleId===bundleId)===true;
 const dialog=el('dialog',null,'prop-workspace-dialog'),status=el('p',null,'meta');
 status.setAttribute('role','status');
 const controls=el('fieldset',null,'background-placement-coordinates');
 const stage=el('div',null,'background-placement-stage'), canvas=el('canvas'), overlay=el('div');
 stage.style.cssText='position:relative;aspect-ratio:16/9;background:#111';
 canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%';canvas.setAttribute('aria-label','저장된 배경 배치');
 overlay.style.cssText='position:absolute;inset:0;pointer-events:none;overflow:hidden';stage.append(canvas,overlay);
 const save=button('3D 메타 저장',persist), check=button('저장 반영 확인',confirmPublication), close=button('닫기',()=>dialog.close());
 dialog.append(el('h3','3D 배치 메타 · '+set.title),el('p','이 상세 레이어의 원근과 충돌체를 편집해요. 적용할 2D·3D 방식은 맵 제작에서 선택해요.','meta'),stage,controls,status,save,check,close);
 if(!registered)status.textContent='맵 제작에 이 상세 레이어를 추가하고 저장한 뒤 3D 메타를 저장할 수 있어요.';
 const valid=()=>validMapPresentation({mode:'3d',maps:[draft]});
 function render(){
  if(local.aborted)return;
  controls.disabled=busy||Boolean(pending)||!submit;
  controls.replaceChildren(el('legend','3D 배치'));
  const num=(label,value,min,max,step,change)=>{
   const row=el('label',label+' '),input=el('input'); input.type='number';input.required=true;
   Object.assign(input,{min,max,step,value});input.setAttribute('aria-label',label);
   input.onchange=()=>{if(!input.checkValidity())return;change(input.valueAsNumber);drawObstacles();updateButtons();};
   row.append(input);return row;
  };
  controls.append(num('원근 강도',draft.strength,0,1,.01,v=>draft.strength=v),
   num('Z 깊이 (0 자동, 8~72)',draft.depthUnits,0,72,.1,v=>draft.depthUnits=v));
  const add=button('독립 충돌체 추가',()=>{draft.obstacles.push({shape:'box',x:1240,y:1110,width:80,height:60,angle:0});render();});
  add.disabled=draft.obstacles.length>=64;controls.append(add);
  for(const [i,item] of draft.obstacles.entries()){
   const row=el('div'),kind=el('select');kind.setAttribute('aria-label','충돌 도형 '+(i+1));
   for(const [value,label] of [['box','박스'],['ellipse','타원']]){const option=el('option',label);option.value=value;kind.append(option);}
   kind.value=item.shape;kind.onchange=()=>{item.shape=kind.value;drawObstacles();};row.append(kind);
   for(const [field,label,min,max] of [['x','X',0,2560],['y','Y',0,1440],['width','가로',1,2560],['height','세로',1,1440],['angle','회전',-180,180]])
    row.append(num(label,item[field],min,max,1,v=>item[field]=v));
   row.append(button('충돌체 삭제',()=>{draft.obstacles.splice(i,1);render();}));controls.append(row);
  }
  drawObstacles();updateButtons();
 }
 function updateButtons(){
  check.hidden=!pending;
  save.disabled=!registered||!submit||busy||Boolean(pending)||!valid()||mapCanonical(draft)===mapCanonical(basemap??unconfigured);
 }
 function drawObstacles(){
  overlay.replaceChildren(...draft.obstacles.map(o=>{
   const shape=el('span');shape.style.cssText='position:absolute;border:1px solid #f8a56a;background:#f8a56a55;box-sizing:border-box';
   Object.assign(shape.style,{left:o.x/25.6+'%',top:o.y/14.4+'%',width:o.width/25.6+'%',height:o.height/14.4+'%',transform:'rotate('+o.angle+'deg)',borderRadius:o.shape==='ellipse'?'50%':'0'});
   return shape;
  }));
 }
 async function confirmPublication(){
  clearTimeout(timer);
  const expected=pending;if(!expected||local.aborted)return;
  try{
   const {mapPresentation:head}=await request(mapStartPath+'?'+new URLSearchParams({projectId,presentation:'1'}),{signal:local});
   if(local.aborted||pending!==expected)return;
   if(head?.officialRequestId===expected.id){
    basemap=pick(head,bundleId);pending=null;status.textContent='3D 메타가 게시됐어요.';render();return;
   }
   if((head?.revision??0)>expected.revision){
    pending=null;status.textContent='다른 저장이 먼저 반영됐어요. 창을 다시 열어 최신 설정을 확인해 주세요.';render();return;
   }
  }catch{/* keep the draft until publication is confirmed */}
  if(!local.aborted&&pending===expected)timer=setTimeout(confirmPublication,2000);
 }
 async function persist(){
  if(save.disabled)return;
  busy=true;status.textContent='3D 메타 저장 요청 중…';render();
  try{
   const latest=await request(path,{signal:local}),head=latest.mapPresentation;
   local.throwIfAborted();
   const ids=new Set(latest.startMap?.content.layers.map(map=>map.bundleId)??[]);
   if(!ids.has(bundleId))throw Error('이 레이어가 맵 제작의 저장된 목록에 없어요.');
   if(mapCanonical(pick(head,bundleId))!==mapCanonical(basemap))throw Error('다른 편집에서 이 레이어를 저장했어요. 이 창을 다시 열어 주세요.');
   const content={mode:head?.content.mode??'2d',maps:[...(head?.content.maps??[]).filter(map=>map.bundleId!==bundleId&&ids.has(map.bundleId)),structuredClone(draft)]};
   const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:mapStartRoot,path:mapPresentationTarget,kind:'metadata'},
    expected:{revision:head?.revision??0,officialRequestId:head?.officialRequestId??null},content};
   const canon=mapCanonical(payload);
   if(key?.canon!==canon)key={canon,id:'map-spatial:'+crypto.randomUUID()};
   const response=await submit({requestType:fileUpdateType,idempotencyKey:key.id,payload});
   const data=await response.json();local.throwIfAborted();
   if(!isQueuedRequest(response,data))throw Error(data?.error??'저장 요청을 접수하지 못했어요.');
   pending={id:await hashBrowserMap(projectId,data.queueId),revision:payload.expected.revision};
   status.textContent='저장 요청을 접수했어요. 게시를 확인하는 중이에요.';
   timer=setTimeout(confirmPublication,500);
  }catch(e){if(!local.aborted)status.textContent='3D 메타 저장 실패: '+e.message;}
  finally{busy=false;render();}
 }
 dialog.addEventListener('close',()=>controller.abort(),{once:true});
 local.addEventListener('abort',()=>{clearTimeout(timer);dialog.remove();},{once:true});
 render();document.body.append(dialog);dialog.showModal();
 void Promise.resolve().then(()=>drawPreview({canvas,set,assetUrl,signal:local})).then(ready=>{
  if(!ready&&!local.aborted)canvas.hidden=true;
 },()=>{if(!local.aborted)canvas.hidden=true;});
 return dialog;
}
