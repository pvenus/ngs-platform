import {assemblyFollowFraming} from '../build/assembly-actor.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {ASSEMBLY_INTERACTION_RADIUS_QHD,assemblyDirection,assemblyInteractionDistance,assemblyVerticalTravelScale,createAssemblyActor,mountAssemblyActor} from '../build/assembly-actor.mjs';

const point=(x,y)=>({x,y});
const region=(id,c)=>({id,name:id,description:id,backgroundId:'background.'+c.repeat(64),imageSha256:c.repeat(64)});
const graph={
 title:'test',startRegionId:'r1',startPoint:point(500,500),regions:[region('r1','a'),region('r2','b')],
 connections:[{id:'forward',from:'r1',to:'r2',label:'forward',hit:{x:600,y:450,width:10,height:100},spawn:point(340,230)}],
};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-3,a+' != '+b);

test('WASD resolves all eight directions without diagonal speedup',()=>{
 for(const [keys,x,y] of [['w',0,-1],['wa',-1,-1],['a',-1,0],['as',-1,1],['s',0,1],['sd',1,1],['d',1,0],['dw',1,-1]]){
  const v=assemblyDirection(new Set(keys)),scale=Math.hypot(x,y);
  close(v.x,x/scale);close(v.y,y/scale);
 }
 assert.deepEqual(assemblyDirection(new Set('wsad')),point(0,0));
});
test('published start, actual portal hit/spawn and movement in the terminal room',()=>{
 const actor=createAssemblyActor(graph);
 assert.deepEqual(actor.snapshot(),{regionId:'r1',position:point(500,500)});
 assert.deepEqual(actor.move(200,0),{regionId:'r2',position:point(340,230),warp:{id:'forward',from:'r1',to:'r2'}});
 assert.deepEqual(actor.move(160,120),{regionId:'r2',position:point(500,350),warp:null});
 assert.equal(actor.reset().regionId,'r1');
});
test('clips movement before a thin solid collider and lets earlier portals win',()=>{
 function make(x,regionId='r1'){return createAssemblyActor({...graph,colliders:[{id:'block',regionId,rect:{x,y:400,width:1,height:200}}]});}
 for(const x of [550,600]){
  const actor=make(x),state=actor.move(450,0);
  close(state.position.x,x);assert.ok(state.position.x<x);assert.equal(state.warp,null);
  assert.equal(actor.move(450,0).warp,null);
 }
 assert.equal(make(650).move(450,0).regionId,'r2');
 assert.equal(make(550,'r2').move(450,0).regionId,'r2');
});
test('ellipse uses its real curved boundary; rotation is in scene pixels',()=>{
 const g={...graph,connections:[],colliders:[
  {id:'curved',regionId:'r1',shape:'ellipse',rotation:90,rect:{x:650,y:450,width:100,height:100}},
 ]};
 // At 2:1 aspect and 90°, the x radius is 25 graph units, not 50.
 close(createAssemblyActor(g).move(400,0,2).position.x,675);
 const outsideCorner=createAssemblyActor({...g,startPoint:point(500,590)});
 assert.equal(outsideCorner.move(180,0,2).position.x,680);
 const rev={...g,colliders:[{...g.colliders[0],shape:'rect'}]};
 close(createAssemblyActor(rev).move(400,0,2).position.x,675);
 const escaping=createAssemblyActor({...g,startPoint:point(700,500)});
 assert.equal(escaping.move(100,0,2).position.x,800);
 close(escaping.move(-100,0,2).position.x,725);
});
test('scoped marker, movement callbacks, reset, near guard and teardown',()=>{
 const doc={defaultView:new EventTarget(),createElement:()=>new Element()};
 class Element extends EventTarget{
  constructor(control=false){super();this.ownerDocument=doc;this.children=[];this.style={};this.dataset={};this.attrs=new Map();this.control=control;}
  hasAttribute(k){return this.attrs.has(k);}
  getAttribute(k){return this.attrs.get(k);}
  setAttribute(k,v){this.attrs.set(k,v);}
  removeAttribute(k){this.attrs.delete(k);}
  append(c){c.remove();c.parentNode=this;this.children.push(c);}
  remove(){if(this.parentNode){this.parentNode.children=this.parentNode.children.filter(c=>c!==this);this.parentNode=null;}}
  contains(c){return c===this||this.children.some(e=>e.contains(c));}
  closest(){return this.control?this:null;}
  getBoundingClientRect(){
   if(this.style.left)return {left:parseFloat(this.style.left)*10-10,top:parseFloat(this.style.top)*10-15,width:20,height:20};
   return {left:0,top:0,width:1000,height:1000};
  }
 }
 const controller=new AbortController(),root=new Element(),scene=new Element(),control=new Element(true),regions=[],moves=[],frames=new Map();
 root.append(scene);root.append(control);
 doc.activeElement=scene;
 let count=0;
 const a=mountAssemblyActor(scene,{root,graph,signal:controller.signal,onRegion:r=>regions.push(r),onMove:p=>moves.push(p),
  requestFrame:fn=>{frames.set(++count,fn);return count;},cancelFrame:id=>frames.delete(id),speed:1000});
 assert.equal(scene.getAttribute('tabindex'),'0');
 assert.equal(scene.children[0].style.left,'50%');
 assert.equal(a.isNear('r1',50,54),true);assert.equal(a.isNear('r2',50,54),false);
 const event=(type,key,code,shiftKey=false)=>{const e=new Event(type,{cancelable:true});Object.defineProperties(e,{key:{value:key},code:{value:code},shiftKey:{value:shiftKey}});root.dispatchEvent(e);return e;};
 const tick=t=>{const batch=[...frames.values()];frames.clear();batch.forEach(f=>f(t));};
 doc.activeElement=control;assert.equal(event('keydown','d').defaultPrevented,false);assert.equal(frames.size,0);
 doc.activeElement=scene;assert.equal(event('keydown','d','KeyL').defaultPrevented,false);assert.equal(event('keydown','ㅇ','KeyD').defaultPrevented,true);tick(0);tick(50);tick(100);
 assert.deepEqual(regions,['r2']);assert.equal(scene.children[0].style.left,'34%');
 tick(150);assert.deepEqual(a.snapshot().position,point(390,230));
 event('keyup','ㅇ','KeyD');assert.equal(frames.size,0);
 assert.equal(a.warpTo({regionId:'missing',x:34,y:23,facing:'n'}),null);
 assert.equal(a.warpTo({regionId:'r2',x:34,y:23,facing:'bad'}),null);
 assert.deepEqual(a.warpTo({regionId:'r2',x:34,y:23,facing:'nw'}).position,point(340,230));
 assert.equal(moves.at(-1).position.y,230);assert.equal(scene.children[0].style.top,'23%');
 assert.deepEqual(regions,['r2','r2']);
 a.setEnabled(false);assert.equal(frames.size,0);assert.equal(event('keydown','w').defaultPrevented,false);
 assert.equal(a.reset().regionId,'r1');assert.deepEqual(regions,['r2','r2','r1']);assert.equal(moves.at(-1).regionId,'r1');
 a.setEnabled(true);event('keydown','w');assert.equal(frames.size,1);
 controller.abort();assert.equal(frames.size,0);assert.equal(scene.children.length,0);assert.equal(scene.hasAttribute('tabindex'),false);
 assert.equal(event('keydown','w').defaultPrevented,false);
 const slow=new AbortController();
 const b=mountAssemblyActor(scene,{root,graph,signal:slow.signal,speed:1000,player:{
  movement:{walkSpeed:80,runSpeed:160},clip:()=>null,
 },requestFrame:fn=>{frames.set(++count,fn);return count;},cancelFrame:id=>frames.delete(id)});
 event('keydown','d','KeyD');tick(200);tick(250);close(b.snapshot().position.x,504);
 event('keydown','Shift','ShiftLeft',true);tick(300);close(b.snapshot().position.x,512);
 event('keyup','Shift','ShiftLeft');tick(350);close(b.snapshot().position.x,516);
 slow.abort();
});

