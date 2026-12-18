// Shared camera and pane gestures for content flow and scene assembly.
export function bindFlowCamera({board,world,zoomIn,zoomOut,reset,signal,minZoom=.35}){
 const win=board.ownerDocument.defaultView;
 let zoom=1;
 let panX=0,panY=0;
 function paintCamera(){
  world.style.transform=`translate(${panX}px,${panY}px) scale(${zoom})`;
  board.style.backgroundPosition=`${panX}px ${panY}px`;
  board.style.backgroundSize=`${16*zoom}px ${16*zoom}px`;
  reset.textContent=Math.round(zoom*100)+'%';
 }
 function updateZoom(value,x=board.clientWidth/2,y=board.clientHeight/2,toX=x,toY=y){
  const next=Math.max(minZoom,Math.min(2.5,value)),ratio=next/zoom;
  panX=toX-(x-panX)*ratio;panY=toY-(y-panY)*ratio;zoom=next;paintCamera();
 }
 function home(){panX=0;panY=0;zoom=1;paintCamera();}
 zoomIn.addEventListener('click',()=>updateZoom(zoom*1.18),{signal});zoomOut.addEventListener('click',()=>updateZoom(zoom/1.18),{signal});
 reset.addEventListener('click',home,{signal});
 const pointers=new Map();
 function localPoint(e){const rect=board.getBoundingClientRect();return {x:e.clientX-rect.left,y:e.clientY-rect.top};}
 function metrics(){
  const [a,b]=pointers.values();if(!a)return null;
  return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.hypot(a.x-b.x,a.y-b.y)}:{...a,span:0};
 }
 board.addEventListener('pointerdown',e=>{
  const touch=e.pointerType==='touch';
  if((touch?e.target.closest('a,button,input,select,label'):e.button!==1)||pointers.size>=2)return;
  if(!touch)e.preventDefault();
  pointers.set(e.pointerId,localPoint(e));board.classList.add('flow-drag');
  try{board.setPointerCapture(e.pointerId);}catch{}
 },{signal});
 // The same middle-button gesture must keep panning when the cursor leaves the board.
 board.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault();},{signal});
 win.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return;
  e.stopPropagation();
  const before=metrics();pointers.set(e.pointerId,localPoint(e));const after=metrics();
  if(before.span>0&&after.span>0)updateZoom(zoom*after.span/before.span,before.x,before.y,after.x,after.y);
  else {panX+=after.x-before.x;panY+=after.y-before.y;paintCamera();}
 },{signal,capture:true});
 const endPan=e=>{
  if(!pointers.delete(e.pointerId))return;
  if(e.type==='pointerup')e.stopPropagation();
  if(!pointers.size)board.classList.remove('flow-drag');
 };
 for(const type of ['pointerup','pointercancel'])win.addEventListener(type,endPan,{signal,capture:true});
 win.addEventListener('blur',()=>{pointers.clear();board.classList.remove('flow-drag');},{signal});
 board.addEventListener('wheel',e=>{
  e.preventDefault();const {x,y}=localPoint(e),unit=e.deltaMode===1?16:e.deltaMode===2?board.clientHeight:1;
  updateZoom(zoom*Math.exp(-Math.max(-300,Math.min(300,e.deltaY*unit))*.0025),x,y);
 },{signal,passive:false});
 board.addEventListener('keydown',e=>{
  if(e.target!==board)return;
  const step=e.shiftKey?96:32;
  const delta={ArrowLeft:[step,0],ArrowRight:[-step,0],ArrowUp:[0,step],ArrowDown:[0,-step]}[e.key];
  if(delta){e.preventDefault();panX+=delta[0];panY+=delta[1];paintCamera();}
  else if(e.key==='Home'||e.key==='0'){e.preventDefault();home();}
  else if(e.key==='+'||e.key==='='){e.preventDefault();updateZoom(zoom*1.18);}
  else if(e.key==='-'){e.preventDefault();updateZoom(zoom/1.18);}
 },{signal});
 home();
 return {home,panBy(dx,dy){panX+=dx;panY+=dy;paintCamera();},fit(node,padding=24){
  if(!node?.offsetWidth||!node.offsetHeight)return;
  const boardBounds=board.getBoundingClientRect(),box=node.getBoundingClientRect();
  const x=box.left-boardBounds.left+box.width/2,y=box.top-boardBounds.top+box.height/2;
  const fit=Math.min(1,(board.clientWidth-2*padding)/node.offsetWidth,(board.clientHeight-2*padding)/node.offsetHeight);
  updateZoom(fit,x,y,board.clientWidth/2,board.clientHeight/2);
 },get zoom(){return zoom;}};
}

export function bindFlowDivider({workspace,divider,signal}){
 divider.setAttribute('aria-valuemin','35');divider.setAttribute('aria-valuemax','78');
 let paneWidth=64,dividerPointer=null;
 function setPaneWidth(value){
  paneWidth=Math.round(Math.max(35,Math.min(78,value)));
  workspace.style.setProperty('--flow-overview-share',paneWidth+'%');divider.setAttribute('aria-valuenow',String(paneWidth));
 }
 function measurePane(event){
  const rect=workspace.getBoundingClientRect();
  if(rect.width>0)setPaneWidth((event.clientX-rect.left)*100/rect.width);
 }
 divider.addEventListener('pointerdown',event=>{
  if(event.button!==0)return;
  event.preventDefault();divider.focus({preventScroll:true});dividerPointer=event.pointerId;
  try{divider.setPointerCapture(event.pointerId);}catch{}
  measurePane(event);
 },{signal});
 divider.addEventListener('pointermove',event=>{if(dividerPointer===event.pointerId)measurePane(event);},{signal});
 for(const type of ['pointerup','pointercancel','lostpointercapture'])divider.addEventListener(type,event=>{
  if(dividerPointer===event.pointerId)dividerPointer=null;
 },{signal});
 divider.addEventListener('dblclick',()=>setPaneWidth(64),{signal});
 divider.addEventListener('keydown',event=>{
  const delta={ArrowLeft:-4,ArrowRight:4}[event.key];
  if(delta){event.preventDefault();setPaneWidth(paneWidth+delta);}
  else if(['Home','End'].includes(event.key)){event.preventDefault();setPaneWidth(event.key==='Home'?35:78);}
 },{signal});
 setPaneWidth(64);
}
