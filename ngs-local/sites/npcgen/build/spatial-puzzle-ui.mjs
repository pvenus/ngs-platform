import {spatialPuzzleCamera,spatialObstacleFootprint} from './spatial-puzzle-camera.mjs';
import {spatialPuzzleTarget,spatialPuzzleBinding,spatialPuzzleMatchesMap,validSpatialPosition,snapSpatial,spatialStep} from './spatial-puzzle-contract.mjs';
import {recipeDesign} from './puzzle-production-contract.mjs';
import {mapStartPath,runtimeMapStartRoot} from './map-start-contract.mjs';
import {fileUpdateType,fileUpdateSchema,validFileUpdate} from './file-update-envelope.mjs';
import {hashBrowserMap,mapCanonical,mapDecorPinKey} from './map-contract.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {decorationsLoader,propImageVariantArt} from './assembly-sprite-layout.mjs';
import {readMapLayer} from './map-layer-source.mjs';
import {preview} from './map-start-ui.mjs';

const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const button=(text,f)=>{const n=el('button',text);n.type='button';n.onclick=f;return n;};
const field=(text,n)=>{const l=el('label',text+' ');l.append(n);return l;};
const option=(id,label)=>{const n=el('option',label);n.value=id;return n;};
const svg=(tag,attrs)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const bar=n=>{n.style.cssText='display:flex;gap:.55rem;flex-wrap:wrap;align-items:center;margin:.6rem 0';return n;};
const eq=(a,b)=>mapCanonical(a)===mapCanonical(b);
const center={x:0,y:0,z:0};
const propLabels={'scene-props':'장면 프랍','left-foreground-props':'왼쪽 전경 프랍','right-foreground-props':'오른쪽 전경 프랍'};
const shapeLabel=shape=>shape==='ellipse'?'타원':'박스';
const footprint=(points,attrs={})=>svg('polygon',{points:points.map(({x,y})=>x+','+y).join(' '),
 fill:'#ff694b40',stroke:'#ff886c','stroke-width':2,'vector-effect':'non-scaling-stroke','pointer-events':'none',...attrs});
export function spatialProject(pos,focus,scale){
 const dx=pos.x-focus.x,dz=pos.z-focus.z,dy=pos.y-focus.y;
 return {x:320+(dx+.52*dz)*scale,y:158-(.64*dz+dy)*scale};
}
export function spatialUnproject(point,height,focus,scale){
 const dz=((158-point.y)/scale-(height-focus.y))/.64;
 return {x:snapSpatial(focus.x+(point.x-320)/scale-.52*dz),y:height,z:snapSpatial(focus.z+dz)};
}

export function mergeSpatialDraft(base,local,current){
 if(!base||base.mapId!==local.mapId||base.mapId!==current.mapId)return null;
 const indexes=[base,local,current].map(v=>new Map(v.pieces.map(row=>[row.id,row])));
 const [before,mine,merged]=indexes;
 for(const id of new Set([...before.keys(),...mine.keys()])){
  const a=before.get(id),b=mine.get(id),c=merged.get(id);
  if(eq(a,b))continue;
  if(!eq(a,c)&&!eq(b,c))return null;
  if(b)merged.set(id,b);else merged.delete(id);
 }
 return {mapId:local.mapId,pieces:[...merged.values()]};
}

