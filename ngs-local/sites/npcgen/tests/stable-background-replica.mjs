import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {createLocalProjectPageServer} from '../build/local-project-page-server.mjs';
import {backgroundResultSchema,backgroundPath} from '../build/cinematic-sequence-contract.mjs';
const dir='cinematics/background-archive', index=dir+'/meta/content.json';
const hash=buffer=>createHash('sha256').update(buffer).digest('hex');

test('Local HTTP retains a verified version even on cold start, then promotes complete files and respects deletes',async t=>{
 const store=new Map(),sha=new Map();
 let version=5;
 function key(name){return dir+'/'+sha.get(name)+'/source';}
 function write(name,title,metadata,media){
  const bytes=Buffer.from((name+' artwork').padEnd(64,' ')),id=hash(bytes);
  sha.set(name,id);
  store.set(key(name)+'.png',[media,bytes]);
  const row=Buffer.from(JSON.stringify({schemaVersion:backgroundResultSchema,projectId:'binari',officialRequestId:'request.official.'+id,title,sha256:id,bytes:bytes.length,width:1536,height:1024}));
  store.set(key(name)+'.json',[metadata,row]);
 }
 write('old','기존 배경',1,1);
 write('new','새 배경',4,6);
 function manifest(names){
  const ids=names.map(n=>sha.get(n));
  return Buffer.from(JSON.stringify({schemaVersion:'ngs.background-folder-catalog.v1',itemIds:ids,entries:Object.fromEntries(names.map(n=>[sha.get(n),{sha256:hash(store.get(key(n)+'.json')[1])}]))}));
 }
 const manifests=[[2,manifest(['old'])],[5,manifest(['old','new'])],[9,manifest(['new'])]];
 const bytesAt=(path,at)=>{
  if(path===index)return manifests.findLast(([v])=>v<=at)?.[1];
  if(path.startsWith(key('old'))&&at>=8)return null;
  const row=store.get(path);return row&&row[0]<=at?row[1]:null;
 };
 const reader=at=>{
  const info=path=>{const bytes=bytesAt(path,at);return bytes?{size:bytes.length,etag:hash(bytes),customMetadata:{sha256:hash(bytes)}}:null;};
  return {list:async()=>[],head:async path=>info(path),get:async path=>{
   const m=info(path);const data=bytesAt(path,at);return m?{...m,arrayBuffer:async()=>Uint8Array.from(data).buffer}:null;
  }};
 };
 const replica={...reader(99),checkpoint:async()=>version,backgroundCatalogVersions:async at=>manifests.map(x=>x[0]).filter(v=>v<=at).reverse(),atVersion:reader};
 const server=createLocalProjectPageServer({objectReplica:replica});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port, url=origin+backgroundPath+'?projectId=binari';
 assert.equal((await fetch(url)).status,401);
 const boot=await fetch(origin+'/__npcgen_session'),cookie=boot.headers.get('set-cookie').split(';')[0];
 const request=(suffix='')=>fetch(url+suffix,{headers:{cookie}});
 async function expect(names,pending=false){
  const result=await request();assert.equal(result.status,200);
  const body=await result.json();assert.deepEqual(body.backgrounds.map(x=>x.title).sort(),names.sort());
  assert.equal(body.syncPending,pending||undefined);
 }
 await expect(['기존 배경'],true); // cold: list updated before PNG
 assert.equal((await request('&image='+sha.get('new'))).status,404);
 version=6;
 await expect(['기존 배경','새 배경']);
 assert.equal(await (await request('&image='+sha.get('new'))).text().then(s=>s.trim()),'new artwork');
 version=8; // the old file is tombstoned, newest catalog not committed yet
 await expect(['기존 배경','새 배경'],true);
 assert.equal(await (await request('&image='+sha.get('old'))).text().then(s=>s.trim()),'old artwork');
 version=9;
 await expect(['새 배경']);
 assert.equal((await request('&image='+sha.get('old'))).status,404);
 assert.equal((await request('&image=wrong')).status,400);
});
