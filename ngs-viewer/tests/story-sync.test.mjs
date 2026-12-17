import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createObjectReplica} from '../../ngs-local/sites/npcgen/build/object-replica.mjs';
import {storyManifestDigest} from '../../ngs-local/sites/npcgen/build/story-sync-index.mjs';
import {refreshStoryFolders,expectedStoryRows,prepareStoryMemory} from '../lib/story-sync.mjs';
import {spaceViewerResponse} from '../../space-hosting/overlay/build/space-viewer-export.mjs';

const scope=c=>'stories/request.official.'+c.repeat(64);
const [A,B,C]=['a','b','c'].map(scope);
const sha=value=>createHash('sha256').update(value).digest('hex');
const named=(p,tag)=>['metadata.json','story.md'].map(name=>({path:p+'/overview/'+name,sha256:sha(tag+name),size:100}));
const digest=rows=>storyManifestDigest(sha,rows);
const result=(files,version)=>({written:files.length,removed:0,failed:0,snapshot:{files,version}});
const response=x=>({status:200,bytes:Buffer.from(JSON.stringify(x))});

test('unchanged stories asks for one small token only; changed B lists no file in A or C',async()=>{
 const files=[...named(A,'old'),...named(B,'old'),...named(C,'old')];
 const b={version:40,files,storySync:{token:{cursor:'7',sha256:sha('old-root')},folders:{}}};
 const calls=[], pulls=[];
 const remote=async path=>{calls.push(path);return response({...b.storySync.token,reset:false,folders:[]});};
 const options={baseline:b,remote,pull:async folder=>{pulls.push(folder);throw Error();},checkpoint:()=>assert.fail('no local checkpoint on no-op')};
 const noop=await refreshStoryFolders(options);
 assert.equal(calls.length,1);assert.equal(pulls.length,0);assert.deepEqual(noop.files,files);
 const next=named(B,'new');
 const refreshed=await refreshStoryFolders({...options,remote:async()=>response({
  cursor:'8',sha256:sha('new-root'),reset:false,folders:[{path:B,sha256:digest(next)}],
 }),pull:async(path,{expected})=>{pulls.push(path);expectedStoryRows(path,next,expected);return result(next,41);},checkpoint:async()=>41});
 assert.deepEqual(pulls,[B]);assert.equal(refreshed.storySync.folders[A].version,40);
 assert.equal(refreshed.storySync.folders[B].version,41);assert.equal(refreshed.storySync.token.cursor,'8');
});
test('failed folder keeps its previous published version; independently verified sibling can publish',async()=>{
 const files=[...named(A,'old'),...named(B,'old')],nextA=named(A,'new'),nextB=named(B,'new');
 const token={cursor:'10',sha256:sha('10')};
 const snapshots=[];
 const remote=async()=>response({cursor:'11',sha256:sha('11'),reset:false,folders:[{path:A,sha256:digest(nextA)},{path:B,sha256:digest(nextB)}]});
 const options={baseline:{version:10,files,storySync:{token,folders:{}}},remote,
  pull:async path=>{if(path===A)throw Error('fixture');return result(nextB,11);},
  checkpoint:async()=>11,onFolder:state=>snapshots.push(state)};
 const partial=await refreshStoryFolders(options);
 assert.equal(partial.failed,1);assert.equal(snapshots.length,1);
 assert.deepEqual(partial.storySync.token,token);assert.deepEqual(partial.files,[...named(A,'old'),...nextB]);
 const retried=await refreshStoryFolders({...options,baseline:{...partial},pull:async path=>{assert.equal(path,A);return result(nextA,12);},checkpoint:async()=>12});
 assert.equal(retried.failed,0);assert.equal(retried.storySync.folders[A].version,12);assert.equal(retried.storySync.folders[B].version,11);
});
test('background index advances around a failed item without marking that folder current',async()=>{
 const category='background-layers',meta=category+'/meta';
 const A=category+'/background.layers.'+'a'.repeat(64),B=category+'/background.layers.'+'b'.repeat(64);
 const rows=(p,rev)=>[{path:p+(p===meta?'/content.json':'/source.json'),sha256:sha(p+rev),size:20}];
 const expected=new Map([A,B,meta].map(p=>[p,rows(p,'next')]));
 const token={cursor:'4',sha256:sha('base')};
 const nextToken={cursor:'5',sha256:sha('next')};
 const remote=async()=>response({...nextToken,reset:false,folders:[...expected].map(([path,files])=>({path,sha256:digest(files)}))});
 const {stateKey:key}=(await import('../../ngs-local/sites/npcgen/build/story-sync-index.mjs')).categorySyncPolicy(category);
 const baseline={version:10,files:[...rows(A,'old'),...rows(B,'old'),...rows(meta,'old')],[key]:{token,folders:{}}};
 const partial=await refreshStoryFolders({category,baseline,remote,pull:async p=>{
  if(p===A)throw Error('incomplete');return result(expected.get(p),11);
 },checkpoint:async()=>11});
 assert.deepEqual(partial[key].token,token);
 assert.equal(partial.failed,1);assert.ok(partial.files.some(r=>r.sha256===rows(A,'old')[0].sha256));
 assert.equal(partial[key].folders[meta].sha256,digest(expected.get(meta)));
 const retry=await refreshStoryFolders({category,baseline:partial,remote,pull:async p=>{
  assert.equal(p,A);return result(expected.get(p),12);
 },checkpoint:async()=>12});
 assert.equal(retry.failed,0);assert.deepEqual(retry[key].token,nextToken);
});
test('old stories endpoint is not accepted; unsafe paths and mismatched digests are rejected',async()=>{
 const base={remote:async()=>({status:404}),pull:()=>assert.fail()};
 await assert.rejects(refreshStoryFolders(base),/STORY_INDEX_REQUIRED/);
 await assert.rejects(refreshStoryFolders({...base,remote:async()=>response({cursor:'0',sha256:sha('x'),reset:true,folders:[{path:'stories/../x',sha256:sha('x')}]})}),/INVALID/);
 assert.throws(()=>expectedStoryRows(A,named(A,'old').slice(0,1),sha('x')),/INVALID/);
 assert.throws(()=>expectedStoryRows(A,named(A,'old'),digest(named(A,'new'))),/INVALID/);
});
test('each Story file is independent; cross-folder paths and duplicates still fail',()=>{
 const path=A+'/chapters/request.official.'+'d'.repeat(64);
 const chapter=['metadata.json','chapter.md'].map(file=>({path:path+'/'+file,sha256:sha(file),size:10}));
 const current=[...named(A,'one'),...chapter];
 assert.doesNotThrow(()=>expectedStoryRows(A,current,digest(current)));
 for(const files of [current.slice(0,3),[current[1]],[chapter[0]],[chapter[1]]])assert.doesNotThrow(()=>expectedStoryRows(A,files,digest(files)));
 for(const bad of [[...current,current[0]],[...current,...named(B,'two')]])assert.throws(()=>expectedStoryRows(A,bad,digest(bad)),/INVALID/);
});
test('Space records story digests from storage metadata and caches the unchanged root',async t=>{
 const sqlite=new DatabaseSync(':memory:');t.after(()=>sqlite.close());
 sqlite.exec(readFileSync(new URL('../../ngs-local/dev/0014_space_file_replica_versions.sql',import.meta.url),'utf8'));
 const db={prepare(sql){return {bind(...args){const stmt=sqlite.prepare(sql);return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)})};}};}};
 const kv=new Map(),prefixes=[],reads=[];
 const bucket={
  async list({prefix}){prefixes.push(prefix);return {objects:[],truncated:false};},
  async get(key){reads.push(key);const body=kv.get(key);return body?{size:body.length,arrayBuffer:async()=>body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength)}:null;},
  async put(key,body){kv.set(key,Buffer.from(body));return {key};}
 };
 const ins=sqlite.prepare('INSERT INTO ngs_replica_version_v2(path,sha256,object_key,size,sync_id) VALUES(?,?,?,?,?)');
 let sequence=0;
 function write(rows){for(const row of rows)ins.run(row.path,row.sha256,'ngs-replica/v1/binari/v2/objects/00000000-0000-4000-8000-'+String(++sequence).padStart(12,'0'),row.size,'fixture');}
 write([...named(A,'old').slice(0,1),...named(B,'old'),...named(C,'old')]);
 const replica=createObjectReplica({db,bucket});
 const first=await replica.storySyncIndex();assert.equal(first.reset,true);assert.equal(first.folders.length,3);
 assert.deepEqual(await replica.storySyncFiles(A,digest(named(A,'old').slice(0,1))),named(A,'old').slice(0,1));
 reads.length=0;
 prefixes.length=0; reads.length=0;
 const same=await createObjectReplica({db,bucket}).storySyncIndex(first);assert.equal(same.sha256,first.sha256);assert.deepEqual(same.folders,[]);assert.deepEqual(prefixes,[]);assert.deepEqual(reads,[]);
 write(named(B,'new'));
 const next=await replica.storySyncIndex(first);assert.deepEqual(next.folders,[{path:B,sha256:digest(named(B,'new'))}]);
 assert.equal(next.reset,false);assert.equal(prefixes.length,1);assert.ok(prefixes[0].endsWith(B+'/'));assert.ok(prefixes[0].includes(B));
 assert.ok(reads.every(path=>path.endsWith('/sync-index/documents-v1-stories.json')),'index must not read document bodies');
 prefixes.length=0;
 reads.length=0;
 const fresh=await createObjectReplica({db,bucket}).storySyncFiles(B,digest(named(B,'new')));
 assert.deepEqual(fresh,named(B,'new'));
 assert.deepEqual(prefixes,[],'folder manifest uses the prewritten sidecar, not object listing');
 assert.deepEqual(reads,[],'hot folder manifest does not read R2');
 const cold=createObjectReplica({db,bucket:{...bucket}});
 assert.deepEqual(await cold.storySyncFiles(B,digest(named(B,'new'))),fresh);
 assert.ok(reads.at(-1).endsWith(B+'/files.json'));
 await assert.rejects(replica.storySyncFiles(B,digest(named(B,'old'))),/FOLDER_CHANGED/);
 await assert.rejects(replica.storySyncFiles(B,'-'),/FOLDER_CHANGED/);
});
test('story index export keeps the existing cinematics grant and old manifest contract',async()=>{
 const headers={'oai-authenticated-user-id':'editor','oai-authenticated-user-email':'editor@example.test'};
 const call=(query,allow)=>spaceViewerResponse(new Request('https://binari.example.test/api/viewer'+query,{headers}),{
  authorizeParticipant:async()=>true,authorizeResource:async(_user,_project,kind)=>allow&&kind==='cinematics',
  replica:{storySyncIndex:async()=>({cursor:'0',sha256:sha('0'),reset:true,folders:[]}),storySyncFiles:async()=>named(A,'a'),listWithSizes:async()=>[]}
 });
 assert.equal((await call('/story-sync/v1/index',false)).status,403);
 assert.equal((await call('/manifest?layout=story-index',true)).status,400);
 assert.deepEqual(Object.keys(await (await call('/story-sync/v1/index',true)).json()).sort(),['cursor','folders','reset','sha256']);
 const filesRoute='/story-sync/v1/files?'+new URLSearchParams({folder:A,storyDigest:digest(named(A,'a'))});
 assert.equal((await call(filesRoute,false)).status,403);
 assert.deepEqual((await (await call(filesRoute,true)).json()).files,named(A,'a'));
 assert.deepEqual(Object.keys(await (await call('/manifest?layout=folder&folder=stories',true)).json()).sort(),['files','projectId','resources']);
});

