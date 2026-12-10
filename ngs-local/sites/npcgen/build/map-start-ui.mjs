import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {backgroundLayerFamily,backgroundLayerMainRows} from './background-layer-workspace-ui.mjs';
import {mapStartPath,mapStartRoot,mapStartTarget,validMapStartContent,mapPresentationTarget,validMapPresentation} from './map-start-contract.mjs';
import {projectMapLayerSnapshot,readMapLayer} from './map-layer-source.mjs';
import {fileUpdateType,fileUpdateSchema} from './file-update-envelope.mjs';
import {hashBrowserMap,mapCanonical} from './map-contract.mjs';

function el(tag,text,cls){
 const e=document.createElement(tag);
 if(text!==undefined)e.textContent=text;
 if(cls)e.className=cls;
 return e;
}
const btn=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b;};
const xy=n=>Math.max(0,Math.min(1000,Math.round(n)));
const qstr=(projectId,params={})=>new URLSearchParams({projectId,...params});
const pinEqual=(a,b)=>a?.bundleId===b?.bundleId&&a?.placementRevision===b?.placementRevision&&a?.placementOfficialRequestId===b?.placementOfficialRequestId;

export function preview(plan,url,point,onPoint){
 const view=el('div',undefined,'map-start-preview');
 view.style.cssText='position:relative;isolation:isolate;width:100%;aspect-ratio:16/9;overflow:hidden;background:#111';
 for(const layer of plan.layers.filter(x=>x.visible)){
  const image=el('img');image.alt='';image.draggable=false;image.src=url(layer.sha256);
  image.style.cssText='position:absolute;pointer-events:none;max-width:none;height:auto;';
  Object.assign(image.style,{left:layer.left/plan.canvas.width*100+'%',top:layer.top/plan.canvas.height*100+'%',
   width:layer.width/plan.canvas.width*100+'%',zIndex:String(layer.sortOrder)});
  view.append(image);
 }
 if(point){
  const dot=el('span','Start');dot.style.cssText='position:absolute;transform:translate(-50%,-50%);background:#fff;color:#111;padding:2px 5px;border-radius:5px;z-index:100;pointer-events:none';
  dot.style.left=point.x/10+'%';dot.style.top=point.y/10+'%';view.append(dot);
 }
 if(onPoint){view.style.cursor='crosshair';view.onclick=ev=>{
  const r=view.getBoundingClientRect();if(r.width&&r.height)onPoint(xy((ev.clientX-r.left)/r.width*1000),xy((ev.clientY-r.top)/r.height*1000));};}
 return view;
}

