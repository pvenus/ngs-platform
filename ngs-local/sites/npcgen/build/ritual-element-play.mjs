import {puzzleDesigns} from './puzzle-production-contract.mjs';
import {assembleRitualDraft,composeRitualAssembly,makeRitualPlacement,ritualGrid,setRitualPieceInput} from './ritual-grid.mjs';
import {ritualExternalType} from './ritual-assembly-contract.mjs';

const MAP='background.layers.'+'a'.repeat(64),rid=c=>'request.official.'+c.repeat(64);
const COLS=9,ROWS=5,AX=1000/(COLS+1),AY=1000/(ROWS+1);
const P='ritual-resonance';
const stages=Object.freeze({
 bell:{hint:'방울의 소리 방향이 집결점을 향하게 돌리세요.',station:'bell',action:'방울 방향 90° 돌리기'},
 candle:{hint:'꺼진 초 때문에 소리가 끊겼어요. 초를 밝혀 길을 이으세요.',station:'candle',action:'초 켜기 / 끄기'},
 relay:{hint:'울림이 너무 약해요. 변환기를 조작해 집결점에 필요한 세기를 만드세요.',station:'relay',action:'울림 증폭 한 단계 올리기'},
 blocker:{hint:'방해가 방울을 누르고 있어요. 신호점을 조작해 방해를 해제하세요.',station:'signal',action:'해제 신호 전환'},
 goal:{hint:'방울 하나로는 부족해요. 두 번째 방울을 울려 소리를 모으세요.',station:'extra',action:'두 번째 방울 설치 / 회수'},
});

