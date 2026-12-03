import {sha256Hex} from './browser-sha256.mjs';
import {validTitlePublication} from './title-contract.mjs';
const enc=new TextEncoder(), maximum=160*1024*1024;
const hexid=id=>id.slice(-32);
export const titleUnityFileNames={
 meta:'title.json',source:'published-title.json',sequence:'Frames/Loop/sequence.json',logo:'Art/Logo.png',audio:'Art/Bgm.wav',
 button:action=>'Art/'+action+'.png',effect:action=>'Art/'+action+'.wav',frame:index=>'Frames/Loop/'+String(index).padStart(4,'0')+'.png',
};
export const titleUrls={
 ui:({id,sha256})=>'/api/ui-workspace?'+new URLSearchParams({projectId:'binari',id,sha256}),
 audio:({id,sha256})=>'/api/audio-workspace?'+new URLSearchParams({projectId:'binari',id,sha256}),
 effect:({id,sha256})=>'/api/audio-workspace?'+new URLSearchParams({projectId:'binari',kind:'effect',id,sha256}),
 sequence:id=>'/api/cinematic-workspace?'+new URLSearchParams({projectId:'binari',sequence:id,pin:'1'}),
 frame:(id,index)=>'/api/cinematic-workspace?'+new URLSearchParams({projectId:'binari',sequence:id,frame:index}),
};
export function unityTitleMeta(row,fps){
 if(!validTitlePublication(row,row?.id)||![16,24].includes(fps))throw Error('TITLE_PACKAGE_INVALID');
 const m=row.content, paths=titleUnityFileNames,{sequence,...presentation}=m.background;
 return {schemaVersion:'ngs.unity-title.v1',id:'title-'+hexid(row.id),displayName:m.displayName,
  logoPng:m.logo?paths.logo:'',background:{...presentation,loopFolder:'Frames/Loop',fps,loopTurnSeconds:0},
  bgm:m.bgm?{file:paths.audio,volume:m.bgm.volume,loopMode:m.bgm.loopMode}:null,
  buttons:m.buttons.map(b=>({action:b.action,text:b.text,png:b.asset?paths.button(b.action):'',typography:b.typography,...(b.sound?{sound:{file:paths.effect(b.action),volume:b.sound.volume}}:{})})),
  titleTypography:m.titleTypography,opening:m.opening,closing:m.closing,layout:m.layout,nextScene:''};
}
const crcTable=Uint32Array.from({length:256},(_,v)=>{
 for(let i=0;i<8;i++)v=v&1?0xedb88320^(v>>>1):v>>>1;
 return v>>>0;
});
function crc32(bytes){
 let crc=0xffffffff;
 for(let i=0;i<bytes.length;i++)crc=crcTable[(crc^bytes[i])&255]^(crc>>>8);
 return (crc^0xffffffff)>>>0;
}
/** Small fixed-contract, uncompressed ZIP. No dynamic library or filesystem writes in the browser. */
export function zipTitleEntries(entries){
 if(entries.length>106||new Set(entries.map(e=>e.path)).size!==entries.length)throw Error('TITLE_PACKAGE_INVALID');
 const local=[],central=[];let offset=0,centralBytes=0;
 for(const {path,bytes} of entries){
  if(!/^(?:Art\/(?:Logo\.png|Bgm\.wav|(?:enter|quit)\.(?:png|wav))|Frames\/Loop\/(?:[0-9]{4}\.png|sequence\.json)|title\.json|package\.json|published-title\.json)$/u.test(path)||
     !(bytes instanceof Uint8Array)||bytes.length===0||offset+bytes.length>maximum)throw Error('TITLE_PACKAGE_LIMIT');
  const name=enc.encode(path),l=new Uint8Array(30+name.length),c=new Uint8Array(46+name.length);
  const ld=new DataView(l.buffer),cd=new DataView(c.buffer),crc=crc32(bytes),size=bytes.length;
  const write16=(dv,o,n)=>dv.setUint16(o,n,true),write32=(dv,o,n)=>dv.setUint32(o,n,true);
  write32(ld,0,0x04034b50);write16(ld,4,20);write16(ld,12,33);write32(ld,14,crc);write32(ld,18,size);write32(ld,22,size);
  write16(ld,26,name.length);l.set(name,30);
  write32(cd,0,0x02014b50);write16(cd,4,20);write16(cd,6,20);write16(cd,14,33);
  write32(cd,16,crc);write32(cd,20,size);write32(cd,24,size);write16(cd,28,name.length);write32(cd,42,offset);c.set(name,46);
  local.push(l,bytes);central.push(c);offset+=l.length+size;centralBytes+=c.length;
 }
 const end=new Uint8Array(22),view=new DataView(end.buffer);
 view.setUint32(0,0x06054b50,true);view.setUint16(8,entries.length,true);view.setUint16(10,entries.length,true);
 view.setUint32(12,centralBytes,true);view.setUint32(16,offset,true);
 return new Blob([...local,...central,end],{type:'application/zip'});
}
export async function downloadTitlePackage(row,{request,read,progress=()=>{},signal}){
 if(!validTitlePublication(row,row?.id))throw Error('TITLE_PACKAGE_INVALID');
 const art=row.content,paths=titleUnityFileNames,id=art.background.sequence.id;
 const result=await request(titleUrls.sequence(id));
 const sequence=result?.sequence;
 if(typeof result?.manifest!=='string'||await sha256Hex(enc.encode(result.manifest))!==art.background.sequence.sha256||
    result.sha256!==art.background.sequence.sha256||sequence?.officialRequestId!==id||!(sequence.masterFps===24||sequence.masterFps===16&&sequence.frameCount===81)||
    !Array.isArray(sequence.frames)||sequence.frames.length!==sequence.frameCount||sequence.frameCount<1||sequence.frameCount>96)
  throw Error('TITLE_SEQUENCE_PIN_CHANGED');
 const json=(path,value)=>({path,bytes:enc.encode(JSON.stringify(value,null,2)+'\n')});
 const descriptors=[...sequence.frames.map((f,i)=>({path:paths.frame(i),url:titleUrls.frame(id,i),sha:f.sha256,expected:f.bytes})),
  ...(art.logo?[{path:paths.logo,url:titleUrls.ui(art.logo),sha:art.logo.sha256}]:[]),
  ...(art.bgm?[{path:paths.audio,url:titleUrls.audio(art.bgm.asset),sha:art.bgm.asset.sha256}]:[]),
  ...art.buttons.filter(x=>x.asset).map(b=>({path:paths.button(b.action),url:titleUrls.ui(b.asset),sha:b.asset.sha256})),
  ...art.buttons.filter(x=>x.sound).map(b=>({path:paths.effect(b.action),url:titleUrls.effect(b.sound.asset),sha:b.sound.asset.sha256}))];
 const entries=[json(paths.meta,unityTitleMeta(row,sequence.masterFps)),json(paths.source,row),
  {path:paths.sequence,bytes:enc.encode('{"sequence":'+result.manifest+'}')}];
 let cursor=0,done=0,downloaded=0;
 const source=Array(descriptors.length);
 await Promise.all(Array.from({length:Math.min(descriptors.length,3)},async()=>{
  while(cursor<descriptors.length){
   const i=cursor++,entry=descriptors[i];
   signal?.throwIfAborted();
   const data=await read(entry.url,entry.expected??24*1024*1024);
   downloaded+=data.length;
   if(downloaded>maximum||entry.expected!==undefined&&data.length!==entry.expected||await sha256Hex(data)!==entry.sha)
    throw Error('TITLE_PACKAGE_MEDIA_PIN_CHANGED');
   source[i]={path:entry.path,bytes:data,sha256:entry.sha};
   progress(++done,descriptors.length);
  }
 }));
 entries.push(...source);
 const index=await Promise.all(entries.map(async e=>({path:e.path,bytes:e.bytes.length,sha256:e.sha256??await sha256Hex(e.bytes)})));
 entries.push(json('package.json',{schemaVersion:'ngs.title-package.v1',publicationId:row.id,revision:row.revision,files:index}));
 return {name:'ngs-title-'+hexid(row.id)+'-r'+row.revision+'.zip',blob:zipTitleEntries(entries)};
}
