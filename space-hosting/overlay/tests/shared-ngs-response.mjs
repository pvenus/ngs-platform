import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSharedNgsResponse,withProductionAudio,withSharedPuzzlePlaytests} from '../build/shared-ngs-response.mjs';
import {rejectCleanSpaceRequest} from '../build/clean-space-guard.mjs';

const native={'oai-authenticated-user-id':'fixture','oai-authenticated-user-email':'fixture@example.invalid'};
const root='https://sites.example';
const fixture=new Map([['/',{type:'text/html; charset=utf-8',body:withProductionAudio('<html lang="ko">\n</html>')}],
 ['/local-project-page.js',{type:'text/javascript; charset=utf-8',body:'export {};'}]]);
const adapter=createSharedNgsResponse(fixture);
const request=(path,method='GET',headers=native)=>new Request(root+path,{method,headers});

test('only native Site authentication can load the exact shared shell and module',async()=>{
 const unauth=adapter(request('/?projectId=binari&tab=audio','GET',{}));
 assert.equal(unauth.status,302);
 assert.equal(unauth.headers.get('Location'),'/signin-with-chatgpt?return_to=%2F%3FprojectId%3Dbinari%26tab%3Daudio');
 const shell=adapter(request('/'));
 assert.equal(shell.status,200);
 assert.match(shell.headers.get('Cache-Control'),/no-store/);
 assert.equal(await shell.text(),'<html lang="ko" data-audio-workspace="enabled">\n</html>');
 assert.equal(await adapter(request('/local-project-page.js')).text(),'export {};');
 assert.equal((await adapter(request('/local-project-page.js','HEAD')).text()),'');
 assert.equal(adapter(request('/local-project-page.js','GET',{'x-npcgen-frontend-context':'legacy'})).status,401);
 assert.equal(adapter(request('/','POST')).status,405);
 assert.throws(()=>withProductionAudio('<html>'),/UNCONFIRMED/);
});

test('explicit disconnected seam grants no local session and never falls back to legacy data',async()=>{
 for(const [method,path] of [['GET','/__npcgen_session'],['GET','/api/project-folders'],
  ['GET','/api/audio-workspace?projectId=binari'],['POST','/api/requests'],['POST','/api/folders/compare']]){
  const response=adapter(request(path,method));
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{error:'LIVE_NGS_BACKEND_NOT_CONNECTED'});
  for(const key of ['Set-Cookie','X-NPCGen-Frontend-Context'])assert.equal(response.headers.has(key),false);
 }
 assert.equal(adapter(request('/api/project-workspace','GET',{})).status,401);
 assert.equal(adapter(request('/api/requests','GET')).status,405);
 for(const path of ['/api/space/audio-workspace','/api/space/audio-concepts','/api/space/audio-requests'])
  assert.equal(adapter(request(path)).status,404);
 for(const path of ['/api/mirror','/api/project-display/icon','/transfers','/prompt']){
  assert.equal(adapter(request(path)),null);
  assert.equal((await rejectCleanSpaceRequest(request(path))).status,404);
 }
});

