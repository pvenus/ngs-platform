import {mountRitualBellViews} from './ritual-bell-views.mjs';
import {puzzleDesigns} from './puzzle-production-contract.mjs';
import {assembleRitualDraft,composeRitualAssembly,makeRitualPlacement,ritualGrid,ritualUnitPixels,setRitualPieceInput,candleRange,candleTransferAt,candleInputDefaults} from './ritual-grid.mjs';
import {ritualExternalType} from './ritual-assembly-contract.mjs';

const MAP='background.layers.'+'a'.repeat(64),rid=c=>'request.official.'+c.repeat(64);
const COLS=9,ROWS=5,AX=1000/(COLS+1),AY=1000/(ROWS+1);
const P='ritual-resonance';
const stages=Object.freeze({
 bell:{hint:'등대처럼 퍼지는 방울의 울림을 집결점으로 향하게 돌리세요. 각도 하나로 좌우와 위아래가 함께 바뀌어요.',station:'bell',action:'방울 방향 90° 돌리기'},
 candle:{hint:'시작 초에 울림을 넣어보세요. 감지 기준에 닿으면 초에 불이 붙고, 울림이 끊기면 꺼져요.',station:'candle',action:null},
 relay:{hint:'울림이 너무 약해요. 변환기를 조작해 집결점에 필요한 세기를 만드세요.',station:'relay',action:'울림 증폭 한 단계 올리기'},
 blocker:{hint:'방해가 방울을 누르고 있어요. 신호점을 조작해 방해를 해제하세요.',station:'signal',action:'해제 신호 전환'},
 goal:{hint:'집결점은 방울과 별개의 목표 프랍이에요. 방울 하나로 부족한 울림을 두 번째 방울로 채우세요.',station:'extra',action:'두 번째 방울 설치 / 회수'},
});

const height=['h','높이',0,6,.25], enabled=['active','활성',false,true];
const settings=Object.freeze({
 bell:{id:'bell',fields:[enabled,['heading','울리는 방향 (°)',0,360,1],['spread','퍼지는 각도 (°)',[60,120,180,240,300,360]],height,['strength','기본 세기',0,1000,1],['range','기본 사거리',.25,100,.25]]},
 candle:{id:'candle',fields:[['source','시작 초 입력 세기',0,1000,1],['sourceHeight','시작 초 높이',0,6,.25],
  ['minimum','중간 초 최소 감지 세기',0,1000,1],['amplification','중간 초 울림 보정 (%)',-100,100,1],['column','중간 초 가로 위치 (칸)',3,7,1],['h','중간 초 높이',0,6,.25],['goalHeight','집결점 높이',0,6,.25]]},
 relay:{id:'relay',fields:[enabled,['minInput','작동에 필요한 최소 울림',0,10000,1],['gain','출력 배율',0,8,.05],['phase','위상 변화 (°)',-180,180,1],height]},
 blocker:{id:'blocker',fields:[['transmission','방해 중 통과율 (%)',0,100,1],['signal','해제 신호',false,true]]},
 goal:{id:'goal',fields:[['required','완료 기준',0,10000,1],height,['extraActive','두 번째 방울',false,true]]},
});

