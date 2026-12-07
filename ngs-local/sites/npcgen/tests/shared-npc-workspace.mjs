import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import test from 'node:test';
import {npcWorkspaceRead} from '../build/npc-workspace.mjs';
import {localNpcWorkspace} from '../build/local-npc-workspace.mjs';
import {npcFolderDeletePayload,validNpcFolderDelete} from '../build/prop-folder-delete-contract.mjs';
import {groupNpcPortraits} from '../build/local-npc-workspace-ui.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>Buffer.from(JSON.stringify(value));
const npc='npc.fixture',prefix='npcs/'+npc+'/',hidden='npc.hidden';
const creationTaskId='workflow.task.'+'4'.repeat(64);
const png=Buffer.from([137,80,78,71,13,10,26,10,1]),mp4=Buffer.from('0000ftypfixture');
const asset=sha(png)+'.png',movie=sha(mp4)+'.mp4',doc=Buffer.from('# 원본\n\n기획 문서.');
const rawshape={npcId:npc,generationId:'generation.fixture',posePreset:'idle',presetId:'walk',direction:'s',
 sourceBindingHash:'a'.repeat(64),frameCount:1,fps:24};
const initial=new Map([
 ['npcs/meta/content.json',json({actId:'act.fixture',characterOrder:[npc]})],
 [prefix+'metadata.json',json({id:npc,name:'검증 NPC',role:'인물',kind:'npc',chapters:['chapter.1'],
  creationBasis:{requestId:creationTaskId,generationId:'private'},
  planningCategoryOrder:['category.markdown','category.no-fallback'],privateField:'do not project',
  portraitSets:{representative:{portraitAssetId:asset},idle:{pixelAssetId:asset}},
  animationSlotKeys:['idle/jump/n']})],
 ['npcs/'+hidden+'/metadata.json',json({id:hidden,name:'No roster publication'})],
 [prefix+'planning/category.markdown.json',json({id:'category.markdown',name:'설계',planningRole:'overview',
  contentFormat:'markdown.v1',contentSha256:sha(doc)})],
 [prefix+'planning/category.markdown/content.md',doc],
 [prefix+'planning/category.no-fallback.json',json({id:'category.no-fallback',name:'차단',
  contentFormat:'markdown.v1',contentSha256:'f'.repeat(64),content:'unsafe fallback'})],
 [prefix+'assets/portraits/representative/portrait.png',png],
 [prefix+'animations/idle/jump/n.json',json({schemaVersion:'ngs.npc-animation-slot.v1',posePreset:'idle',
  presetId:'jump',direction:'n',assetId:movie,mimeType:'video/mp4',fps:24,frameCount:1})],
 [prefix+'assets/animations/idle/jump/n/video.mp4',mp4],
 [prefix+'animation-sequences/idle/walk/s.json',json({schemaVersion:'ngs.animation-native-png-sequence.v1',
  ...rawshape,frames:[{index:0,assetId:asset}]})],
 [prefix+'assets/animation-sequences/idle/walk/s/raw-0.png',png],
 [prefix+'animation-alpha/idle/walk/s.json',json({schemaVersion:'ngs.animation-alpha-output.v1',
  ...rawshape,frames:[{index:0,rawAssetId:'0'.repeat(64)+'.png',alphaAssetId:asset}]})],
 [prefix+'assets/animation-alpha/idle/walk/s/alpha-0.png',png],
]);
const path=(extra={})=>new URLSearchParams({projectId:'binari',...extra});

