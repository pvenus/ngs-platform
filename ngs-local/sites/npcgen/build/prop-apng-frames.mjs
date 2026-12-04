/** Turn the existing published APNG into composited frames for the shared background player. */
const pngHeader=Uint8Array.of(137,80,78,71,13,10,26,10);
const fail=()=>Error('PROP_PREVIEW_INVALID');
const maxPixels=30_000_000;
function chunk(type,bytes){
 const out=new Uint8Array(bytes.length+12),v=new DataView(out.buffer);
 v.setUint32(0,bytes.length);
 for(let i=0;i<4;i++)out[i+4]=type.charCodeAt(i);
 out.set(bytes,8);
 let crc=0xffffffff;
 for(let i=4;i<out.length-4;i++){
  crc^=out[i];for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
 }
 v.setUint32(out.length-4,(crc^0xffffffff)>>>0);return out;
}
export function propFramePackets(bytes,{width,height,frameCount}){
 if(!(bytes instanceof Uint8Array)||!pngHeader.every((b,i)=>bytes[i]===b)||
    ![width,height,frameCount].every(n=>Number.isSafeInteger(n)&&n>0)||width*height*frameCount>maxPixels)throw fail();
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),frames=[],globals=[];
 let header,anim=false,ended=false,active,hasImage=false,seq=0;
 for(let p=8;p+12<=bytes.length;){
  const length=view.getUint32(p),end=p+length+12;
  if(end>bytes.length)throw fail();
  const type=String.fromCharCode(...bytes.subarray(p+4,p+8)),a=p+8;
  const part=bytes.subarray(a,end-4);
  if(type==='IHDR'){
   if(p!==8||length!==13||view.getUint32(a)!==width||view.getUint32(a+4)!==height)throw fail();
   header=part;
  }else if(!header)throw fail();
  else if(type==='acTL'){
   if(anim||hasImage||length!==8||view.getUint32(a)!==frameCount)throw fail();anim=true;
  }else if(type==='fcTL'){
   if(!anim||length!==26||view.getUint32(a)!==seq++||(active&&!active.parts.length)||frames.length>=frameCount)throw fail();
   const [w,h,x,y]=[4,8,12,16].map(o=>view.getUint32(a+o));
   const dispose=part[24],blend=part[25];
   if(!w||!h||x+w>width||y+h>height||dispose>2||blend>1)throw fail();
   active={w,h,x,y,dispose,blend,parts:[]};frames.push(active);
  }else if(type==='IDAT'){
   hasImage=true;
   if(active){
    if(frames.length!==1||active.x||active.y||active.w!==width||active.h!==height)throw fail();
    active.parts.push(part);
   }
  }else if(type==='fdAT'){
   if(!active||!hasImage||length<5||view.getUint32(a)!==seq++)throw fail();
   active.parts.push(part.subarray(4));
  }else if(type==='IEND'){
   if(length||end!==bytes.length)throw fail();ended=true;break;
  }else if(!hasImage&&['PLTE','tRNS','gAMA','cHRM','sRGB','iCCP','sBIT'].includes(type)){
   globals.push(bytes.subarray(p,end));
  }
  p=end;
 }
 if(!header||!anim||!hasImage||!ended||frames.length!==frameCount||!active?.parts.length)throw fail();
 return frames.map(({parts,...f})=>{
  const h=header.slice(),v=new DataView(h.buffer);v.setUint32(0,f.w);v.setUint32(4,f.h);
  return {...f,png:new Blob([pngHeader,chunk('IHDR',h),...globals,...parts.map(p=>chunk('IDAT',p)),chunk('IEND',new Uint8Array())],{type:'image/png'})};
 });
}
export async function decodePropFrames(bytes,geometry,{signal,document}){
 const packets=propFramePackets(bytes,geometry),frames=[];
 const stage=document.createElement('canvas');stage.width=geometry.width;stage.height=geometry.height;
 const ctx=stage.getContext('2d',{alpha:true});if(!ctx)throw fail();
 const clear=()=>{for(const frame of frames)frame.close();};
 signal.throwIfAborted();
 try{
  for(const f of packets){
   signal.throwIfAborted();
   const restore=f.dispose===2?ctx.getImageData(f.x,f.y,f.w,f.h):null;
   const part=await createImageBitmap(f.png);
   try{
    signal.throwIfAborted();
    if(f.blend===0)ctx.clearRect(f.x,f.y,f.w,f.h);
    ctx.drawImage(part,f.x,f.y);
   }finally{part.close();}
   frames.push(await createImageBitmap(stage));
   signal.throwIfAborted();
   if(restore)ctx.putImageData(restore,f.x,f.y);
   else if(f.dispose===1)ctx.clearRect(f.x,f.y,f.w,f.h);
  }
 }catch(error){clear();throw error;}
 signal.addEventListener('abort',clear,{once:true});return frames;
}