test('QHD interaction radius compares body and object centers in the same world axes',()=>{
 assert.equal(ASSEMBLY_INTERACTION_RADIUS_QHD,160);
 assert.equal(assemblyInteractionDistance({x:50,y:50},{x:56.25,y:50}),160);
 assert.equal(assemblyInteractionDistance({x:50,y:50},{x:50,y:60}),144);
 assert.equal(assemblyInteractionDistance({x:50,y:50},{x:NaN,y:20}),Infinity);
});

test('vertical travel is unchanged near, reduced at a distance and unchanged without a profile',()=>{
 const profile={near:{point:point(500,900),actorHeight:400,viewWidth:850},far:{point:point(500,250),actorHeight:100,viewWidth:850}};
 assert.equal(assemblyVerticalTravelScale(profile,point(500,900)),1);
 assert.equal(assemblyVerticalTravelScale(profile,point(950,250)),.25);
 assert.equal(assemblyVerticalTravelScale(null,point(500,250)),1);
});

test('explicit warp cannot cascade and does not alter the ordinary portal check',()=>{
 const actor=createAssemblyActor(graph,{canTraverse:()=>false});
 assert.equal(actor.move(200,0).regionId,'r1');
 assert.deepEqual(actor.teleport('r1',point(605,500)),{regionId:'r1',position:point(605,500),warp:{id:null,from:'r1',to:'r1'}});
 assert.equal(actor.move(30,0).regionId,'r1');
 assert.equal(actor.teleport('missing',point(10,10)),null);
 assert.equal(actor.teleport('r2',point(20,30)).regionId,'r2');
});


test('body-focus camera shows 1920x1080 QHD at the near reference and clamps both edges',()=>{
 const verify=(pos,x,y)=>{const f=assemblyFollowFraming(pos);close(1/f.zoom,.75);close(f.x,x);close(f.y,y);};
 verify({x:500,y:500},-50/3,-50/3);
 verify({x:600,y:400},-30,-10/3);
 verify({x:40,y:950},0,-100/3);
 verify({x:960,y:30},-100/3,0);
});
test('camera follows half the difference from neutral perspective, not half the entire view',()=>{
 const middle={x:500,y:500},far=assemblyFollowFraming(middle,.4);
 close(1/far.zoom,.525);
 close(assemblyFollowFraming({x:0,y:1000},.4).y,-100*(far.zoom-1));
 close(assemblyFollowFraming(middle,2).zoom,1);
 close(1/assemblyFollowFraming(middle,NaN).zoom,.75);
});
test('lower cue framing keeps actor centered horizontally and beneath the dialogue',()=>{
 const f=assemblyFollowFraming({x:500,y:800},.75,72);
 close(f.x+50*f.zoom,50);close(f.y+80*f.zoom,72);
});