test('cold memory build gates only synchronization and preserves the verified display snapshot',async()=>{
 const baseline={resources:['project','cinematics'],version:10,files:named(A,'saved')};
 let ready;
 const gate=new Promise(resolve=>{ready=resolve;});
 const warming=prepareStoryMemory(baseline,{pause:()=>gate});
 let requested=0;
 const job=refreshStoryFolders({baseline,remote:async()=>{
  requested++;
  return response({cursor:'1',sha256:sha('root'),reset:true,folders:[{path:A,sha256:digest(baseline.files)}]});
 },pull:()=>assert.fail('matching verified folder must not transfer'),checkpoint:()=>assert.fail()});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(requested,0);
 assert.deepEqual(baseline.files,named(A,'saved'));
 ready();
 await warming;
 const result=await job;
 assert.equal(requested,1);
 assert.deepEqual(result.files,baseline.files);
 assert.equal(result.storySync.folders[A].version,10);
 assert.deepEqual((await prepareStoryMemory(result)).rows.get(A),baseline.files);
});

test('Concept uses the shared memory and folder engine with independent files',async()=>{
 const A='concept/request.official.'+'a'.repeat(64),B='concept/request.official.'+'b'.repeat(64);
 const row=(p,text)=>({path:p,sha256:sha(text),size:text.length});
 const old=[row(A+'/content.md','old'),row(B+'/content.md','same')];
 const fresh=row(A+'/content.md','new');
 const requested=[],pulled=[];
 const baseline={version:1,files:[...old,row('concept/meta/content.json','legacy')]};
 const remote=async path=>{requested.push(path);return response({cursor:'2',sha256:sha('concept root'),reset:true,
  folders:[{path:A,sha256:digest([fresh])},{path:B,sha256:digest([old[1]])}]});};
 const out=await refreshStoryFolders({category:'concept',baseline,remote,checkpoint:async()=>2,pull:async folder=>{
  pulled.push(folder);
  return result([fresh],2);
 }});
 assert.deepEqual(requested,['/api/viewer/concept-sync/v1/index']);
 assert.deepEqual(pulled,[A]);
 assert.deepEqual(out.files,[fresh,old[1]]);
 assert.equal(out.conceptSync.folders[A].version,2);
 assert.equal(out.conceptSync.folders[B].version,1);
 assert.equal(out.storySync,undefined);
});

