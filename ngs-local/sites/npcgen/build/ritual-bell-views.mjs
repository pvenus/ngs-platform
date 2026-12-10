import {reach} from './ritual-grid.mjs';

const RAD=Math.PI/180;
export function bellViewModel(bell,field,height){
 const heading=bell.heading*RAD,cos=Math.cos(heading),sin=Math.sin(heading);
 const effective=reach(bell.spread,bell.range);
 const span=Math.max(20,Math.ceil(effective/5)*5);
 const yMax=Math.max(8,bell.at.h+4,span/2);
 function ground(view,x,y){
  return view==='xz'?{x:bell.at.x+x,z:bell.at.z+y,h:height}:
   {x:bell.at.x+x*cos,z:bell.at.z+x*sin,h:y};
 }
 return {heading,effective,span,yMax,h:bell.at.h,
  sample(view,x,y){
   const p=ground(view,x,y),distance=Math.hypot(p.x-bell.at.x,p.z-bell.at.z,p.h-bell.at.h);
   return {power:field(bell.map,p).net,distance};
  }};
}

const W=500,P={l:46,r:20,t:18,b:44},H=W-P.l-P.r+P.t+P.b;
const soft='#b0c3b8',gold='#ffd38a';
const ticks=(a,b,step)=>{
 const result=[];for(let i=Math.ceil(a/step)*step;i<=b;i+=step)result.push(i);
 return result;
};
const label=value=>Number(value.toFixed(1)).toLocaleString('ko-KR');
const el=(name,text,cls)=>{const n=document.createElement(name);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
function tone(power){
 const t=Math.max(0,Math.min(1,power/100))**.75;
 // Same scale on both views and before/after a settings change, not normalized.
 return [Math.round(19+232*t),Math.round(37+161*t),Math.round(31+82*t)];
}

export function mountRitualBellViews(host,{signal}={}){
 const root=el('section',null,'ritual-bell-views'),heading=el('h5','방울 울림 범위');
 const readout=el('p',null,'ritual-bell-readout');
 const h=el('input');h.type='number';h.min=0;h.max=20;h.step=.25;h.value=0;
 const heightLabel=el('label','XZ 측정 높이 ');heightLabel.append(h,document.createTextNode(' u'));
 const header=el('div',null,'ritual-bell-view-toolbar');header.append(heading,heightLabel);
 const lift=el('span','0','ritual-bell-scale-start'),stripe=el('span',null,'ritual-bell-scale-bar'),end=el('span','100 이상');
 const legend=el('p',null,'ritual-bell-legend');legend.append(document.createTextNode('주변 울림 세기 '),lift,stripe,end);
 const panes=el('div',null,'ritual-bell-view-panes');
 const layers=['xz','xy'].map(key=>{
  const figure=el('figure'),caption=el('figcaption',key==='xz'?'XZ · 위에서 본 방향과 범위':'XY · 방울 방향 높이 단면 (높이 축 확대)');
  const canvas=el('canvas');canvas.width=W;canvas.height=H;canvas.setAttribute('role','img');canvas.setAttribute('aria-label',caption.textContent);
  figure.append(caption,canvas);panes.append(figure);return {key,canvas,ctx:canvas.getContext('2d'),cursor:null};
 });
 const sample=el('p','단면의 원하는 지점을 눌러 거리와 세기를 확인하세요.','meta');
 root.append(header,readout,panes,legend,sample);host.append(root);
 let data,model,stamp='',raf=null;
 const paint=()=>{
  raf=null;
  if(!data||signal?.aborted)return;
  const {node,flow,nodes}=data,height=h.valueAsNumber;
  model=bellViewModel(node,flow.field,Number.isFinite(height)?height:0);
  const link=flow.segments.get(node.id),target=nodes.get(link?.to);
  const targetDistance=target?Math.hypot(target.at.x-node.at.x,target.at.z-node.at.z,target.at.h-node.at.h):0;
  readout.textContent='설정 사거리 '+label(node.range)+'u · 각도 적용 최대 '+label(model.effective)+'u · 방향 '+label(node.heading)+'° · 방울 높이 '+label(node.at.h)+'u'+
   (link?' · 목표 거리 '+label(targetDistance)+'u / 전달 '+label(link.wave.net):'');
  for(const pane of layers)drawPane(pane,model,node);
  const selected=layers.find(x=>x.cursor);
  if(selected){
   const {x,y}=selected.cursor;
   const q=model.sample(selected.key,x,y);
   sample.textContent=selected.key.toUpperCase()+' 지점 · X '+label(x)+'u · '+(selected.key==='xz'?'Z':'높이')+' '+label(y)+'u · 방울에서 '+label(q.distance)+'u · 세기 '+label(q.power);
  }else sample.textContent='단면의 원하는 지점을 눌러 거리와 세기를 확인하세요.';
 };
 const queue=()=>{if(raf===null)raf=setTimeout(paint,0);};
 h.addEventListener('input',()=>{if(h.validity.valid&&Number.isFinite(h.valueAsNumber))queue();},{signal});
 for(const pane of layers)pane.canvas.addEventListener('pointerdown',e=>{
  if(!model)return;
  const rect=pane.canvas.getBoundingClientRect(),{fromPixel}=viewport(pane.key,model);
  const px=(e.clientX-rect.left)*W/rect.width,py=(e.clientY-rect.top)*H/rect.height;
  if(px<P.l||px>W-P.r||py<P.t||py>H-P.b)return;
  for(const layer of layers)layer.cursor=null;
  const [x,y]=fromPixel(px,py);pane.cursor={x,y};queue();
 },{signal});
 signal?.addEventListener('abort',()=>{if(raf!==null)clearTimeout(raf);},{once:true});
 return {
  redraw(node,flow,nodes){
   const next=[node.active,node.heading,node.spread,node.range,node.strength,node.at.h].join('|');
   if(next===stamp)return;
   stamp=next;data={node,flow,nodes};queue();
  },
  reset(){stamp='';h.value=0;for(const layer of layers)layer.cursor=null;},
 };
}

function viewport(key,model){
 const nx=model.span,ny=key==='xz'?nx*2:model.yMax;
 const lo=key==='xz'?-nx:0;
 const plotW=W-P.l-P.r,plotH=H-P.t-P.b;
 const scaleX=plotW/(nx*2),scaleY=plotH/ny;
 return {
  nx,ny,lo,
  pixel(x,y){return [P.l+(x+nx)*scaleX,key==='xz'?P.t+(y-lo)*scaleY:H-P.b-(y-lo)*scaleY];},
  fromPixel(x,y){return [(x-P.l)/scaleX-nx,key==='xz'?(y-P.t)/scaleY+lo:(H-P.b-y)/scaleY+lo];},
 };
}

function drawPane(pane,model,node){
 const {ctx,key,cursor}=pane;if(!ctx)return;
 const {nx,ny,lo,pixel,fromPixel}=viewport(key,model);
 const plotW=W-P.l-P.r,plotH=H-P.t-P.b;
 ctx.fillStyle='#172c25';ctx.fillRect(0,0,W,H);
 // A fixed raster resolution bounds work even at the maximum allowed range.
 const sx=56,sy=42,cw=plotW/sx,ch=plotH/sy;
 for(let j=0;j<sy;j++)for(let i=0;i<sx;i++){
  const [x,y]=fromPixel(P.l+(i+.5)*cw,P.t+(j+.5)*ch);
  const color=tone(model.sample(key,x,y).power);
  ctx.fillStyle='rgb('+color.join(',')+')';
  ctx.fillRect(P.l+i*cw,P.t+j*ch,Math.ceil(cw),Math.ceil(ch));
 }
 const line=(ax,ay,bx,by,color,width=1)=>{
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.stroke();
 };
 const guide=(a,b,color,width)=>{
  const [x,y]=pixel(...a),[u,v]=pixel(...b);line(x,y,u,v,color,width);
 };
 ctx.font='13px system-ui';ctx.textAlign='center';ctx.fillStyle=soft;
 const dx=nx>80?25:nx>30?10:5;
 for(const x of ticks(-nx,nx,dx)){
  const [cx]=pixel(x,lo);
  line(cx,P.t,cx,H-P.b,x===0?'#79958a':'#68827565');
  ctx.fillText(String(x),cx,H-P.b+16);
 }
 const dy=key==='xz'?dx:ny>30?10:ny>12?4:2;
 ctx.textAlign='right';
 for(const y of ticks(lo,lo+ny,dy)){
  const [,cy]=pixel(0,y);
  line(P.l,cy,W-P.r,cy,y===0?'#79958a':'#68827565');
  ctx.fillText(String(y),P.l-7,cy+4);
 }
 ctx.textAlign='center';ctx.fillText('X (u)',P.l+plotW/2,H-7);
 ctx.save();ctx.translate(13,P.t+plotH/2);ctx.rotate(-Math.PI/2);
 ctx.fillText(key==='xz'?'Z (u)':'Y · 높이 (u)',0,0);ctx.restore();
 const [ox,oy]=pixel(0,key==='xz'?0:model.h);
 const arrow=Math.min(nx*.52,model.effective);
 ctx.save();ctx.beginPath();ctx.rect(P.l,P.t,plotW,plotH);ctx.clip();
 if(key==='xz'&&node.spread<360){
  const a=model.heading-node.spread*RAD/2,b=model.heading+node.spread*RAD/2;
  ctx.setLineDash([5,4]);
  for(const t of [a,b])guide([0,0],[Math.cos(t)*model.effective,Math.sin(t)*model.effective],'#eedbae76');
  ctx.setLineDash([]);
 }
 const heading=key==='xz'?model.heading:0;
 const point=[Math.cos(heading)*arrow,(key==='xz'?0:model.h)+Math.sin(heading)*arrow];
 const [tx,ty]=pixel(...point);
 const visualHeading=Math.atan2(ty-oy,tx-ox);
 line(ox,oy,tx,ty,gold,2);
 for(const sign of [-1,1])line(tx,ty,tx-10*Math.cos(visualHeading+sign*.5),ty-10*Math.sin(visualHeading+sign*.5),gold,2);
 ctx.fillStyle=gold;ctx.beginPath();ctx.arc(ox,oy,5,0,Math.PI*2);ctx.fill();
 ctx.textAlign='left';ctx.fillText('방울',ox+9,oy-7);
 if(cursor){
  const [x,y]=pixel(cursor.x,cursor.y);
  line(x-6,y,x+6,y,'#fff',2);line(x,y-6,x,y+6,'#fff',2);
 }
 ctx.restore();
}