export async function mountStartMap({detail,roster,request,submit,projectId,signal}){
 const query=qstr(projectId), url=mapStartPath+'?'+query;
 const snapshotImage=hash=>mapStartPath+'?'+qstr(projectId,{image:hash});
 const layerImage=hash=>'/api/background-layers?'+qstr(projectId,{assetSha256:hash});
 const read=(path,query)=>request(path+'?'+query,{signal});
 const initial=await request(url,{signal});
 if(signal?.aborted)return;
 let head=initial.startMap, draft=structuredClone(head?.content??{layers:[],start:null});
 let presentation=initial.mapPresentation??null, settings=structuredClone(presentation?.content??{mode:'2d',maps:[]});
 let settingsBusy=false,settingsStatus='',settingsTimer=null,settingsKey=null;
 function mapSettings(id,create=false){
  let value=settings.maps.find(m=>m.bundleId===id);
  if(!value&&create){value={bundleId:id,strength:.8,depthUnits:0,obstacles:[]};settings.maps.push(value);}
  return value;
 }
 async function savePresentation(){
  if(!submit||settingsBusy||!head||!validMapPresentation(settings))return;
  const content=structuredClone(settings);
  content.maps=content.maps.filter(m=>head.content.layers.some(p=>p.bundleId===m.bundleId));
  const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:mapStartRoot,path:mapPresentationTarget,kind:'metadata'},
   expected:{revision:presentation?.revision??0,officialRequestId:presentation?.officialRequestId??null},content};
  const canon=mapCanonical(payload);
  if(settingsKey?.canon!==canon)settingsKey={canon,id:'map-presentation:'+crypto.randomUUID()};
  settingsBusy=true;settingsStatus='배치 방식 저장 요청 중';render();
  try{
   const r=await submit({requestType:fileUpdateType,idempotencyKey:settingsKey.id,payload});const data=await r.json();
   if(!isQueuedRequest(r,data))throw Error(data?.error??'MAP_PRESENTATION_SAVE_FAILED');
   const id=await hashBrowserMap(projectId,data.queueId);
   settingsStatus='저장 요청 접수. 게시 확인 중';render();
   async function check(){
    if(signal?.aborted)return;
    try{
     const curr=(await request(mapStartPath+'?'+qstr(projectId,{presentation:'1'}),{signal})).mapPresentation;
     if(curr?.officialRequestId===id){presentation=curr;settings=structuredClone(curr.content);settingsBusy=false;settingsStatus='Unity 배치 방식이 게시됐어요.';render();return;}
     if((curr?.revision??0)>(presentation?.revision??0)){settingsBusy=false;settingsStatus='다른 저장이 반영됐어요. 새로고침 후 다시 저장해 주세요.';render();return;}
    }catch{/* publication may still be pending */}
    if(!signal?.aborted)settingsTimer=setTimeout(check,2000);
   }
   settingsTimer=setTimeout(check,500);
  }catch(e){settingsBusy=false;settingsStatus='배치 방식 저장 실패: '+e.message;render();}
 }
 function presentationEditor(source,pin){
  const box=el('fieldset',undefined,'background-placement-coordinates');
  box.append(el('legend','Unity 배치 방식'));
  const modes=el('select');modes.setAttribute('aria-label','Unity 배치 방식');
  for(const [value,label] of [['2d','2D 배치'],['3d','3D 공간 배치']]){const o=el('option',label);o.value=value;modes.append(o);}
  const enabled=Boolean(submit&&!settingsBusy&&head);
  modes.value=settings.mode;modes.disabled=!enabled;modes.onchange=()=>{settings.mode=modes.value;render();};box.append(modes);
  if(settings.mode==='3d'&&source&&pin){
   const config=mapSettings(pin.bundleId);
   const num=(label,value,min,max,step,change)=>{
    const row=el('label',label+' '),input=el('input');
    input.type='number';input.min=min;input.max=max;input.step=step;input.value=value;input.disabled=!enabled;
    input.setAttribute('aria-label',label);input.onchange=()=>{if(input.checkValidity()){change(input.valueAsNumber);render();}};row.append(input);return row;
   };
   box.append(num('원근 강도',config?.strength??.8,0,1,.01,v=>mapSettings(pin.bundleId,true).strength=v),
    num('Z 깊이 (0 자동)',config?.depthUnits??0,0,72,.1,v=>mapSettings(pin.bundleId,true).depthUnits=v));
   const add=btn('독립 충돌체 추가',()=>{mapSettings(pin.bundleId,true).obstacles.push({shape:'box',x:1240,y:1110,width:80,height:60,angle:0});render();});
   add.disabled=!enabled||(config?.obstacles.length??0)>=64;box.append(add);
   for(const [i,item] of (config?.obstacles??[]).entries()){
    const row=el('div'),kind=el('select');kind.setAttribute('aria-label','충돌 도형 '+(i+1));
    for(const [value,label] of [['box','박스'],['ellipse','타원']]){const o=el('option',label);o.value=value;kind.append(o);}
    kind.value=item.shape;kind.disabled=!enabled;kind.onchange=()=>{item.shape=kind.value;render();};row.append(kind);
    for(const [key,label,min,max] of [['x','X',0,2560],['y','Y',0,1440],['width','가로',1,2560],['height','세로',1,1440],['angle','회전',-180,180]])
     row.append(num(label,item[key],min,max,1,x=>item[key]=x));
    const del=btn('충돌체 삭제',()=>{config.obstacles.splice(i,1);render();});del.disabled=!enabled;row.append(del);box.append(row);
   }
  }
  const save=btn('배치 방식 저장',savePresentation);
  save.disabled=!enabled||!validMapPresentation(settings)||Boolean(presentation&&mapCanonical(settings)===mapCanonical(presentation.content));
  box.append(save);if(settingsStatus)box.append(el('p',settingsStatus,'meta'));return box;
 }

 let selected=roster?null:(draft.start?.bundleId??draft.layers[0]?.bundleId??null);
 let pending=null, sending=false, conflict=false, modal=null, status='', key=null;
 const picked=new Map();
 let interval=null;
 const close=()=>modal?.close();
 signal?.addEventListener('abort',()=>{clearTimeout(interval);clearTimeout(settingsTimer);close();},{once:true});
 const editable=()=>Boolean(submit&&!sending&&!pending&&!conflict);
 const get=(pin)=>{
  if(!pin)return null;
  const live=picked.get(pin.bundleId);
  if(live&&pinEqual(live.binding,pin))return {title:live.set.title,plan:live.plan,image:layerImage};
  const snap=head?.snapshots[pin.bundleId];
  const source=projectMapLayerSnapshot(snap,pin);
  return source?{title:snap.title,plan:source.plan,image:snapshotImage}:null;
 };
 async function refresh(){
  clearTimeout(interval);
  if(!pending||signal?.aborted)return;
  try{
   const {startMap}=await request(url,{signal});
   if(signal?.aborted)return;
   if(startMap?.officialRequestId===pending.id){
    head=startMap;draft=structuredClone(head.content);picked.clear();pending=null;key=null;status='저장했어요.';render();return;
   }
   if((startMap?.revision??0)>(head?.revision??0)){
    pending=null;conflict=true;status='다른 저장이 먼저 반영됐어요. 초안을 덮어쓰지 않았습니다.';render();return;
   }

  }catch{/* preserve the draft while replication is pending */}
  if(pending&&!signal?.aborted)interval=setTimeout(refresh,3000);
 }
 async function save(){
  if(!editable()||!validMapStartContent(draft))return;
  const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:mapStartRoot,path:mapStartTarget,kind:'metadata'},
   expected:{revision:head?.revision??0,officialRequestId:head?.officialRequestId??null},content:structuredClone(draft)};
  const body=mapCanonical(payload);
  if(key?.body!==body)key={body,id:'map-start:'+crypto.randomUUID()};
  sending=true;render();
  try{
   const r=await submit({requestType:fileUpdateType,idempotencyKey:key.id,payload});
   const data=await r.json();
   if(!isQueuedRequest(r,data))throw Error(data?.error??'MAP_START_SAVE_FAILED');
   pending={id:await hashBrowserMap(projectId,data.queueId)};
   status='저장 요청 접수. 반영을 확인하는 중이에요.';interval=setTimeout(refresh,500);
  }catch(e){status=e.message==='FILE_UPDATE_REVISION_CONFLICT'?'다른 저장이 먼저 반영됐어요. 초안은 그대로예요.':'저장 요청을 확인하지 못했어요. 초안은 그대로예요.';}
  finally{sending=false;if(!signal?.aborted)render();}
 }
 function dialog(title){
  close();const d=el('dialog',undefined,'prop-workspace-dialog');
  d.append(el('h3',title));document.body.append(d);modal=d;
  d.addEventListener('close',()=>{d.remove();if(modal===d)modal=null;},{once:true});
  d.showModal();return d;
 }
 function remove(pin){
  if(!editable())return;
  const d=dialog('맵 목록에서 삭제');
  d.append(el('p',(get(pin)?.title??'선택한 맵')+'을 목록에서 뺄까요? 원본 배경이나 상세 배치는 삭제하지 않아요.'));
  if(draft.start?.bundleId===pin.bundleId)d.append(el('p','전체 시작점도 지워져요. 저장하려면 남은 맵에서 새 시작점을 지정하세요.'));
  d.append(btn('취소',()=>d.close()),btn('삭제',()=>{
   draft.layers=draft.layers.filter(x=>x.bundleId!==pin.bundleId);
   picked.delete(pin.bundleId);
   if(draft.start?.bundleId===pin.bundleId)draft.start=null;
   if(selected===pin.bundleId)selected=roster?null:(draft.layers[0]?.bundleId??null);
   d.close();render();
  }));
 }
 async function add(){
  if(!editable())return;
  const d=dialog('맵 추가'), options=el('section'), box=el('section'), done=btn('확인',()=>{
   if(!choice||!editable()||draft.layers.some(x=>x.bundleId===choice.binding.bundleId))return;
   picked.set(choice.binding.bundleId,choice);draft.layers.push(choice.binding);selected=choice.binding.bundleId;d.close();render();
  });
  let choice=null,ticket=0;
  done.disabled=true;
  d.append(options,box,btn('취소',()=>d.close()),done);
  options.append(el('p','배경 레이어 목록을 불러오는 중…','meta'));
  try{
   const {sets}=await read('/api/background-layers',query);
   if(!d.open||signal?.aborted)return;
   const roots=backgroundLayerMainRows(sets);
   options.replaceChildren(el('h4','배경 레이어'));
   const select=(prompt,rows)=>{
    const s=el('select');s.setAttribute('aria-label',prompt);const p=el('option',prompt);p.value='';s.append(p);
    for(const r of rows){const o=el('option',r.title);o.value=r.id;s.append(o);}
    return s;
   };
   const root=select('배경 레이어 선택',roots), children=el('div');options.append(root,children);
   if(!roots.length)children.append(el('p','게시된 배경 레이어가 없어요.','meta'));
   root.onchange=()=>{
    ticket++;choice=null;done.disabled=true;box.replaceChildren();children.replaceChildren();
    const row=roots.find(r=>r.id===root.value);if(!row)return;
    const rows=backgroundLayerFamily(sets,row,'detail').rows.filter(r=>r.depthGroup==='detail-prop-sheet'&&!draft.layers.some(p=>p.bundleId===r.id));
    children.append(el('h4','상세 레이어 분리'));
    if(!rows.length){children.append(el('p','추가할 상세 레이어가 없어요.','meta'));return;}
    const sub=select('상세 레이어 분리 선택',rows);children.append(sub);
    sub.onchange=async()=>{
     const own=++ticket;choice=null;done.disabled=true;box.replaceChildren();
     if(!sub.value)return;
     box.append(el('p','저장된 배치를 불러오는 중…','meta'));
     try{
      const layer=await readMapLayer({read,projectId,bundleId:sub.value});
      if(!d.open||own!==ticket)return;
      if(!layer){box.replaceChildren(el('p','저장된 배치가 없어요. 상세 레이어에서 배치를 먼저 저장하세요.','meta'));return;}
      choice=layer;box.replaceChildren(el('h4','저장된 배치 미리보기'),preview(layer.plan,layerImage));
      done.disabled=false;
     }catch{if(d.open&&own===ticket)box.replaceChildren(el('p','저장된 배치를 불러오지 못했어요.','meta'));}
    };
   };
  }catch{if(d.open)options.replaceChildren(el('p','배경 레이어 목록을 불러오지 못했어요.','meta'));}
 }
 function render(){
  const tools=el('div',undefined,'map-row'), outer=el('div',undefined,'map-start-split');
  const side=el('section'), body=el('section'), list=el('ul');
  const addButton=btn('맵 추가',add), saveButton=btn('저장',save);
  const dirty=mapCanonical(draft)!==mapCanonical(head?.content??{layers:[],start:null});
  addButton.disabled=!editable()||draft.layers.length>=24;
  saveButton.disabled=!editable()||!dirty||!validMapStartContent(draft);
  const s=el('p',status,'meta');s.setAttribute('role','status');
  tools.append(el('h3','시작 맵'),saveButton);
  if(pending)tools.append(btn('저장 반영 확인',refresh));
  if(roster){roster.tools.hidden=false;roster.tools.replaceChildren(addButton);}
  else side.append(el('h4','맵 목록'),addButton,list);
  const rows=[];
  if(!draft.layers.length)rows.push(el('li','추가한 맵이 없어요.','meta'));
  for(const pin of draft.layers){
   const li=el('li'), label=(get(pin)?.title??'상세 배치')+(draft.start?.bundleId===pin.bundleId?' · 시작 맵':'');
   const choose=btn(label,()=>{selected=pin.bundleId;render();});choose.setAttribute('aria-pressed',String(selected===pin.bundleId));
   const del=btn('삭제',()=>remove(pin));del.setAttribute('aria-label',label+' 삭제');del.disabled=!editable();li.append(choose,del);rows.push(li);
  }
  const target=roster?.items??list,top=target.scrollTop;
  if(roster)target.classList.add('map-start-roster');
  target.replaceChildren(...rows);target.scrollTop=top;
  const activePin=draft.layers.find(pin=>pin.bundleId===selected);
  const source=get(activePin);
  body.append(presentationEditor(source,activePin));
  if(source){
   const point=draft.start?.bundleId===selected?draft.start:null;
   const set=(x,y)=>{if(editable()){draft.start={bundleId:selected,x,y};render();}};
   const picture=preview(source.plan,source.image,point,editable()?set:null);
   if(settings.mode==='3d')for(const o of mapSettings(activePin.bundleId)?.obstacles??[]){
    const shape=el('span');shape.style.cssText='position:absolute;z-index:101;pointer-events:none;border:1px solid #f8a56a;background:#f8a56a55;box-sizing:border-box';
    Object.assign(shape.style,{left:o.x/25.6+'%',top:o.y/14.4+'%',width:o.width/25.6+'%',height:o.height/14.4+'%',
     transform:'rotate('+o.angle+'deg)',borderRadius:o.shape==='ellipse'?'50%':'0'});picture.append(shape);
   }
   body.append(el('h4',source.title),picture);
   const x=el('input'),y=el('input');
   for(const [i,field] of [x,y].entries()){
    field.type='number';field.min='0';field.max='1000';field.step='1';field.required=true;field.disabled=!editable();
    field.setAttribute('aria-label',i?'시작점 Y':'시작점 X');field.value=String(i?(point?.y??500):(point?.x??500));
   }
   const apply=btn('이 맵을 시작점으로 지정',()=>{if(x.checkValidity()&&y.checkValidity())set(x.valueAsNumber,y.valueAsNumber);});
   apply.disabled=!editable();body.append(x,y,apply);
  }else body.append(el('p','왼쪽에서 맵을 추가하거나 선택하세요.','meta'));
  if(draft.layers.length&&!draft.start)body.append(el('p','맵 전체의 시작점을 한 곳 지정해야 저장할 수 있어요.','meta'));
  if(!roster)outer.append(side);
  outer.append(body);
  if(roster)outer.classList.add('map-start-detail-only');
  detail.replaceChildren(tools,s,outer);
 }
 render();
 return {canRefresh:()=>!sending&&!pending&&!modal&&mapCanonical(draft)===mapCanonical(head?.content??{layers:[],start:null})};
}