// A stage supplies only layout and inputs. The published assembly evaluator owns
// the distances, propagation, blockers, linked triggers and completion result.
export function createRitualElementPlaytest(role){
 if(!Object.hasOwn(stages,role))throw Error('등록되지 않은 울림 요소예요.');
 const definition=stages[role];
 const pin={bundleId:MAP,placementRevision:1,placementOfficialRequestId:rid('a')};
 const start={revision:1,officialRequestId:rid('b'),content:{layers:[pin],start:{bundleId:MAP,x:AX,y:Math.round(AY)}}};
 const portals={revision:1,officialRequestId:rid('c'),content:{startMap:{revision:1,officialRequestId:rid('b')},portals:[]}};
 const grid=ritualGrid({canvas:{width:1600,height:960},revision:pin.placementRevision,officialRequestId:pin.placementOfficialRequestId,layers:[]});
 const context={start,portals,grids:new Map([[MAP,grid]])};
 const placement=makeRitualPlacement(start,portals,[pin]),stations=new Map();
 const put=(id,kind,label,x,y,options={})=>{
  placement.pieces.push({id,kind,map:MAP,x:x*AX,y:y*AY,h:1,active:true,...options});
  stations.set(id,{id,kind,label,x,y});
 };
 const link=(from,to)=>placement.links.push({from,to});
 const bell={heading:0,spread:120,strength:175,range:10};
 put('bell','bell','방울',2,role==='goal'?2:3,{...bell,...(role==='bell'?{heading:180,spread:60}:{}),...(role==='relay'?{strength:72}:{}),...(role==='goal'?{heading:0,spread:360,strength:92}:{})});
 put('goal','goal','집결점',8,3,{required:100});
 if(role==='candle'||role==='relay'){
  const isRelay=role==='relay';
  put(role,role,isRelay?'변환기':'초',5,3,isRelay?{minInput:0,gain:1,phase:0}:{active:false});
  link('bell',role);link(role,'goal');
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
 // assembleRitualDraft clones placement; play the copy that the evaluator reads.
 const live=assembly.puzzles[0].placement;
 const stateOf=id=>live.pieces.find(row=>row.id===id);
 let player={x:4,y:4};
 function read(){
  const result=composeRitualAssembly(assembly,context,inputs);
  return {result,flow:result.results.get(P),nodes:result.instances.get(P).nodes,player:{...player},signal:inputs.get('test-signal')===true};
 }
 const target=stations.get(definition.station);
 return {definition,stations,read,
  move(dx,dy){
   if(!Number.isInteger(dx)||!Number.isInteger(dy)||Math.abs(dx)+Math.abs(dy)!==1)return false;
   const next={x:player.x+dx,y:player.y+dy};
   if(next.x<1||next.x>COLS||next.y<1||next.y>ROWS)return false;
   player=next;return true;
  },
  near:()=>Math.abs(player.x-target.x)+Math.abs(player.y-target.y)<=1,
  interact(){
   if(Math.abs(player.x-target.x)+Math.abs(player.y-target.y)>1)return false;
   const node=stateOf(definition.station);
   if(role==='bell')setRitualPieceInput(live,node.id,'heading',(node.heading+90)%360);
   if(role==='candle'||role==='goal')setRitualPieceInput(live,node.id,'active',!node.active);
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
const directions={arrowleft:[-1,0],a:[-1,0],arrowright:[1,0],d:[1,0],arrowup:[0,-1],w:[0,-1],arrowdown:[0,1],s:[0,1]};
const nf=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:1});

export function mountRitualElementPlaytest(host,{role,signal}){
 if(signal?.aborted)return;
 let game=createRitualElementPlaytest(role),message='';
 const title=puzzleDesigns.find(x=>x.role===role).title;
 const legend=el('p','방향키 / WASD로 이동 · 대상 가까이에서 F로 조작','margin:.45rem 0;color:#54665f');
 const status=el('p');status.setAttribute('role','status');
 const board=el('div',null,'border-radius:12px;background:#142823;overflow:hidden;line-height:0;outline-offset:3px');
 board.tabIndex=0;board.setAttribute('aria-label',title+' 플레이 보드');
 const canvas=svg('svg',{viewBox:`0 0 ${COLS*unit} ${ROWS*unit}`,width:'100%',role:'img','aria-label':'소리 길과 서진의 현재 위치'});
 board.append(canvas);
 const actions=el('div');actions.className='prop-actions';
 const move=(dx,dy)=>{if(game.move(dx,dy)){message='';draw();}};
 const interact=()=>{message=game.interact()?'':'대상 가까이로 이동하세요.';draw();};
 for(const [name,x,y] of [['왼쪽',-1,0],['위',0,-1],['아래',0,1],['오른쪽',1,0]])actions.append(button(name,()=>move(x,y)));
 const use=button(game.definition.action,interact);
 actions.append(use,button('처음부터',()=>{game=createRitualElementPlaytest(role);message='';draw();board.focus();}));
 host.append(el('p',game.definition.hint),legend,board,actions,status);
 board.addEventListener('keydown',e=>{
  const key=e.key.toLowerCase(),delta=directions[key];
  if(delta){e.preventDefault();move(...delta);}
  else if((key==='f'||key==='enter')&&!e.repeat){e.preventDefault();interact();}
 },{signal});
 function draw(){
  const {flow,nodes,player,signal:sent,result}=game.read();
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
   const node=nodes.get(s.id),active=node?.active??sent,[x,y]=xy(s.x,s.y),ink=color[s.kind];
   scene.append(svg('circle',{cx:x,cy:y-5,r:13,fill:'#192b25',stroke:ink,'stroke-dasharray':active?'none':'3 3',opacity:active?1:.65}));
   if(s.kind==='bell'&&active&&node.spread<360){
    const a=node.heading*Math.PI/180;
    scene.append(svg('line',{x1:x+14*Math.cos(a),y1:y-5+14*Math.sin(a),x2:x+23*Math.cos(a),y2:y-5+23*Math.sin(a),stroke:ink,'stroke-width':3}));
   }
   const symbol=svg('text',{x,y:y,fill:ink,'text-anchor':'middle','font-size':16});symbol.textContent=icons[s.kind];scene.append(symbol);
   const name=svg('text',{x,y:y+17,fill:'#e7f1e8','text-anchor':'middle','font-size':10});name.textContent=s.label;scene.append(name);
  }
  if(![...game.stations.values()].some(s=>s.x===player.x&&s.y===player.y)){
   const actor=svg('text',{x:px,y:py+5,fill:'#fff4cd','text-anchor':'middle','font-size':13});actor.textContent='서진';scene.append(actor);
  }
  canvas.replaceChildren(scene);
  const goal=flow.goals.get('goal'),node=nodes.get(game.definition.station),signalText=role==='blocker'?' · 해제 신호 '+(sent?'ON':'OFF'):'';
  const value=role==='relay'?' · 증폭 '+node.gain+'배':role==='bell'?' · 방향 '+node.heading+'°':'';
  status.textContent=(result.ready?'퍼즐 완료 · ':'진행 중 · ')+nf(goal.wave.net)+' / '+goal.required+value+signalText+(message?' · '+message:'');
  use.disabled=!game.near();
 }
 draw();
}
