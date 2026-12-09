export const npcSpriteType='npc.animation.spritesheet';
export const npcSpriteUpscaleType='npc.animation.spritesheet.upscale';
export const npcSpriteUpscaleSchema='ngs.npc-animation-spritesheet-upscale';
export const npcSpriteSchema='ngs.npc-animation-spritesheet.v1';
export const npcSpriteResultSchema='ngs.npc-animation-spritesheet-result.v1';
export const npcSpriteId=/^request\.official\.[a-f0-9]{64}$/u;
export const npcSpritePortrait=/^(?:standard-(?:idle|combat)|named-[a-z0-9][a-z0-9_-]{0,47})$/u;
export const npcSpriteV2vItem=/^animation\.[a-f0-9]{64}$/u;
export const npcSpriteV2vPortrait=/^(?:standard-(?:representative|idle|combat)|named-[a-z0-9][a-z0-9_-]{0,47})$/u;
export const spriteMotionPromptByteLimit=2000;
export const npcSpriteFps=16;
export const npcSpriteMaxEdge=1024;
export const npcSpriteNativeFrameCount=16;
export const npcSpriteFrameIndex=/^(?:[0-9]|1[0-5])$/u;
export const validNpcSpriteSourceSize=(width,height)=>[width,height].every(value=>Number.isSafeInteger(value)&&value>=4&&value<=4096)&&width*height<=8388608;
export const npcSpriteVariants=Object.freeze(['quarter','pixel']);
export const npcSpriteDirections=Object.freeze(['n','ne','e','se','s','sw','w','nw']);
const baseFields=['schemaVersion','projectId','npcId','name','portraitName'];
const fields=[...baseFields,'variants','motionPrompt'],v2vFields=[...baseFields,'v2vItemId'];
const hash=/^[a-f0-9]{64}$/u;
const npcId=/^(?:npc|character)\.[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/u;
const matches=(value,pattern)=>typeof value==='string'&&!/[\r\n]/u.test(value)&&pattern.test(value);
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=(value,max)=>typeof value==='string'&&value.isWellFormed()&&value===value.trim()&&value.length>0&&value.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(value);

export function validNpcSpriteRequest(payload){
 if(!plain(payload)||payload.schemaVersion!==npcSpriteSchema||payload.projectId!=='binari'||!matches(payload.npcId,npcId)||
    !text(payload.name,90)||/[\t\r\n]/u.test(payload.name))return false;
 const selected=Object.hasOwn(payload,'selectedDirection');
 if(selected&&(!npcSpriteDirections.includes(payload.selectedDirection)||!matches(payload.replaceItemId,npcSpriteId)||
    !Array.isArray(payload.expectedFrameSha256)||payload.expectedFrameSha256.length<1||payload.expectedFrameSha256.length>16||
    payload.expectedFrameSha256.some(h=>!matches(h,hash))||(payload.v2vItemId===undefined&&payload.variants?.length!==1)))return false;
 const matchesFields=keys=>Object.keys(payload).length===keys.length+(selected?3:0)&&[...keys,...(selected?['selectedDirection','replaceItemId','expectedFrameSha256']:[])].every(key=>Object.hasOwn(payload,key));
 if(Object.hasOwn(payload,'v2vItemId'))
  return matchesFields(Object.hasOwn(payload,'v2vFrameCount')?[...v2vFields,'v2vFrameCount']:v2vFields)&&
   (!Object.hasOwn(payload,'v2vFrameCount')||[9,12,16].includes(payload.v2vFrameCount))&&matches(payload.v2vItemId,npcSpriteV2vItem)&&matches(payload.portraitName,npcSpriteV2vPortrait);
 return matchesFields(fields)&&matches(payload.portraitName,npcSpritePortrait)&&text(payload.motionPrompt,1000)&&
  new TextEncoder().encode(payload.motionPrompt).length<=spriteMotionPromptByteLimit&&
  Array.isArray(payload.variants)&&payload.variants.length>=1&&payload.variants.length<=2&&
  new Set(payload.variants).size===payload.variants.length&&payload.variants.every(value=>npcSpriteVariants.includes(value));
}

export function validNpcSpriteUpscaleRequest(p){
 const fields=['schemaVersion','projectId','npcId','name','sourceItemId','direction','sourceVariant','sourceFrameSha256'];
 return plain(p)&&Object.keys(p).length===fields.length&&fields.every(k=>Object.hasOwn(p,k))&&
  p.schemaVersion===npcSpriteUpscaleSchema&&p.projectId==='binari'&&matches(p.npcId,npcId)&&text(p.name,90)&&
  !/[\t\r\n\u2028\u2029]/u.test(p.name)&&matches(p.sourceItemId,npcSpriteId)&&npcSpriteDirections.includes(p.direction)&&
  p.sourceVariant==='quarter'&&Array.isArray(p.sourceFrameSha256)&&p.sourceFrameSha256.length===16&&
  p.sourceFrameSha256.every(x=>matches(x,hash));
}
export function validNpcSpriteUpscaleSource(p,direction){
 return plain(p)&&Object.keys(p).length===4&&matches(p.itemId,npcSpriteId)&&p.direction===direction&&
  p.variant==='quarter'&&matches(p.manifestSha256,hash);
}

const v2vGrid={9:[3,3,341],12:[4,3,295],16:[4,4,256]};
export function npcSpriteV2vAtlas(count,scale=1){
 const [columns,rows,edge]=v2vGrid[count]??[];
 return edge?[columns*edge*scale,rows*edge*scale]:[];
}
const matchesAtlas=(w,h,count,scale)=>{const [expectedW,expectedH]=npcSpriteV2vAtlas(count,scale);return expectedW!==undefined&&w===expectedW&&h===expectedH;};
const validEditionAtlas=(value,count,scale)=>matchesAtlas(value?.sourceWidth,value?.sourceHeight,count,scale)||
 (value?.sourceWidth===1024*scale&&value?.sourceHeight===1024*scale);

const validEdit=value=>plain(value)&&Number.isSafeInteger(value.revision)&&value.revision>=2&&matches(value.officialRequestId,npcSpriteId);
export function validNpcSpriteFrameGeometry(value){
 const edited=Object.hasOwn(value,'sequenceEdit');
 // Sequence edits that keep every cell don't store a separate source count.
 const count=edited&&Object.hasOwn(value,'sourceFrameCount')?value.sourceFrameCount:value.frameCount;
 if(edited&&(!validEdit(value.sequenceEdit)||!Number.isSafeInteger(value.frameCount)||value.frameCount<1||value.frameCount>count))return false;
 if(value.upscaleFactor===4||value.upscaleFactor===2)
  return count===16&&value.columns===4&&value.rows===4&&[value.width,value.height].every(n=>Number.isSafeInteger(n)&&n>=4&&n<=npcSpriteMaxEdge&&n%4===0)&&
   value.width*value.height<=8388608&&validNpcSpriteSourceSize(value.sourceWidth,value.sourceHeight)&&
   value.width*value.columns===value.sourceWidth*value.upscaleFactor&&value.height*value.rows===value.sourceHeight*value.upscaleFactor;
 const grid=v2vGrid[count];
 if(grid&&value.upscaleFactor===undefined&&value.columns===grid[0]&&value.rows===grid[1]){
  for(const scale of [1,2]){
   const edge=grid[2]*scale;
   if(matchesAtlas(value.sourceWidth,value.sourceHeight,count,scale)&&value.width===edge&&value.height===edge)return true;
  }
  if([1024,2048].includes(value.sourceWidth)&&value.sourceHeight===value.sourceWidth){
   // Older published rectangular and padded square frames remain readable.
   const width=Math.floor(value.sourceWidth/grid[0]),height=Math.floor(value.sourceWidth/grid[1]);
   if((value.width===width&&value.height===height)||(value.width===Math.max(width,height)&&value.height===value.width))return true;
  }
 }
 return (value.width===448&&value.rows===3&&((value.height===352&&value.columns===3&&count===9)||(value.height===448&&value.columns===4&&count===12)))||
  (count===npcSpriteNativeFrameCount&&value.columns===4&&value.rows===4&&validNpcSpriteSourceSize(value.sourceWidth,value.sourceHeight)&&
   value.width===Math.floor(value.sourceWidth/4)&&value.height===Math.floor(value.sourceHeight/4));
}

export const npcSpriteScaleTiers=Object.freeze([1,2,4,8]);
export const npcSpriteScaleMediaLimit=17*1024*1024;
export function validNpcSpriteScaleArtifact(value){
 if(!plain(value)||value.columns!==4||value.rows!==4||value.frameCount!==16||
    value.sourceWidth!==1024||value.sourceHeight!==1024||
    !Array.isArray(value.scaleLevels)||value.scaleLevels.length!==npcSpriteScaleTiers.length)return false;
 const validFile=(file,limit)=>plain(file)&&matches(file.sha256,hash)&&
   Number.isSafeInteger(file.bytes)&&file.bytes>=24&&file.bytes<=limit;
 return value.scaleLevels.every((level,k)=>plain(level)&&level.scale===npcSpriteScaleTiers[k]&&
   level.width===256*level.scale&&level.height===256*level.scale&&
   validFile(level.preview,8*1024*1024)&&Array.isArray(level.frames)&&level.frames.length===16&&
   level.frames.every(f=>validFile(f,npcSpriteScaleMediaLimit)));
}

const validSourceSheet=(v,limit=5*1024*1024,count)=>plain(v)&&Object.keys(v).length===4&&
 ((v.width===1024&&v.height===1024)||matchesAtlas(v.width,v.height,count,1))&&
 matches(v.sha256,hash)&&Number.isSafeInteger(v.bytes)&&v.bytes>=57&&v.bytes<=limit;

export function validNpcSpriteArtifact(value,mediaLimit=5*1024*1024){
 if(plain(value)&&Array.isArray(value.frames))return validNpcSpriteFrameGeometry(value)&&
  (!Object.hasOwn(value,'sourceSheet')||validSourceSheet(value.sourceSheet,mediaLimit,value.sourceFrameCount??value.frameCount))&&value.frames.length===value.frameCount&&value.frames.every(f=>
  plain(f)&&matches(f.sha256,hash)&&Number.isSafeInteger(f.bytes)&&f.bytes>=24&&f.bytes<=mediaLimit&&
  (!Object.hasOwn(f,'edit')||validEdit(f.edit)));
 if(!plain(value)||!matches(value.sha256,hash)||!Number.isSafeInteger(value.bytes)||value.bytes<24||value.bytes>Math.min(5*1024*1024,mediaLimit))return false;
 for(const k of ['width','height','columns','rows','frameCount'])if(!Number.isSafeInteger(value[k])||value[k]<1)return false;
 return (value.width===1344&&value.height===1056&&value.columns===3&&value.rows===3&&value.frameCount===9)||
  (value.width===1600&&value.height===1280&&value.columns===5&&value.rows===4&&value.frameCount===20);
}

export function validNpcSpriteResult(row,{npc,key,direction,mediaLimit}){
 if(!plain(row)||row.schemaVersion!==npcSpriteResultSchema||row.officialRequestId!==key||!matches(key,npcSpriteId)||
    row.npcId!==npc||row.fps!==npcSpriteFps||row.direction!==direction||!npcSpriteDirections.includes(direction)||
    typeof row.publishedAt!=='string'||row.publishedAt.length>48||!Number.isFinite(Date.parse(row.publishedAt))||
    !plain(row.artifacts)||!plain(row.reference)||typeof row.reference.referencePath!=='string'||
    !row.reference.referencePath.startsWith('npcs/'+npc+'/assets/portraits/')||!matches(row.reference.sha256,hash)||
    !(row.v2vItemId?row.reference.direction==='center':npcSpriteDirections.includes(row.reference.direction))||!['original','quarter','pixel','sprite-quarter','sprite-pixel'].includes(row.reference.stage)) return false;
 const payload=Object.fromEntries((Object.hasOwn(row,'v2vItemId')?v2vFields:fields).map(field=>[field,row[field]]));payload.schemaVersion=npcSpriteSchema;
 if(Object.hasOwn(row,'v2vFrameCount'))payload.v2vFrameCount=row.v2vFrameCount;
 if(Object.hasOwn(row,'v2vItemId')){
  if(Array.isArray(row.variants)&&row.variants.length===1&&row.variants[0]==='source'){
   const a=row.artifacts.source;
   return validNpcSpriteRequest(payload)&&row.reference.stage==='original'&&Object.keys(row.artifacts).length===1&&
    matches(row.sourceRenderSha256,hash)&&validEditionAtlas(a,row.v2vFrameCount,1)&&
    a?.upscaleFactor===undefined&&(a?.sourceFrameCount??a?.frameCount)===row.v2vFrameCount&&validNpcSpriteArtifact(a,mediaLimit);
  }
  const a=row.artifacts.quarter;
  const isSeparatedOutput=Object.hasOwn(row,'upscaleSource');
  const sheetOk=isSeparatedOutput?
   validNpcSpriteUpscaleSource(row.upscaleSource,direction)&&row.upscaleSource.itemId!==key&&
    a?.upscaleFactor===2&&a.width===1024&&a.height===1024&&a.sourceWidth===2048&&a.sourceHeight===2048&&validNpcSpriteArtifact(a,mediaLimit):
   Object.hasOwn(row,'v2vFrameCount')?
    (a?.sourceFrameCount??a?.frameCount)===row.v2vFrameCount&&validSourceSheet(a?.sourceSheet,mediaLimit,row.v2vFrameCount)&&a?.upscaleFactor===undefined&&validEditionAtlas(a,row.v2vFrameCount,2)&&validNpcSpriteArtifact(a,mediaLimit):
   Object.hasOwn(a??{},'scaleLevels')?validNpcSpriteScaleArtifact(a):
    (a?.upscaleFactor===4||a?.upscaleFactor===undefined&&a?.width===512&&a?.height===512&&a.sourceWidth===2048&&a.sourceHeight===2048)&&validNpcSpriteArtifact(a,mediaLimit);
  return validNpcSpriteRequest(payload)&&row.reference.stage==='original'&&Array.isArray(row.variants)&&row.variants.length===1&&row.variants[0]==='quarter'&&
   Object.keys(row.artifacts).length===1&&sheetOk;
 }
 if(Object.hasOwn(row,'upscaleSource'))return false;
 return validNpcSpriteRequest(payload)&&Object.keys(row.artifacts).length===row.variants.length&&row.variants.every(variant=>
  Object.hasOwn(row.artifacts,variant)&&validNpcSpriteArtifact(row.artifacts[variant],mediaLimit));
}
