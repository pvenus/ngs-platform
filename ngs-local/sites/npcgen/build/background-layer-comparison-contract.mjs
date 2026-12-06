import {validLayerPin} from './background-layer-request-contract.mjs';
const key=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,35}$/u.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const length=(v,max)=>Number.isSafeInteger(v)&&v>0&&v<=max;
const offset=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<max;
const unit=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const bands=new Set(['far','middle','near']);
export function validBackgroundLayerComparison(set){
 const c=set?.decomposition;
 if(c?.schemaVersion!=='ngs.background-layer-decomposition.v1'||!length(c.width,4096)||!length(c.height,4096)||
   c.width*c.height>9_000_000||!Array.isArray(c.parts)||!length(c.parts.length,48)||
   !sha(c.sourceSha256)||c.sourceSha256!==set.assets?.[0]?.sha256||set.reference!=null&&(!validLayerPin(set.reference)||c.sourceSha256!==set.reference.sha256)||
   !Array.isArray(set.layers)||!Array.isArray(set.assets)||set.layers.length!==c.parts.length||set.assets.length!==c.parts.length+1)return false;
 const seen=new Set();
 return c.parts.every((p,i)=>{
  const l=set.layers[i], a=set.assets[i+1], ok=key(p?.id)&&!seen.has(p.id)&&p.id===l?.id&&p.id===a?.id&&p.order===i&&
   typeof p.meaning==='string'&&p.meaning===p.meaning.trim()&&p.meaning.length>0&&p.meaning.length<=120&&
   bands.has(p.band)&&p.band===l.role&&p.band===a.role&&unit(p.depth)&&unit(p.softness)&&unit(p.shade)&&
   offset(p.x,c.width)&&offset(p.y,c.height)&&length(p.width,c.width-p.x)&&length(p.height,c.height-p.y);
  if(ok)seen.add(p.id);
  return ok;
 });
}
