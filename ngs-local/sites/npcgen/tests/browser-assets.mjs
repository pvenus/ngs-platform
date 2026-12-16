import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {browserAssets} from '../build/browser-assets.generated.mjs';
import {createLocalProjectPageServer} from '../build/local-project-page-server.mjs';

test('public graph stays current and excludes private runtime modules',()=>{
 const script=fileURLToPath(new URL('../build/generate-browser-assets.mjs',import.meta.url));
 execFileSync(process.execPath,['--disable-warning=ExperimentalWarning','--experimental-vm-modules',script,'--check']);
 for(const expected of ['/prop-apng-frames.mjs','/assembly-scene-editor.css','/flow-canvas-controls.mjs','/npc-i2v-ui.mjs','/content-flow-page.html','/content-flow-page.mjs','/content-flow-page.css'])
  assert.ok(browserAssets.some(([path])=>path===expected),expected);
 for(const forbidden of ['/local-project-page-server.mjs','/rs-mcp.mjs','/pds-mcp-file-sync.mjs','/generate-browser-assets.mjs'])
  assert.ok(!browserAssets.some(([path])=>path===forbidden),forbidden);
});

test('Local serves every shared code/style route with its exact on-disk bytes',async t=>{
 const tmp=mkdtempSync(join(realpathSync(tmpdir()),'ngs-browser-assets-')),root=join(tmp,'projects');
 mkdirSync(root,{mode:0o700});
 t.after(()=>rmSync(tmp,{recursive:true,force:true}));
 const server=createLocalProjectPageServer({root});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port;
 for(const [route,file,type] of browserAssets){
  if(route==='/')continue; // The host adds session/runtime bootstrap to the shared HTML.
  const result=await fetch(url+route);
  assert.equal(result.status,200,route);
  assert.equal(result.headers.get('content-type'),type,route);
  assert.deepEqual(Buffer.from(await result.arrayBuffer()),readFileSync(new URL('../build/'+file,import.meta.url)),route);
 }
 const main=await (await fetch(url+'/?projectId=binari')).text();
 const flow=await (await fetch(url+'/content-flow-page.html?projectId=binari')).text();
 assert.doesNotMatch(main,/content-flow-view/);
 assert.match(flow,/id="content-flow-view"/);
 assert.doesNotMatch(flow,/project-category-groups|workspace-items/);
 const bad=await fetch(url+'/rs-mcp.mjs');
 assert.equal(bad.status,404);
});
