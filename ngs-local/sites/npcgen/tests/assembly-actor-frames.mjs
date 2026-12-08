import test from 'node:test';
import assert from 'node:assert/strict';
import {browserAssets} from '../build/browser-assets.generated.mjs';
import {assemblyFrameScale,assemblyFacing,assemblyPlayerClips,readAssemblyPlayer} from '../build/assembly-actor-frames.mjs';
import {actorDirections} from '../build/actor-contract.mjs';
const npc='npc.seojin',id='request.official.'+'b'.repeat(64),other='request.official.'+'c'.repeat(64);
const slots=()=>Object.fromEntries(actorDirections.map(([d])=>[d,null]));
const track=(key,d)=>{
 const folderPath='npcs/'+npc+'/animation-items/animation.'+key.repeat(64)+'/assets/raw/'+d;
 return {direction:d,fps:24,frameFolders:[{layer:'raw',folderPath}],frames:[{rawUrl:'/'+key+'/'+d+'/0.png'},{rawUrl:'/'+key+'/'+d+'/1.png'},{rawUrl:'/'+key+'/'+d+'/2.png'}]};
};
const full=actorDirections.map(([dir])=>track('a',dir)),vision=track('b','s'),otherLane=track('c','ne');
const motion=t=>({folderPath:t.frameFolders[0].folderPath});
const actor={schemaVersion:'ngs.actor-metadata.v1',projectId:'binari',actorId:id,officialRequestId:id,revision:1, intent:'요청',characterNotes:'메모',
 settings:{name:'서진',npcId:npc,tts:null,motions:[
  {key:'walk',slots:Object.fromEntries(full.map(t=>[t.direction,motion(t)]))},
  {key:'spirit_vision_on',framePercent:30,durationMs:1500,variants:{quarter:{...slots(),s:motion(vision)},pixel:{...slots(),ne:motion(otherLane)}}},
 ]}};
const workspace={npc:{id:npc},animationCatalog:[{name:'걷기',frameSets:[{directions:full}]},{name:'영안',frameSets:[{directions:[vision,otherLane]}]}]};
test('eight-way gameplay uses exact Actor folder paths; defaults idle to the directional walk frame',()=>{
 const clips=assemblyPlayerClips(actor,workspace);
 for(const [x,y,dir] of [[0,-1,'n'],[1,-1,'ne'],[1,0,'e'],[1,1,'se'],[0,1,'s'],[-1,1,'sw'],[-1,0,'w'],[-1,-1,'nw']]){
  assert.equal(assemblyFacing(x,y),dir);
  assert.deepEqual(clips('idle',dir).urls,['/a/'+dir+'/0.png']);
  assert.equal(clips('walk',dir).urls.length,3);
  assert.equal(clips('walk',dir).fps,3);
 }
 assert.equal(assemblyFacing(0,0,'nw'),'nw');
 assert.equal(clips('spirit_vision_on','ne'),null);
 assert.deepEqual(clips('spirit_vision_on','s').urls,['/b/s/0.png','/b/s/0.png','/b/s/2.png']);
 assert.equal(clips('spirit_vision_on','s').fps,2);
 assert.equal(clips('spirit_vision_off','s').fps,2);
 assert.deepEqual(clips('spirit_vision_off','s').urls,['/b/s/2.png','/b/s/0.png','/b/s/0.png']);
 const off={key:'spirit_vision_off',slots:{...slots(),s:motion(otherLane)}};
 assert.equal(assemblyPlayerClips({...actor,settings:{...actor.settings,motions:[...actor.settings.motions,off]}},workspace)('spirit_vision_off','s').urls[0],'/b/s/2.png');
});
test('assembly resolves the pinned Seojin Actor rather than the first matching NPC or first role',async()=>{
 const story={bindings:{actors:[{roleId:'gyeol',actorId:other},{roleId:'seojin',actorId:id}]}};
 const request=async path=>path.startsWith('/api/actor')?{actors:[{...actor,actorId:other,officialRequestId:other,settings:{...actor.settings,name:'다른 액터'}},actor]}:workspace;
 const result=await readAssemblyPlayer({story,request,projectId:'binari',signal:new AbortController().signal});
 assert.equal(result.name,'서진');assert.equal(result.missing.includes('walk:se'),false);assert.equal(result.missing.includes('run:se'),true);
});

test('assembly Actor frame modules are present in the shared public graph',()=>{
 assert.ok(browserAssets.some(([route])=>route==='/assembly-actor.mjs'));
 assert.ok(browserAssets.some(([route])=>route==='/assembly-actor-frames.mjs'));
});

test('published frame footprint is native pixels on a QHD map and preserves aspect ratio',()=>{
 assert.deepEqual(assemblyFrameScale(480,270),{height:'18.75%',aspect:'480 / 270'});
 assert.deepEqual(assemblyFrameScale(320,320),{height:((320/1440)*100)+'%',aspect:'320 / 320'});
 assert.deepEqual(assemblyFrameScale(2560,1440),{height:'100%',aspect:'2560 / 1440'});
 assert.deepEqual(assemblyFrameScale(480,270,50),{height:'9.375%',aspect:'480 / 270'});
 assert.equal(assemblyFrameScale(320,0),null);
});

test('the same Actor uses pixel frames normally and quarter frames during spirit vision',async()=>{
 const px=track('d','s'),qr=track('e','s');
 const bound={...actor,settings:{...actor.settings,motions:['walk','run','attack','spirit_vision_on'].map(key=>({key,variants:{
  pixel:{...slots(),s:motion(px)},quarter:{...slots(),s:motion(qr)},
 }}))}};
 const request=async path=>path.startsWith('/api/actor')?{actors:[bound]}:{
  npc:{id:npc},animationCatalog:[{name:'pixel running',frameSets:[{directions:[px]}]},{name:'quarter running',frameSets:[{directions:[qr]}]}],
 };
 const player=await readAssemblyPlayer({story:{bindings:{actors:[{roleId:'seojin',actorId:id}]}},request,projectId:'binari',signal:new AbortController().signal});
 for(const key of ['idle','walk','run','attack']){
  assert.equal(player.clip(key,'s').urls[0],'/d/s/0.png');
  assert.equal(player.clip(key,'s',{sight:true}).urls[0],'/e/s/0.png');
  assert.equal(player.clip(key,'s',{sight:false}).urls[0],'/d/s/0.png');
 }
 assert.equal(player.clip('spirit_vision_on','s',{sight:true}).urls[0],'/e/s/0.png');
 assert.equal(player.clip('spirit_vision_off','s',{sight:false}).urls[0],'/d/s/2.png');
});

test('prop interaction selects only the pinned Actor motion and exact facing, with no sight transition fallback',()=>{
 const interaction={...actor.settings.motions[1],key:'interaction'};
 const bound={...actor,settings:{...actor.settings,motions:[...actor.settings.motions,interaction]}};
 const unbound=assemblyPlayerClips(actor,workspace);
 const clips=assemblyPlayerClips(bound,workspace);
 assert.equal(unbound('interaction','s'),null);
 assert.equal(clips('interaction','ne'),null);
 assert.deepEqual(clips('interaction','s'),clips('spirit_vision_on','s'));
 assert.deepEqual(clips('interaction','s').urls,['/b/s/0.png','/b/s/0.png','/b/s/2.png']);
});