// A stage supplies only layout and inputs. The published assembly evaluator owns
// the distances, propagation, blockers, linked triggers and completion result.
export function createRitualElementPlaytest(role){
 if(!Object.hasOwn(stages,role))throw Error('등록되지 않은 울림 요소예요.');
 const definition=stages[role];
 const pin={bundleId:MAP,placementRevision:1,placementOfficialRequestId:rid('a')};
 const start={revision:1,officialRequestId:rid('b'),content:{layers:[pin],start:{bundleId:MAP,x:AX,y:Math.round(AY)}}};
 const portals={revision:1,officialRequestId:rid('c'),content:{startMap:{revision:1,officialRequestId:rid('b')},portals:[]}};
 const grid=ritualGrid({canvas:{width:(COLS+1)*ritualUnitPixels,height:(ROWS+1)*ritualUnitPixels},revision:pin.placementRevision,officialRequestId:pin.placementOfficialRequestId,layers:[]});
 const context={start,portals,grids:new Map([[MAP,grid]])};
 const placement=makeRitualPlacement(start,portals,[pin]),stations=new Map();
 const put=(id,kind,label,x,y,options={})=>{
  placement.pieces.push({id,kind,map:MAP,x:x*AX,y:y*AY,h:1,active:true,...options});
  stations.set(id,{id,kind,label,x,y});
 };
 const link=(from,to)=>placement.links.push({from,to});
 const bell={heading:0,spread:120,strength:175,range:10};
 if(role==='candle')put('origin','candle','시작 초',2,3);
 else put('bell','bell','방울',2,role==='goal'?2:3,{...bell,...(role==='bell'?{heading:180,spread:60}:{}),...(role==='relay'?{strength:72}:{}),...(role==='goal'?{heading:0,spread:360,strength:92}:{})});
 put('goal','goal',role==='bell'?'목표 프랍':'집결점',8,3,{required:100});
 if(role==='candle'||role==='relay'){
  const isRelay=role==='relay';
  put(role,role,isRelay?'변환기':'중간 초',5,3,isRelay?{minInput:0,gain:1,phase:0}:{});
  link(isRelay?'bell':'origin',role);link(role,'goal');
 }else link('bell','goal');
 if(role==='goal'){
  put('extra','bell','두 번째 방울',2,4,{...bell,spread:360,strength:92,active:false});
  link('extra','goal');
 }
 if(role==='blocker'){
  put('blocker','blocker','방해',5,3,{radius:.65,bottom:0,propId:'',transmission:.35});
  placement.modifiers.push({from:'blocker',to:'bell'});
  stations.set('signal',{id:'signal',kind:'signal',label:'해제 신호점',x:5,y:4});
 }
 const assembly=assembleRitualDraft(null,placement);
 if(role==='blocker'){
  assembly.puzzles.push({id:'signal-test',type:ritualExternalType,runtimeId:'test-signal',required:false});
  assembly.effects.push({sources:[{puzzle:'signal-test',goal:null}],mode:'all',targetPuzzle:P,target:'blocker',active:false});
 }
 const inputs=new Map();
 let source=0;const candleTuning={...candleInputDefaults};
 // assembleRitualDraft clones placement; play the copy that the evaluator reads.
 const live=assembly.puzzles[0].placement;
 const stateOf=id=>live.pieces.find(row=>row.id===id);
 let player={x:4,y:4};
 function read(){
  const result=composeRitualAssembly(assembly,context,inputs,role==='candle'?{previewSeeds:new Map([[P,new Map([['origin',source]])]]),
   previewCandleTuning:new Map([[P,new Map([['origin',{minimum:0,amplification:0}],['candle',candleTuning]])]])}:undefined);
  return {result,flow:result.results.get(P),nodes:result.instances.get(P).nodes,player:{...player},signal:inputs.get('test-signal')===true};
 }
 const target=stations.get(definition.station),config=settings[role];
 function variables(){
  const node=stateOf(config.id);
  return config.fields.map(([key,label,min,max,step])=>({key,label,min,max,step,value:
   key==='signal'?inputs.get('test-signal')===true:key==='column'?stations.get(config.id).x:key==='extraActive'?stateOf('extra').active:
   key==='transmission'?node.transmission*100:key==='source'?source:key==='minimum'||key==='amplification'?candleTuning[key]:key==='sourceHeight'?stateOf('origin').h:key==='goalHeight'?stateOf('goal').h:node[key]}));
 }
 function configure(key,value){
  const field=variables().find(row=>row.key===key);
  if(!field)return false;
  if(typeof field.min==='boolean'?typeof value!=='boolean':Array.isArray(field.min)?!field.min.includes(value):
      !Number.isFinite(value)||value<field.min||value>field.max)return false;
  if(key==='source')source=value;
  else if(key==='minimum'||key==='amplification')candleTuning[key]=value;
  else if(key==='sourceHeight'||key==='goalHeight')setRitualPieceInput(live,key==='sourceHeight'?'origin':'goal','h',value);
  else if(key==='signal')inputs.set('test-signal',value);
  else if(key==='extraActive')setRitualPieceInput(live,'extra','active',value);
  else if(key==='column'){
   if(!Number.isInteger(value))return false;
   setRitualPieceInput(live,config.id,'x',value*AX);stations.get(config.id).x=value;
  }else setRitualPieceInput(live,config.id,key,key==='transmission'?value/100:value);
  return true;
 }
 return {definition,stations,read,variables,configure,configId:config.id,
  move(dx,dy){
   if(!Number.isInteger(dx)||!Number.isInteger(dy)||Math.abs(dx)+Math.abs(dy)!==1)return false;
   const next={x:player.x+dx,y:player.y+dy};
   if(next.x<1||next.x>COLS||next.y<1||next.y>ROWS)return false;
   player=next;return true;
  },
  near:()=>Math.abs(player.x-target.x)+Math.abs(player.y-target.y)<=1,
  interact(){
   if(!definition.action||Math.abs(player.x-target.x)+Math.abs(player.y-target.y)>1)return false;
   const node=stateOf(definition.station);
   if(role==='bell')setRitualPieceInput(live,node.id,'heading',(node.heading+90)%360);
   if(role==='goal')setRitualPieceInput(live,node.id,'active',!node.active);
   if(role==='relay')setRitualPieceInput(live,node.id,'gain',node.gain===2?1:node.gain+.5);
   if(role==='blocker')inputs.set('test-signal',!inputs.get('test-signal'));
   return true;
  }};
}

