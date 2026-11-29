/** Shared frame loading and presentation. Callers own clocks, controls and source selection. */
export async function decodeFrame(image,src,{signal}={}){
 signal?.throwIfAborted();
 image.src=src;
 await image.decode();
 signal?.throwIfAborted();
 return image;
}

/** Decode with bounded in-flight work. Never publish a partially decoded sequence. */
export async function loadDecodedFrames(urls,{signal,parallel=4,createImage=()=>new Image()}={}){
 if(!Number.isSafeInteger(parallel)||parallel<1||parallel>16)throw new RangeError('NGS_FRAME_PARALLEL_INVALID');
 const result=new Array(urls.length);let cursor=0,failed=false;
 await Promise.all(Array.from({length:Math.min(parallel,urls.length)},async()=>{
  try{
   while(!failed&&cursor<urls.length){
    signal?.throwIfAborted();
    const index=cursor++;
    result[index]=await decodeFrame(createImage(),urls[index],{signal});
   }
  }catch(error){failed=true;throw error;}
 }));
 return result;
}

/** Decode in a hidden layer; one synchronous commit replaces the currently painted image. */
export function createImageFramePresenter(images){
 if(images.length!==2)throw new RangeError('NGS_FRAME_BUFFER_INVALID');
 let front=-1,revision=0;
 return {
  get ready(){return front>=0;},
  async stage(src){
   const id=++revision;
   if(!src)return null;
   if(front>=0&&images[front].getAttribute('src')===src)return ()=>id===revision;
   const back=front===0?1:0,image=images[back];
   try{await decodeFrame(image,src);}catch{return null;}
   return ()=>{
    if(id!==revision)return false;
    if(front>=0)images[front].dataset.presented='false';
    image.dataset.presented='true';front=back;
    return true;
   };
  },
 };
}

/** A decoded canvas source replaces the entire old surface in one paint, including alpha. */
export function presentDecodedFrame(context,image,...geometry){
 if(!context||!image)return false;
 const prior=context.globalCompositeOperation;
 context.globalCompositeOperation='copy';
 try{context.drawImage(image,...geometry);return true;}
 finally{context.globalCompositeOperation=prior??'source-over';}
}
