import {mountMapBackgroundLoop} from './background-playback.mjs';

// Presentation only: both world images occupy the same coordinates. The radius
// is calculated in CSS pixels before camera zoom, so projection keeps it round.
export function assemblySpiritLensFrame(world,body,viewport,layoutHeight){
 if(![world?.width,world?.height,body?.width,body?.height,viewport?.height,layoutHeight].every(n=>Number.isFinite(n)&&n>0))return null;
 const zoom=world.height/layoutHeight;
 return {
  x:(body.left+body.width/2-world.left)*100/world.width,
  y:(body.top+body.height/2-world.top)*100/world.height,
  radius:viewport.height*.52/zoom,
 };
}

export function mountAssemblySpiritLens(scene,{signal,epoch,decorations=false}={}){
 const doc=scene.ownerDocument;
 const bg=doc.createElement('img');
 bg.className='well-demo-map-bg assembly-spirit-lens';
 bg.dataset.sightArt='spirit';
 bg.alt='';bg.draggable=false;bg.hidden=true;
 bg.setAttribute('aria-hidden','true');
 const overlay=decorations?doc.createElement('div'):null;
 if(overlay){
  overlay.className='map-decoration-layer assembly-spirit-lens';
  overlay.hidden=true;overlay.setAttribute('aria-hidden','true');
  scene.append(overlay);
 }
 const pixel=scene.querySelector('.well-demo-map-bg');
 if(pixel)pixel.after(bg);else scene.prepend(bg);
 let active=false,url='',failedUrl='',actor=null,viewport=null,geometry='';
 const present=mountMapBackgroundLoop(bg,{signal,epoch});
 const Resize=doc.defaultView?.ResizeObserver;
 const watch=Resize?new Resize(()=>paint()):null;
 watch?.observe(scene);
 function clear(){
  bg.hidden=true;
  if(overlay)overlay.hidden=true;
 }
 function paint(){
  if(signal?.aborted||!active){clear();return;}
  const nextActor=scene.querySelector('.assembly-actor'),nextViewport=scene.parentElement;
  if(actor!==nextActor){if(actor)watch?.unobserve(actor);actor=nextActor;if(actor)watch?.observe(actor);}
  if(viewport!==nextViewport){if(viewport)watch?.unobserve(viewport);viewport=nextViewport;if(viewport)watch?.observe(viewport);}
  const world=scene.getBoundingClientRect();
  const frame=assemblySpiritLensFrame(world,actor?.getBoundingClientRect(),viewport?.getBoundingClientRect(),scene.offsetHeight);
  if(!frame){clear();return;}
  const next=[frame.x,frame.y,frame.radius].map(n=>n.toFixed(3)).join('/');
  if(next!==geometry){
   geometry=next;
   scene.style.setProperty('--spirit-lens-x',frame.x+'%');
   scene.style.setProperty('--spirit-lens-y',frame.y+'%');
   scene.style.setProperty('--spirit-lens-radius',frame.radius+'px');
  }
  bg.hidden=!url||url===failedUrl;
  if(overlay)overlay.hidden=false;
 }
 function update({enabled,alternate,track}){
  active=Boolean(enabled);
  const next=alternate||'';
  if(next!==url){
   url=next;failedUrl='';
  }
  present(url,active&&url?track:null);
  paint();
 }
 bg.addEventListener('error',()=>{if(bg.getAttribute('src')===url){failedUrl=url;bg.hidden=true;}},{signal});
 signal?.addEventListener('abort',()=>{watch?.disconnect();clear();},{once:true});
 return {update,paint,decorations:overlay};
}