const el=(tag,text,style)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(style)n.style.cssText=style;return n;};
const button=(text,action)=>{const n=el('button',text);n.type='button';n.className='prop-control';n.onclick=action;return n;};
const SVG='http://www.w3.org/2000/svg';
const svg=(tag,attrs)=>{const n=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const color={bell:'#f9d87c',candle:'#f9ad76',relay:'#e4b8ff',blocker:'#f993a4',goal:'#94ecc9',signal:'#ffb9a7'};
const icons={bell:'♪',candle:'✦',relay:'◈',blocker:'×',goal:'◎',signal:'◇'};
const unit=56,xy=(x,y)=>[(x-.5)*unit,(y-.5)*unit];
const directions={arrowleft:[-1,0],keya:[-1,0],a:[-1,0],arrowright:[1,0],keyd:[1,0],d:[1,0],
 arrowup:[0,-1],keyw:[0,-1],w:[0,-1],arrowdown:[0,1],keys:[0,1],s:[0,1]};
const typing='input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]';
const nf=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:1});
const signed=value=>(value>0?'+':'')+nf(value)+'%';
function flame(x,y){
 return svg('path',{d:'M0 -12 C6 -6 7 -3 5 1 C3 6 -4 6 -6 1 C-8 -3 -2 -6 0 -12Z',transform:'translate('+x+' '+y+')',fill:'#ffd475',stroke:'#fff2b8','stroke-width':1});
}

