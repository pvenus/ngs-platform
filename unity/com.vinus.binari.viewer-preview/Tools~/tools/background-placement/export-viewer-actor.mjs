import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const directions=['n','ne','e','se','s','sw','w','nw'];
const sha=/^[a-f0-9]{64}$/u;
const getFrameTrack=(rows,folder)=>rows.find(r=>Array.isArray(r.frames)&&
 r.frameFolders?.some(pin=>pin?.folderPath===folder));
const validId=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u;
export function viewerMovementClips(settings,data){
 if(data?.npc?.id!==settings?.npcId||!Array.isArray(settings?.motions))return [];
 const rows=[];
 for(const a of [...(data.animationCatalog??[]).flatMap(x=>x.frameSets??[]),...(data.frameSets??[])])
  for(const row of a.directions??[])rows.push(row);
 for(const a of data.spriteAnimations??[])
  for(const d of a.directions??[])
   for(const art of Object.values(d.artifacts??{}))rows.push({...art,direction:d.direction});
 const result=[];
 for(const kind of ['walk','run']){
  const item=settings.motions.find(m=>m.key?.toLowerCase()===kind);
  if(!item)continue;
  for(const direction of directions){
   const lane=[item.variants?.pixel,item.variants?.quarter,item.slots];
   for(const slots of lane){
    const folder=slots?.[direction]?.folderPath;
    if(typeof folder!=='string')continue;
    const track=getFrameTrack(rows.filter(row=>row.direction===direction),folder);
    if(!track||track.frames.length===0||track.frames.length>256)continue;
    const layer=track.frameFolders.find(p=>p.folderPath===folder)?.layer;
    const urls=track.frames.map(frame=>frame?.url??frame?.[layer+'Url']);
    if(urls.some(u=>typeof u!=='string'))continue;
    result.push({motion:kind,direction,urls});break;
   }
  }
 }
 return result;
}

export async function exportViewerActor({read,directory,projectId='binari'}){
 const query=extra=>new URLSearchParams({projectId,...extra});
 const {actors}=await (await read('/api/actor-workspace',query())).json();
 const all=Array.isArray(actors)?actors:[];
 const exact=all.filter(a=>a.settings?.name?.trim()==='서진');
 const nearest=all.filter(a=>/^서진(?:\b|\s|[·])/u.test(a.settings?.name??''));
 const actor=exact.length===1?exact[0]:nearest.length===1?nearest[0]:null;
 const npcId=actor?.settings?.npcId;
 if(!validId.test(npcId??''))return 0;
 const data=await (await read('/api/npc-workspace',query({npcId}))).json();
 const clips=viewerMovementClips(actor.settings,data);
 if(!clips.length)return 0;
 const assets=new Map();
 for(const clip of clips)
  for(const u of clip.urls){
   const url=new URL(u,'http://127.0.0.1:5281');
   const pin=url.searchParams.get('sha256');
   if(!u.startsWith('/api/npc-workspace?')||url.origin!=='http://127.0.0.1:5281'||
     url.pathname!=='/api/npc-workspace'||url.searchParams.get('projectId')!==projectId||url.searchParams.get('npcId')!==npcId||
     !url.searchParams.get('media')||!sha.test(pin??'')||[...url.searchParams.keys()].length!==4)
    throw Error('VIEWER_ACTOR_FRAME_REFERENCE_INVALID');
   assets.set(pin,url);
  }
 if(assets.size>2048)throw Error('VIEWER_ACTOR_FRAME_LIMIT');
 const folder=join(directory,'ActorFrames');
 await mkdir(folder);
 const jobs=[...assets];let next=0,used=0;
 const workers=Array.from({length:Math.min(6,jobs.length)},async()=>{
  for(let i;(i=next++)<jobs.length;){
   const [pin,url]=jobs[i],reply=await read(url.pathname,url.searchParams);
   const size=Number(reply.headers.get('content-length'));
   if(size>16*1024*1024)throw Error('VIEWER_ACTOR_FRAME_LIMIT');
   const bytes=Buffer.from(await reply.arrayBuffer());used+=bytes.length;
   if(bytes.length<24||bytes.length>16*1024*1024||used>256*1024*1024||
      bytes.readUInt32BE(0)!==0x89504e47||createHash('sha256').update(bytes).digest('hex')!==pin)
    throw Error('VIEWER_ACTOR_FRAME_HASH_MISMATCH');
   await writeFile(join(folder,pin+'.png'),bytes,{flag:'wx'});
  }
 });
 const settled=await Promise.allSettled(workers);
 const failure=settled.find(x=>x.status==='rejected');
 if(failure)throw failure.reason;
 await writeFile(join(directory,'ViewerActor.json'),JSON.stringify({clips:clips.map(({motion,direction,urls})=>({
  motion,direction,frames:urls.map(u=>({path:'ActorFrames/'+new URL(u,'http://127.0.0.1:5281').searchParams.get('sha256')+'.png'}))
 }))})+'\n',{flag:'wx'});
 return clips.length;
}
