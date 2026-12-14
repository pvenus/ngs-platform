import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {dispatchWorkspaceRead} from '../build/workspace-read-registry.mjs';
import {createLocalProjectPageServer} from '../build/local-project-page-server.mjs';
import {titleDefaults,titlePath} from '../build/title-contract.mjs';
import {uiGenerate,uiPath,uiSchemas,validUiRequest} from '../build/ui-asset-contract.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXZkAAAAASUVORK5CYII=','base64');
// Workspace fixture simulates already PDS-verified data. Full PNG decode/alpha validation belongs to Filex.
png[25]=6;
const sha=createHash('sha256').update(png).digest('hex'),id='request.official.'+'4'.repeat(64),projectId='binari';
const manifest={schemaVersion:'ngs.ui-asset-result.v1',projectId,officialRequestId:id,kind:'logo',title:'비나리',sha256:sha,bytes:png.length,width:1,height:1,origin:'manual',designSha256:null};
test('UI catalog excludes incomplete replicas; immutable image read verifies bytes and geometry',async()=>{
 let image=png,header=manifest;
 const project={
  readBytes(path){return path.endsWith('/manifest.json')?Buffer.from(JSON.stringify(header)):path.endsWith('/asset.png')?image:null;},
  listChildren(){return [{name:id,kind:'directory'},{name:'partial',kind:'directory'}];},
  head(){return image?{size:image.length}:null;},
 };
 const authorize=(p,kind)=>p===projectId&&kind==='ui-assets';
 const get=(q,auth=authorize)=>dispatchWorkspaceRead({pathname:uiPath,query:new URLSearchParams(q),openProject:()=>project,authorize:auth});
 const list=await get({projectId});assert.equal(list.json.assets[0].width,1);assert.equal(list.json.assets[0].origin,'manual');
 assert.deepEqual((await get({projectId,id,sha256:sha})).bytes,png);
 await assert.rejects(get({projectId,id,sha256:'7'.repeat(64)}),{status:404});
 await assert.rejects(get({projectId},()=>false),{status:403});
 await assert.rejects(get({projectId,unexpected:'yes'}),{status:400});
 image=null;assert.equal((await get({projectId})).json.assets.length,0);
 image=Buffer.from(png);image[33]^=1;
 await assert.rejects(get({projectId,id,sha256:sha}),{status:503});
 header={...manifest,origin:'imagegen'};await assert.rejects(get({projectId}),{status:503});
});
test('UI envelope allows generation only and rejects path/control injection',()=>{
 const gen={schemaVersion:uiSchemas[uiGenerate],projectId,kind:'button',title:'들어가기',prompt:'먹글씨 한지 버튼'};
 assert.equal(validUiRequest(uiGenerate,gen),true);
 assert.equal(validUiRequest(uiGenerate,{...gen,prompt:'가'.repeat(1500)}),false);
 assert.equal(validUiRequest(uiGenerate,{...gen,path:'/tmp/insecure'}),false);
 assert.equal(validUiRequest('ui.asset.import',{schemaVersion:'ngs.ui-asset-import.v1',projectId,kind:'logo',title:'비나리',sha256:sha}),false);
});
test('Local UI generation uses the official queue, and PNG registration is unavailable',async t=>{
 const sandbox=mkdtempSync(join(realpathSync(tmpdir()),'ngs-ui-workspace-'));
 const root=join(sandbox,'projects');
 mkdirSync(root,{mode:0o700});
 mkdirSync(join(root,'binari'),{mode:0o700});writeFileSync(join(root,'binari','project.json'),'{"name":"비나리"}',{mode:0o600});
 let accepted;
 const server=createLocalProjectPageServer({root,requestQueue:{enqueue(command){accepted=command;return {status:'queued',queueId:'ngs.local.test'};}}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));rmSync(sandbox,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+server.address().port;
 const sessionResponse=await fetch(origin+'/__npcgen_session'),session=await sessionResponse.json();
 const cookie=sessionResponse.headers.get('set-cookie').split(';')[0];
 const headers={origin,cookie,'x-npcgen-csrf':session.csrfToken,'x-npcgen-frontend-context':session.contextId};
 const data={requestType:uiGenerate,idempotencyKey:'test-ui-1',payload:{schemaVersion:uiSchemas[uiGenerate],projectId,kind:'logo',title:'비나리',prompt:'먹글씨'}};
 const retired={...data,requestType:'ui.asset.import',payload:{schemaVersion:'ngs.ui-asset-import.v1',projectId,kind:'logo',title:'비나리',sha256:sha}};
 const post=(path,body,contentType,auth=headers)=>fetch(origin+path,{method:'POST',body,headers:{...auth,'content-type':contentType}});
 assert.equal((await post('/api/ui-assets/stage',png,'image/png')).status,404);
 assert.equal((await post('/api/requests',JSON.stringify(retired),'application/json')).status,400);
 assert.equal(accepted,undefined);
 assert.equal((await post('/api/requests',JSON.stringify({...data,payload:{...data.payload,bytes:png.toString('base64')}}),'application/json')).status,400);
 assert.equal((await post('/api/requests',JSON.stringify(data),'application/json')).status,202);
 assert.deepEqual(accepted,data);
});

test('published folder DTOs pin raw metadata bytes and never select UI resources used by a title',async()=>{
 const titleId='request.official.'+'5'.repeat(64),free='request.official.'+'6'.repeat(64);
 const title=titleDefaults();title.displayName='Title';title.background.sequence={id,sha256:sha};title.logo={id,sha256:sha};
 const pub={id:titleId,officialRequestId:titleId,revision:1,content:title};
 const files=new Map(),digest=bytes=>createHash('sha256').update(bytes).digest('hex');
 const write=(path,value)=>files.set(path,Buffer.from(JSON.stringify(value)+'\n'));
 write('ui-assets/'+id+'/manifest.json',manifest);
 write('ui-assets/'+free+'/manifest.json',{...manifest,officialRequestId:free});
 write('titles/'+titleId+'/metadata.json',pub);
 for(const [group,ids,path] of [['assets',[id,free],'manifest.json'],['titles',[titleId],'metadata.json']]){
  const groupRoot=group==='titles'?'titles':'ui-assets';
  write(groupRoot+'/meta/content.json',{schemaVersion:'ngs.ui-folder-catalog.v1',group,itemIds:ids,
   entries:Object.fromEntries(ids.map(r=>[r,{sha256:digest(files.get(groupRoot+'/'+r+'/'+path))}]))});
 }
 const project={readBytes:path=>files.get(path)??null,head:path=>path.endsWith('/asset.png')?{size:png.length}:null,
  listChildren(){throw Error('should use folder indexes');}};
 const list=async pathname=>(await dispatchWorkspaceRead({pathname,query:new URLSearchParams({projectId}),openProject:()=>project,authorize:()=>true})).json;
 const rows=(await list(uiPath)).assets;
 assert.equal(rows.find(r=>r.id===id).deleteExpected,undefined);
 assert.deepEqual(rows.find(r=>r.id===free).deleteExpected,{sha256:digest(files.get('ui-assets/'+free+'/manifest.json'))});
 assert.deepEqual((await list(titlePath)).titles[0].deleteExpected,{sha256:digest(files.get('titles/'+titleId+'/metadata.json'))});
 files.delete('titles/'+titleId+'/metadata.json'); // Another scope has not arrived yet.
 assert((await list(uiPath)).assets.every(r=>!r.deleteExpected));
 await assert.rejects(list(titlePath),{status:503});
});