test('Space Concept index coexists with shared legacy layout and indexes only new official IDs',async t=>{
 const sqlite=new DatabaseSync(':memory:');t.after(()=>sqlite.close());
 sqlite.exec(readFileSync(new URL('../../ngs-local/dev/0014_space_file_replica_versions.sql',import.meta.url),'utf8'));
 const db={prepare(sql){return {bind(...args){const stmt=sqlite.prepare(sql);return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)})};}};}};
 const kv=new Map(),keys=[];
 const official='concept/request.official.'+'a'.repeat(64);
 const oldPath='ngs-replica/v1/binari/files/concept/meta/content.json';
 const bucket={async list({prefix}){return {objects:keys.filter(row=>row.key.startsWith(prefix)),truncated:false};},
  async get(key){const b=kv.get(key);return b?{size:b.length,arrayBuffer:async()=>Buffer.from(b)}:null;},
  async put(key,body){kv.set(key,Buffer.from(body));return {key};}};
 const insert=sqlite.prepare('INSERT INTO ngs_replica_version_v2(path,sha256,object_key,size,sync_id) VALUES(?,?,?,?,?)');
 assert.equal(await createObjectReplica({db,bucket}).conceptSyncIndex(),null);
 insert.run(official+'/content.md',sha('body'),'ngs-replica/v1/binari/v2/objects/00000000-0000-4000-8000-000000000001',4,'fixture');
 const replica=createObjectReplica({db,bucket});
 keys.push({key:oldPath,etag:'legacy',customMetadata:{sha256:sha('old')},size:3});
 keys.push({key:'ngs-replica/v1/binari/files/concept/color/content.md',etag:'legacy-item',customMetadata:{sha256:sha('old-item')},size:8});
 const index=await replica.conceptSyncIndex();
 assert.deepEqual(index.folders.map(r=>r.path),[official]);
 assert.deepEqual((await replica.conceptSyncFiles(official,index.folders[0].sha256)).map(row=>row.path),[official+'/content.md']);
 await assert.rejects(replica.conceptSyncFiles('concept/color','-'),/NGS_FILE_SYNC_INVALID/);
 assert.deepEqual((await replica.storySyncIndex()).folders,[]);
});