export function mountSpatialPuzzleEditor({owner,map,request,submit,signal,storage=globalThis.sessionStorage}){
 const projectId=map.projectId,mapId=map.mapId,target=spatialPuzzleTarget(mapId);
 const params=extra=>new URLSearchParams({projectId,...extra});
 const load=(path,query)=>request(path+'?'+query,{signal});
 const head=()=>load(mapStartPath,params({spatialPuzzleMap:mapId})).then(r=>r.spatialPuzzles);
 const key='ngs:map-spatial-puzzle-draft:'+mapId;
 let saved;try{saved=JSON.parse(storage.getItem(key)??'null');}catch{}
 let remote=null,draft={mapId,pieces:[]},baseline=null,baseContent=null,pending=null,token=null,busy=false,conflict=false,ready=false,timer;
 let layer=map.graph.layers[0].bundleId,recipeId='',selected=null,focus={...center},scale=26,recipes=[],sceneSerial=0;
 const art=decorationsLoader(request,projectId);
 const scene=el('div'), controls=bar(el('div')), workspace=el('div'), status=el('p'), pins=el('div'), canvas=el('div');
 const layerSelect=el('select'),zoneName=el('span'),recipeSelect=el('select'),list=el('select'), details=el('div');
 const multiZone=map.graph.layers.length>1;
 const collisionToggle=el('input'),propToggle=el('input');
 for(const n of [collisionToggle,propToggle]){n.type='checkbox';n.checked=true;}
 layerSelect.setAttribute('aria-label','배치 구역');recipeSelect.setAttribute('aria-label','제작 퍼즐 선택');
 list.setAttribute('aria-label','배치된 퍼즐 선택');status.setAttribute('role','status');
 const say=t=>{status.textContent=t;};
 let titles=new Map(),cameraPreview=null;
 const empty=()=>({mapId,pieces:[]});
 const writeLocal=()=>{try{storage.setItem(key,JSON.stringify({baseline,baseContent,draft,pending,token}));}catch{}};
 const cleanLocal=()=>{try{storage.removeItem(key);}catch{}};
 const chosen=()=>draft.pieces.find(r=>r.id===selected);
 const edit=()=>ready&&!!submit&&!busy&&!conflict;
 const ident=()=>({revision:remote?.revision??0,officialRequestId:remote?.officialRequestId??null});
 const payload=()=>({schemaVersion:fileUpdateSchema,projectId,target:{root:runtimeMapStartRoot,path:target,kind:'metadata'},expected:ident(),content:draft});
 const recipeFor=id=>recipes.find(r=>r.id===id);
 const mediaFor=pin=>{
  const pkg=pin&&art.cache.get(mapDecorPinKey(pin));
  return pkg?.detail??propImageVariantArt(pkg)?.pixel;
 };
 const worldMedia=row=>{
  const source=art.cache.get(mapDecorPinKey(row.resources.on));
  if(row.imageScalePercent===undefined)return mediaFor(row.resources.on);
  return propImageVariantArt(source,row.imageScalePercent)?.cinematic;
 };
 function inspectionControls(host,row){
  const status=el('p','게시된 축소 이미지를 읽는 중이에요.');status.setAttribute('role','status');host.append(status);
  function paint(source){
   if(signal?.aborted||!host.isConnected)return;
   const options=[...source?.variants??[]].filter(([,v])=>v.cinematic).map(([n])=>n).sort((a,b)=>b-a);
   const select=el('select');select.setAttribute('aria-label','3D 배치 이미지 배율');
   select.append(option('','축소 이미지 선택'),...options.map(n=>option(String(n),n+'%')));
   const chosen=options.includes(row.imageScalePercent);
   if(row.imageScalePercent!==undefined&&!chosen)select.append(option(String(row.imageScalePercent),row.imageScalePercent+'% · 게시된 이미지 없음'));
   select.value=String(row.imageScalePercent??'');select.disabled=!edit()||!options.length;
   select.onchange=()=>{
    if(!edit()||selected!==row.id)return;
    if(options.includes(Number(select.value)))row.imageScalePercent=Number(select.value);
    else{delete row.imageScalePercent;delete row.inspectPortrait;}
    writeLocal();draw();details.querySelector('[aria-label="3D 배치 이미지 배율"]')?.focus({preventScroll:true});
   };
   const inspect=el('input');inspect.type='checkbox';inspect.checked=row.inspectPortrait===true;
   inspect.setAttribute('aria-label','3D 프랍 원본 조사');
   inspect.disabled=!edit()||!chosen||!source?.detail;
   inspect.onchange=()=>{
    if(!edit()||selected!==row.id)return;
    if(inspect.checked&&chosen&&source.detail)row.inspectPortrait=true;else delete row.inspectPortrait;
    writeLocal();draw();details.querySelector('[aria-label="3D 프랍 원본 조사"]')?.focus({preventScroll:true});
   };
   host.replaceChildren(field('맵에 쓸 축소 이미지',select),field('F로 프랍 원본 조사',inspect),
    el('p',options.length?'F 조사는 축소본 대신 이 배치에 연결된 ON 원본을 열어요.':
     '이 리비전에 게시된 축소 이미지가 없어요. 프랍 설계에서 별도 축소 후 새 리비전을 연결하세요.'));
  }
  const k=mapDecorPinKey(row.resources.on);
  if(art.cache.has(k))paint(art.cache.get(k));
  else void art.load([{prop:row.resources.on}]).then(()=>paint(art.cache.get(k)));
 }
 const pinText=pin=>pin?pin.propId+' · r'+pin.revision:'연결 없음';
 function figure(name,pin){
  const label=el('span',name+' · '+pinText(pin));
  if(pin){
   void art.load([{prop:pin}]).then(()=>{
    if(signal?.aborted||!label.isConnected)return;
    const source=mediaFor(pin);
    if(!source){label.append(el('span',' (리소스 미리보기 없음)'));return;}
    const image=el('img');image.src=source.url;image.alt=name+' 리소스';image.style.cssText='width:48px;height:48px;object-fit:contain;vertical-align:middle;margin-left:.4rem';label.append(image);
   });
  }
  return label;
 }
 function setPosition(position){
  if(!edit()||!chosen()||!validSpatialPosition(position))return;
  chosen().position=position;writeLocal();draw();
 }
 function shift(axis,delta){
  const piece=chosen();if(!piece)return;
  const position={...piece.position,[axis]:snapSpatial(piece.position[axis]+delta)};
  const f={...focus};
  if(Math.abs(position[axis]-f[axis])>4)focus=position;
  setPosition(position);
 }
 function grid(){
  const paper=svg('svg',{viewBox:'0 0 640 320',role:'img','aria-label':'X Z 바닥과 Y 높이, 0.5유닛 3D 격자'});
  paper.style.cssText='display:block;width:100%;background:#111a25;border:1px solid #47586d;border-radius:8px;touch-action:manipulation';
  const p=chosen(),height=p?.position.y??0;
  const xy=pos=>spatialProject(pos,focus,scale);
  const line=(a,b,color,width=1,dash)=>{
   const start=xy(a),end=xy(b);
   paper.append(svg('line',{x1:start.x,y1:start.y,x2:end.x,y2:end.y,stroke:color,'stroke-width':width,...(dash?{'stroke-dasharray':dash}:{})}));
  };
  const minX=focus.x-13,maxX=focus.x+13,minZ=focus.z-13,maxZ=focus.z+13;
  for(let i=-26;i<=26;i++){
   const x=focus.x+i*.5,z=focus.z+i*.5,color=i%2===0?'#425066':'#2c394b';
   line({x,y:height,z:minZ},{x,y:height,z:maxZ},color);
   line({x:minX,y:height,z},{x:maxX,y:height,z},color);
  }
  const o={x:focus.x,y:height,z:focus.z};
  line(o,{...o,x:o.x+2},'#f49494',2);line(o,{...o,z:o.z+2},'#8ec9fc',2);line(o,{...o,y:o.y+2},'#82e7aa',2);
  for(const [label,pos] of [['X',{...o,x:o.x+2}],['Y',{...o,y:o.y+2}],['Z',{...o,z:o.z+2}]]){
   const at=xy(pos),text=svg('text',{x:at.x+5,y:at.y-4,fill:'#fff','font-size':12});text.textContent=label;paper.append(text);
  }
   if(collisionToggle.checked&&cameraPreview){
   for(const obstacle of cameraPreview.obstacles){
    const ground=obstacle.outline.map(({x,y})=>cameraPreview.camera.atHeight(x,y,0));
    if(ground.every(Boolean))paper.append(footprint(ground.map(xy),{'data-obstacle-grid':obstacle.index}));
   }
  }
  for(const row of draft.pieces.filter(x=>x.bundleId===layer).sort((a,b)=>b.position.z-a.position.z)){
   const {x,y}=xy(row.position);
   if(x<0||x>640||y<0||y>320)continue;
   if(row.position.y!==height)line({...row.position,y:height},row.position,'#91a6c0',1,'3 4');
   const marker=svg('g',{});
   const src=worldMedia(row);
   if(src){const width=Math.min(64,46*src.width/src.height),h=Math.min(46,width*src.height/src.width);
    marker.append(svg('image',{href:src.url,x:x-width/2,y:y-h,width,height:h}));}
   else if(!art.cache.has(mapDecorPinKey(row.resources.on)))void art.load([{prop:row.resources.on}]).then(()=>{
    if(paper.isConnected&&mediaFor(row.resources.on)&&!signal?.aborted){grid();paintCamera();}
   });
   marker.append(svg('circle',{cx:x,cy:y,r:row.id===selected?7:5,fill:row.id===selected?'#f8d475':'#9de4e4',stroke:'#101923','stroke-width':2}));
   const title=svg('title',{});title.textContent=recipeFor(row.recipeId)?.title??row.recipeId;marker.append(title);
   marker.style.cursor='pointer';marker.onclick=ev=>{ev.stopPropagation();select(row.id);};
   paper.append(marker);
  }
  paper.onclick=ev=>{
   if(!edit()||!chosen()||!paper.getScreenCTM())return;
   const local=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(paper.getScreenCTM().inverse());
   setPosition(spatialUnproject(local,height,focus,scale));
  };
  canvas.replaceChildren(paper);
 }
 function select(id){selected=id||null;if(chosen())focus={...chosen().position};draw();}
 function draw(){
  const row=chosen(),pieceList=draft.pieces.filter(x=>x.bundleId===layer);
  list.replaceChildren(option('','배치된 퍼즐 선택'),...pieceList.map((p,i)=>option(p.id,(i+1)+'. '+(recipeFor(p.recipeId)?.title??p.recipeId))));
  list.value=selected??'';
  const candidate=spatialPuzzleBinding(recipeFor(recipeId));
  pins.replaceChildren(...(candidate?[figure('ON',candidate.resources.on),figure('OFF',candidate.resources.off)]:[]));
  add.disabled=!edit()||!candidate;replace.disabled=!edit()||!row||!candidate;remove.disabled=!edit()||!row;
  save.disabled=!edit()||!validFileUpdate(payload())||eq(remote?.content??empty(),draft)||!!pending&&!eq(pending.content,draft);
  verify.disabled=busy||!ready;rebase.hidden=!conflict;rebase.disabled=busy||!submit;
  const axes=bar(el('div'));
  if(row)for(const axis of ['x','y','z']){
   const n=el('input');n.type='number';n.step='0.5';n.value=row.position[axis];n.disabled=!edit();n.style.width='6em';
   n.onchange=()=>{
    const value=snapSpatial(n.valueAsNumber);
    if(!Number.isFinite(n.valueAsNumber)||!validSpatialPosition({...row.position,[axis]:value})){n.value=row.position[axis];return;}
    if(Math.abs(value-focus[axis])>4)focus={...row.position,[axis]:value};
    setPosition({...row.position,[axis]:value});
    details.querySelector('input[aria-label="'+axis.toUpperCase()+'"]')?.focus({preventScroll:true});
   };
   n.setAttribute('aria-label',axis.toUpperCase());
   const less=button('−0.5',()=>shift(axis,-spatialStep)),more=button('+0.5',()=>shift(axis,spatialStep));
   less.setAttribute('aria-label',axis.toUpperCase()+' −0.5');more.setAttribute('aria-label',axis.toUpperCase()+' +0.5');
   less.disabled=more.disabled=!edit();axes.append(field(axis.toUpperCase(),n),less,more);
  }
  details.replaceChildren(...(row?[el('p',(recipeFor(row.recipeId)?.title??row.recipeId)+' · '+recipeDesign(row).title),
   bar(el('div')),axes]:[el('p','제작 퍼즐을 선택해 추가하거나, 배치된 퍼즐을 선택하세요.')]));
  if(row){
   details.children[1].append(figure('저장할 ON',row.resources.on),figure('저장할 OFF',row.resources.off));
   const inspectOptions=el('section');details.append(inspectOptions);inspectionControls(inspectOptions,row);
  }
  grid();paintCamera();
 }
 function paintCamera(){
  const model=cameraPreview;if(!model)return;
  const {frame,project,ground}=model.camera,w=model.width,h=model.height;
  model.overlay.replaceChildren();
  const y=chosen()?.position.y??0;
  const edges=[[frame.left,frame.far],[frame.right,frame.far],[frame.right,frame.near],[frame.left,frame.near]];
  model.overlay.append(svg('polygon',{points:edges.map(p=>p.join(',')).join(' '),fill:'none',stroke:'#a6c6e8','stroke-width':3,'stroke-dasharray':'13 8','pointer-events':'none'}));
  const limits=edges.map(([x,y])=>model.camera.atHeight(x,y,0)).filter(Boolean);
  if(limits.length===4){
   const extent=axis=>[Math.floor(Math.min(...limits.map(p=>p[axis]))*2),Math.ceil(Math.max(...limits.map(p=>p[axis]))*2)];
   const [x0,x1]=extent('x'),[z0,z1]=extent('z');
   function line(a,b,color){
    const l=project(a),r=project(b);if(l&&r)model.overlay.append(svg('line',{x1:l.x,y1:l.y,x2:r.x,y2:r.y,stroke:color,'stroke-width':2,'pointer-events':'none'}));
   }
   // Decimate the drawing when a wide map has subpixel lines. Position snaps
   // on every half unit regardless of the display zoom.
   const stride=Math.max(1,Math.ceil(Math.max(x1-x0,z1-z0)/240));
   for(let i=x0;i<=x1;i+=stride)line({x:i*.5,y,z:z0*.5},{x:i*.5,y,z:z1*.5},'#adc8e94b');
   for(let i=z0;i<=z1;i+=stride)line({x:x0*.5,y,z:i*.5},{x:x1*.5,y,z:i*.5},'#adc8e94b');
  }
  if(collisionToggle.checked)for(const obstacle of model.obstacles)
   model.overlay.append(footprint(obstacle.outline,{'data-map-obstacle':obstacle.index}));
  for(const row of draft.pieces.filter(x=>x.bundleId===layer).sort((a,b)=>b.position.z-a.position.z)){
   const position=project(row.position);if(!position||position.x<0||position.x>w||position.y<0||position.y>h)continue;
   const size=row.id===selected?16:11,group=svg('g',{});
   const src=worldMedia(row);
   if(src){
    const top=project({...row.position,y:row.position.y+.65}),height=top?Math.max(26,position.y-top.y):46;
    const width=height*src.width/src.height;
    group.append(svg('image',{href:src.url,x:position.x-width/2,y:position.y-height,width,height}));
   }
   group.append(svg('circle',{cx:position.x,cy:position.y,r:size,fill:row.id===selected?'#ffe28b':'#8fe4e2',stroke:'#161c23','stroke-width':4}));
   group.style.cursor='pointer';group.onclick=ev=>{ev.stopPropagation();select(row.id);};model.overlay.append(group);
  }
  model.overlay.onclick=ev=>{
   if(!edit()||!chosen()||!model.overlay.getScreenCTM())return;
   const p=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(model.overlay.getScreenCTM().inverse());
   if(p.x<frame.left||p.x>frame.right||p.y<frame.far||p.y>frame.near)return;
   const next=ground(p.x,p.y,y);if(next){focus={...next};setPosition(next);}
  };
 }
 const add=button('퍼즐 배치 추가',()=>{
  const binding=spatialPuzzleBinding(recipeFor(recipeId));if(!edit()||!binding)return;
  const id='piece-'+crypto.randomUUID();
  draft.pieces.push({id,bundleId:layer,position:{x:snapSpatial(focus.x),y:0,z:snapSpatial(focus.z)},...binding});
  writeLocal();select(id);
 });
 const replace=button('선택한 배치에 리소스 연결',()=>{
  const row=chosen(),binding=spatialPuzzleBinding(recipeFor(recipeId));
  if(!edit()||!row||!binding)return;
  if(!eq(row.resources.on,binding.resources.on)){delete row.imageScalePercent;delete row.inspectPortrait;}
  Object.assign(row,binding);writeLocal();draw();
 });
 const remove=button('선택 배치 제거',()=>{
  if(!edit()||!chosen())return;
  draft.pieces=draft.pieces.filter(row=>row.id!==selected);selected=null;writeLocal();draw();
 });
 const save=button('3D 퍼즐 배치 저장',()=>void saveDraft());
 const verify=button('게시 상태 확인',()=>void check());
 const rebase=button('겹치지 않는 변경 합치기',()=>{
  const merged=mergeSpatialDraft(baseContent,draft,remote?.content??empty());
  if(!merged){say('같은 배치가 양쪽에서 수정돼 자동으로 합칠 수 없어요. 내 초안은 보관했어요.');return;}
  draft=merged;conflict=false;baseline=ident();baseContent=remote?.content??empty();pending=null;writeLocal();
  say('서로 다른 배치만 합쳤어요. 확인한 뒤 저장하세요.');draw();
 });
 list.onchange=()=>select(list.value);
 recipeSelect.onchange=()=>{recipeId=recipeSelect.value;draw();};
 layerSelect.onchange=()=>{
  if(!multiZone||layer===layerSelect.value||!map.graph.layers.some(pin=>pin.bundleId===layerSelect.value))return;
  layer=layerSelect.value;selected=null;focus={...center};void showMap();draw();
 };
 collisionToggle.onchange=()=>{grid();paintCamera();};
 propToggle.onchange=()=>{for(const img of cameraPreview?.propImages??[])img.hidden=!propToggle.checked;};
 controls.append(multiZone?field('이 맵의 배치 구역',layerSelect):zoneName,field('제작 퍼즐',recipeSelect),add,replace);
 const items=bar(el('div'));items.append(field('배치',list),remove,button('선택 위치 중심',()=>{focus={...(chosen()?.position??center)};grid();}),
  button('격자 확대',()=>{scale=Math.min(104,scale*1.3);grid();}),button('격자 축소',()=>{scale=Math.max(10,scale/1.3);grid();}));
 workspace.append(controls,bar(pins),items,canvas,details);
 const footer=bar(el('div'));footer.append(save,verify,rebase);
 owner.replaceChildren(el('h4','3D 퍼즐 배치'),el('p','제작 퍼즐의 ON/OFF 프랍을 연결하고 X·Y·Z를 0.5유닛씩 배치합니다. 격자 클릭은 현재 높이에서 이동합니다.'),scene,status,workspace,footer);
 workspace.hidden=true;footer.hidden=true;
 async function showMap(){
  const seq=++sceneSerial;
  cameraPreview=null;
  const files=el('details');files.open=true;
  files.append(el('summary','맵 카메라 기준 3D 배치'));scene.replaceChildren(files);
  try{
   let spatial;
   const read=async(path,q)=>{const result=await load(path,q);spatial=result?.placementMeta?.spatial;return result;};
   const ref=await readMapLayer({read,projectId,bundleId:layer,binding:map.graph.layers.find(p=>p.bundleId===layer)});
   if(signal?.aborted||seq!==sceneSerial)return;
   if(!ref)throw Error();
   titles.set(layer,ref.set.title);
   if(multiZone)layerSelect.selectedOptions[0].textContent=ref.set.title;
   else {zoneName.textContent='이 맵의 구역 · '+ref.set.title;zoneName.title='이 게시 맵에는 연결된 상세 레이어가 1개입니다.';}
   const image=preview(ref.plan,sha=>'/api/background-layers?'+params({assetSha256:sha}));
   files.append(image);
   const camera=spatialPuzzleCamera(spatial,ref.plan);
   if(camera){
    const obstacles=(spatial.obstacles??[]).map((row,index)=>({row,index:index+1,
     outline:spatialObstacleFootprint(row,spatial,camera)})).filter(r=>r.outline.length);
    const propRows=(spatial.props??[]).filter(prop=>Number.isFinite(prop.height)&&
     ref.plan.layers.some(l=>l.id===prop.id&&l.visible));
    const propIds=new Set(propRows.map(r=>r.id));
    const propImages=[...image.children].filter((_,i)=>propIds.has(ref.plan.layers.filter(l=>l.visible)[i]?.id));
    for(const img of propImages){img.dataset.existingProp='';img.hidden=!propToggle.checked;}
    const tools=bar(el('div'));
    tools.append(field('충돌 표시 · '+obstacles.length+'개',collisionToggle),
     field('기존 프랍 · '+propRows.length+'개',propToggle));
    files.insertBefore(tools,image);
    const legend=el('div');legend.className='meta';legend.setAttribute('aria-label','이 구역의 3D 정보');
    if(propRows.length)legend.append(el('p',propRows.map(p=>(propLabels[p.id]??p.id)+': '+p.height+'u').join(' · ')));
    if(obstacles.length)legend.append(el('p','충돌 영역: '+obstacles.map(o=>shapeLabel(o.row.shape)+' '+o.index).join(', ')));
    if(!propRows.length&&!obstacles.length)legend.append(el('p','이 구역에는 저장된 3D 프랍이나 충돌 영역이 없어요.'));
    files.append(legend);
    const {width,height}=ref.plan.canvas,overlay=svg('svg',{viewBox:'0 0 '+width+' '+height,
     'aria-label':'맵 카메라 위의 3D 퍼즐 배치'});
    overlay.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:100;cursor:crosshair';
    image.append(overlay);cameraPreview={camera,width,height,overlay,obstacles,propImages};grid();paintCamera();
   }else files.append(el('p','이 구역의 3D 프랍·충돌 메타를 확인할 수 없어요.'));
  }catch{if(!signal?.aborted&&seq===sceneSerial)files.append(el('p','고정된 상세 배경은 지금 미리 볼 수 없어요. 배치 좌표는 그대로입니다.'));}
 }
 async function check(){
  if(signal?.aborted||busy||!ready)return;
  clearTimeout(timer);
  try{
   const current=await head();if(signal?.aborted)return;
   const newIdentity={revision:current?.revision??0,officialRequestId:current?.officialRequestId??null};
   if(pending&&current?.officialRequestId===pending.id){
    const submitted=pending.content;pending=null;remote=current;baseline=ident();baseContent=current.content;
    if(eq(submitted,draft))cleanLocal();else writeLocal();
    say('퍼즐 배치 r'+current.revision+' 게시를 확인했어요.');draw();return;
   }
   if(!eq(newIdentity,baseline)){
    remote=current;conflict=true;pending=null;writeLocal();
    say('다른 배치가 먼저 게시됐어요. 내 초안은 그대로 보관했어요.');draw();return;
   }
   say(pending?'요청 접수됨 · 아직 게시 전이에요. 같은 내용으로 다시 누르면 같은 접수 키를 사용해요.':'게시 상태를 확인했어요.');
  }catch{say('게시 여부를 확인하지 못했어요. 초안은 보관했어요.');}
  if(pending&&!signal?.aborted)timer=setTimeout(check,4000);
 }
 async function saveDraft(){
  if(save.disabled)return;
  const form=structuredClone(payload()),canon=mapCanonical(form);
  if(token?.canon!==canon)token={canon,id:'map-spatial-puzzles:'+crypto.randomUUID()};
  busy=true;writeLocal();draw();say('정식 저장 요청 중…');
  try{
   const res=await submit({requestType:fileUpdateType,idempotencyKey:token.id,payload:form}),data=await res.json();
   if(!isQueuedRequest(res,data))throw Error(data?.error??'SPATIAL_PUZZLE_SAVE_FAILED');
   pending={id:await hashBrowserMap(projectId,data.queueId),content:form.content};writeLocal();
   say('정식 요청을 접수했어요. 게시를 확인하는 중이에요.');
  }catch(e){if(!signal?.aborted)say('저장 요청 실패: '+e.message);}
  finally{busy=false;if(!signal?.aborted){draw();if(pending){clearTimeout(timer);timer=setTimeout(check,1000);}}}
 }
 async function start(){
  say('게시된 퍼즐과 리소스 연결을 읽는 중…');
  try{
   const [current,{puzzleRecipes},catalog]=await Promise.all([head(),load(mapStartPath,params({puzzles:'1'})),
    load('/api/background-layers',params({})).catch(()=>({}))]);
   if(signal?.aborted)return;
   if(current&&!spatialPuzzleMatchesMap(current.content,map))throw Error('저장본의 구역이 현재 게시 지도와 달라요.');
   recipes=(puzzleRecipes?.content.recipes??[]).filter(spatialPuzzleBinding);
   remote=current;baseline=ident();baseContent=current?.content??empty();draft=structuredClone(baseContent);
   if(saved&&spatialPuzzleMatchesMap(saved.draft,map)){
    const done=saved.pending?.id===current?.officialRequestId&&!!current?.officialRequestId;
    if(done){if(!eq(saved.pending.content,saved.draft)){draft=saved.draft;writeLocal();}else cleanLocal();}
    else{draft=saved.draft;pending=saved.pending;token=saved.token;conflict=!eq(baseline,saved.baseline);baseline=saved.baseline;baseContent=saved.baseContent??null;}
   }
   titles=new Map((catalog.sets??[]).map(s=>[s.id,s.title]));
   for(const [i,pin] of map.graph.layers.entries())layerSelect.append(option(pin.bundleId,titles.get(pin.bundleId)??'구역 '+(i+1)));
   recipeSelect.append(option('','게시된 제작 퍼즐 선택'),...recipes.map(r=>option(r.id,r.title+' · '+recipeDesign(r).title)));
   workspace.hidden=footer.hidden=false;ready=true;
   say(conflict?'다른 배치가 먼저 게시됐어요. 이 화면의 초안은 보관했어요.':(pending?'정식 요청 접수됨 · 게시 확인 중':(!recipes.length?'퍼즐 제작에서 ON 프랍을 연결한 퍼즐을 먼저 게시하세요.':(current?'퍼즐 배치 r'+current.revision+' · 게시본':'아직 게시된 퍼즐 배치가 없어요.'))));
   draw();void showMap();if(pending&&!conflict)timer=setTimeout(check,1200);
  }catch(e){if(!signal?.aborted){say('3D 배치를 불러오지 못했어요: '+e.message);status.append(button('재시도',()=>void start()));}}
 }
 signal?.addEventListener('abort',()=>clearTimeout(timer),{once:true});
 void start();
 return {canRefresh:()=>!busy&&!pending&&!conflict&&(!ready||eq(remote?.content??empty(),draft))};
}