test('shared NPC read parity over actual Local FS and asynchronous object replica', async t=>{
 const root=mkdtempSync(join(realpathSync(tmpdir()),'ngs-npc-parity-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const data=new Map(initial);
 const combat=Buffer.from([...png.subarray(0,8),2]),combatAsset=sha(combat)+'.png';
 const npcMeta=JSON.parse(data.get(prefix+'metadata.json'));
 npcMeta.portraitSets.combat={portraitAssetId:combatAsset,pixelAssetId:combatAsset};
 npcMeta.poseViewKeys=['combat/portrait/sw','combat/pixel/sw'];
 data.set(prefix+'metadata.json',json(npcMeta));
 for(const ref of ['portrait','pixel']){
  data.set(prefix+'assets/portraits/combat/'+ref+'.png',combat);
  data.set(prefix+'assets/pose-views/combat/'+ref+'/sw/image.png',combat);
  data.set(prefix+'pose-views/combat/'+ref+'/sw.json',json({
   schemaVersion:'ngs.npc-pose-view.v1',posePreset:'combat',referenceType:ref,direction:'sw',
   assetId:combatAsset,mimeType:'image/png',
   ...(ref==='pixel'?{referenceArtifactId:combatAsset,sourceArtifactId:combatAsset,sourceHash:sha(combat)}
    :{referenceArtifactId:combatAsset}),
  }));
 }
 for(const [name,body] of data){
  const file=join(root,'binari',name);
  mkdirSync(dirname(file),{mode:0o700,recursive:true});writeFileSync(file,body,{mode:0o600});
 }
 const authorize=p=>{assert.equal(p,'binari');};
 const local=query=>localNpcWorkspace({root,query,authorize});
 const objectProject={
  async listFiles(relative){
   return [...data].flatMap(([path,bytes])=>path.startsWith(relative+'/')?[{path,size:bytes.length}]:[]);
  },
  async readBytes(path,max){
   const value=data.get(path);
   if(value?.length>max)throw Error('large');
   return value?Uint8Array.from(value):null;
  },
 };
 const hosted=query=>npcWorkspaceRead({openProject:async()=>objectProject,query,authorize});
 const roster=await hosted(path());
 assert.deepEqual(roster,await local(path()));
 assert.deepEqual(roster.json.npcs.map(row=>row.id),[npc]);
 assert.equal(roster.json.npcs[0].creationTaskId,creationTaskId);
 assert.equal(roster.json.npcs[0].creationBasis,undefined);
 const request=npcFolderDeletePayload({id:npc,expected:{creationTaskId}});
 assert.equal(validNpcFolderDelete(request),true);
 assert.equal(validNpcFolderDelete({...request,expected:{creationTaskId:'old'}}),false);
 const detail=await hosted(path({npcId:npc}));
 assert.deepEqual(detail,await local(path({npcId:npc})));
 assert.equal(detail.json.npc.privateField,undefined);
 assert.equal(detail.json.planning[0].markdown,doc.toString());
 assert.equal(detail.json.planning[1].markdown,undefined);
 assert.equal(detail.json.planning[1].content,undefined);
 const combatViews=detail.json.portraits.filter(row=>row.posePreset==='combat');
 assert.deepEqual(combatViews.map(row=>row.id),[
  'portrait/combat/portrait','portrait/combat/pixel','pose/combat/portrait/sw','pose/combat/pixel/sw',
 ]);
 const groups=groupNpcPortraits(detail.json.portraits);
 assert.deepEqual(groups.map(row=>[row.pose,row.defaultReference]),[['representative','portrait'],['combat','pixel']]);
 assert.deepEqual([...groups[1].references[1].cells.keys()],['center','sw']);
 assert.equal(detail.json.animations.length,1);
 const native=detail.json.frameSets[0].directions[0].frames[0];
 assert.match(native.rawUrl,/native-frame/);assert.equal(native.alphaUrl,null);
 for(const [url,match,mime] of [[detail.json.portraits[0].url,png,'image/png'],
  ...combatViews.map(row=>[row.url,combat,'image/png']),
  [detail.json.animations[0].url,mp4,'video/mp4'],[native.rawUrl,png,'image/png']]){
  const query=new URL(url,'http://localhost').searchParams;
  const h=await hosted(query),l=await local(query);
  assert.equal(h.mime,mime);assert.equal(l.mime,mime);
  assert.deepEqual(Buffer.from(h.bytes),match);assert.deepEqual(Buffer.from(l.bytes),match);
 }
 await assert.rejects(hosted(path({npcId:hidden})),{status:404});
 await assert.rejects(hosted(path({npcId:npc,media:'pose/idle/portrait/sw',sha256:sha(combat)})),{status:404});
 await assert.rejects(hosted(path({npcId:npc,media:'pose/combat/pixel/sw',sha256:sha(png)})),{status:409});
 await assert.rejects(hosted(path({npcId:npc,media:'../project.json',sha256:sha(png)})),{status:400});
 await assert.rejects(hosted(path({npcId:npc,media:'portrait/representative/portrait',sha256:'f'.repeat(64)})),{status:409});
 data.set(prefix+'assets/portraits/representative/portrait.png',Buffer.from('tampered'));
 await assert.rejects(hosted(path({npcId:npc,media:'portrait/representative/portrait',sha256:sha(png)})),{status:503});
 const fault=Object.assign(Error('deny'),{status:403});
 await assert.rejects(npcWorkspaceRead({openProject:()=>assert.fail('no storage before authorization'),query:path(),
  authorize:()=>{throw fault;}}),{status:403});
});

function nativePublication(data,{owner=npc,posePreset,presetId,direction='n',seed=5}){
 const suffix=[posePreset,presetId,direction].join('/'),scope='npcs/'+owner+'/';
 const image=v=>Buffer.from([...png.subarray(0,8),v]);
 const frame=(i,bytes,key)=>({index:i,[key]:sha(bytes)+'.png',sha256:sha(bytes),bytes:bytes.length,mimeType:'image/png'});
 const core={npcId:owner,generationId:'generation.publish',posePreset,presetId,direction,
  sourceBindingHash:sha(suffix),frameCount:2,fps:24};
 const files={};
 for(const [layer,i] of ['raw','alpha','pixel'].map((name,i)=>[name,i]))files[layer]=[image(seed+i*2),image(seed+i*2+1)];
 const raw={schemaVersion:'ngs.animation-native-png-sequence.v1',requestId:'workflow.task.'+'a'.repeat(64),
  ...core,frames:files.raw.map((bytes,i)=>frame(i,bytes,'assetId'))};
 const rawPath=scope+'animation-sequences/'+suffix+'.json',rawContent=json(raw);
 const alpha={schemaVersion:'ngs.animation-alpha-output.v1',requestId:'workflow.task.'+'b'.repeat(64),...core,
  rawManifestId:'canonical-files/binari/'+rawPath,rawManifestHash:sha(rawContent),rawRequestId:raw.requestId,
  frames:files.alpha.map((bytes,i)=>({...frame(i,bytes,'alphaAssetId'),rawAssetId:raw.frames[i].assetId}))};
 const alphaContent=json(alpha),pixel={schemaVersion:'workflow.animation-pixel-direction.v1',...core,
  rawManifestHash:sha(rawContent),alphaManifestHash:sha(alphaContent),frames:files.pixel.map((bytes,i)=>({
   index:i,assetId:sha(bytes)+'.png',rawAssetId:raw.frames[i].assetId,alphaAssetId:alpha.frames[i].alphaAssetId,
  }))};
 const alphaPath=scope+'animation-alpha/'+suffix+'.json',pixelPath=scope+'animation-processed-directions/'+suffix+'.json';
 data.set(rawPath,rawContent);data.set(alphaPath,alphaContent);data.set(pixelPath,json(pixel));
 const directories={raw:'animation-sequences',alpha:'animation-alpha',pixel:'animation-processed-directions'};
 for(const [layer,values] of Object.entries(files))for(const [i,bytes] of values.entries())
  data.set(scope+'assets/'+directories[layer]+'/'+suffix+'/'+layer+'-'+i+'.png',bytes);
 return {suffix,raw,rawPath,alpha,alphaPath,pixel,pixelPath,files};
}

test('selected mixed NPC animations discover exact published scopes, preserve legacy and play all three layers',async t=>{
 const root=mkdtempSync(join(realpathSync(tmpdir()),'ngs-npc-motion-view-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const data=new Map(initial);
 const run2d=nativePublication(data,{posePreset:'idle',presetId:'run-2d',seed:20});
 const attack=nativePublication(data,{posePreset:'combat',presetId:'sword-attack-flat',direction:'sw',seed:40});
 const also=nativePublication(data,{posePreset:'idle',presetId:'run-flat',seed:55});
 nativePublication(data,{owner:hidden,posePreset:'combat',presetId:'other-npc'});
 const bad={...attack.raw,npcId:hidden,presetId:'wrong-owner',direction:'sw'};
 data.set(prefix+'animation-sequences/combat/wrong-owner/sw.json',json(bad));
 for(const [name,body] of data){
  const file=join(root,'binari',name);
  mkdirSync(dirname(file),{mode:0o700,recursive:true});writeFileSync(file,body,{mode:0o600});
 }
 const seen=[],listed=[];
 const objectProject={
  async listFiles(relative){
   listed.push(relative);
   return [...data].flatMap(([path,bytes])=>path.startsWith(relative+'/')?[{path,size:bytes.length}]:[]);
  },
  async readBytes(path,max){
   seen.push(path);const value=data.get(path);
   if(value?.length>max)throw Error('large');return value?Uint8Array.from(value):null;
  },
 };
 const authorize=p=>assert.equal(p,'binari');
 const local=query=>localNpcWorkspace({root,query,authorize});
 const hosted=query=>npcWorkspaceRead({openProject:async()=>objectProject,query,authorize});
 const detail=await hosted(path({npcId:npc}));
 assert.deepEqual(detail,await local(path({npcId:npc})));
 assert.ok(detail.json.portraits.every(row=>row.posePreset!=='combat'),'combat portraits are not required');
 assert.deepEqual(detail.json.frameSets.map(x=>x.posePreset+'/'+x.presetId),
  ['combat/sword-attack-flat','idle/run-2d','idle/run-flat','idle/walk']);
 assert.ok(seen.every(name=>!name.endsWith('.png')&&!name.endsWith('.mp4')));
 assert.deepEqual([...new Set(listed)].sort(),[prefix+'animation-processed-directions',prefix+'animation-sequences',prefix+'assets',prefix+'i2v-animations',prefix+'spritesheets'].sort());
 for(const output of [run2d,attack,also]){
  const track=detail.json.frameSets.find(x=>output.suffix.startsWith(x.posePreset+'/'+x.presetId+'/')).directions[0];
  assert.equal(track.frameCount,2);
  assert.deepEqual(track.frameFolders,[
   {layer:'pixel',folderPath:prefix+'assets/animation-processed-directions/'+output.suffix},
   {layer:'alpha',folderPath:prefix+'assets/animation-alpha/'+output.suffix},
   {layer:'raw',folderPath:prefix+'assets/animation-sequences/'+output.suffix},
  ]);
  for(const [i,row] of track.frames.entries())for(const layer of ['raw','alpha','pixel']){
   const query=new URL(row[layer+'Url'],'http://localhost').searchParams;
   assert.equal(query.get('media'),'native-frame/'+output.suffix+'/'+i+'/'+layer);
   assert.deepEqual(Buffer.from((await hosted(query)).bytes),output.files[layer][i]);
   assert.deepEqual(Buffer.from((await local(query)).bytes),output.files[layer][i]);
  }
 }
 const media=(locator,sha256,npcId=npc)=>hosted(path({npcId,media:locator,sha256}));
 const validPix='native-frame/'+attack.suffix+'/0/pixel',validSha=sha(attack.files.pixel[0]);
 await assert.rejects(media(validPix,validSha,hidden),{status:404});
 await assert.rejects(media('native-frame/combat/wrong-owner/sw/0/raw',sha(attack.files.raw[0])),{status:404});
 await assert.rejects(media('native-frame/idle/../sw/0/pixel',validSha),{status:400});
 await assert.rejects(media('native-frame/combat/run-2d/sw/0/pixel',validSha),{status:404});
 await assert.rejects(media('native-frame/'+attack.suffix+'/2/pixel',validSha),{status:404});
 await assert.rejects(media(validPix,sha(run2d.files.pixel[0])),{status:409});
 // Prefix and exact raw manifest hash both guard against a cross-source processed row.
 data.set(attack.alphaPath,json({...attack.alpha,rawManifestId:'canonical-files/binari/npcs/'+hidden+'/animation-sequences/'+attack.suffix+'.json'}));
 await assert.rejects(media(validPix,validSha),{status:404});
 data.set(attack.alphaPath,json(attack.alpha));
 data.set(attack.rawPath,json({...attack.raw,unrelatedSubstitution:true}));
 await assert.rejects(media(validPix,validSha),{status:404});
 data.set(attack.rawPath,json(attack.raw));
 data.set(attack.pixelPath,json({...attack.pixel,alphaManifestHash:sha('forged')}));
 await assert.rejects(media(validPix,validSha),{status:404});
 assert.deepEqual(Buffer.from((await media('native-frame/'+attack.suffix+'/0/raw',sha(attack.files.raw[0]))).bytes),attack.files.raw[0]);
});

test('same replica generation does not reuse a fixed-walk/run viewer cache',async()=>{
 const data=new Map(initial),coverage={reads:0,writes:0};
 for(const key of ['animation-sequences/idle/walk/s.json','animation-alpha/idle/walk/s.json'])data.delete(prefix+key);
 data.set(prefix+'metadata.json',json({id:npc,name:'Fixture'}));
 nativePublication(data,{posePreset:'combat',presetId:'sword-attack-flat'});
 let snapshot={projectId:'binari',npcs:[{id:npc}],npc:{id:npc},frameSets:[]};
 const project={npcCache:{version:async()=>100,read:async()=>snapshot,
  store:async(_id,_version,value)=>{coverage.writes++;snapshot=value;}},
  readBytes:async(path)=>{coverage.reads++;return data.get(path)??null;},
  listFiles:async(root)=>[...data.keys()].filter(path=>path.startsWith(root+'/')).map(path=>({path}))};
 const args={openProject:async()=>project,query:path({npcId:npc}),authorize:()=>{}};
 const current=await npcWorkspaceRead(args);
 assert.equal(coverage.writes,1);
 assert.equal(current.json.frameSets[0].presetId,'sword-attack-flat');
 assert.equal(Object.hasOwn(current.json,'view'),false);
 const reads=coverage.reads;
 assert.deepEqual(await npcWorkspaceRead(args),current);
 assert.equal(coverage.reads,reads);
});

test('same replica generation rebuilds pre-delete-pin roster and detail caches',async()=>{
 const data=new Map(initial),cachedRow={id:npc,name:'stale'},cache=new Map([
  [null,{projectId:'binari',npcs:[cachedRow]}],
  [npc,{view:'npc-workspace.native-dynamic.v1',data:{projectId:'binari',npcs:[cachedRow],npc:cachedRow}}]
 ]);
 const metadataPath=prefix+'metadata.json';
 data.set(metadataPath,json({id:npc,name:'Fixture',creationBasis:{requestId:creationTaskId},planningCategoryOrder:[]}));
 for(const key of ['animation-sequences/idle/walk/s.json','animation-alpha/idle/walk/s.json'])data.delete(prefix+key);
 let reads=0;
 const project={npcCache:{version:async()=>100,read:async id=>cache.get(id),
  store:async(id,_version,value)=>{cache.set(id,value);}},
  readBytes:async path=>{reads++;return data.get(path)??null;},
  listFiles:async root=>[...data.keys()].filter(path=>path.startsWith(root+'/')).map(path=>({path}))};
 for(const npcId of [null,npc]){
  const args={openProject:async()=>project,query:path(npcId?{npcId}:{}),authorize:()=>{}};
  const fresh=await npcWorkspaceRead(args);
  assert.equal(fresh.json.npcs.find(row=>row.id===npc).creationTaskId,creationTaskId);
  const prior=reads;
  assert.deepEqual(await npcWorkspaceRead(args),fresh);
  assert.equal(reads,prior);
 }
});

test('named portrait provides its stable animation reference, without replacing default views', async()=>{
 const data=new Map(initial);
 const meta=JSON.parse(data.get(prefix+'metadata.json'));
 meta.namedPortraits={combat:{name:'전투 준비',assetId:asset}};
 data.set(prefix+'metadata.json',json(meta));
 data.set(prefix+'assets/portraits/combat/image.png',png);
 const openProject=async()=>({
  listFiles:async relative=>[...data].flatMap(([path,bytes])=>path.startsWith(relative+'/')?[{path,size:bytes.length}]:[]),
  readBytes:async file=>data.get(file)??null,
 });
 const load=query=>npcWorkspaceRead({openProject,query,authorize:()=>{}});
 const {json:value}=await load(path({npcId:npc}));
 assert.deepEqual(value.portraitReferences.map(({key,name,assetId})=>({key,name,assetId})),[{key:'combat',name:'전투 준비',assetId:asset}]);
 assert.ok(value.portraits.some(p=>p.posePreset==='representative'));
 assert.ok(groupNpcPortraits(value.portraits).some(p=>p.name==='전투 준비'));
 const officialRequestId='request.official.'+'a'.repeat(64),fixture=Buffer.concat([png,Buffer.from('legacy sprite')]);
 meta.namedPortraits.combat.officialRequestId=officialRequestId;
 meta.portraitProduction={combat:{center:{
  'sprite-quarter':{assetId:sha(fixture)+'.png',officialRequestId,width:448,height:352,sourceSha256:sha(png)},
 }}};
 data.set(prefix+'metadata.json',json(meta));
 data.set(prefix+'assets/portraits/production/combat/center/sprite-quarter.png',fixture);
 const migrated=(await load(path({npcId:npc}))).json;
 const productionPortrait=groupNpcPortraits(migrated.portraits).find(row=>row.pose==='named-combat');
 const legacySprite=productionPortrait.references.find(row=>row.type==='sprite-quarter').cells.get('center');
 assert.deepEqual((await load(new URLSearchParams(legacySprite.url.split('?')[1]))).bytes,fixture);

 const ref=value.portraitReferences[0];
 assert.deepEqual((await load(new URLSearchParams(ref.url.split('?')[1]))).bytes,png);
 await assert.rejects(load(path({npcId:npc,media:'named-portrait/combat',sha256:'f'.repeat(64)})));
});

test('pinned expansion overrides legacy directions, preserves original center and reports incomplete groups', async()=>{
 const data=new Map(initial),meta=JSON.parse(data.get(prefix+'metadata.json'));
 const sourceId='named-calm',officialRequestId='request.official.'+'b'.repeat(64);
 const center=Buffer.concat([png,Buffer.from('center')]),centerSha=sha(center);
 const group={sourceSha256:centerSha,officialRequestId,directions:{}};
 meta.namedPortraits={calm:{name:'차분한 표정',assetId:centerSha+'.png'}};
 meta.portraitEightWay={[sourceId]:{n:{assetId:asset,sourceSha256:centerSha}}};
 meta.portraitExpansions={[sourceId]:group};
 data.set(prefix+'assets/portraits/calm/image.png',center);
 data.set(prefix+'assets/portraits/eight-way/'+sourceId+'/n.png',png);
 for(const dir of ['center','n','ne','e','se','s','sw','w','nw']){
  let sourceSha256=centerSha;const slots={};
  group.directions[dir]=slots;
  for(const stage of ['original','quarter','pixel-source','pixel']){
   if(dir==='center'&&stage==='original')continue;
   const bytes=Buffer.concat([png,Buffer.from(dir+stage)]),hash=sha(bytes);
   slots[stage]={assetId:hash+'.png',sourceSha256,officialRequestId,width:96,height:144};
   data.set(prefix+'assets/portraits/expansions/'+sourceId+'/'+dir+'/'+stage+'.png',bytes);
   sourceSha256=hash;
  }
 }
 const openProject=async()=>({
  listFiles:async relative=>[...data].flatMap(([path,bytes])=>path.startsWith(relative+'/')?[{path,size:bytes.length}]:[]),
  readBytes:async file=>data.get(file)??null,
 });
 const load=query=>npcWorkspaceRead({openProject,query,authorize:()=>{}});
 const read=async()=>{data.set(prefix+'metadata.json',json(meta));return (await load(path({npcId:npc}))).json;};
 let value=await read();
 assert.deepEqual(value.portraitExpansionStates,[{sourceId,sourceSha256:centerSha,officialRequestId,complete:true}]);
 assert.equal(value.portraits.filter(row=>row.expansion).length,27);
 assert.ok(value.portraits.filter(row=>row.expansion).every(row=>!['e','w'].includes(row.direction)));
 let groupUi=groupNpcPortraits(value.portraits).find(row=>row.pose===sourceId),original=groupUi.references.find(x=>x.type==='portrait');
 assert.match(original.cells.get('center').url,/named-portrait%2Fcalm/);
 assert.match(original.cells.get('n').url,/portrait-expansion%2Fnamed-calm%2Fn%2Foriginal/);
 const wanted=groupUi.references.find(x=>x.type==='pixel').cells.get('center');
 const request=new URLSearchParams(wanted.url.split('?')[1]);
 assert.deepEqual((await load(request)).bytes,data.get(prefix+'assets/portraits/expansions/'+sourceId+'/center/pixel.png'));
 const normalQuarter=groupUi.references.find(x=>x.type==='quarter').cells.get('n');
 const normalPixel=groupUi.references.find(x=>x.type==='pixel').cells.get('n');
 const originalDirection=group.directions.n.original;
 const spritePath=stage=>prefix+'assets/portraits/expansions/'+sourceId+'/n/'+stage+'.png';
 for(const stage of ['sprite-quarter','sprite-pixel']){
  const bytes=Buffer.concat([png,Buffer.from(stage)]);
  group.directions.n[stage]={assetId:sha(bytes)+'.png',sourceSha256:originalDirection.assetId.slice(0,64),officialRequestId,width:448,height:352};
  data.set(spritePath(stage),bytes);
 }
 value=await read();
 groupUi=groupNpcPortraits(value.portraits).find(row=>row.pose===sourceId);
 assert.deepEqual(groupUi.references.find(x=>x.type==='quarter').cells.get('n'),normalQuarter);
 assert.deepEqual(groupUi.references.find(x=>x.type==='pixel').cells.get('n'),normalPixel);
 for(const stage of ['sprite-quarter','sprite-pixel']){
  const item=groupUi.references.find(x=>x.type===stage).cells.get('n');
  assert.deepEqual((await load(new URLSearchParams(item.url.split('?')[1]))).bytes,data.get(spritePath(stage)));
 }
 // Old generated assets remain readable; new assets must match the exact
 // quarter dimensions of their pinned directional original.
 const row=group.directions.n['sprite-quarter'];
 const oldSize={width:row.width,height:row.height};
 Object.assign(row,{width:Math.floor((originalDirection.width+2)/4),
  height:Math.floor((originalDirection.height+2)/4)});
 value=await read();
 let current=groupNpcPortraits(value.portraits).find(x=>x.pose===sourceId);
 assert.ok(current.references.find(x=>x.type==='sprite-quarter').cells.get('n'));
 row.width+=1;
 value=await read();
 current=groupNpcPortraits(value.portraits).find(x=>x.pose===sourceId);
 assert.equal(current.references.find(x=>x.type==='sprite-quarter')?.cells.get('n'),undefined);
 Object.assign(row,oldSize);
 const spriteCenter=Buffer.concat([png,Buffer.from('center-sprite')]);
 group.directions.center['sprite-quarter']={assetId:sha(spriteCenter)+'.png',sourceSha256:group.directions.center.quarter.assetId.slice(0,-4),officialRequestId,width:448,height:352};
 data.set(prefix+'assets/portraits/expansions/'+sourceId+'/center/sprite-quarter.png',spriteCenter);
 value=await read();
 const centerSprite=value.portraits.find(row=>row.direction==='center'&&row.referenceType==='sprite-quarter');
 assert.deepEqual((await load(new URLSearchParams(centerSprite.url.split('?')[1]))).bytes,spriteCenter);
 delete group.directions.center['sprite-quarter'];
 assert.equal(value.portraitExpansionStates[0].complete,true);
 assert.deepEqual(value.i2vPortraits.filter(row=>row.stage.startsWith('sprite-')).map(({stage,direction})=>[stage,direction]),[['sprite-quarter','n'],['sprite-pixel','n']]);
 group.directions.n['sprite-pixel'].sourceSha256=normalPixel.sha256;
 value=await read();
 assert.ok(value.portraits.some(row=>row.referenceType==='sprite-pixel'),'migrated legacy sprite may pin its matching pixel stage');
 group.directions.n['sprite-pixel'].sourceSha256=normalQuarter.sha256;
 value=await read();
 assert.ok(!value.portraits.some(row=>row.referenceType==='sprite-pixel'),'a sprite may not pin an unrelated stage');
 assert.equal(value.portraitExpansionStates[0].complete,true);
 delete group.directions.n['sprite-pixel'];delete group.directions.n['sprite-quarter'];
 for(const d of ['e','w']){
  delete group.directions[d];
  for(const stage of ['original','quarter','pixel-source','pixel'])
   data.delete(prefix+'assets/portraits/expansions/'+sourceId+'/'+d+'/'+stage+'.png');
 }
 value=await read();
 assert.equal(value.portraitExpansionStates[0].complete,true);
 data.delete(prefix+'assets/portraits/expansions/'+sourceId+'/nw/pixel.png');
 value=await read();
 assert.equal(value.portraitExpansionStates[0].complete,false);
 assert.equal(value.portraits.some(row=>row.expansion),false,'avoid mixing incomplete groups with previously published directions');
 assert.ok(value.portraits.some(row=>row.id==='eight-way/'+sourceId+'/n'),'legacy directions are still readable');
 group.directions.center.pixel.sourceSha256=centerSha;
 value=await read();
 await assert.rejects(load(request),error=>error.status===404);
 group.sourceSha256='f'.repeat(64);
 value=await read();
 assert.deepEqual(value.portraitExpansionStates,[]);
});

test('named animation folders expose only fully replicated directions without overwriting legacy sets',async t=>{
 const data=new Map(initial),meta=JSON.parse(data.get(prefix+'metadata.json'));
 const key='animation.'+sha('새 걷기'),base=prefix+'animation-items/'+key+'/';
 const item={id:key,npcId:npc,name:'새 걷기',schemaVersion:'ngs.npc-animation-item.v1',
  generationId:'f'.repeat(48),motion:'walk',posePreset:'idle',assetSetSha256:'a'.repeat(64),
  officialRequestId:'request.official.'+'b'.repeat(64),
  portraitExpansion:{sourceId:'named-idle',sourceSha256:'c'.repeat(64),officialRequestId:'request.official.'+'e'.repeat(64)},
  directions:{}};
 for(const d of ['n','ne','e','se','s','sw','w','nw']){
  const common={...rawshape,direction:d,generationId:item.generationId};
  const raw=json({schemaVersion:'ngs.animation-native-png-sequence.v1',...common,frames:[{index:0,assetId:asset}]});
  data.set(base+'raw/'+d+'.json',raw);
  data.set(base+'assets/raw/'+d+'/raw-0.png',png);
  item.directions[d]={rawSha256:sha(raw)};
 }
 data.set(base+'metadata.json',json(item));
 data.set(prefix+'metadata.json',json({...meta,animationItems:{[key]:item}}));
 const root=mkdtempSync(join(realpathSync(tmpdir()),'ngs-named-animation-parity-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const write=(path,body)=>{
  data.set(path,body);
  const file=join(root,'binari',path);mkdirSync(dirname(file),{recursive:true,mode:0o700});writeFileSync(file,body,{mode:0o600});
 };
 for(const [key,value] of data)write(key,value);
 const remove=path=>{data.delete(path);rmSync(join(root,'binari',path));};
 const project={
  readBytes:async file=>data.get(file)??null,
  listFiles:async dir=>[...data.keys()].filter(file=>file.startsWith(dir+'/')).map(path=>({path,size:data.get(path).length,sha256:sha(data.get(path))})),
 };
 const read=query=>npcWorkspaceRead({openProject:async()=>project,query,authorize:()=>{}});
 const detail=async()=>{
  const query=path({npcId:npc}),result=await read(query);
  assert.deepEqual(result,await localNpcWorkspace({root,query,authorize:()=>{}}));
  return result;
 };
 const result=await detail();
 const [row]=result.json.animationCatalog;
 assert.equal(row.name,'새 걷기');
 assert.equal(result.json.frameSets.length,1);
 assert.equal(row.frameSets[0].directions.length,8);
 for(const track of row.frameSets[0].directions){
  assert.deepEqual(track.frameFolders,[{layer:'raw',folderPath:base+'assets/raw/'+track.direction}]);
  const frame=track.frames[0];assert.equal(frame.alphaUrl,null);assert.equal(frame.pixelUrl,null);
  const response=await read(new URL(frame.rawUrl,'http://localhost').searchParams);
  assert.equal(response.mime,'image/png');
 }
 remove(base+'raw/ne.json');
 remove(base+'assets/raw/se/raw-0.png');
 const [partial]=(await detail()).json.animationCatalog;
 assert.equal(partial.directionCount,6);assert.equal(partial.totalDirections,8);
 assert.deepEqual(partial.frameSets[0].directions.map(track=>track.direction),['n','e','s','sw','w','nw']);
 for(const d of ['e','s','sw','w','nw'])remove(base+'assets/raw/'+d+'/raw-0.png');
 const [first]=(await detail()).json.animationCatalog;
 assert.deepEqual(first.frameSets[0].directions.map(track=>track.direction),['n']);
 assert.equal(first.expected.officialRequestId,first.officialRequestId);
 assert.match(first.expected.sha256,/^[a-f0-9]{64}$/u);
 const oneDirection={...item,directions:{n:item.directions.n}};
 write(base+'metadata.json',json(oneDirection));
 write(prefix+'metadata.json',json({...meta,animationItems:{[key]:oneDirection}}));
 assert.equal((await detail()).json.animationCatalog[0].directionCount,1);
 remove(base+'assets/raw/n/raw-0.png');
 assert.deepEqual((await detail()).json.animationCatalog,[]);

});

test('NPC I2V gallery reads only published result pairs and serves the exact MP4',async()=>{
 const oid='request.official.'+'a'.repeat(64),missing='request.official.'+'b'.repeat(64);
 const clip=Buffer.from('0000ftypfixture-video-mp4-bytes');
 const file=id=>prefix+'i2v-animations/'+id+'/';
 const meta={schemaVersion:'ngs.npc-animation-i2v-result.v1',projectId:'binari',npcId:npc,officialRequestId:oid,
  name:'서진 시안',portrait:{referencePath:'npcs/'+npc+'/assets/portraits/production/combat/ne/quarter.png',sha256:'b'.repeat(64)},motionPrompt:'Same prompt.\nSecond line.',
  mimeType:'video/mp4',bytes:clip.length,sha256:sha(clip),publishedAt:'2026-12-01T06:00:00Z'};
 const files=new Map(initial);
 files.set(file(oid)+'metadata.json',json(meta));files.set(file(oid)+'video.mp4',clip);
 files.set(file(missing)+'metadata.json',json({...meta,officialRequestId:missing}));
 const openProject=async()=>({readBytes:async k=>files.get(k)??null,
  listFiles:async root=>[...files.keys()].filter(k=>k.startsWith(root+'/')).map(path=>({path}))});
 const result=await npcWorkspaceRead({openProject,authorize:()=>{},query:path({npcId:npc})});
 assert.deepEqual(result.json.i2vAnimations.map(x=>[x.id,x.motionPrompt,x.directionLabel]),[[oid,meta.motionPrompt,'북동']]);
 assert.equal(result.json.i2vAnimations[0].portrait.stage,'quarter');
 const v=await npcWorkspaceRead({openProject,authorize:()=>{},query:path({npcId:npc,media:'i2v-video/'+oid,sha256:sha(clip)})});
 assert.equal(v.mime,'video/mp4');assert.deepEqual(v.bytes,clip);
});

import {randomNpcI2vSeed,npcI2vPortraitChoices,npcI2vPreviewPortrait,openNpcI2vPreview,npcI2vLoadValues} from '../build/npc-i2v-ui.mjs';
import {npcI2vSeedMax,npcI2vReferenceInfo,validateNpcI2v} from '../build/npc-i2v-contract.mjs';
test('NPC I2V popup seed source covers the unsigned 48-bit range',()=>{
 const mock=n=>({getRandomValues:a=>a.fill(n)});
 assert.equal(randomNpcI2vSeed(mock(0)),0);
 assert.equal(randomNpcI2vSeed(mock(255)),npcI2vSeedMax);
});

test('I2V lists named combat and idle while excluding representative and exposing only real stage directions',()=>{
 const source=[['standard-representative','대표'],['named-combat','전투'],['named-idle','아이들'],['named-empty','없음']];
 const choices=npcI2vPortraitChoices({eightWayReferences:source.map(([id,name])=>({id,name})),i2vPortraits:[
  {id:'portrait-expansion/standard-representative/se/original',sha256:'f'.repeat(64)},
  {id:'portrait-production/combat/se/pixel',sha256:'a'.repeat(64)},
  {id:'portrait-expansion/named-idle/ne/quarter',sha256:'b'.repeat(64)},
  {id:'portrait-expansion/named-idle/ne/pixel-source',sha256:'c'.repeat(64)},
 ]});
 assert.deepEqual([...choices.keys()],['named-combat','named-idle','named-empty']);
 assert.deepEqual([...choices.get('named-combat').variants.get('pixel').keys()],['se']);
 assert.equal(choices.get('named-combat').variants.get('pixel').get('se').stage,'pixel');
 assert.deepEqual([...choices.get('named-idle').variants.keys()],['quarter']);
 assert.equal(choices.get('named-empty').variants.size,0);
});


test('I2V accepts exact 448×352 sprite references as ordinary stage choices from both storage layouts',()=>{
 const root='npcs/'+npc+'/assets/portraits/';
 const parts=[['production/combat-quarter-test/ne/sprite-quarter.png','named-combat-quarter-test','sprite-quarter'],
  ['expansions/named-idle-quarter-validation/ne/sprite-pixel.png','named-idle-quarter-validation','sprite-pixel']];
 const cfg={schemaVersion:'ngs.npc-animation-i2v.v1',projectId:'binari',npcId:npc,name:'test',motionPrompt:'Motion.'};
 const choices=npcI2vPortraitChoices({eightWayReferences:parts.map(([,id])=>({id,name:id})),i2vPortraits:parts.map(([relative,sourceId,stage])=>{
  const [folder,key]=relative.split('/');
  return {id:[folder==='production'?'portrait-production':'portrait-expansion',key,'ne',stage].join('/'),
   sourceId,stage,referencePath:root+relative,sha256:'a'.repeat(64),width:448,height:352};
 })});
 for(const [relative,id,stage] of parts){
  const pin=choices.get(id).variants.get(stage).get('ne');
  assert.equal(pin.fits,true);
  assert.deepEqual(npcI2vReferenceInfo(pin.referencePath,npc),{sourceId:id,direction:'ne',stage});
  const request={...cfg,portrait:{referencePath:root+relative,sha256:pin.sha256}};
  assert.equal(validateNpcI2v(request),request);
  assert.throws(()=>validateNpcI2v({...request,portrait:{...request.portrait,referencePath:pin.referencePath.replace('/ne/','/center/')}}));
 }
});

test('I2V detail loops the same published video and keeps the exact source and seed beneath it',()=>{
 const make=tag=>({tag,children:[],attrs:{},events:{},isConnected:true,append(...nodes){this.children.push(...nodes);},
  setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this[k];},addEventListener(k,f){this.events[k]=f;},
  showModal(){this.open=true;},close(){this.open=false;this.events.close?.();},remove(){this.removed=true;},
  focus(){this.focused=true;},pause(){this.paused=true;},load(){this.loaded=true;}});
 const panel=make('div'),trigger=make('button');panel.ownerDocument={createElement:make};
 const pin={sourceId:'named-combat',direction:'se',stage:'pixel',sha256:'a'.repeat(64)};
 const item={name:'서진 시안',url:'/approved.mp4',portrait:pin,sourceLabel:'전투',directionLabel:'남동',seed:0,motionPrompt:'첫 줄\n둘째 줄'};
 const source={...pin,url:'/right.png'};
 assert.equal(npcI2vPreviewPortrait(item,[{...source,sha256:'b'.repeat(64)},{...source,stage:'quarter'},source]),source);
 assert.equal(npcI2vPreviewPortrait(item,[{...source,sha256:'b'.repeat(64)}]),null);
 const dialog=openNpcI2vPreview(panel,item,source,trigger),[,video,info]=dialog.children;
 assert.equal(dialog.open,true);assert.equal(video.src,item.url);
 assert.equal(video.loop&&video.autoplay&&video.playsInline&&video.muted,true);
 assert.equal(video.className,'npc-i2v-preview-video');
 const [sourceBox,,prompt]=info.children;
 assert.equal(sourceBox.children[0].src,source.url);
 assert.deepEqual(sourceBox.children[1].children.map(x=>x.textContent),['포트레이트','전투 · 픽셀 · 남동','시드','0','FPS','16fps','스텝','4','프레임','17']);
 assert.equal(prompt.textContent,item.motionPrompt);
 dialog.close();
 assert.equal(video.paused&&video.loaded&&dialog.removed&&trigger.focused,true);
 assert.equal(video.src,undefined);

 const calls=[];trigger.focused=false;
 const duplicating=openNpcI2vPreview(panel,item,source,trigger,(row,opener)=>{
  assert.equal(duplicating.open,false);
  calls.push([row,opener]);
 });
 const duplicate=duplicating.children[0].children[1].children[0];
 assert.equal(duplicate.title,'생성 설정 복제');
 assert.equal(duplicate.textContent,'⤒');
 assert.equal(duplicate.type,'button');
 assert.equal(duplicate.attrs['aria-haspopup'],'dialog');
 duplicate.events.click();
 duplicate.events.click();
 assert.deepEqual(calls,[[item,trigger]]);
 assert.equal(trigger.focused,false);
});

test('I2V preset loading copies editable values and does not select a changed portrait hash',()=>{
 const pin={sourceId:'named-combat',stage:'quarter',direction:'se',sha256:'a'.repeat(64)};
 const item={name:'A',seed:0,motionPrompt:'move',fps:24,steps:20,frameCount:29,portrait:pin};
 const groups=new Map([['named-combat',{variants:new Map([['quarter',new Map([['se',{...pin,fits:true}]])]])}]]);
 const copied=npcI2vLoadValues(item,groups);
 assert.deepEqual(copied,{name:'A',seed:0,motionPrompt:'move',fps:24,steps:20,frameCount:29,portrait:{sourceId:'named-combat',direction:'se',stage:'quarter'}});
 copied.steps=4;assert.equal(item.steps,20);
 assert.equal(npcI2vLoadValues({...item,portrait:{...pin,sha256:'b'.repeat(64)}},groups).portrait,null);
 assert.equal(npcI2vLoadValues({...item,steps:undefined},groups).steps,4);
 assert.equal(npcI2vLoadValues({...item,frameCount:undefined},groups).frameCount,25);
});
