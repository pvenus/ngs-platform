import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchWorkspaceRead} from '../build/workspace-read-registry.mjs';
import {assemblyPlaybackPath} from '../build/assembly-playback-read.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const json=x=>Buffer.from(JSON.stringify(x));
const a='assembly.scene.'+'a'.repeat(64),b='assembly.scene.'+'b'.repeat(64),oid='request.official.'+'c'.repeat(64);
const root=id=>'assemblies/'+id;
const runtime=(id,revision)=>root(id)+'/data/'+revision+'/runtime/';
const expectedRev=7, projectId='binari';
function fixture(){
 const files=new Map(),opened=[],reads=[],auths=[],manifest={schemaVersion:'ngs.unity-assembly-preload.v1',files:[]};
 const bytes={'assembly-package.json':Buffer.from('published data A'),'Memory/market.json':Buffer.from('market A')};
 for(const [path,body] of Object.entries(bytes)){
  const sha256=hash(body);
  manifest.files.push({path,sha256,bytes:body.length});
  files.set(runtime(a,expectedRev)+'objects/'+sha256,body);
 }
 const seal={assemblyId:a,revision:expectedRev,officialRequestId:oid,manifest};
 const meta={schemaVersion:'ngs.scene-assembly',id:a,projectId,revision:expectedRev,officialRequestId:oid,
  title:'A',files:{'playback.json':'8'.repeat(64)},updatedAt:1};
 files.set(root(a)+'/metadata.json',json(meta));
 files.set(runtime(a,expectedRev)+'manifest.json',json(seal));
 const other=Buffer.from('assembly B');
 const another={...seal,assemblyId:b,manifest:{...manifest,files:[{path:'assembly-package.json',sha256:hash(other),bytes:other.length}]}};
 files.set(root(b)+'/metadata.json',json({...meta,id:b,title:'B'}));
 files.set(runtime(b,expectedRev)+'manifest.json',json(another));
 files.set(runtime(b,expectedRev)+'objects/'+hash(other),other);
 const read=(params={},authorize=(id,resource)=>auths.push([id,resource]))=>dispatchWorkspaceRead({
  pathname:assemblyPlaybackPath,query:new URLSearchParams({projectId,item:a,...params}),authorize,
  openProject(id){opened.push(id);return {async readBytes(path,max){reads.push([path,max]);const value=files.get(path);if(!value)return null;assert.ok(value.length<=max);return value;}};},
 });
 return {read,auths,opened,reads,files,seal,meta,bytes,digest:manifest.files[0].sha256,otherHash:hash(other)};
}
test('discovery and pinned bytes reuse the assembly grant, use only scoped object keys, and return exact hashes',async()=>{
 const f=fixture();
 assert.deepEqual((await f.read()).json,f.seal);
 assert.deepEqual(f.auths,[[projectId,'assembly']]);
 assert.deepEqual(f.opened,[projectId]);
 assert.deepEqual(f.reads.map(([path])=>path),[root(a)+'/metadata.json',runtime(a,expectedRev)+'manifest.json']);
 f.reads.length=0;
 const payload=await f.read({revision:expectedRev,asset:f.digest});
 assert.equal(payload.mime,'application/octet-stream');
 assert.deepEqual(payload.bytes,f.bytes['assembly-package.json']);
 assert.deepEqual(f.reads.at(-1),[runtime(a,expectedRev)+'objects/'+f.digest,payload.bytes.length]);
});
test('bad query and denied audience cannot open storage',async()=>{
 const f=fixture();
 const deny=()=>{throw Object.assign(Error('PROJECT_OR_RESOURCE_DENIED'),{status:403});};
 await assert.rejects(f.read({},deny),{status:403});
 await assert.rejects(f.read({file:'../../other'}),{status:400});
 await assert.rejects(f.read({item:'assembly.scene.'+'b'.repeat(63)+'\n'}),{status:400});
 await assert.rejects(f.read({item:'../../binari',revision:expectedRev,asset:f.digest}),{status:400});
 for(const query of [
  {projectId:'other'},{revision:'007',asset:f.digest},{revision:'1.1',asset:f.digest},
  {revision:expectedRev,asset:'../'+f.digest},{asset:f.digest},{revision:expectedRev}
 ])await assert.rejects(f.read(query),{status:400});
 assert.deepEqual(f.opened,[]);
});
test('missing, legacy, stale and cross-assembly files are never fetched',async()=>{
 const f=fixture();
 for(const query of [
  {revision:expectedRev,asset:'f'.repeat(64)},
  {revision:expectedRev,asset:f.otherHash},
  {item:b,revision:expectedRev,asset:f.digest},
  {revision:expectedRev-1,asset:f.digest}
 ])await assert.rejects(f.read(query),{status:404});
 assert.equal(f.reads.some(([p])=>p.includes('/objects/')),false);
 const original=f.files.get(runtime(a,expectedRev)+'manifest.json');
 f.files.delete(runtime(a,expectedRev)+'manifest.json');
 await assert.rejects(f.read(),{status:404});
 f.files.set(runtime(a,expectedRev)+'manifest.json',original);
 f.files.set(root(a)+'/metadata.json',json({...f.meta,files:{}}));
 await assert.rejects(f.read(),{status:404});
 f.files.delete(root(a)+'/metadata.json');
 await assert.rejects(f.read(),{status:404});
});
test('wrong revision, tampered object, and unsafe manifest are unavailable rather than leaking bytes',async()=>{
 const f=fixture(),sealPath=runtime(a,expectedRev)+'manifest.json';
 for(const bad of [
  {...f.seal,officialRequestId:'request.official.'+'0'.repeat(64)}, {...f.seal,revision:expectedRev+1},
  {...f.seal,assemblyId:b}, {...f.seal,manifest:{...f.seal.manifest,files:[{...f.seal.manifest.files[0],path:'Media/../bad.json'}]}},
  {...f.seal,manifest:{...f.seal.manifest,files:[{...f.seal.manifest.files[0],bytes:33554433}]}},
  {...f.seal,manifest:{...f.seal.manifest,files:[...f.seal.manifest.files,{...f.seal.manifest.files[1],path:'Memory/Market.json'}]}},
 ]){
  f.files.set(sealPath,json(bad));
  await assert.rejects(f.read(),{status:503});
 }
 f.files.set(sealPath,json(f.seal));
 f.files.set(runtime(a,expectedRev)+'objects/'+f.digest,Buffer.alloc(f.bytes['assembly-package.json'].length,1));
 await assert.rejects(f.read({revision:expectedRev,asset:f.digest}),{status:503});
 f.files.delete(runtime(a,expectedRev)+'objects/'+f.digest);
 await assert.rejects(f.read({revision:expectedRev,asset:f.digest}),{status:404});
});
test('Local HTTP requires a workspace session and serves only its private project copy',async t=>{
 const {createLocalProjectPageServer}=await import('../build/local-project-page-server.mjs');
 const {mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync}=await import('node:fs');
 const {join,dirname}=await import('node:path');
 const {tmpdir}=await import('node:os');
 const f=fixture(),root=mkdtempSync(join(realpathSync(tmpdir()),'assembly-playback-'));
 for(const [relative,bytes] of f.files){
  const path=join(root,projectId,relative);
  mkdirSync(dirname(path),{recursive:true,mode:0o700});writeFileSync(path,bytes,{mode:0o600});
 }
 const rawPath='actors/request.official.'+'d'.repeat(64)+'/metadata.json';
 const rawTarget=join(root,projectId,rawPath);
 mkdirSync(dirname(rawTarget),{recursive:true,mode:0o700});
 writeFileSync(rawTarget,'{"source":true}',{mode:0o600});
 const server=createLocalProjectPageServer({root});
 await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));rmSync(root,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+server.address().port,api=origin+assemblyPlaybackPath+'?projectId=binari&item='+a;
 assert.equal((await fetch(api)).status,401);
 const login=await fetch(origin+'/__npcgen_session'),headers={cookie:login.headers.get('set-cookie').split(';')[0]};
 assert.deepEqual(await (await fetch(api,{headers})).json(),f.seal);
 const sourceUrl=origin+'/api/assembly-source?projectId=binari&path='+rawPath;
 assert.equal((await fetch(sourceUrl)).status,401);
 const sourceRes=await fetch(sourceUrl,{headers});
 assert.equal(sourceRes.status,200);
 assert.equal(sourceRes.headers.get('Cache-Control'),'private, no-store');
 assert.equal(await sourceRes.text(),'{"source":true}');
 assert.equal((await fetch(sourceUrl,{method:'POST',headers:{...headers,origin}})).status,405);
 const result=await fetch(api+'&revision='+expectedRev+'&asset='+f.digest,{headers});
 assert.equal(result.status,200);
 assert.equal(result.headers.get('Cache-Control'),'private, no-store');
 assert.equal(result.headers.get('Content-Type'),'application/octet-stream');
 assert.deepEqual(Buffer.from(await result.arrayBuffer()),f.bytes['assembly-package.json']);
 assert.equal((await fetch(api,{method:'POST',headers:{...headers,origin}})).status,405);
});
