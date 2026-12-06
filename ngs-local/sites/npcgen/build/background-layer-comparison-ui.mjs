// Painted sets use three full canvases. Old cropped-pixel results keep their own manifest.
export function paintedLayerComparison(set){
 const bands=['far','middle','near'],width=2560,height=1440;
 if(set?.decomposition||set?.depthGroup||set?.aspectRatio||set?.layers?.length!==3||set?.assets?.length!==4||
    set.assets[0]?.role!=='original'||!bands.every((b,i)=>set.layers[i]?.id===b&&set.layers[i]?.role===b&&
     set.assets[i+1]?.id===b&&set.assets[i+1]?.role===b))return null;
 return {width,height,parts:bands.map((band,i)=>({band,meaning:set.layers[i].direction,depth:i/2,x:0,y:0,width,height}))};
}
export function appendBackgroundLayerComparison({owner,set,assetUrl,signal}){
 const painted=paintedLayerComparison(set), manifest=set.decomposition??painted;
 if(!manifest)return;
 const create=(type,txt)=>{const e=document.createElement(type);if(txt)e.textContent=txt;return e;};
 const section=create('section'), controls=create('div'), stage=create('div'), status=create('p');
 const preview=create('img'), canvas=create('canvas');
 section.className='prop-surface background-layer-comparison';
 controls.className='background-layer-comparison-controls';
 status.setAttribute('role','status');
 canvas.width=manifest.width;canvas.height=manifest.height;
 stage.className='background-layer-comparison-stage';stage.style.aspectRatio=manifest.width+'/'+manifest.height;
 preview.alt='배경 원본';preview.src=assetUrl(set.assets[0].sha256);stage.append(preview,canvas);
 let active='original', epoch=0, assets;
 const buttons=[];
 const switchMode=async mode=>{
  active=mode;const token=++epoch;
  for(const [id,b] of buttons)b.setAttribute('aria-pressed',String(mode===id));
  preview.hidden=mode!=='original';canvas.hidden=mode==='original';
  if(mode==='original'){status.textContent='원본 · 동일 카메라와 배율';return;}
  const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);
  status.textContent='레이어를 불러오는 중';
  try {
   assets??=Promise.all(manifest.parts.map((_,i)=>new Promise((resolve,reject)=>{
    const image=create('img');image.onload=()=>resolve(image);image.onerror=reject;image.src=assetUrl(set.assets[i+1].sha256);
   }))).catch(error=>{assets=null;throw error;});
   const images=await assets;
   if(epoch!==token||signal.aborted)return;
   // Keep raw recomposition as a separate mode. Source pixels and blend masks remain unchanged.
   for(const [i,p] of manifest.parts.entries()){
    const image=images[i];
    if(image.naturalWidth!==p.width||image.naturalHeight!==p.height)throw Error('BACKGROUND_LAYER_DIMENSIONS_MISMATCH');
    if(active==='graded'&&p.shade){
     const shade=create('canvas');shade.width=p.width;shade.height=p.height;
     const layer=shade.getContext('2d');layer.drawImage(image,0,0);
     layer.globalCompositeOperation='source-atop';layer.fillStyle='rgba(0,0,0,'+p.shade*.35+')';layer.fillRect(0,0,p.width,p.height);
     ctx.drawImage(shade,p.x,p.y);
    }else{
     const offset=mode==='move'?(i===1?-12:i===2?-36:0):0;
     ctx.drawImage(image,p.x+offset,p.y);
    }
   }
   status.textContent=active==='move'?'이동 검수 · 중경과 근경을 옆으로 움직여 가림 뒤를 확인합니다.':active==='graded'?'거리별 근경 음영 · 원경 붓결 효과는 아직 적용하지 않습니다.':'재합성 · 원본 위치와 순서, 거리 효과 없음';
  }catch{if(epoch===token&&!signal.aborted){ctx.clearRect(0,0,canvas.width,canvas.height);status.textContent='분리 레이어를 확인하지 못했습니다.';}}
 };
 for(const [mode,label] of [['original','원본'],['stack','재합성'],painted?['move','이동 검수']:['graded','근경 음영']]){
  const b=create('button',label);b.type='button';b.className='prop-control';b.addEventListener('click',()=>void switchMode(mode),{signal});buttons.push([mode,b]);controls.append(b);
 }
 const parts=create('details'), summary=create('summary','분리한 요소와 깊이');parts.append(summary);
 const list=create('ol'),label={far:'원경',middle:'중경',near:'근경'};
 for(const p of manifest.parts)list.append(create('li',p.meaning+' · '+label[p.band]+' · 깊이 '+p.depth.toFixed(2)));parts.append(list);
 section.append(controls,stage,status,parts);owner.append(section);void switchMode('original');
}
