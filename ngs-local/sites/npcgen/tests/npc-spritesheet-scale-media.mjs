import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {npcWorkspaceRead} from '../build/npc-workspace.mjs';
import {npcSpriteResultSchema} from '../build/npc-spritesheet-contract.mjs';
import {spriteScaleLevels} from '../build/npc-spritesheet-ui.mjs';
test('all four scale images are exposed after file completeness and verify by hash',async()=>{
 const npcId='npc.fixture',id='request.official.'+'a'.repeat(64),dir='se',variant='quarter';
 const root=['npcs',npcId,'spritesheets',id,dir,variant].join('/')+'/';
 const files=new Map(), json=(f,x)=>files.set(f,Buffer.from(JSON.stringify(x)));
 const image=(folder,stem)=>{
  const bytes=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.from(folder+stem)]);
  const sha256=createHash('sha256').update(bytes).digest('hex');
  files.set(folder+stem+'-'+sha256+'.png',bytes);
  return {sha256,bytes:bytes.length};
 };
 json('npcs/meta/content.json',{characterOrder:[npcId]});
 json('npcs/'+npcId+'/metadata.json',{id:npcId,name:'서진'});
 const scaleLevels=[1,2,4,8].map(scale=>{
  const p=root+'scales/'+scale+'/';
  return {scale,width:scale*256,height:scale*256,preview:image(p,'preview'),
   frames:Array.from({length:16},(_,i)=>image(p,'frame-'+i))};
 });
 json(root+'metadata.json',{schemaVersion:npcSpriteResultSchema,projectId:'binari',officialRequestId:id,npcId,direction:dir,
  v2vItemId:'animation.'+'c'.repeat(64),name:'걷기',portraitName:'standard-representative',fps:16,variants:[variant],
  reference:{referencePath:'npcs/'+npcId+'/assets/portraits/reference.png',sha256:'b'.repeat(64),direction:'center',stage:'original'},
  artifacts:{quarter:{columns:4,rows:4,frameCount:16,sourceWidth:1024,sourceHeight:1024,scaleLevels}},publishedAt:'2026-12-08T22:00:00Z'});
 const read=query=>npcWorkspaceRead({query,authorize:()=>{},openProject:async()=>({
  async listFiles(prefix){return [...files].filter(([p])=>p.startsWith(prefix+'/')).map(([path,body])=>({path,size:body.length}));},
  async readBytes(path){return files.get(path)??null;},
 })});
 const detail=async()=>(await read(new URLSearchParams({projectId:'binari',npcId}))).json.spriteAnimations;
 const row=(await detail())[0];
 assert.ok(row);
 const artifact=row.directions[0].artifacts.quarter;
 const origin='http://localhost', context={npcId,rowId:id,direction:dir,variant,origin};
 assert.deepEqual(spriteScaleLevels(artifact,context).map(l=>l.scale),[1,2,4,8]);
 assert.equal(spriteScaleLevels(artifact,{...context,direction:'nw'}).length,0);
 assert.equal(spriteScaleLevels({...artifact,scaleLevels:[...artifact.scaleLevels,{scale:16}]},context).length,0);
 const high=artifact.scaleLevels[3], uri=new URL(high.frames[6].url,origin);
 assert.equal((await read(uri.searchParams)).mime,'image/png');
 assert.equal((await read(new URL(high.previewUrl,origin).searchParams)).mime,'image/png');
 uri.searchParams.set('sha256','f'.repeat(64));
 await assert.rejects(read(uri.searchParams),{status:409});
 const frame=scaleLevels[3].frames[6];
 files.delete(root+'scales/8/frame-6-'+frame.sha256+'.png');
 assert.deepEqual(await detail(),[]);
});
