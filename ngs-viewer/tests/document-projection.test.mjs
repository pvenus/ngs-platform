import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {localProjection} from '../lib/projections.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const id=letter=>'request.official.'+letter.repeat(64);

test('Viewer lists independently committed document folders and legacy rows without exposing staged files',async()=>{
 const generations=new Map(),files=[],origin='http://127.0.0.1:5281';
 const snapshot={version:2,resources:['cinematics'],files};
 function add(folder,version,letter,title,extra={}){
  const key=id(letter),draft={
   schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId:key,officialRequestId:key,
   revision:1,title,intent:'회귀 검증',markdown:'# '+title,...extra
  };
  const rowFolder=folder+'/'+key+(folder==='cinematics/character-designs'?'':'/overview');
  const path=rowFolder+'/metadata.json',body=Buffer.from(JSON.stringify(draft));
  if(!generations.has(version))generations.set(version,new Map());
  const row={path,sha256:hash(body),size:body.length};
  generations.get(version).set(path,{row,body});
  files.push(row);
  return {draft,folder:folder+'/'+key};
 }
 const story=add('stories',3,'a','스토리');
 const character=add('character-plans',4,'b','캐릭터',{character:{kind:'overview',category:null,base:null,sourceNpcId:null}});
 const prop=add('prop-documents',5,'c','프랍',{propDocument:{imagePropIds:[]}});
 const legacy=add('cinematics/character-designs',2,'d','이전 인물',{character:{kind:'overview',category:null,base:null,sourceNpcId:null}});
 for(const [key,record,version] of [['storySync',story,3],['characterSync',character,4],['propDocumentSync',prop,5]])
  snapshot[key]={folders:{[record.folder]:{version}}};
 add('stories',2,'e','미게시 항목');
 files.pop();
 const replica={atVersion(version){
  const inventory=generations.get(version)??new Map();
  const meta=path=>{
   const item=inventory.get(path);
   if(!item)return null;
   return {size:item.row.size,etag:item.row.sha256,customMetadata:{sha256:item.row.sha256},
    arrayBuffer:async()=>Uint8Array.from(item.body).buffer};
  };
  return {head:async path=>meta(path),get:async path=>meta(path),
   list:async scope=>[...inventory.values()].filter(({row})=>!scope||row.path.startsWith(scope+'/')).map(({row})=>row)};
 }};
 const read=async query=>(await localProjection({root:'/tmp',snapshot,replica,method:'GET',
  url:new URL('/api/story-workspace?projectId=binari'+query,origin)})).json();
 assert.deepEqual((await read('')).stories,[story.draft]);
 assert.deepEqual((await read('&view=characters')).characters,[legacy.draft,character.draft].sort((a,b)=>a.title.localeCompare(b.title,'ko')));
 assert.deepEqual((await read('&view=prop-documents')).rows,[prop.draft]);
 assert.deepEqual((await read('&item='+story.draft.storyId)).story,story.draft);
});

test('Viewer can open empty document folders before an independent folder is committed',async()=>{
 const response=await localProjection({root:'/tmp',snapshot:{version:2,resources:['cinematics'],files:[]},
  replica:{atVersion:()=>({list:async()=>[],head:async()=>null,get:async()=>null})},method:'GET',
  url:new URL('http://127.0.0.1:5281/api/story-workspace?projectId=binari')});
 assert.deepEqual(await response.json(),{stories:[]});
});

test('Viewer verified assembly snapshots expose exact playback only with the assembly grant',async()=>{
 const assemblyId='assembly.scene.'+'f'.repeat(64),root='assemblies/'+assemblyId,revision=2;
 const bytes=Buffer.from('published file'),sha256=hash(bytes),officialRequestId=id('9');
 const manifest={schemaVersion:'ngs.unity-assembly-preload.v1',files:[{path:'assembly-package.json',sha256,bytes:bytes.length}]};
 const seal={assemblyId,revision,officialRequestId,manifest},runtime=root+'/data/2/runtime/';
 const json=x=>Buffer.from(JSON.stringify(x));
 const records=new Map([
  [root+'/metadata.json',json({id:assemblyId,projectId:'binari',revision,officialRequestId,schemaVersion:'ngs.scene-assembly',
   files:{'playback.json':'e'.repeat(64)}})],
  [runtime+'manifest.json',json(seal)], [runtime+'objects/'+sha256,bytes],
 ]);
 const files=[...records].map(([path,data])=>({path,size:data.length,sha256:hash(data)}));
 const load=(suffix,resources)=>localProjection({root:'/tmp',snapshot:{version:2,files,resources},method:'GET',
  openProject:()=>({readBytes:path=>records.get(path)??null}),
  url:new URL('http://127.0.0.1:5281/api/assembly-playback?projectId=binari&item='+assemblyId+suffix)});
 await assert.rejects(load('', ['cinematics']),{status:403});
 assert.deepEqual(await (await load('', ['assembly'])).json(),seal);
 const response=await load('&revision=2&asset='+sha256,['assembly']);
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
 assert.equal(response.headers.get('Content-Type'),'application/octet-stream');
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
});
