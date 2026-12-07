/** Private in-process transport. Every data operation delegates to the hosted replica core. */
import {createObjectReplica} from './object-replica.mjs';
import {parseWholeFileHeaders,wholeFileError} from './replica-whole-file-wire.mjs';

const json=(value,status=200)=>Response.json(value,{status});
const versioned=new Set(['background-list','background-head','background-get']);
const api=new Set([...versioned,'checkpoint','backgroundCatalogVersions','call','list','head','get','progress','audioIndex','cache-version','cache-read','cache-store','verified-png']);
const info=o=>({size:o.size,etag:o.etag,customMetadata:o.customMetadata??{}});
function permitted(r,env){
 const cap=r.headers.get('x-ngs-internal');
 return typeof cap==='string'&&cap.length===64&&cap===env.NGS_INTERNAL&&
  !r.headers.has('Origin')&&!r.headers.has('Sec-Fetch-Site');
}
export default {async fetch(r,env){
 if(!permitted(r,env)||r.method!=='POST')return new Response(null,{status:403});
 const url=new URL(r.url);
 if(url.search||!['/call','/raw'].includes(url.pathname))return new Response(null,{status:404});
 const replica=createObjectReplica({db:env.DB,bucket:env.BUCKET,fixedLengthStream:n=>new FixedLengthStream(n),cacheOrigin:url.origin});
 if(url.pathname==='/raw'){
  try{
   const args=parseWholeFileHeaders(name=>r.headers.get(name));
   const stream=r.body??new ReadableStream({start:c=>c.close()});
   return json(await replica.receiveWholeFile(args,stream));
  }catch(e){const result=wholeFileError(e);return json({error:result.error},result.status);}
 }
 try{
  const value=await r.json(),op=value?.op,args=value?.args;
  if(!api.has(op)||!Array.isArray(args)||args.length>3)return json({error:'NGS_MINIFLARE_INVALID'},400);
  if(op==='verified-png'){
   const bytes=await replica.readVerifiedPng(...args);
   return bytes===undefined?new Response(null,{status:204}):bytes===null?new Response(null,{status:404}):
    new Response(bytes,{headers:{'Content-Type':'image/png','Content-Length':String(bytes.byteLength)}});
  }
  let reader=replica,action=op;
  if(versioned.has(op)){
   const version=args.shift();
   if(!Number.isSafeInteger(version)||version<0)return json({error:'NGS_MINIFLARE_INVALID'},400);
   reader=replica.atVersion(version);action=op.slice('background-'.length);
  }
  if(action==='get'){
   const o=await reader.get(...args);
   return o?new Response(o.body,{headers:{'x-ngs-storage-meta':JSON.stringify(info(o))}}):new Response(null,{status:404});
  }
  if(action==='head'){
   const o=await reader.head(...args);return json({value:o?info(o):null});
  }
  if(op.startsWith('cache-')){
   const member={version:'version',read:'read',store:'store'}[op.slice(6)];
   return json({value:(await replica.npcCache[member](...args))??null});
  }
  return json({value:(await reader[action](...args))??null});
 }catch(e){
  const status=Number.isInteger(e?.status)&&e.status>=400&&e.status<500?e.status:503;
  return json({error:status<500&&/^[A-Z0-9_]+$/.test(e.message)?e.message:'NGS_MINIFLARE_UNAVAILABLE'},status);
 }
}};