const candlePhases={fade:'감쇠',lost:'소실'};
let candleViewId=0;
function mountCandleSection(host,{signal}){
 const viewId=++candleViewId;
 const panel=el('section');panel.className='ritual-bell-views ritual-candle-view';
 const title=el('h5','직선 울림 · 거리별 세기');
 const help=el('p','슬라이더로 소리 길을 훑어보세요. 같은 측정점이 두 화면에서 움직여요. 초와 집결점의 위치는 그대로예요.');
 help.className='meta';
 const select=el('select'),range=el('input'),readout=el('output');
 range.type='range';range.min=0;range.max=1000;range.step=1;range.value=1000;
 readout.className='ritual-candle-probe-readout';
 const segmentLabels=[['origin','candle','시작 초 → 중간 초'],['candle','goal','중간 초 → 집결점']];
 for(const [from,,text] of segmentLabels){const option=el('option',text);option.value=from;select.append(option);}
 const controls=el('div');controls.className='ritual-candle-probe';
 const selectLabel=el('label','측정 구간'),rangeLabel=el('label','측정 위치 · 출발 ↔ 도착');
 selectLabel.append(select);rangeLabel.append(range);controls.append(selectLabel,rangeLabel);
 const charts=el('div');charts.className='ritual-candle-views';
 const views=[['XZ','평면 · 좌우 / 깊이','z'],['XY','높이 단면 · 좌우 / 높이','h']].map(([plane,caption,axis])=>{
  const figure=el('figure'),graph=svg('svg',{viewBox:'0 0 554 330',width:'100%',role:'img','aria-label':plane+' '+caption});
  graph.classList.add('ritual-candle-graph');graph.dataset.plane=plane;
  figure.append(el('figcaption',plane+' '+caption),graph);charts.append(figure);
  return {graph,axis};
 });
 const formula=el('p');formula.className='meta';
 const rows=el('ul');rows.className='ritual-candle-transfers';
 panel.append(title,help,controls,readout,charts,formula,rows);host.append(panel);
 const lerp=(a,b,t)=>a+(b-a)*t;
 const line=(a,b,stroke,width,dash='none',opacity=1)=>svg('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],stroke,'stroke-width':width,'stroke-dasharray':dash,'stroke-linecap':'round',opacity});
 const caption=(x,y,text,style={})=>{const n=svg('text',{x,y,fill:'#d4e6dc','font-size':11,...style});n.textContent=text;return n;};
 let segments=[],markers=[];
 function probe(){
  const path=segments.find(p=>p.from===select.value);
  if(!path)return;
  const t=Number(range.value)/1000,d=path.d*t,transfer=path.transferAt(d),strength=path.strength(t);
  const phase=path.phase(t,transfer);
  const where=t===1?'도착점':t===0?'출발점':'측정점';
  readout.textContent=where+' '+nf(d)+' / '+nf(path.d)+'u · '+phase+' · 감지 세기 '+nf(strength);
  range.setAttribute('aria-valuetext',readout.textContent);
  for(const {marker,at} of markers){
   const [x,y]=at(path,t);marker.setAttribute('transform','translate('+x+' '+y+')');
   marker.dataset.strength=String(strength);
   marker.querySelector('title').textContent=readout.textContent;
   marker.lastElementChild.setAttribute('y',y>271?-24:26);
   marker.lastElementChild.textContent=nf(strength);
  }
 }
 range.addEventListener('input',probe,{signal});
 select.addEventListener('change',()=>{range.value=1000;probe();},{signal});
 return (nodes,flow,rules,reset)=>{
  const transferAt=d=>candleTransferAt(d,rules);
  formula.textContent='보정 직후의 세기 × e^(−'+rules.loss+'·d²) × max(0, 1−d/'+candleRange+') · d = 실제 3D 거리(u)';
  if(reset){range.value=1000;select.value='origin';}
  segments=segmentLabels.map(([from,to,name])=>{
   const a=nodes.get(from),b=nodes.get(to),edge=flow.segments.get(from),input=flow.io.get(from).output.net;
   const d=Math.hypot(a.at.x-b.at.x,a.at.z-b.at.z,a.at.h-b.at.h),transfer=transferAt(d);
   const visible=input>0&&a.active&&b.active;
   const stop=edge.reason==='프랍·장애물에 차단'?edge.at:null;
   // The endpoint uses the delivered wave. In the open demo, all interior
   // samples use the very same distance response as the shared evaluator.
   const strength=t=>t===1?edge.wave.net:!visible||stop!==null&&t>=stop?0:input*transferAt(t*d).ratio;
   const phase=(t,part)=>!a.active||!b.active?'미설치':!input?'입력 없음':stop!==null&&t>=stop?'차단':t===0?'출발 세기':candlePhases[part.phase];
   return {from,to,name,a,b,edge,input,d,transfer,transferAt,strength,phase,stop};
  });
  const reference=Math.max(1,...segments.map(p=>p.input));
  markers=views.map(({graph,axis})=>{
   const grid='#8aaf9e',layer=svg('g',{}),at=({a,b},t)=>[272+lerp(a.at.x,b.at.x,t)*48,
    axis==='h'?302-lerp(a.at.h,b.at.h,t)*48:14+lerp(a.at.z,b.at.z,t)*48];
   for(let x=0;x<=10;x++){
    const px=32+x*48;
    layer.append(line([px,14],[px,302],grid,1,'none',.28),caption(px,320,(x-5)+'u',{'text-anchor':'middle'}));
   }
   for(let y=0;y<=6;y++){
    const py=axis==='h'?302-y*48:14+y*48;
    layer.append(line([32,py],[512,py],grid,1,'none',.28),caption(6,py+4,y+'u'));
   }
   const defs=svg('defs',{});
   layer.append(defs);
   for(const path of segments){
    if(path.strength(0)<=0||path.d<=0)continue;
    const end=Math.min(1,candleRange/path.d,path.stop??1);
    if(end<=0)continue;
    const a=at(path,0),b=at(path,end);
    if(Math.hypot(a[0]-b[0],a[1]-b[1])<1e-6)continue;
    const id='candle-beam-'+viewId+'-'+axis+'-'+path.from;
    const gradient=svg('linearGradient',{id,gradientUnits:'userSpaceOnUse',x1:a[0],y1:a[1],x2:b[0],y2:b[1]});
    // Sample the same curve as the probe; draw nothing beyond its zero.
    const steps=Math.max(8,Math.ceil(end*path.d*6));
    for(let i=0;i<=steps;i++){
     const t=end*i/steps;
     const transparentEnd=t===end&&(end===candleRange/path.d||end===path.stop);
     const level=transparentEnd?0:Math.min(1,path.strength(t)/reference);
     gradient.append(svg('stop',{offset:t/end,'stop-color':'#ffdb91','stop-opacity':level}));
    }
    defs.append(gradient);
    const beam=svg('g',{'class':'ritual-candle-beam','data-source':path.from,'data-visible-distance':end*path.d});
    for(const [width,opacity] of [[17,.18],[10,.35],[4,1]]){
     beam.append(svg('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],stroke:'url(#'+id+')','stroke-width':width,opacity}));
    }
    layer.append(beam);
   }
   for(const [id,text] of [['origin','시작 초'],['candle','중간 초'],['goal','집결점']]){
    const node=nodes.get(id),[x,y]=at({a:node,b:node},0),candle=flow.io.get(id).candle;
    const lit=candle?candle.detected:node.active;
    layer.append(svg('circle',{cx:x,cy:y,r:5,fill:lit?'#ffda85':'#81968d',...(candle?{'data-candle-id':id,'data-detected':String(lit)}:{})}));
    if(candle&&lit)layer.append(flame(x,y-6));
    layer.append(caption(x,y>55?y-13:y+20,text,{'font-size':13,'text-anchor':'middle'}));
   }
   const marker=svg('g',{'class':'ritual-candle-probe-marker'});
   marker.append(svg('title',{}),svg('circle',{r:7,fill:'#172c25',stroke:'#fff','stroke-width':2}),
    caption(0,27,'',{'font-size':14,fill:'#fff',stroke:'#172c25','stroke-width':4,'paint-order':'stroke','text-anchor':'middle'}));
   layer.append(marker);graph.replaceChildren(layer);
   return {marker,at};
  });
  const mid=flow.io.get('candle');
  const step='중간 초에 입력 '+nf(mid.input.net)+' · 최소 '+nf(mid.candle.minimum)+
   (mid.candle.detected?' · 감지됨 · 울림 보정 '+signed(mid.candle.amplification)+' → '+nf(mid.output.net):
    ' · 미감지 · 감지 기준 미달 → 0');
  rows.replaceChildren(el('li',step),...segments.map(p=>el('li',p.name+' · '+nf(p.d)+'u · '+p.phase(1,p.transfer)+
   ((!p.edge.reason&&p.input>0)||p.edge.reason==='울림 소실'?' '+nf(p.transfer.ratio*100)+'%':'')+' · '+nf(p.input)+' → '+nf(p.edge.wave.net))));
  probe();
 };
}

export function mountRitualElementPlaytest(host,{role,signal}){
 if(signal?.aborted)return;
 let game=createRitualElementPlaytest(role),message='';
 const title=puzzleDesigns.find(x=>x.role===role).title;
 const legend=el('p','그리드 한 칸 = 1u · 방향키 / WASD로 이동'+(role==='candle'?' · 초는 감지 시 자동 점화':' · 가까이서 F로 조작'),'margin:.45rem 0;color:#54665f');
 const status=el('p');status.setAttribute('role','status');status.className='ritual-play-status';
 const board=el('div',null,'border-radius:12px;background:#142823;overflow:hidden;line-height:0;outline-offset:3px');
 board.tabIndex=0;board.setAttribute('aria-label',title+' 플레이 보드');
 const canvas=svg('svg',{viewBox:`0 0 ${COLS*unit} ${ROWS*unit}`,width:'100%',role:'img','aria-label':'소리 길과 서진의 현재 위치'});
 board.append(canvas);
 const actions=el('div');actions.className='prop-actions';
 const move=(dx,dy)=>{if(game.move(dx,dy)){message='';draw();}};
 const interact=()=>{message=game.interact()?'':'대상 가까이로 이동하세요.';draw();};
 const prompt=el('p',null,'margin:.5rem 0');prompt.className='meta';
 const stage=el('div'),split=el('div'),tuning=el('section'),fields=el('div'),effects=el('p');
 split.className='ritual-play-split';tuning.className='ritual-play-tuning';fields.className='ritual-play-fields';
 effects.className='ritual-play-effects';
 const controls=new Map();
 for(const {key,label,min,max,step} of game.variables()){
  const wrap=el('label'),input=el(Array.isArray(min)?'select':'input');
  wrap.append(el('span',label),input);
  if(Array.isArray(min)){
   for(const choice of min){const option=el('option',choice+'°');option.value=choice;input.append(option);}
  }else if(typeof min==='boolean')input.type='checkbox';
  else{input.type='number';input.min=min;input.max=max;input.step=step;input.inputMode='decimal';}
  const change=()=>{
   const value=input.type==='checkbox'?input.checked:input.tagName==='SELECT'?Number(input.value):input.valueAsNumber;
   if(input.validity?.valid===false||!game.configure(key,value))return;
   message='';draw();
  };
  input.addEventListener(Array.isArray(min)||typeof min==='boolean'?'change':'input',change,{signal});
  input.addEventListener('blur',()=>draw(),{signal});
  controls.set(key,input);fields.append(wrap);
 }
 actions.append(button('처음부터',()=>{game=createRitualElementPlaytest(role);message='';views?.reset();draw(true);board.focus();}));
 stage.append(legend,board,prompt,status);tuning.append(el('h5','요소 설정'),fields,effects);
 split.append(stage,tuning);host.append(el('p',game.definition.hint),split);
 const views=role==='bell'?mountRitualBellViews(host,{signal}):null;
 const candleSection=role==='candle'?mountCandleSection(host,{signal}):null;
 host.append(actions);
 // Listen within this mounted detail, not just a focused board. Physical codes
 // work under Korean (or other) keyboard layouts; editing fields keep their keys.
 const doc=host.ownerDocument;
 doc.addEventListener('keydown',e=>{
  if(e.defaultPrevented||!board.isConnected||e.target?.closest?.(typing)||doc.activeElement?.closest?.(typing)||
     doc.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey)return;
  const key=e.key.toLowerCase(),code=e.code?.toLowerCase(),delta=directions[code]??directions[key];
  if(delta){e.preventDefault();move(...delta);}
  else if(game.definition.action&&(code==='keyf'||key==='f'||key==='enter'&&e.target===board)){
   e.preventDefault();if(!e.repeat)interact();
  }
 },{signal});
 function draw(force=false){
  const {flow,nodes,player,signal:sent,result}=game.read();
  views?.redraw(nodes.get('bell'),flow,nodes,result.instances.get(P).rules);
  candleSection?.(nodes,flow,result.instances.get(P).rules,force);
  const scene=svg('g',{});
  for(let y=1;y<=ROWS;y++)for(let x=1;x<=COLS;x++){
   const [cx,cy]=xy(x,y);scene.append(svg('rect',{x:cx-unit/2+1,y:cy-unit/2+1,width:unit-2,height:unit-2,rx:4,
    fill:(x+y)%2?'#223930':'#1f342c'}));
  }
  for(const edge of flow.segments.values()){
   const a=game.stations.get(edge.from),b=game.stations.get(edge.to),[x1,y1]=xy(a.x,a.y),[x2,y2]=xy(b.x,b.y);
   const on=!edge.reason&&edge.wave.net>.1;
   scene.append(svg('line',{x1,y1,x2,y2,stroke:on?'#f5c967':'#597164','stroke-width':on?4:2,'stroke-dasharray':on?'none':'5 6'}));
  }
  const [px,py]=xy(player.x,player.y);
  scene.append(svg('circle',{cx:px,cy:py,r:24,fill:'none',stroke:'#fff4cd','stroke-width':3}));
  for(const s of game.stations.values()){
   const node=nodes.get(s.id),candle=flow.io.get(s.id)?.candle,active=candle?candle.detected:node?.active??sent,[x,y]=xy(s.x,s.y),ink=color[s.kind];
   scene.append(svg('circle',{cx:x,cy:y-5,r:13,fill:'#192b25',stroke:ink,'stroke-dasharray':active?'none':'3 3',opacity:active?1:.65,...(candle?{'data-candle-id':s.id,'data-detected':String(active)}:{})}));
   if(candle&&active)scene.append(flame(x,y-13));
   if(s.kind==='bell'&&active&&node.spread<360){
    const a=node.heading*Math.PI/180;
    scene.append(svg('line',{x1:x+14*Math.cos(a),y1:y-5+14*Math.sin(a),x2:x+23*Math.cos(a),y2:y-5+23*Math.sin(a),stroke:ink,'stroke-width':3}));
   }
   const symbol=svg('text',{x,y:y,fill:ink,'text-anchor':'middle','font-size':16});symbol.textContent=candle?'│':icons[s.kind];scene.append(symbol);
   const name=svg('text',{x,y:y+17,fill:'#e7f1e8','text-anchor':'middle','font-size':10});name.textContent=s.label;scene.append(name);
  }
  if(![...game.stations.values()].some(s=>s.x===player.x&&s.y===player.y)){
   const actor=svg('text',{x:px,y:py+5,fill:'#fff4cd','text-anchor':'middle','font-size':13});actor.textContent='서진';scene.append(actor);
  }
  canvas.replaceChildren(scene);
  const goal=flow.goals.get('goal'),node=nodes.get(game.definition.station),signalText=role==='blocker'?' · 해제 신호 '+(sent?'ON':'OFF'):'';
  const value=role==='relay'?' · 증폭 '+node.gain+'배':role==='bell'?' · 방향 '+node.heading+'°':'';
  status.textContent=(result.ready?'퍼즐 완료 · ':'진행 중 · ')+nf(goal.wave.net)+' / '+goal.required+value+signalText+(message?' · '+message:'');
  prompt.textContent=role==='candle'?'시작 초 입력 세기와 중간 초 감지 기준을 조절해 보세요.':game.near()?'F · '+game.definition.action:'표시된 대상 가까이로 이동하세요.';
  for(const {key,value} of game.variables()){
   const input=controls.get(key);
   if(!input||!force&&input===host.ownerDocument.activeElement&&input.type==='number')continue;
   if(input.type==='checkbox')input.checked=value;
   else input.value=value;
  }
  const values=flow.io.get(game.configId),edge=flow.segments.get(game.configId);
  effects.textContent=role==='blocker'
   ?('방해 '+(nodes.get('blocker').active?'적용 중':'해제')+' · 방울 출력 '+nf(flow.io.get('bell').output.net))
   :role==='goal'?('집결 '+nf(goal.wave.net)+' · 기준 '+nf(goal.required))
   :('입력 '+nf(values.input.net)+' → 출력 '+nf(values.output.net)+(edge?' · 전달 '+nf(edge.wave.net)+(edge.reason?' ('+edge.reason+')':''):''));

 }
 draw();
}