test('hosted bundling uses the single authored Local source tree, with no parallel assets',()=>{
 const imports=readFileSync(new URL('../build/shared-ngs-assets.ts',import.meta.url),'utf8');
 const paths=[...imports.matchAll(/from "\.\.\/ngs-local\/sites\/npcgen\/(.+?)\?(?:raw|inline)";/g)].map(m=>m[1]);
 assert.deepEqual(paths.toSorted(),[
  'build/browser-request-id.mjs','build/browser-sha256.mjs',
  'build/assembly-scene-graph.css','build/assembly-scene-graph.mjs','build/assembly-scene-state.mjs','build/assembly-spirit-trail.mjs','build/assembly-spirit-lens.mjs','build/assembly-offering-bowl.mjs',
  'build/map-warp.mjs','build/map-contract.mjs','build/file-update-envelope.mjs','build/map-workspace-ui.mjs',
  'build/title-contract.mjs','build/title-package.mjs','build/title-workspace-ui.mjs','build/ui-asset-contract.mjs','build/ui-workspace-ui.mjs','build/assembly-catalog-ui.mjs','build/assembly-story-play.mjs','build/assembly-outro.mjs','build/assembly-play-preload.mjs','build/assembly-contract.mjs','build/well-assembly-ui.mjs','build/well-puzzle-demo.mjs',
  'build/puzzle-state-runtime.mjs','build/assembly-sprite-layout.mjs','build/assembly-actor.mjs','build/assembly-actor-frames.mjs','build/actor-workspace-ui.mjs','build/actor-contract.mjs','build/story-workspace-ui.mjs','build/story-contract.mjs',
  'build/local-project-page.html','build/local-project-page.css','build/local-project-page.js','build/prop-package-contract.mjs','build/cinematic-sequence-contract.mjs','build/cinematic-timeline.mjs','build/cinematic-player.mjs','build/animation-frame-player.mjs','build/background-playback.mjs','build/cinematic-workspace-ui.mjs','build/catalog-roster-edit.mjs','build/prop-folder-delete-contract.mjs','build/cinematic-contract.mjs','build/prop-workspace-ui.mjs','build/prop-apng-frames.mjs','build/prop-workspace-contract.mjs','build/local-npc-workspace-ui.mjs','build/npc-i2v-ui.mjs','build/npc-i2v-contract.mjs','build/npc-spritesheet-ui.mjs','build/npc-spritesheet-contract.mjs',
  'build/local-npc-one-stop-ui.mjs','build/design-recommendation-ui.mjs','build/portrait-production-contract.mjs','build/portrait-eight-contract.mjs','build/named-portrait-contract.mjs','build/named-portrait-ui.mjs','build/npc-motion-selection.mjs','build/local-concept-category-ui.mjs','build/local-concept-category-contract.mjs',
  'build/local-npc-planning-ui.mjs','build/local-audio-workspace.mjs','build/local-request-queue-browser.mjs',
  'build/motion-preset-convert-2d.mjs',
 ].sort());
 const exactAssets=new Set(paths);
 for(const path of paths.filter(path=>/\.m?js$/.test(path))){
  const source=readFileSync(new URL('../ngs-local/sites/npcgen/'+path,import.meta.url),'utf8');
  for(const [,importName] of source.matchAll(/^import[^\n]+from ['"]\.\/([^'"]+)['"]/gm))
   assert(exactAssets.has('build/'+importName),path+' references unserved '+importName);
 }
 assert(!/shared-ngs-frontend|catalog\/bgm-workspace/.test(imports));
});

test('Space serves the same authenticated release-versioned WASM runtime as Local and Viewer',async()=>{
 const {puzzleCoreVersion,withPuzzleCore,servePuzzleCore,puzzleCoreCsp}=await import('../ngs-local/sites/npcgen/build/puzzle-core-release.mjs');
 const path='/puzzle-core/'+puzzleCoreVersion+'/_framework/dotnet.js';
 const release=new Map([['/',{body:withPuzzleCore('<html lang="ko"></html>'),type:'text/html'}]]);
 const server=createSharedNgsResponse(release,{servePuzzleCore,puzzleCoreCsp});
 assert.equal((await server(request(path,'GET',{}))).status,401);
 assert.equal((await server(request(path+'?bad=1'))).status,404);
 const result=await server(request(path));
 assert.equal(result.status,200);
 assert.equal(await result.text(),await (await servePuzzleCore(path,'GET')).text());
 assert.match(server(request('/')).headers.get('content-security-policy'),/wasm-unsafe-eval/);
});


test('the hosted shared shell includes the same independent well and spirit playtests',()=>{
 assert.match(withSharedPuzzlePlaytests('<html lang="ko" data-audio-workspace="enabled">'),/data-well-puzzle-demo="enabled"/);
 const source=readFileSync(new URL('../ngs-local/sites/npcgen/build/local-project-page.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/if\(tab==='production'\)\{\s*if\(hosted\)return/u);
 assert.match(source,/id!=='production'\|\|session.requestWritable===true/u);
});
